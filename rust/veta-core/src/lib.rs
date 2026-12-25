//! The local gateway: the desktop app talks to this program, and only this program talks to the engine.
//!
//! - `GET /v1/health`, `GET /v1/snapshot/{topic}`, `GET /v1/audit`
//! - `GET /v1/stream?topics=runs,tools,machines` as WebSocket, see [`wire::Hello`] and [`wire::Frame`]
//! - the parts next door: health, fit, github, analyze and veta, see `parts`
//! - `POST /v1/actions/{name}/prepare`, then `POST /v1/actions/{confirm_id}/confirm`
//! - the engine's own routes under their own paths, by the allow-list in `proxy.rs`
//!
//! Every request needs `Authorization: Bearer <token>`. No error or log line ever carries a token,
//! a path from the config or an engine address.
pub mod config;
pub mod error;
pub mod handover;
pub mod secret;
pub mod wire;

mod actions;
mod audit;
mod engine;
mod follow;
mod guard;
mod hub;
mod machine;
mod parts;
mod poll;
mod proxy;
mod serve;
mod stream;

// They show every part, so they need every part.
#[cfg(all(
    test,
    feature = "analyze",
    feature = "fit",
    feature = "github",
    feature = "health",
    feature = "veta"
))]
mod bindings;
#[cfg(all(test, feature = "analyze", feature = "fit"))]
mod mirrors;
#[cfg(test)]
mod tests;

use std::pin::pin;
use std::sync::Arc;
use std::time::{Duration, SystemTime};
use std::{future::Future, io};

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router, middleware};
use tokio::net::TcpListener;
use tokio::sync::{Semaphore, watch};

use config::Config;
use error::Refusal;
use secret::Secret;
use wire::{Health, Snapshot, Topic, V};

/// How long a stop waits for actions that are already under way.
const LAST_ACTIONS: Duration = Duration::from_secs(40);
/// And then for the last answers to go out.
const LAST_ANSWERS: Duration = Duration::from_secs(1);

/// Everything the handlers share.
struct App {
    config: Config,
    hub: hub::Hub,
    engine: engine::Engine,
    actions: actions::Actions,
    audit: audit::Audit,
    guard: guard::Guard,
    sockets: Arc<Semaphore>,
    requests_of_runs: follow::RequestsOfRuns,
    /// Empty when no part is built in.
    #[allow(dead_code)]
    parts: parts::Parts,
    /// True once the gateway stops. Connections and streams end by it.
    closing: watch::Sender<bool>,
}

impl App {
    async fn new(config: Config, token: Secret, port: u16) -> io::Result<Self> {
        let hub = hub::Hub::new(config.ring);
        parts::begin(&hub, &config);
        Ok(Self {
            hub,
            engine: engine::Engine::new(&config)?,
            actions: actions::Actions::default(),
            audit: audit::Audit::open(&config.audit_file).await?,
            guard: guard::Guard::new(token, port, config.allowed_origins.clone()),
            sockets: Arc::new(Semaphore::new(stream::MAX_SOCKETS as usize)),
            requests_of_runs: Default::default(),
            parts: Default::default(),
            closing: watch::Sender::new(false),
            config,
        })
    }
}

fn now() -> String {
    humantime::format_rfc3339_millis(SystemTime::now()).to_string()
}

/// Resolves when the gateway stops.
async fn closed(mut closing: watch::Receiver<bool>) {
    let _ = closing.wait_for(|closing| *closing).await;
}

/// Serves until `stop` resolves, then lets actions under way finish.
pub async fn run(
    listener: std::net::TcpListener,
    config: Config,
    token: Secret,
    stop: impl Future<Output = ()>,
) -> io::Result<()> {
    listener.set_nonblocking(true)?;
    let listener = TcpListener::from_std(listener)?;
    let port = config::check_address(listener.local_addr()?).map_err(io::Error::other)?;
    let app = Arc::new(App::new(config, token, port).await?);
    let router = Router::new()
        .route("/v1/health", get(health))
        .route("/v1/snapshot/{topic}", get(snapshot))
        .route("/v1/audit", get(audit_list))
        .route("/v1/stream", get(stream::open))
        .route("/v1/actions/{name}/prepare", post(actions::prepare))
        .route("/v1/actions/{name}/confirm", post(actions::confirm));
    let router = parts::routes(router)
        .method_not_allowed_fallback(async || Refusal::method())
        .fallback(proxy::pass)
        .layer(middleware::from_fn_with_state(app.clone(), guard::check))
        .with_state(app.clone());
    let mut serving = pin!(serve::serve(listener, router, app.closing.subscribe()));
    tokio::select! {
        () = &mut serving => {}
        () = poll::poll(&app) => {}
        () = stop => {}
    }
    // First no new action, then no new request. What is under way still ends and is answered.
    app.actions.close();
    app.closing.send_replace(true);
    let mut finish = pin!(app.actions.finish(LAST_ACTIONS));
    let mut served = false;
    let finished = loop {
        tokio::select! {
            finished = &mut finish => break finished,
            () = &mut serving, if !served => served = true,
        }
    };
    let _ = tokio::time::timeout(LAST_ANSWERS, async {
        if !served {
            serving.await;
        }
        let _ = app.sockets.acquire_many(stream::MAX_SOCKETS).await;
    })
    .await;
    if !finished {
        eprintln!("veta-core: stopped with an action under way, its outcome is unknown");
    }
    Ok(())
}

async fn health(State(app): State<Arc<App>>) -> Json<Health> {
    let mut sources = Vec::from(app.engine.health());
    sources.extend(Topic::ALL.map(|topic| app.hub.health(topic)));
    Json(Health {
        v: V,
        at: now(),
        sources,
    })
}

async fn snapshot(
    State(app): State<Arc<App>>,
    Path(topic): Path<String>,
) -> Result<Json<Snapshot>, Refusal> {
    match Topic::parse(&topic) {
        Some(topic) => Ok(Json(app.hub.snapshot(topic))),
        None => Err(Refusal::new(
            StatusCode::NOT_FOUND,
            "topic_unknown",
            "There is no such topic. Use runs, tools, machines, health or veta.",
        )),
    }
}

async fn audit_list(State(app): State<Arc<App>>) -> Result<Json<wire::AuditList>, Refusal> {
    app.audit.list().await.map(Json)
}
