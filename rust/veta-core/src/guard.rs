//! What every request must pass before any route sees it.
use std::sync::Arc;

use axum::extract::{FromRequestParts, Request, State};
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderName, HeaderValue, StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};

use crate::App;
use crate::error::Refusal;
use crate::secret::Secret;

pub struct Guard {
    token: Secret,
    hosts: [String; 2],
    origins: Vec<String>,
}

impl Guard {
    pub fn new(token: Secret, port: u16, origins: Vec<String>) -> Self {
        Self {
            token,
            hosts: [format!("127.0.0.1:{port}"), format!("localhost:{port}")],
            origins,
        }
    }

    fn allows(&self, request: &Request) -> Result<(), Refusal> {
        let ours = |host: &str| self.hosts.iter().any(|h| h.eq_ignore_ascii_case(host));
        let host = only(request.headers(), header::HOST).and_then(|h| h.to_str().ok());
        // A page whose name was pointed at 127.0.0.1 still sends its own name here.
        if !host.is_some_and(ours) || request.uri().authority().is_some_and(|a| !ours(a.as_str())) {
            return Err(Refusal::new(
                StatusCode::FORBIDDEN,
                "host_refused",
                "The request was not addressed to this gateway.",
            ));
        }
        if request.headers().contains_key(header::ORIGIN) {
            let origin = only(request.headers(), header::ORIGIN).and_then(|o| o.to_str().ok());
            if !origin.is_some_and(|origin| self.origins.iter().any(|o| o == origin)) {
                return Err(Refusal::new(
                    StatusCode::FORBIDDEN,
                    "origin_refused",
                    "This web page may not use the gateway.",
                ));
            }
        }
        let given = only(request.headers(), header::AUTHORIZATION)
            .and_then(|value| value.as_bytes().strip_prefix(b"Bearer "));
        if !given.is_some_and(|given| self.token.matches(given)) {
            return Err(Refusal::new(
                StatusCode::UNAUTHORIZED,
                "token_refused",
                "The token of this start of the gateway is missing or wrong.",
            ));
        }
        Ok(())
    }
}

/// The value of a header that is there exactly once.
fn only(headers: &HeaderMap, name: HeaderName) -> Option<&HeaderValue> {
    let mut values = headers.get_all(name).iter();
    let first = values.next();
    if values.next().is_some() { None } else { first }
}

/// Proof that this very call came over HTTP with the token of this start. Only a request that passed
/// `check` gives one, so no code of the gateway itself can confirm anything: above all not Veta's.
pub struct Owner(());

#[derive(Clone)]
struct Passed;

impl<S: Sync> FromRequestParts<S> for Owner {
    type Rejection = Refusal;

    async fn from_request_parts(parts: &mut Parts, _: &S) -> Result<Self, Refusal> {
        let passed = parts.extensions.get::<Passed>();
        passed.map(|_| Self(())).ok_or_else(|| {
            Refusal::new(
                StatusCode::UNAUTHORIZED,
                "token_refused",
                "The token of this start of the gateway is missing or wrong.",
            )
        })
    }
}

#[cfg(test)]
impl Owner {
    pub fn of_a_test() -> Self {
        Self(())
    }
}

pub async fn check(State(app): State<Arc<App>>, mut request: Request, next: Next) -> Response {
    let mut response = match app.guard.allows(&request) {
        Ok(()) => {
            request.extensions_mut().insert(Passed);
            next.run(request).await
        }
        Err(refusal) => refusal.into_response(),
    };
    let headers = response.headers_mut();
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    response
}
