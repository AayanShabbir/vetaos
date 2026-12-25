//! The local gateway: the desktop app talks to this program, and only this program talks to the engine.
//!
//! - `GET /v1/health`, `GET /v1/snapshot/{topic}`, `GET /v1/audit`
//! - `GET /v1/stream?topics=runs,tools,machines` as WebSocket, see [`wire::Hello`] and [`wire::Frame`]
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
mod guard;
mod hub;
mod machine;
mod poll;
mod proxy;
mod serve;
mod stream;

#[cfg(test)]
mod bindings;

use std::sync::Arc;
use std::time::{Duration, SystemTime};
use std::{future::Future, io};

use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::{Json, Router, middleware};
use tokio::net::TcpListener;
use tokio::sync::Semaphore;

use config::Config;
use error::Refusal;
use secret::Secret;
use wire::{Health, Snapshot, Topic, V};

/// How long a stop waits for actions that are already under way.
const LAST_ACTIONS: Duration = Duration::from_secs(40);

/// Everything the handlers share.
struct App {
    config: Config,
    hub: hub::Hub,
    engine: engine::Engine,
    actions: actions::Actions,
    audit: audit::Audit,
    guard: guard::Guard,
    sockets: Arc<Semaphore>,
}

fn now() -> String {
    humantime::format_rfc3339_millis(SystemTime::now()).to_string()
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
    let app = Arc::new(App {
        hub: hub::Hub::new(config.ring),
        engine: engine::Engine::new(&config)?,
        actions: actions::Actions::default(),
        audit: audit::Audit::open(&config.audit_file).await?,
        guard: guard::Guard::new(token, port, config.allowed_origins.clone()),
        sockets: Arc::new(Semaphore::new(stream::MAX_SOCKETS)),
        config,
    });
    let router = Router::new()
        .route("/v1/health", get(health))
        .route("/v1/snapshot/{topic}", get(snapshot))
        .route("/v1/audit", get(audit_list))
        .route("/v1/stream", get(stream::open))
        .route("/v1/actions/{name}/prepare", post(actions::prepare))
        .route("/v1/actions/{name}/confirm", post(actions::confirm))
        .method_not_allowed_fallback(async || Refusal::method())
        .fallback(proxy::pass)
        .layer(middleware::from_fn_with_state(app.clone(), guard::check))
        .with_state(app.clone());
    tokio::select! {
        () = serve::serve(listener, router) => {}
        () = poll::poll(&app) => {}
        () = stop => {}
    }
    if !app.actions.finish(LAST_ACTIONS).await {
        eprintln!("veta-core: stopped with an action under way, its outcome is unknown");
    }
    Ok(())
}

async fn health(State(app): State<Arc<App>>) -> Json<Health> {
    let mut sources = vec![app.engine.health()];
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
            "There is no such topic. Use runs, tools or machines.",
        )),
    }
}

async fn audit_list(State(app): State<Arc<App>>) -> Result<Json<wire::AuditList>, Refusal> {
    app.audit.list().await.map(Json)
}
