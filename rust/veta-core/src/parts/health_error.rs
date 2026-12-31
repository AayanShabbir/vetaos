//! The errors of veta-health as our own. They hold no value, name or path, so their text can be shown.
use axum::http::StatusCode;
use veta_health::Error;

use crate::error::Refusal;

pub fn refusal(error: &Error) -> Refusal {
    let (status, code) = match error {
        Error::NotFound => (StatusCode::NOT_FOUND, "health_not_found"),
        Error::Unsafe(_) => (StatusCode::UNPROCESSABLE_ENTITY, "health_refused"),
        Error::Broken { .. } => (StatusCode::UNPROCESSABLE_ENTITY, "health_damaged"),
        Error::NotHealth(_) => (StatusCode::UNPROCESSABLE_ENTITY, "not_a_health_export"),
        Error::BadSet(_) => (StatusCode::UNPROCESSABLE_ENTITY, "bad_set"),
        Error::Database(_) => (StatusCode::SERVICE_UNAVAILABLE, "health_database"),
        Error::Stopped => (StatusCode::SERVICE_UNAVAILABLE, "health_stopped"),
        Error::Io(_) => (StatusCode::INTERNAL_SERVER_ERROR, "health_system"),
    };
    let mut say = match error {
        Error::NotFound => "there is no such file".into(),
        error => error.to_string(),
    };
    if let Some(first) = say.get_mut(..1) {
        first.make_ascii_uppercase();
    }
    say.push('.');
    let refusal = Refusal::new(status, code, &say);
    match error {
        Error::Database(_) => refusal.retry(10),
        _ => refusal,
    }
}
