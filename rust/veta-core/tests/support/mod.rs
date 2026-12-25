//! A fake engine over real HTTP, and a gateway in front of it. Every token here is fake.
#![allow(dead_code)]
use std::collections::BTreeMap;
use std::net::SocketAddr;
use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use axum::body::{Body, Bytes};
use axum::extract::{Request, State};
use axum::http::{StatusCode, header};
use axum::response::{IntoResponse, Response};
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{Mutex, mpsc, oneshot};
use tokio::task::JoinHandle;
use tokio_stream::wrappers::ReceiverStream;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, tungstenite::Message};
use veta_core::config::Config;
use veta_core::handover::Handover;
use veta_core::secret::Secret;

pub const ENGINE_TOKEN: &str = "fake-fake-fake-engine";
pub const DIGEST: &str = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";

/// The run and its new state, if it has one.
pub type RunEvent = (String, Option<String>);

#[derive(Default)]
pub struct Facts {
    pub fixture: bool,
    pub not_ready: bool,
    pub runs: BTreeMap<String, Value>,
    /// `None`: the engine has no such route, as today.
    pub tools: Option<Value>,
    /// Answers by path, checked before anything else.
    pub replies: BTreeMap<String, (u16, Value)>,
    /// How long a path waits before it answers.
    pub waits: BTreeMap<String, Duration>,
    /// Paths where the engine reads the request and then dies.
    pub dies: Vec<String>,
    /// What `/engine/v1/requests/req-1/stream` sends, piece by piece.
    pub stream: Option<mpsc::Receiver<Result<Bytes, std::io::Error>>>,
    /// The events of a request, as `(run, state)`, and whether the request has ended. The stream
    /// gives what comes after the cursor and is then over, with or without the engine's own end.
    pub events: BTreeMap<String, (Vec<RunEvent>, bool)>,
    /// What `/health/ready` answers instead of its report.
    pub ready_status: Option<u16>,
    pub seen: Vec<Seen>,
}

pub struct Seen {
    pub method: String,
    pub uri: String,
    pub headers: String,
    pub body: String,
}

pub struct FakeEngine {
    pub facts: Arc<Mutex<Facts>>,
    pub address: SocketAddr,
    task: Option<JoinHandle<()>>,
}

impl FakeEngine {
    pub async fn start() -> Self {
        let mut engine = Self {
            facts: Arc::default(),
            address: "127.0.0.1:0".parse().unwrap(),
            task: None,
        };
        engine.up().await;
        engine
    }

    pub async fn up(&mut self) {
        let listener = TcpListener::bind(self.address).await.unwrap();
        self.address = listener.local_addr().unwrap();
        let router = Router::new()
            .fallback(engine_answer)
            .with_state(self.facts.clone());
        self.task = Some(tokio::spawn(async move {
            axum::serve(listener, router).await.unwrap();
        }));
    }

    pub async fn down(&mut self) {
        let task = self.task.take().unwrap();
        task.abort();
        let _ = task.await;
    }

    pub async fn set_run(&self, id: &str, state: &str) {
        let run = json!({
            "run_id": id, "command_id": format!("cmd-{id}"), "state": state,
            "started_at": "2026-01-02T03:04:05.000000Z", "ended_at": null, "receipt_ref": null,
        });
        self.facts.lock().await.runs.insert(id.into(), run);
    }

    pub async fn reply(&self, path: &str, status: u16, body: Value) {
        let mut facts = self.facts.lock().await;
        facts.replies.insert(path.into(), (status, body));
    }

    /// A request as the engine describes it, with a correct digest over its terms.
    pub async fn set_request(&self, id: &str, state: &str, goal: &str, runs: Value) {
        let terms = json!({
            "goal": goal, "kind": "change", "repo": "demo", "lead_harness": "tester",
            "harnesses": ["tester"], "max_runs": 3, "max_minutes": 30,
        });
        assert!(goal.is_ascii(), "then serde_json and Python write the same");
        let digest = format!("{:x}", Sha256::digest(terms.to_string()));
        let body = json!({
            "request_id": id, "state": state, "digest": digest, "terms": terms, "runs": runs,
        });
        self.reply(&format!("/engine/v1/requests/{id}"), 200, body)
            .await;
    }

    pub async fn posts(&self) -> Vec<(String, String)> {
        let facts = self.facts.lock().await;
        let posts = facts.seen.iter().filter(|seen| seen.method == "POST");
        posts.map(|s| (s.uri.clone(), s.body.clone())).collect()
    }
}

async fn engine_answer(State(facts): State<Arc<Mutex<Facts>>>, request: Request) -> Response {
    let (parts, body) = request.into_parts();
    let body = axum::body::to_bytes(body, 1 << 20).await.unwrap();
    let path = parts.uri.path().to_owned();
    let (wait, dies) = {
        let mut facts = facts.lock().await;
        facts.seen.push(Seen {
            method: parts.method.to_string(),
            uri: parts.uri.to_string(),
            headers: format!("{:?}", parts.headers),
            body: String::from_utf8(body.to_vec()).unwrap(),
        });
        (facts.waits.get(&path).copied(), facts.dies.contains(&path))
    };
    if let Some(wait) = wait {
        tokio::time::sleep(wait).await;
    }
    if dies {
        // axum closes the connection without an answer when a handler panics.
        std::panic::resume_unwind(Box::new("the engine dies here"));
    }
    let mut facts = facts.lock().await;
    let answer = |status: u16, body: &Value| {
        let kind = [(header::CONTENT_TYPE, "application/json")];
        let status = StatusCode::from_u16(status).unwrap();
        (status, kind, body.to_string()).into_response()
    };
    if path != "/health/ready"
        && (parts
            .headers
            .get("x-session-token")
            .is_none_or(|t| t != ENGINE_TOKEN)
            || parts
                .headers
                .get("x-workspace-id")
                .is_none_or(|w| w != "space"))
    {
        return answer(401, &json!({"detail": "Invalid session token"}));
    }
    let key = format!("{} {path}", parts.method);
    if let Some((status, body)) = facts.replies.get(&key).or(facts.replies.get(&path)) {
        return answer(*status, body);
    }
    let events = path
        .strip_prefix("/engine/v1/requests/")
        .and_then(|rest| facts.events.get(rest.strip_suffix("/stream")?));
    if let Some((events, ended)) = events {
        let kind = [(header::CONTENT_TYPE, "text/event-stream")];
        let text = event_text(events, *ended, parts.uri.query().unwrap_or_default());
        return (kind, text).into_response();
    }
    match path.as_str() {
        "/health/ready" if facts.ready_status.is_some() => {
            answer(facts.ready_status.unwrap(), &json!({"detail": "no"}))
        }
        "/health/ready" => {
            let status = if facts.not_ready { 503 } else { 200 };
            answer(status, &json!({"status": "x", "fixture": facts.fixture}))
        }
        "/api/ledger/runs" => {
            let runs: Vec<_> = facts.runs.values().collect();
            let body = json!({
                "state": "live", "source": "engine_ledger",
                "fetched_at": "2026-01-02T03:04:05Z", "runs": runs,
            });
            answer(200, &body)
        }
        "/engine/v1/tools" if facts.tools.is_some() => {
            answer(200, &json!({ "tools": facts.tools }))
        }
        "/engine/v1/requests/req-1/stream" if facts.stream.is_some() => {
            let pieces = ReceiverStream::new(facts.stream.take().unwrap());
            let kind = [(header::CONTENT_TYPE, "text/event-stream")];
            (kind, Body::from_stream(pieces)).into_response()
        }
        _ => answer(404, &json!({"detail": "Not Found"})),
    }
}

/// As `_stream_read` of the engine writes it: each id is the last number of every run so far.
fn event_text(events: &[RunEvent], ended: bool, query: &str) -> String {
    let after: BTreeMap<&str, u64> = query
        .strip_prefix("after=")
        .into_iter()
        .flat_map(|cursor| cursor.split(','))
        .map(|item| item.split_once(':').unwrap())
        .map(|(run, seq)| (run, seq.parse().unwrap()))
        .collect();
    let mut now = BTreeMap::new();
    let mut text = String::from(": keepalive\n\n");
    for (run, state) in events {
        let seq = now.entry(run.as_str()).or_insert(0);
        *seq += 1;
        let data = json!({
            "run_id": run, "seq": *seq, "type": "x", "state": state,
            "at": "2026-01-02T03:04:05.678Z", "payload": {"output": "not passed on"},
        });
        if *seq > after.get(run.as_str()).copied().unwrap_or(0) {
            let id: Vec<_> = now
                .iter()
                .map(|(run, seq)| format!("{run}:{seq}"))
                .collect();
            text += &format!("id: {}\nevent: event\ndata: {data}\n\n", id.join(","));
        }
    }
    if ended {
        text += "event: end\ndata: {}\n\n";
    }
    text
}

pub fn fresh_dir(name: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(name);
    let _ = std::fs::remove_dir_all(&dir);
    let mut builder = std::fs::DirBuilder::new();
    builder.mode(0o700).recursive(true).create(&dir).unwrap();
    std::fs::write(dir.join("engine.token"), format!("{ENGINE_TOKEN}\n")).unwrap();
    let private = std::fs::Permissions::from_mode(0o600);
    std::fs::set_permissions(dir.join("engine.token"), private).unwrap();
    dir
}

pub struct Gateway {
    pub address: SocketAddr,
    pub token: String,
    pub dir: PathBuf,
    pub http: reqwest::Client,
    /// Sending on it stops the gateway, as SIGTERM does.
    pub stop: Option<oneshot::Sender<()>>,
    pub done: JoinHandle<std::io::Result<()>>,
}

pub async fn gateway(name: &str, engine: &FakeEngine) -> Gateway {
    gateway_with(name, engine, |_| ()).await
}

pub async fn gateway_with(
    name: &str,
    engine: &FakeEngine,
    change: impl FnOnce(&mut Config),
) -> Gateway {
    let dir = fresh_dir(name);
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let address = listener.local_addr().unwrap();
    let mut config = Config {
        listen: address,
        engine_url: format!("http://{}", engine.address),
        engine_token_file: dir.join("engine.token"),
        workspace_id: "space".into(),
        audit_file: dir.join("audit.jsonl"),
        handover: Handover::File(dir.join("unused")),
        allowed_origins: vec!["http://127.0.0.1:5173".into()],
        poll_ms: 20,
        ring: 10_000,
        confirm_life: Duration::from_secs(120),
        call_time: Duration::from_secs(5),
    };
    change(&mut config);
    let secret = Secret::random().unwrap();
    let token = secret.expose().to_owned();
    let (stop, stopped) = oneshot::channel();
    let done = tokio::spawn(veta_core::run(listener, config, secret, async {
        if stopped.await.is_err() {
            std::future::pending().await
        }
    }));
    Gateway {
        address,
        token,
        dir,
        http: reqwest::Client::builder().no_proxy().build().unwrap(),
        stop: Some(stop),
        done,
    }
}

impl Gateway {
    pub fn request(&self, method: &str, path: &str) -> reqwest::RequestBuilder {
        let method = method.parse().unwrap();
        self.http
            .request(method, format!("http://{}{path}", self.address))
            .bearer_auth(&self.token)
    }

    pub async fn get(&self, path: &str) -> (u16, Value) {
        json_of(self.request("GET", path)).await
    }

    pub async fn post(&self, path: &str, body: Value) -> (u16, Value) {
        let request = self.request("POST", path);
        let request = request.header("content-type", "application/json");
        json_of(request.body(body.to_string())).await
    }

    pub async fn prepare(&self, name: &str, body: Value) -> (u16, Value) {
        self.post(&format!("/v1/actions/{name}/prepare"), body)
            .await
    }

    pub async fn confirm(&self, prepared: &Value) -> (u16, Value) {
        let id = prepared["confirm_id"].as_str().unwrap();
        json_of(self.request("POST", &format!("/v1/actions/{id}/confirm"))).await
    }

    pub async fn audit(&self) -> Vec<(String, Value)> {
        let (status, list) = self.get("/v1/audit").await;
        assert_eq!((status, &list["unreadable"]), (200, &json!(0)));
        let entries = list["entries"].as_array().unwrap().iter();
        entries
            .map(|e| (e["event"].as_str().unwrap().into(), e["code"].clone()))
            .collect()
    }

    /// Asks until the snapshot is as wanted.
    pub async fn snapshot_when(&self, topic: &str, wanted: impl Fn(&Value) -> bool) -> Value {
        for _ in 0..500 {
            let (status, body) = self.get(&format!("/v1/snapshot/{topic}")).await;
            assert_eq!(status, 200);
            if wanted(&body) {
                return body;
            }
            tokio::time::sleep(Duration::from_millis(10)).await;
        }
        panic!("the snapshot of {topic} never got there");
    }

    pub async fn source(&self, name: &str) -> Value {
        let (_, health) = self.get("/v1/health").await;
        let mut sources = health["sources"].as_array().unwrap().iter();
        sources.find(|s| s["source"] == name).unwrap().clone()
    }

    pub async fn stream(&self, topics: &str, last: Value) -> Client {
        let url = format!("ws://{}/v1/stream?topics={topics}", self.address);
        let mut request = url.into_client_request().unwrap();
        let token = format!("Bearer {}", self.token).parse().unwrap();
        request.headers_mut().insert("authorization", token);
        let (mut socket, _) = tokio_tungstenite::connect_async(request).await.unwrap();
        let hello = json!({ "last": last }).to_string();
        socket.send(Message::text(hello)).await.unwrap();
        Client(socket)
    }
}

pub async fn json_of(request: reqwest::RequestBuilder) -> (u16, Value) {
    let response = request.send().await.unwrap();
    let status = response.status().as_u16();
    let body = response.bytes().await.unwrap();
    (status, serde_json::from_slice(&body).unwrap())
}

pub struct Client(pub WebSocketStream<MaybeTlsStream<TcpStream>>);

impl Client {
    /// The next frame. Panics when none comes.
    pub async fn next(&mut self) -> Value {
        let wait = Duration::from_secs(10);
        loop {
            let message = tokio::time::timeout(wait, self.0.next()).await;
            match message.expect("a frame in time").unwrap().unwrap() {
                Message::Text(text) => return serde_json::from_str(&text).unwrap(),
                Message::Ping(_) => {}
                other => panic!("unexpected: {other:?}"),
            }
        }
    }

    /// Everything up to and with the frame `last`.
    pub async fn until(&mut self, last: u64) -> Vec<Value> {
        let mut frames = Vec::new();
        loop {
            let frame = self.next().await;
            let seq = frame["seq"].as_u64().unwrap();
            assert!(seq <= last, "{seq} is after {last}");
            frames.push(frame);
            if seq == last {
                return frames;
            }
        }
    }
}

pub fn seq(value: &Value) -> u64 {
    value["seq"].as_u64().unwrap()
}

/// What a client knows after it applied the frames to its items, as an ordered map.
pub fn apply(items: &mut BTreeMap<String, Value>, frames: &[Value]) {
    for frame in frames {
        let body = &frame["body"];
        match body["op"].as_str().unwrap() {
            "put" => {
                items.insert(body["id"].as_str().unwrap().into(), body["item"].clone());
            }
            "remove" => {
                assert!(items.remove(body["id"].as_str().unwrap()).is_some());
            }
            "state" => {}
            other => panic!("unexpected {other}"),
        }
    }
}

pub fn items_of(snapshot: &Value) -> BTreeMap<String, Value> {
    let items = snapshot["items"].as_array().unwrap().iter();
    items
        .map(|item| (item["run_id"].as_str().unwrap().into(), item.clone()))
        .collect()
}
