use std::{future::Future, io, net::IpAddr, net::SocketAddr, path::Path, path::PathBuf};
use std::{pin::Pin, sync::Arc, time::Duration, time::SystemTime, time::UNIX_EPOCH};

use axum::extract::{FromRequestParts, Query, State};
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header, request::Parts};
use axum::response::{IntoResponse, Response};
use axum::{Json, Router, routing::get};
use reqwest::{Url, dns};
use serde::Deserialize;
use serde_json::json;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;
use tokio::io::AsyncWriteExt;
use tokio::sync::{Mutex, Semaphore};

use crate::address::is_public;

const MAX_REDIRECTS: usize = 5;
const MAX_URL: usize = 4096;

type Lookup = Pin<Box<dyn Future<Output = io::Result<Vec<SocketAddr>>> + Send>>;

pub struct Gate {
    passes: PathBuf,
    log: Mutex<tokio::fs::File>,
    // shortcut: one limit for all runs together, make it per run when several runs read at once.
    slots: Semaphore,
    // Private, and set to the real rules in `open`. Only the tests module replaces these.
    pub(crate) resolve: Box<dyn Fn(String, u16) -> Lookup + Send + Sync>,
    pub(crate) allowed: fn(IpAddr) -> bool,
    pub(crate) max_bytes: usize,
    pub(crate) max_time: Duration,
}

impl Gate {
    pub async fn open(passes: PathBuf, log: &Path) -> io::Result<Self> {
        let mut options = tokio::fs::OpenOptions::new();
        let log = options.create(true).append(true).mode(0o600).open(log);
        let gate = Self {
            passes,
            log: Mutex::new(log.await?),
            slots: Semaphore::new(8),
            resolve: Box::new(|host, port| {
                Box::pin(async move { Ok(tokio::net::lookup_host((host, port)).await?.collect()) })
            }),
            allowed: is_public,
            max_bytes: 5 * 1024 * 1024,
            max_time: Duration::from_secs(20),
        };
        gate.read_passes().await?;
        Ok(gate)
    }

    /// Read on every request, so removing a line cancels that pass at once.
    async fn read_passes(&self) -> io::Result<Vec<(String, String)>> {
        let text = tokio::fs::read_to_string(&self.passes).await?;
        text.lines()
            .filter(|line| !line.trim().is_empty())
            .map(
                |line| match line.split_whitespace().collect::<Vec<_>>()[..] {
                    [run, hash]
                        if hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit()) =>
                    {
                        Ok((run.to_owned(), hash.to_ascii_lowercase()))
                    }
                    _ => Err(io::Error::other("bad line in the passes file")),
                },
            )
            .collect()
    }

    async fn append(&self, entry: &serde_json::Value) -> io::Result<()> {
        let mut log = self.log.lock().await;
        log.write_all(format!("{entry}\n").as_bytes()).await?;
        log.flush().await
    }
}

/// Every refusal is a status and a fixed code. Details never leave the gate.
#[derive(Debug)]
pub struct Refusal(StatusCode, &'static str);

impl IntoResponse for Refusal {
    fn into_response(self) -> Response {
        (self.0, Json(json!({ "error": self.1 }))).into_response()
    }
}

/// The run that owns the bearer pass of this request.
struct Run(String);

impl FromRequestParts<Arc<Gate>> for Run {
    type Rejection = Refusal;

    async fn from_request_parts(parts: &mut Parts, gate: &Arc<Gate>) -> Result<Self, Refusal> {
        let denied = Refusal(StatusCode::UNAUTHORIZED, "pass_refused");
        let pass = parts.headers.get(header::AUTHORIZATION);
        let Some(pass) = pass.and_then(|v| v.as_bytes().strip_prefix(b"Bearer ")) else {
            return Err(denied);
        };
        // Passes are long random strings, so a plain hash is enough.
        let hash = format!("{:x}", Sha256::digest(pass));
        let passes = gate.read_passes().await.map_err(|error| {
            eprintln!("cannot read passes: {error}");
            Refusal(StatusCode::INTERNAL_SERVER_ERROR, "passes_unreadable")
        })?;
        let mut found = None;
        for (run, expected) in passes {
            if bool::from(expected.as_bytes().ct_eq(hash.as_bytes())) {
                found = Some(run);
            }
        }
        found.map(Run).ok_or(denied)
    }
}

/// Hands the HTTP client the checked addresses and nothing else, whatever name it asks for.
struct Pinned(Vec<SocketAddr>);

impl dns::Resolve for Pinned {
    fn resolve(&self, _: dns::Name) -> dns::Resolving {
        let addresses: dns::Addrs = Box::new(self.0.clone().into_iter());
        Box::pin(async { Ok(addresses) })
    }
}

fn check_url(url: &Url) -> Result<(), Refusal> {
    let refuse = |code| Err(Refusal(StatusCode::BAD_REQUEST, code));
    if !matches!(url.scheme(), "http" | "https") {
        return refuse("scheme_refused");
    }
    if !url.username().is_empty() || url.password().is_some() {
        return refuse("credentials_refused");
    }
    // `port` is None for the scheme's own port, 80 or 443.
    if url.port().is_some() {
        return refuse("port_refused");
    }
    if url.as_str().len() > MAX_URL {
        return refuse("url_too_long");
    }
    Ok(())
}

struct Page {
    url: Url,
    status: StatusCode,
    content_type: Option<HeaderValue>,
    body: Vec<u8>,
}

impl Gate {
    async fn checked_addresses(&self, url: &Url) -> Result<Vec<SocketAddr>, Refusal> {
        let host = url.host_str().unwrap_or_default();
        let port = url.port_or_known_default().unwrap_or_default();
        let literal = host.trim_start_matches('[').trim_end_matches(']').parse();
        let mut addresses = match literal {
            Ok(ip) => vec![SocketAddr::new(ip, port)],
            Err(_) => (self.resolve)(host.to_owned(), port)
                .await
                .map_err(|_| Refusal(StatusCode::BAD_GATEWAY, "dns_failed"))?,
        };
        addresses.retain(SocketAddr::is_ipv4);
        // One bad address refuses the whole name.
        if addresses.is_empty() || !addresses.iter().all(|a| (self.allowed)(a.ip())) {
            return Err(Refusal(StatusCode::FORBIDDEN, "address_blocked"));
        }
        Ok(addresses)
    }

    async fn read(&self, method: &Method, mut url: Url) -> Result<Page, Refusal> {
        let failed = |_| Refusal(StatusCode::BAD_GATEWAY, "fetch_failed");
        let _slot = self.slots.acquire().await;
        for _ in 0..=MAX_REDIRECTS {
            check_url(&url)?;
            let addresses = self.checked_addresses(&url).await?;
            // A new client per hop: no cookies, no proxy, no reused connection, no own redirects.
            let client = reqwest::Client::builder()
                .dns_resolver(Arc::new(Pinned(addresses)))
                .redirect(reqwest::redirect::Policy::none())
                .no_proxy()
                .user_agent("veta-webgate")
                .build()
                .map_err(failed)?;
            let request = client.request(method.clone(), url.clone());
            let mut reply = request.send().await.map_err(failed)?;
            let status = reply.status();
            if matches!(status.as_u16(), 301 | 302 | 303 | 307 | 308)
                && let Some(next) = reply.headers().get(header::LOCATION)
            {
                let next = next.to_str().ok().and_then(|next| url.join(next).ok());
                url = next.ok_or(Refusal(StatusCode::BAD_GATEWAY, "bad_redirect"))?;
                url.set_fragment(None);
                continue;
            }
            let content_type = reply.headers().get(header::CONTENT_TYPE).cloned();
            let mut body = Vec::new();
            while let Some(chunk) = reply.chunk().await.map_err(failed)? {
                if body.len() + chunk.len() > self.max_bytes {
                    return Err(Refusal(StatusCode::BAD_GATEWAY, "page_too_large"));
                }
                body.extend_from_slice(&chunk);
            }
            return Ok(Page {
                url,
                status,
                content_type,
                body,
            });
        }
        Err(Refusal(StatusCode::BAD_GATEWAY, "too_many_redirects"))
    }
}

#[derive(Deserialize)]
struct Target {
    url: String,
}

/// The page comes back as it was read. Its own status is in `x-veta-status`.
async fn fetch(
    State(gate): State<Arc<Gate>>,
    Run(run): Run,
    method: Method,
    Query(target): Query<Target>,
) -> Result<Response, Refusal> {
    let mut url =
        Url::parse(&target.url).map_err(|_| Refusal(StatusCode::BAD_REQUEST, "bad_url"))?;
    url.set_fragment(None);
    let page = tokio::time::timeout(gate.max_time, gate.read(&method, url.clone()))
        .await
        .map_err(|_| Refusal(StatusCode::GATEWAY_TIMEOUT, "timed_out"))??;

    let sha256 = format!("{:x}", Sha256::digest(&page.body));
    let now = SystemTime::now().duration_since(UNIX_EPOCH);
    let entry = json!({
        "run_id": run,
        "url": url.as_str(),
        "final_url": page.url.as_str(),
        "status": page.status.as_u16(),
        "bytes": page.body.len(),
        "sha256": sha256,
        "time": now.unwrap_or_default().as_secs(),
    });
    // Written first: a page that is not in the log is never handed over.
    gate.append(&entry).await.map_err(|error| {
        eprintln!("cannot write the page log: {error}");
        Refusal(StatusCode::INTERNAL_SERVER_ERROR, "log_failed")
    })?;

    let mut headers = HeaderMap::new();
    let plain = HeaderValue::from_static("application/octet-stream");
    headers.insert(header::CONTENT_TYPE, page.content_type.unwrap_or(plain));
    headers.insert("x-veta-status", page.status.as_u16().into());
    if let Ok(final_url) = HeaderValue::from_str(page.url.as_str()) {
        headers.insert("x-veta-final-url", final_url);
    }
    Ok((headers, page.body).into_response())
}

/// The endpoint is fixed now; the owner has not chosen a search provider yet.
async fn search(_: Run) -> Refusal {
    Refusal(StatusCode::NOT_IMPLEMENTED, "search_not_configured")
}

pub fn router(gate: Gate) -> Router {
    Router::new()
        .route("/v1/fetch", get(fetch))
        .route("/v1/search", get(search))
        .with_state(Arc::new(gate))
}
