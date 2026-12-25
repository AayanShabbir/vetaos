//! The only place that talks to the engine and holds its token.
use std::path::PathBuf;
use std::sync::{Mutex, PoisonError};
use std::time::{Duration, Instant};
use std::{io, str};

use axum::body::Bytes;
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use serde_json::Value;

use crate::config::Config;
use crate::error::Refusal;
use crate::hub::Source;
use crate::now;
use crate::secret::Secret;
#[cfg(feature = "veta")]
use crate::wire::SourceState;
use crate::wire::{LastAnswer, SourceHealth};

/// The desktop app's own limit for one answer.
pub const MAX_ANSWER: usize = 4 * 1024 * 1024;
/// `MAX_BODY_BYTES` of the engine.
pub const MAX_BODY: usize = 256 * 1024;
const MAX_SAY: usize = 300;
const ASK_TIME: Duration = Duration::from_secs(5);

pub struct Engine {
    http: reqwest::Client,
    origin: String,
    token_file: PathBuf,
    workspace: HeaderValue,
    pub call_time: Duration,
    /// What has no topic of its own: the engine itself, and its list of requests.
    sources: [Mutex<Source>; 2],
}

#[derive(Clone, Copy)]
pub enum Part {
    Itself,
    Requests,
}

/// Why there is no answer. None of these carries an address, a path or a token.
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Trouble {
    /// The gateway's own token file is missing, open to others or empty. Nothing was sent.
    Token(&'static str),
    /// No connection, so nothing was sent.
    Unreachable,
    TimedOut,
    /// The connection broke after the request was on its way.
    Broken,
    TooLarge,
    /// The answer held the engine's token. It was thrown away.
    Leak,
}

impl Trouble {
    pub fn code(self) -> &'static str {
        match self {
            Self::Token(_) => "engine_token_unusable",
            Self::Unreachable => "engine_unreachable",
            Self::TimedOut => "engine_timed_out",
            Self::Broken => "engine_connection_broken",
            Self::TooLarge => "engine_answer_too_large",
            Self::Leak => "engine_answer_refused",
        }
    }

    /// True when the engine certainly never saw the request.
    pub fn is_unsent(self) -> bool {
        matches!(self, Self::Token(_) | Self::Unreachable)
    }
}

impl From<Trouble> for Refusal {
    fn from(trouble: Trouble) -> Self {
        let (status, say, retry) = match trouble {
            Trouble::Token(why) => (
                StatusCode::SERVICE_UNAVAILABLE,
                format!("The gateway cannot use its engine token file: {why}."),
                None,
            ),
            Trouble::Unreachable => (
                StatusCode::SERVICE_UNAVAILABLE,
                "The engine cannot be reached.".into(),
                Some(2),
            ),
            Trouble::TimedOut => (
                StatusCode::GATEWAY_TIMEOUT,
                "The engine did not answer in time.".into(),
                Some(5),
            ),
            Trouble::Broken => (
                StatusCode::BAD_GATEWAY,
                "The connection to the engine broke.".into(),
                Some(2),
            ),
            Trouble::TooLarge => (
                StatusCode::BAD_GATEWAY,
                "The engine's answer is too large.".into(),
                None,
            ),
            Trouble::Leak => (
                StatusCode::BAD_GATEWAY,
                "The engine's answer held a secret and was thrown away.".into(),
                None,
            ),
        };
        let refusal = Self::new(status, trouble.code(), &say);
        match retry {
            Some(seconds) => refusal.retry(seconds),
            None => refusal,
        }
    }
}

/// A whole answer, small enough and without the token.
pub struct Answer {
    pub status: StatusCode,
    pub content_type: Option<HeaderValue>,
    retry_after: Option<u64>,
    pub body: Bytes,
}

impl Answer {
    pub fn json(&self) -> Option<Value> {
        serde_json::from_slice(&self.body).ok()
    }

    /// The engine writes `{"detail": "code: text"}`. Returns that code and text.
    fn detail(&self) -> Option<(String, String)> {
        let body = self.json()?;
        let (code, text) = body.get("detail")?.as_str()?.split_once(": ")?;
        let plain = |b: u8| b.is_ascii_alphabetic() || b == b'_';
        (!code.is_empty() && code.bytes().all(plain)).then(|| (code.into(), text.into()))
    }

    /// True when the engine named its reason, so that it surely decided and did not crash.
    pub fn is_named(&self) -> bool {
        self.detail().is_some()
    }

    /// An answer of 400 or more as our own error.
    pub fn refusal(&self) -> Refusal {
        // This is about the gateway's token, not about the client's.
        if matches!(self.status.as_u16(), 401 | 403) {
            return Refusal::new(
                StatusCode::BAD_GATEWAY,
                "engine_denied",
                "The engine refused the gateway's own sign-in or its role.",
            );
        }
        let (code, say) = self.detail().unwrap_or_else(|| {
            let (code, say) = match self.status.as_u16() {
                404 => ("not_found", "The engine does not have this."),
                409 => (
                    "conflict",
                    "The engine refused: something else is in the way.",
                ),
                400..=499 => ("bad_request", "The engine did not accept the request."),
                _ => ("engine_error", "The engine failed."),
            };
            (code.into(), say.into())
        });
        let say: String = say.chars().take(MAX_SAY).collect();
        let mut refusal = Refusal::new(self.status, &code, &say);
        refusal.1.retry_after_s = self.retry_after;
        refusal
    }
}

pub struct Call<'a> {
    pub method: Method,
    /// Checked by the caller: it starts with `/` and holds only plain characters.
    pub path: &'a str,
    pub accept: &'static str,
    pub content_type: Option<HeaderValue>,
    pub body: Bytes,
}

impl<'a> Call<'a> {
    pub fn get(path: &'a str) -> Self {
        Self {
            method: Method::GET,
            path,
            accept: "application/json",
            content_type: None,
            body: Bytes::new(),
        }
    }

    pub fn post(path: &'a str, body: Option<&Value>) -> Self {
        let json = HeaderValue::from_static("application/json");
        Self {
            method: Method::POST,
            content_type: body.map(|_| json),
            body: body.map_or_else(Bytes::new, |body| body.to_string().into()),
            ..Self::get(path)
        }
    }
}

impl Engine {
    pub fn new(config: &Config) -> io::Result<Self> {
        let http = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            // A new connection for every call: an old one may be dead without telling us.
            .pool_max_idle_per_host(0)
            .connect_timeout(Duration::from_secs(3))
            .build()
            .map_err(|_| io::Error::other("cannot make the HTTP client"))?;
        Ok(Self {
            http,
            origin: config.engine_url.clone(),
            token_file: config.engine_token_file.clone(),
            workspace: HeaderValue::from_str(&config.workspace_id).map_err(io::Error::other)?,
            call_time: config.call_time,
            sources: [Mutex::new(Source::new()), Mutex::new(Source::new())],
        })
    }

    pub async fn send(&self, call: Call<'_>) -> Result<(reqwest::Response, Secret), Trouble> {
        let file = self.token_file.clone();
        let token = tokio::task::spawn_blocking(move || Secret::read(&file)).await;
        let token = token
            .unwrap_or(Err("it cannot be read"))
            .map_err(Trouble::Token)?;
        let mut session = HeaderValue::from_str(token.expose())
            .map_err(|_| Trouble::Token("it holds no usable token"))?;
        session.set_sensitive(true);
        let mut headers = HeaderMap::new();
        headers.insert("x-session-token", session);
        headers.insert("x-workspace-id", self.workspace.clone());
        headers.insert(header::ACCEPT, HeaderValue::from_static(call.accept));
        if let Some(content_type) = call.content_type {
            headers.insert(header::CONTENT_TYPE, content_type);
        }
        let mut request = self
            .http
            .request(call.method.clone(), format!("{}{}", self.origin, call.path))
            .headers(headers);
        if call.method != Method::GET {
            // The engine refuses a body without a length, so an empty one is sent as such.
            request = request.body(call.body);
        }
        let response = request.send().await.map_err(|error| {
            if error.is_connect() {
                Trouble::Unreachable
            } else {
                Trouble::Broken
            }
        })?;
        Ok((response, token))
    }

    /// The whole exchange has one time limit.
    pub async fn call(&self, call: Call<'_>) -> Result<Answer, Trouble> {
        let exchange = async {
            let (response, token) = self.send(call).await?;
            read(response, &token).await
        };
        tokio::time::timeout(self.call_time, exchange)
            .await
            .unwrap_or(Err(Trouble::TimedOut))
    }

    /// For the poller: says how long it took, and gives up sooner than a person's own call.
    pub async fn ask(&self, path: &str) -> (Result<Answer, Trouble>, Option<LastAnswer>) {
        let start = Instant::now();
        let answer = tokio::time::timeout(ASK_TIME, self.call(Call::get(path)))
            .await
            .unwrap_or(Err(Trouble::TimedOut));
        let last = answer.as_ref().ok().map(|answer| LastAnswer {
            at: now(),
            http_status: Some(answer.status.as_u16()),
            took_ms: u64::try_from(start.elapsed().as_millis()).unwrap_or(u64::MAX),
        });
        (answer, last)
    }

    pub fn note(&self, part: Part, answer: Option<LastAnswer>, change: impl FnOnce(&mut Source)) {
        let source = &self.sources[part as usize];
        let mut source = source.lock().unwrap_or_else(PoisonError::into_inner);
        if answer.is_some() {
            source.last_answer = answer;
        }
        change(&mut source);
    }

    /// Whether the last good answer was made-up data, and what is known of the engine itself.
    #[cfg(feature = "veta")]
    pub fn origin(&self) -> (bool, SourceState) {
        let source = &self.sources[Part::Itself as usize];
        let source = source.lock().unwrap_or_else(PoisonError::into_inner);
        (source.sample, source.state.clone())
    }

    pub fn health(&self) -> [SourceHealth; 2] {
        [
            (Part::Itself, "engine"),
            (Part::Requests, "engine_requests"),
        ]
        .map(|(part, name)| {
            let source = &self.sources[part as usize];
            let source = source.lock().unwrap_or_else(PoisonError::into_inner);
            source.health(name)
        })
    }
}

/// Reads an answer to its end, within the size limit.
pub async fn read(mut response: reqwest::Response, token: &Secret) -> Result<Answer, Trouble> {
    let status = response.status();
    let content_type = response.headers().get(header::CONTENT_TYPE).cloned();
    let retry_after = response.headers().get(header::RETRY_AFTER);
    let retry_after = retry_after.and_then(|v| v.to_str().ok()?.parse().ok());
    let mut body = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| Trouble::Broken)? {
        if body.len() + chunk.len() > MAX_ANSWER {
            return Err(Trouble::TooLarge);
        }
        body.extend_from_slice(&chunk);
    }
    if contains(&body, token.expose().as_bytes()) {
        return Err(Trouble::Leak);
    }
    Ok(Answer {
        status,
        content_type,
        retry_after,
        body: body.into(),
    })
}

pub fn contains(body: &[u8], token: &[u8]) -> bool {
    body.windows(token.len()).any(|window| window == token)
}

/// Looks for the token in a stream, also when it is cut across two chunks.
pub struct Sieve {
    token: Secret,
    held: Vec<u8>,
}

impl Sieve {
    pub fn new(token: Secret) -> Self {
        Self {
            token,
            held: Vec::new(),
        }
    }

    /// What may go out now. Only an ending that could be the start of the token waits for more.
    pub fn pass(&mut self, chunk: &[u8]) -> Result<Bytes, Trouble> {
        let token = self.token.expose().as_bytes();
        self.held.extend_from_slice(chunk);
        if contains(&self.held, token) {
            return Err(Trouble::Leak);
        }
        let most = self.held.len().min(token.len() - 1);
        let wait = (1..=most).rev().find(|n| self.held.ends_with(&token[..*n]));
        let rest = self.held.split_off(self.held.len() - wait.unwrap_or(0));
        Ok(std::mem::replace(&mut self.held, rest).into())
    }

    /// The end came, so what waited was not the token.
    pub fn rest(&mut self) -> Bytes {
        std::mem::take(&mut self.held).into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn the_sieve_finds_a_cut_token_and_holds_nothing_else() {
        let path = std::env::temp_dir().join(format!("veta-core-sieve-{}", std::process::id()));
        std::fs::write(&path, "fake-fake-token\n").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
        let token = Secret::read(&path).unwrap();
        std::fs::remove_file(&path).unwrap();

        let mut sieve = Sieve::new(token.clone());
        assert_eq!(sieve.pass(b"data: 1\n\n").unwrap(), "data: 1\n\n");
        assert_eq!(sieve.pass(b"a fake-fa").unwrap(), "a ");
        assert_eq!(sieve.pass(b"ce b").unwrap(), "fake-face b");
        assert_eq!(sieve.pass(b"x fake-").unwrap(), "x ");
        assert_eq!(sieve.pass(b"fake-tok").unwrap(), "");
        assert_eq!(sieve.pass(b"en y").unwrap_err(), Trouble::Leak);

        let mut sieve = Sieve::new(token);
        assert_eq!(sieve.pass(b"ends in fake").unwrap(), "ends in ");
        assert_eq!(sieve.rest(), "fake");
        assert_eq!(
            format!("{sieve_token:?}", sieve_token = sieve.token),
            "Secret(..)"
        );
    }
}
