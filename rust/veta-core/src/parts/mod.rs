//! The crates next door, served from here. Each one is a cargo feature and fails alone: what is not set up,
//! cannot be read or takes too long says so in its own answer, and the others go on.
//!
//! All work that blocks or counts for long runs on threads of its own, a few at a time.
use std::sync::Arc;
#[cfg(any(feature = "analyze", feature = "fit", feature = "health"))]
use std::time::Duration;

use axum::Router;
#[cfg(any(
    feature = "analyze",
    feature = "github",
    feature = "fit",
    feature = "health"
))]
use axum::routing::get;
#[cfg(any(feature = "health", feature = "veta"))]
use axum::routing::post;

use crate::App;
use crate::config::Config;
use crate::hub::Hub;
use crate::wire::{LastAnswer, State, Topic};

#[cfg(feature = "analyze")]
mod analyze;
#[cfg(feature = "fit")]
mod fit;
#[cfg(feature = "analyze")]
mod forecast;
#[cfg(feature = "github")]
mod github;
#[cfg(feature = "health")]
mod health;
#[cfg(any(feature = "fit", feature = "health"))]
mod health_error;
#[cfg(feature = "veta")]
mod veta;

/// How many pieces of long work run at the same time, all parts together.
#[cfg(any(feature = "analyze", feature = "fit", feature = "health"))]
const AT_ONCE: usize = 4;
#[cfg(any(feature = "analyze", feature = "fit", feature = "health"))]
const WAIT_FOR_PLACE: Duration = Duration::from_secs(5);

/// What the parts keep between two calls.
pub struct Parts {
    #[cfg(any(feature = "analyze", feature = "fit", feature = "health"))]
    heavy: Arc<tokio::sync::Semaphore>,
    #[cfg(feature = "health")]
    imports: health::Imports,
    #[cfg(feature = "github")]
    github: github::Kept,
    #[cfg(feature = "veta")]
    asks: veta::Asks,
}

#[allow(clippy::derivable_impls, reason = "not without the features")]
impl Default for Parts {
    fn default() -> Self {
        Self {
            #[cfg(any(feature = "analyze", feature = "fit", feature = "health"))]
            heavy: Arc::new(tokio::sync::Semaphore::new(AT_ONCE)),
            #[cfg(feature = "health")]
            imports: Default::default(),
            #[cfg(feature = "github")]
            github: Default::default(),
            #[cfg(feature = "veta")]
            asks: Default::default(),
        }
    }
}

/// A topic with a source that nobody polls: empty from the start, or unknown with the reason.
pub fn begin(hub: &Hub, config: &Config) {
    let parts = [
        (
            Topic::Health,
            cfg!(feature = "health"),
            config.health.is_some(),
        ),
        (Topic::Veta, cfg!(feature = "veta"), config.veta.is_some()),
    ];
    for (topic, built_in, set_up) in parts {
        match (built_in, set_up) {
            (true, true) => hub.learn(topic, Vec::new(), State::Live, ours()),
            (true, false) => hub.lose(topic, "not_set_up", None),
            (false, _) => hub.lose(topic, "not_built_in", None),
        }
    }
}

/// The time of a change that the gateway made itself.
fn ours() -> LastAnswer {
    LastAnswer {
        at: crate::now(),
        http_status: None,
        took_ms: 0,
    }
}

pub fn routes(router: Router<Arc<App>>) -> Router<Arc<App>> {
    #[cfg(feature = "health")]
    let router = router
        .route("/v1/health/summary", get(health::summary))
        .route("/v1/health/import", post(health::import));
    #[cfg(feature = "fit")]
    let router = router
        .route("/v1/fit/body", get(fit::body))
        .route("/v1/fit/sets", get(fit::list).post(fit::add))
        .route(
            "/v1/fit/sets/{id}",
            axum::routing::put(fit::edit).delete(fit::delete),
        );
    #[cfg(feature = "github")]
    let router = router.route("/v1/github/deck", get(github::deck));
    #[cfg(feature = "analyze")]
    let router = router
        .route("/v1/runs/{id}/autopsy", get(analyze::autopsy))
        .route("/v1/tools/{id}/forecast", get(analyze::tool_forecast))
        .route("/v1/since", get(analyze::since));
    #[cfg(feature = "veta")]
    let router = router
        .route("/v1/veta/ask", post(veta::ask))
        .route("/v1/veta/ask/{id}/cancel", post(veta::cancel));
    router
}

#[cfg(any(
    feature = "fit",
    feature = "github",
    feature = "health",
    feature = "veta"
))]
fn not_set_up(what: &str) -> crate::error::Refusal {
    crate::error::Refusal::new(
        axum::http::StatusCode::SERVICE_UNAVAILABLE,
        "not_set_up",
        &format!("This part is not set up: the gateway's config has no [{what}]."),
    )
}

#[cfg(any(feature = "analyze", feature = "fit", feature = "health"))]
fn bad_query(say: &str) -> crate::error::Refusal {
    crate::error::Refusal::bad("query_refused", say)
}

#[cfg(any(feature = "fit", feature = "health", feature = "veta"))]
async fn read_json<T: serde::de::DeserializeOwned>(
    app: &App,
    request: axum::extract::Request,
) -> Result<T, crate::error::Refusal> {
    let body = crate::proxy::read_body(request, app.engine.call_time).await?;
    let bad = || crate::error::Refusal::bad("bad_input", "This address does not take this input.");
    // serde would also take a list, with the fields in order.
    let value: serde_json::Value = serde_json::from_slice(&body).map_err(|_| bad())?;
    if !value.is_object() {
        return Err(bad());
    }
    serde_json::from_value(value).map_err(|_| bad())
}

/// One place for long work, also for work that waits and only counts at its end.
#[cfg(any(feature = "analyze", feature = "fit", feature = "health"))]
async fn place(app: &App) -> Result<tokio::sync::OwnedSemaphorePermit, crate::error::Refusal> {
    let place = app.parts.heavy.clone().acquire_owned();
    let place = tokio::time::timeout(WAIT_FOR_PLACE, place).await;
    place.ok().and_then(Result::ok).ok_or_else(|| {
        crate::error::Refusal::new(
            axum::http::StatusCode::SERVICE_UNAVAILABLE,
            "too_much_work",
            "The gateway is busy with other long work.",
        )
        .retry(5)
    })
}

/// As `blocking`, for work that changes something: nobody hears "too slow, try again" while it may still happen,
/// or a second try would do it twice. The work has to have an end of its own.
#[cfg(any(feature = "analyze", feature = "fit", feature = "health"))]
async fn to_the_end<T: Send + 'static>(
    place: tokio::sync::OwnedSemaphorePermit,
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, crate::error::Refusal> {
    let work = tokio::task::spawn_blocking(move || {
        let _place = place;
        work()
    });
    work.await.map_err(|_| {
        crate::error::Refusal::new(
            axum::http::StatusCode::INTERNAL_SERVER_ERROR,
            "part_failed",
            "This part of the gateway failed. The others go on.",
        )
    })
}

/// Only for reading. Runs `work` on a thread for blocking work. Too late, its answer is thrown away, but it keeps its place
/// until it is over, so late work cannot pile up.
#[cfg(any(feature = "analyze", feature = "fit", feature = "health"))]
async fn blocking<T: Send + 'static>(
    place: tokio::sync::OwnedSemaphorePermit,
    time: Duration,
    work: impl FnOnce() -> T + Send + 'static,
) -> Result<T, crate::error::Refusal> {
    match tokio::time::timeout(time, to_the_end(place, work)).await {
        Ok(done) => done,
        Err(_) => Err(crate::error::Refusal::new(
            axum::http::StatusCode::GATEWAY_TIMEOUT,
            "part_too_slow",
            "This part of the gateway did not answer in time.",
        )
        .retry(5)),
    }
}

#[cfg(all(test, any(feature = "analyze", feature = "fit", feature = "health")))]
mod tests {
    use super::*;

    #[tokio::test]
    async fn a_read_can_be_too_slow_and_a_change_is_always_answered() {
        let places = Arc::new(tokio::sync::Semaphore::new(1));
        let slow = || {
            std::thread::sleep(Duration::from_millis(200));
            7
        };
        let place = places.clone().acquire_owned().await.unwrap();
        let read = blocking(place, Duration::from_millis(10), slow).await;
        assert_eq!(read.unwrap_err().1.code, "part_too_slow");
        // The read that nobody waits for still has the place, so late work cannot pile up.
        assert!(places.try_acquire().is_err());
        let place = places.clone().acquire_owned().await.unwrap();
        assert_eq!(to_the_end(place, slow).await.unwrap(), 7);
        let place = places.clone().acquire_owned().await.unwrap();
        let failed = to_the_end(place, || std::panic::resume_unwind(Box::new(())));
        assert_eq!(failed.await.map(|()| 0).unwrap_err().1.code, "part_failed");
    }
}
