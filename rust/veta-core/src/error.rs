use axum::Json;
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};

use crate::wire::Problem;

/// Every failed request: a status and `{ code, say, retry_after_s }`.
#[derive(Debug)]
pub struct Refusal(pub StatusCode, pub Problem);

impl Refusal {
    pub fn new(status: StatusCode, code: &str, say: &str) -> Self {
        Self(
            status,
            Problem {
                code: code.into(),
                say: say.into(),
                retry_after_s: None,
            },
        )
    }

    pub fn retry(mut self, seconds: u64) -> Self {
        self.1.retry_after_s = Some(seconds);
        self
    }

    pub fn bad(code: &str, say: &str) -> Self {
        Self::new(StatusCode::BAD_REQUEST, code, say)
    }

    pub fn method() -> Self {
        Self::new(
            StatusCode::METHOD_NOT_ALLOWED,
            "method_refused",
            "This address does not take that method. Approve, stop, cancel and reconcile go through /v1/actions.",
        )
    }
}

impl IntoResponse for Refusal {
    fn into_response(self) -> Response {
        (self.0, Json(self.1)).into_response()
    }
}
