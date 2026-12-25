//! The engine's own routes under their own paths, as far as this list goes.
use std::sync::Arc;
use std::time::Duration;

use axum::body::{Body, Bytes, to_bytes};
use axum::extract::{Request, State};
use axum::http::{HeaderValue, Method, StatusCode, Uri, header};
use axum::response::{IntoResponse, Response};
use tokio::time::{Instant, timeout, timeout_at};

use crate::App;
use crate::actions::is_id;
use crate::engine::{Answer, Call, MAX_BODY, Sieve, Trouble, read};
use crate::error::Refusal;
use crate::secret::Secret;

/// The engine says something at least every 15 seconds.
const STREAM_QUIET: Duration = Duration::from_secs(60);
/// The client comes back with its cursor.
const STREAM_LIFE: Duration = Duration::from_secs(3600);
const STREAM_BYTES: usize = 64 * 1024 * 1024;
const MAX_QUERY: usize = 5000;

#[derive(Clone, Copy, Eq, PartialEq)]
enum Kind {
    Whole,
    /// Its 503 is a report, not an error.
    Health,
    Stream,
}

struct Route {
    method: Method,
    path: &'static str,
    query: &'static [&'static str],
    kind: Kind,
}

const fn read_only(path: &'static str, query: &'static [&'static str], kind: Kind) -> Route {
    Route {
        method: Method::GET,
        path,
        query,
        kind,
    }
}

/// Reads, and the one write without an effect: a new request is a draft until `approve_request`.
/// Never here: /runner/v1 and /agent/v1, which belong to other programs with other tokens.
static ROUTES: [Route; 12] = [
    read_only("/health/live", &[], Kind::Health),
    read_only("/health/ready", &[], Kind::Health),
    read_only("/api/ledger/runs", &["limit"], Kind::Whole),
    read_only("/engine/v1/tools", &[], Kind::Whole),
    read_only("/engine/v1/usage/daily", &["days"], Kind::Whole),
    read_only("/engine/v1/requests", &["limit", "before"], Kind::Whole),
    read_only("/engine/v1/requests/{id}", &[], Kind::Whole),
    read_only("/engine/v1/requests/{id}/result", &[], Kind::Whole),
    read_only("/engine/v1/requests/{id}/stream", &["after"], Kind::Stream),
    read_only("/engine/v1/commands/{id}", &[], Kind::Whole),
    read_only("/engine/v1/protocols/{id}", &[], Kind::Whole),
    Route {
        method: Method::POST,
        path: "/engine/v1/requests",
        query: &[],
        kind: Kind::Whole,
    },
];

/// The write routes that have an action. A call to one of them gets told where to go.
const ACTIONS: [&str; 7] = [
    "/engine/v1/requests/{id}/approve",
    "/engine/v1/requests/{id}/stop",
    "/engine/v1/runs/{id}/stop-branch",
    "/engine/v1/dispatch/stop-all",
    "/engine/v1/commands/{id}/approval",
    "/engine/v1/commands/{id}/cancel",
    "/engine/v1/commands/{id}/reconcile",
];

/// The path is compared as it was sent. A `%` never matches, so nothing can be hidden from this list.
fn fits(pattern: &str, path: &str) -> bool {
    let mut parts = path.split('/');
    pattern.split('/').all(|want| {
        parts
            .next()
            .is_some_and(|part| part == want || (want == "{id}" && is_id(part)))
    }) && parts.next().is_none()
}

fn find(method: &Method, uri: &Uri) -> Result<&'static Route, Refusal> {
    let path = uri.path();
    if ACTIONS.iter().any(|pattern| fits(pattern, path)) {
        return Err(Refusal::method());
    }
    let mut known = ROUTES
        .iter()
        .filter(|route| fits(route.path, path))
        .peekable();
    if known.peek().is_none() {
        return Err(Refusal::new(
            StatusCode::NOT_FOUND,
            "route_refused",
            "The gateway has no such address.",
        ));
    }
    let route = known.find(|route| route.method == method);
    let route = route.ok_or_else(Refusal::method)?;
    let query = uri.query().unwrap_or_default();
    let plain = |b: u8| b.is_ascii_alphanumeric() || b"._:-,=&%".contains(&b);
    let known = query.is_empty()
        || query.split('&').all(|pair| {
            let name = pair.split('=').next().unwrap_or_default();
            route.query.contains(&name)
        });
    if query.len() > MAX_QUERY || !query.bytes().all(plain) || !known {
        return Err(Refusal::bad(
            "query_refused",
            "This address does not take that query.",
        ));
    }
    Ok(route)
}

/// A request body within the limits for size and time.
pub async fn read_body(request: Request, time: Duration) -> Result<Bytes, Refusal> {
    match timeout(time, to_bytes(request.into_body(), MAX_BODY)).await {
        Ok(Ok(body)) => Ok(body),
        // Too large, or the client left and reads no answer.
        Ok(Err(_)) => Err(Refusal::new(
            StatusCode::PAYLOAD_TOO_LARGE,
            "body_too_large",
            "The request body is larger than 256 KiB.",
        )),
        Err(_) => Err(Refusal::new(
            StatusCode::REQUEST_TIMEOUT,
            "body_too_slow",
            "The request body did not arrive in time.",
        )),
    }
}

pub async fn pass(State(app): State<Arc<App>>, request: Request) -> Result<Response, Refusal> {
    let route = find(request.method(), request.uri())?;
    let path = request.uri().path_and_query().map(ToString::to_string);
    let path = path.unwrap_or_default();
    let mut call = Call::get(&path);
    if route.method == Method::POST {
        let content_type = request.headers().get(header::CONTENT_TYPE).cloned();
        if !content_type.as_ref().is_some_and(is_json) {
            return Err(Refusal::new(
                StatusCode::UNSUPPORTED_MEDIA_TYPE,
                "json_required",
                "Send application/json.",
            ));
        }
        call.method = Method::POST;
        call.content_type = content_type;
        call.body = read_body(request, app.engine.call_time).await?;
    }
    if route.kind == Kind::Stream {
        call.accept = "text/event-stream";
        return stream(&app, call).await;
    }
    answer(app.engine.call(call).await?, route.kind)
}

fn is_json(value: &HeaderValue) -> bool {
    let text = value.to_str().unwrap_or_default();
    let kind = text.split(';').next().unwrap_or_default().trim();
    kind.eq_ignore_ascii_case("application/json")
}

fn answer(answer: Answer, kind: Kind) -> Result<Response, Refusal> {
    let report = kind == Kind::Health && answer.status == StatusCode::SERVICE_UNAVAILABLE;
    if answer.status.is_success() || report {
        let plain = HeaderValue::from_static("application/octet-stream");
        let content_type = answer.content_type.unwrap_or(plain);
        let headers = [(header::CONTENT_TYPE, content_type)];
        return Ok((answer.status, headers, answer.body).into_response());
    }
    if answer.status.as_u16() < 400 {
        // A redirect could point anywhere.
        return Err(Refusal::new(
            StatusCode::BAD_GATEWAY,
            "engine_answer_refused",
            "The engine answered in a way that is not passed on.",
        ));
    }
    Err(answer.refusal())
}

/// Every piece goes out as soon as it is here. When the client leaves, the engine's side is closed too.
async fn stream(app: &App, call: Call<'_>) -> Result<Response, Refusal> {
    let limit = Instant::now() + app.engine.call_time;
    let late = |_| Refusal::from(Trouble::TimedOut);
    let begun = timeout_at(limit, app.engine.send(call)).await;
    let (response, token) = begun.map_err(late)??;
    let content_type = response.headers().get(header::CONTENT_TYPE);
    let events = content_type
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.starts_with("text/event-stream"));
    if response.status() != StatusCode::OK || !events {
        let whole = timeout_at(limit, read(response, &token)).await;
        return answer(whole.map_err(late)??, Kind::Whole);
    }
    let headers = [(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/event-stream; charset=utf-8"),
    )];
    Ok((headers, Body::from_stream(pieces(response, token))).into_response())
}

struct Flow {
    response: reqwest::Response,
    sieve: Sieve,
    end: Instant,
    bytes: usize,
}

/// Ends with an error unless the engine itself ended it, so the client never takes a cut for the end.
fn pieces(
    response: reqwest::Response,
    token: Secret,
) -> impl futures_util::Stream<Item = Result<Bytes, std::io::Error>> {
    let flow = Flow {
        response,
        sieve: Sieve::new(token),
        end: Instant::now() + STREAM_LIFE,
        bytes: 0,
    };
    let failed = |trouble: Trouble| std::io::Error::other(trouble.code());
    futures_util::stream::try_unfold(Some(flow), move |flow| async move {
        let Some(mut flow) = flow else {
            return Ok(None);
        };
        loop {
            let limit = flow.end.min(Instant::now() + STREAM_QUIET);
            let chunk = timeout_at(limit, flow.response.chunk()).await;
            let chunk = chunk.map_err(|_| failed(Trouble::TimedOut))?;
            let Some(chunk) = chunk.map_err(|_| failed(Trouble::Broken))? else {
                return Ok(Some((flow.sieve.rest(), None)));
            };
            flow.bytes += chunk.len();
            if flow.bytes > STREAM_BYTES {
                return Err(failed(Trouble::TooLarge));
            }
            let ready = flow.sieve.pass(&chunk).map_err(failed)?;
            if !ready.is_empty() {
                return Ok(Some((ready, Some(flow))));
            }
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn code(method: Method, uri: &str) -> Option<String> {
        find(&method, &uri.parse().unwrap()).err().map(|r| r.1.code)
    }

    #[test]
    fn only_the_list_gets_through() {
        for uri in [
            "/health/ready",
            "/api/ledger/runs?limit=200",
            "/engine/v1/requests?limit=50&before=req-1",
            "/engine/v1/requests/req-1/stream?after=run-1:3,run-2:1",
            "/engine/v1/requests/req-1/stream?after=run-1%3A3%2Crun-2%3A1",
            "/engine/v1/commands/a:b.c",
        ] {
            assert_eq!(code(Method::GET, uri), None, "{uri}");
        }
        assert_eq!(code(Method::POST, "/engine/v1/requests"), None);
        for (method, uri, expected) in [
            (Method::POST, "/runner/v1/claim", "route_refused"),
            (Method::GET, "/agent/v1/status", "route_refused"),
            (Method::GET, "/docs", "route_refused"),
            (Method::GET, "/engine/v1/requests/", "route_refused"),
            (Method::GET, "/engine/v1/requests/..", "route_refused"),
            (
                Method::GET,
                "/engine/v1/requests/../../../runner/v1/x",
                "route_refused",
            ),
            (
                Method::GET,
                "/engine/v1/requests/a%2Fresult",
                "route_refused",
            ),
            (Method::GET, "/engine/v1/requests/a%2e%2e", "route_refused"),
            (Method::GET, "//health/ready", "route_refused"),
            (Method::POST, "/engine/v1/tasks/submit", "route_refused"),
            (
                Method::POST,
                "/engine/v1/requests/a/approve",
                "method_refused",
            ),
            (
                Method::POST,
                "/engine/v1/dispatch/stop-all",
                "method_refused",
            ),
            (Method::DELETE, "/engine/v1/requests/a", "method_refused"),
            (Method::GET, "/engine/v1/tools?x=1", "query_refused"),
            (Method::GET, "/api/ledger/runs?limit=1&x", "query_refused"),
            (Method::POST, "/engine/v1/requests?limit=1", "query_refused"),
        ] {
            assert_eq!(code(method, uri).as_deref(), Some(expected), "{uri}");
        }
    }
}
