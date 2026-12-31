//! What cannot be reached from outside: a slow disk, a sleeping laptop, a stop in the smallest gap.
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::sync::Arc;
use std::time::{Duration, SystemTime};

use axum::Json;
use axum::extract::{Path, Request, State};
use serde_json::json;

use crate::error::Refusal;
use crate::wire::{Done, Prepared};
use crate::{App, actions, config::Config, secret::Secret};

/// An app in front of an engine that lists one active request.
async fn app(name: &str, confirm_life: Duration) -> Arc<App> {
    let engine = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = engine.local_addr().unwrap();
    let page = json!({"requests": [{"request_id": "req-1", "state": "active"}], "next": null});
    let router = axum::Router::new().fallback(async move || Json(page));
    tokio::spawn(async move { axum::serve(engine, router).await });

    let dir = std::env::temp_dir().join(format!("veta-core-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::DirBuilder::new().mode(0o700).create(&dir).unwrap();
    let token = dir.join("token");
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true).mode(0o600);
    let mut file = options.open(&token).unwrap();
    std::io::Write::write_all(&mut file, b"fake-fake-fake").unwrap();
    let mut config = Config::parse(&format!(
        "engine_url = \"http://{address}\"\nengine_token_file = {token:?}\n\
         workspace_id = \"space\"\naudit_file = {:?}\nhandover = {{ fd = 3 }}\n",
        dir.join("audit")
    ))
    .unwrap();
    config.confirm_life = confirm_life;
    let app = App::new(config, Secret::random().unwrap(), 1).await;
    Arc::new(app.unwrap())
}

async fn prepare(app: &Arc<App>) -> Prepared {
    let request = Request::new(axum::body::Body::empty());
    let prepared = actions::prepare(State(app.clone()), Path("stop_all".into()), request);
    prepared.await.unwrap().0
}

async fn confirm(app: &Arc<App>, prepared: Prepared) -> Result<Json<Done>, Refusal> {
    let owner = crate::guard::Owner::of_a_test();
    actions::confirm(owner, State(app.clone()), Path(prepared.confirm_id)).await
}

#[tokio::test]
async fn a_slow_disk_does_not_move_the_shown_end() {
    let app = app("slow-disk", Duration::from_millis(500)).await;
    let disk = app.audit.file.lock().await;
    let slow = async {
        tokio::time::sleep(Duration::from_millis(400)).await;
        drop(disk);
    };
    let (prepared, ()) = tokio::join!(prepare(&app), slow);
    let shown = humantime::parse_rfc3339(&prepared.expires_at).unwrap();
    let rest = shown.duration_since(SystemTime::now()).unwrap_or_default();
    tokio::time::sleep(rest + Duration::from_millis(20)).await;
    let refusal = confirm(&app, prepared).await.unwrap_err();
    assert_eq!(refusal.1.code, "confirm_expired");
}

#[tokio::test]
async fn a_confirmation_does_not_outlive_a_sleeping_laptop() {
    let app = app("sleep", Duration::from_secs(120)).await;
    let prepared = prepare(&app).await;
    // The monotonic clock stood still, the clock on the wall did not.
    app.actions.pass_shown_end(&prepared.confirm_id);
    let refusal = confirm(&app, prepared).await.unwrap_err();
    assert_eq!(refusal.1.code, "confirm_expired");
}

#[tokio::test]
async fn nothing_begins_once_the_gateway_stops() {
    let app = app("closed", Duration::from_secs(120)).await;
    let prepared = prepare(&app).await;
    app.actions.close();
    assert!(app.actions.finish(Duration::from_secs(1)).await);
    let refusal = confirm(&app, prepared).await.unwrap_err();
    assert_eq!(refusal.1.code, "gateway_stopping");
}
