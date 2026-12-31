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
    /// Answers by path, or by path and query, checked before anything else.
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
    /// What the stream of a request sends, whole and as it is. It comes before `events`.
    pub stories: BTreeMap<String, String>,
    /// Without the engine's end, as while a request is at work.
    pub stories_stay_open: bool,
    /// The id that the next draft gets. The engine then gives back its terms with a correct digest.
    pub next_draft: Option<String>,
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
        let digest = digest_of(&terms);
        let body = json!({
            "request_id": id, "state": state, "digest": digest, "terms": terms, "runs": runs,
        });
        self.reply(&format!("/engine/v1/requests/{id}"), 200, body)
            .await;
    }

    /// A request with one run, and all that the run did: the kind of each event and its payload.
    pub async fn set_story(&self, id: &str, run_id: &str, state: &str, events: &[(&str, Value)]) {
        let run = json!({
            "run_id": run_id, "parent_run_id": null, "harness": "tester", "kind": "change",
            "state": state, "retry_of": null, "usage": {},
        });
        self.set_request(id, "done", "Fix it", json!([run])).await;
        let mut text = String::from(": keepalive\n\n");
        for (n, (kind, payload)) in events.iter().enumerate() {
            let state = match *kind {
                "claimed" => json!("running"),
                "finished" => json!(state),
                _ => json!(null),
            };
            let seq = n + 1;
            let data = json!({
                "run_id": run_id, "seq": seq, "type": kind, "state": state,
                "at": format!("2026-01-02T03:04:{seq:02}.000Z"), "payload": payload,
            });
            text += &format!("id: {run_id}:{seq}\nevent: event\ndata: {data}\n\n");
        }
        text += "event: end\ndata: {}\n\n";
        self.facts.lock().await.stories.insert(id.into(), text);
        let row = json!({
            "request_id": id, "state": "done", "reason": null, "goal": "Fix it",
            "runs_used": 1, "run_states": [state],
        });
        let list = json!({ "requests": [row], "next": null });
        self.reply("/engine/v1/requests", 200, list).await;
    }

    pub async fn posts(&self) -> Vec<(String, String)> {
        let facts = self.facts.lock().await;
        let posts = facts.seen.iter().filter(|seen| seen.method == "POST");
        posts.map(|s| (s.uri.clone(), s.body.clone())).collect()
    }
}

fn digest_of(terms: &Value) -> String {
    let text = terms.to_string();
    assert!(text.is_ascii(), "then serde_json and Python write the same");
    format!("{:x}", Sha256::digest(text))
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
    let whole = parts.uri.to_string();
    let reply = [&key, &whole, &path];
    if let Some((status, body)) = reply.into_iter().find_map(|key| facts.replies.get(key)) {
        return answer(*status, body);
    }
    let story = path
        .strip_prefix("/engine/v1/requests/")
        .and_then(|rest| facts.stories.get(rest.strip_suffix("/stream")?));
    if let Some(story) = story {
        let kind = [(header::CONTENT_TYPE, "text/event-stream")];
        if facts.stories_stay_open {
            let text = story.replace("event: end\ndata: {}\n\n", "");
            let text = futures_util::stream::iter([Ok::<_, std::io::Error>(Bytes::from(text))]);
            let open = text.chain(futures_util::stream::pending());
            return (kind, Body::from_stream(open)).into_response();
        }
        return (kind, story.clone()).into_response();
    }
    if key == "POST /engine/v1/requests"
        && let Some(id) = facts.next_draft.take()
    {
        let mut terms: Value = serde_json::from_slice(&body).unwrap();
        terms["repair_rounds"] = json!(1);
        let digest = digest_of(&terms);
        return answer(
            201,
            &json!({"request_id": id, "state": "draft", "digest": digest, "terms": terms}),
        );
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
        health: None,
        fit: None,
        github: None,
        veta: None,
        usage_limits: Vec::new(),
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

/// A made-up Health export of three weeks, as the iPhone writes it.
pub fn write_export(path: &Path) {
    let mut text = String::from("<?xml version=\"1.0\"?>\n<HealthData>\n");
    text += " <ExportDate value=\"2026-06-30 09:00:00 +0000\"/>\n";
    let mut record = |kind: &str, unit: &str, value: String, at: &str| {
        text += &format!(
            " <Record type=\"HKQuantityTypeIdentifier{kind}\" sourceName=\"Made-up Watch\" unit=\"{unit}\" \
             startDate=\"{at}\" endDate=\"{at}\" value=\"{value}\"/>\n"
        );
    };
    for day in 9..=30 {
        let at = format!("2026-06-{day:02} 07:00:00 +0000");
        record(
            "RestingHeartRate",
            "count/min",
            (55 + day % 3).to_string(),
            &at,
        );
        record("BodyMass", "kg", format!("{}.5", 70 + day % 2), &at);
    }
    text += "</HealthData>\n";
    std::fs::write(path, text).unwrap();
}

/// A fake Ollama with one model, `demo`. The test says what it answers to a plan and to an answer.
pub struct FakeOllama {
    pub address: SocketAddr,
    pub script: Arc<Mutex<Script>>,
}

#[derive(Default)]
pub struct Script {
    pub plan: Value,
    /// `None`: it quotes the first line of every record.
    pub answer: Option<Value>,
    /// How long it thinks before an answer.
    pub wait: Duration,
    /// Everything it was ever told.
    pub heard: Vec<String>,
}

impl FakeOllama {
    pub async fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let script: Arc<Mutex<Script>> = Arc::default();
        let router = Router::new()
            .fallback(ollama_answer)
            .with_state(script.clone());
        tokio::spawn(async move { axum::serve(listener, router).await });
        Self { address, script }
    }

    pub async fn plan(&self, calls: Value) {
        self.script.lock().await.plan = json!({ "calls": calls });
    }

    /// What the model was given to answer the last question, by the id of its source: label and text.
    pub async fn evidence(&self) -> BTreeMap<String, (String, String)> {
        let script = self.script.lock().await;
        let body: Value = serde_json::from_str(script.heard.last().unwrap()).unwrap();
        let input = body["messages"][1]["content"].as_str().unwrap();
        let (_, data) = input.split_once("\n<data>").unwrap();
        let data: Value = serde_json::from_str(data.strip_suffix("</data>").unwrap()).unwrap();
        let text = |value: &Value| value.as_str().unwrap().to_owned();
        let records = data["evidence"].as_array().unwrap().iter();
        records
            .map(|record| {
                let source = &record["source"];
                (
                    text(&source["id"]),
                    (text(&source["label"]), text(&record["text"])),
                )
            })
            .collect()
    }

    pub async fn heard(&self) -> String {
        self.script.lock().await.heard.join("\n")
    }
}

async fn ollama_answer(State(script): State<Arc<Mutex<Script>>>, request: Request) -> Response {
    let path = request.uri().path().to_owned();
    if path == "/api/tags" {
        return axum::Json(json!({"models": [{"name": "demo:latest"}]})).into_response();
    }
    assert_eq!(path, "/api/chat");
    let body = axum::body::to_bytes(request.into_body(), 1 << 20)
        .await
        .unwrap();
    let (wait, content) = {
        let mut script = script.lock().await;
        script.heard.push(String::from_utf8(body.to_vec()).unwrap());
        let body: Value = serde_json::from_slice(&body).unwrap();
        let input = body["messages"][1]["content"].as_str().unwrap();
        match input.split_once("\n<data>") {
            None => (Duration::ZERO, script.plan.clone()),
            Some((_, data)) => {
                let data = data.strip_suffix("</data>").unwrap();
                let data: Value = serde_json::from_str(data).unwrap();
                let records = data["evidence"].as_array().unwrap().iter();
                let quotes = records.map(|record| {
                    let line = record["text"].as_str().unwrap().lines().next();
                    json!({"text": line, "source": record["source"]["id"]})
                });
                let quotes = json!({ "claims": quotes.collect::<Vec<_>>() });
                (script.wait, script.answer.clone().unwrap_or(quotes))
            }
        }
    };
    tokio::time::sleep(wait).await;
    axum::Json(json!({
        "message": {"role": "assistant", "content": content.to_string()},
        "done": true, "done_reason": "stop",
    }))
    .into_response()
}
