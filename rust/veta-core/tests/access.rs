//! Who gets in, what is passed on to the engine, and how the token is handed over.
mod support;

use std::io::Read;
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::UnixStream;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::time::Duration;

use axum::body::Bytes;
use serde_json::json;
use support::*;
use tokio::sync::mpsc;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;

const PATHS: [&str; 14] = [
    "/v1/health",
    "/v1/snapshot/runs",
    "/v1/stream?topics=runs",
    "/v1/audit",
    "/v1/health/summary",
    "/v1/health/import",
    "/v1/fit/body",
    "/v1/fit/sets",
    "/v1/github/deck",
    "/v1/runs/run-1/autopsy",
    "/v1/since?topic=runs&seq=1",
    "/v1/veta/ask",
    "/health/live",
    "/no/such/route",
];

#[tokio::test]
async fn every_request_needs_the_token() {
    let engine = FakeEngine::start().await;
    let gateway = gateway("token", &engine).await;
    let other = "0".repeat(gateway.token.len());
    let short = &gateway.token[1..];
    for path in PATHS {
        let url = format!("http://{}{path}", gateway.address);
        let bare = || gateway.http.get(&url);
        for (name, request) in [
            ("none", bare()),
            ("wrong", bare().bearer_auth(&other)),
            ("short", bare().bearer_auth(short)),
            ("empty", bare().bearer_auth("")),
            (
                "basic",
                bare().header("authorization", format!("Basic {}", gateway.token)),
            ),
            (
                "twice",
                bare()
                    .bearer_auth(&gateway.token)
                    .header("authorization", "Bearer x"),
            ),
            (
                "query",
                gateway.http.get(&url).query(&[("token", &gateway.token)]),
            ),
        ] {
            let (status, problem) = json_of(request).await;
            assert_eq!(
                (status, &problem["code"]),
                (401, &json!("token_refused")),
                "{name} {path}"
            );
            assert_eq!(problem["retry_after_s"], json!(null));
            assert!(!problem.to_string().contains(&gateway.token));
        }
    }
    assert_eq!(gateway.get("/v1/health").await.0, 200);
    let (status, problem) = gateway.get("/no/such/route").await;
    assert_eq!((status, &problem["code"]), (404, &json!("route_refused")));
    let (status, problem) = gateway.post("/v1/health", json!({})).await;
    assert_eq!((status, &problem["code"]), (405, &json!("method_refused")));
    let (status, problem) = gateway.get("/v1/snapshot/secrets").await;
    assert_eq!((status, &problem["code"]), (404, &json!("topic_unknown")));
}

#[tokio::test]
async fn foreign_pages_and_foreign_names_are_refused() {
    let engine = FakeEngine::start().await;
    let gateway = gateway("origin", &engine).await;
    let port = gateway.address.port();
    // With the right token, so that only this check can refuse.
    for path in PATHS {
        for origin in [
            "http://evil.example",
            "null",
            "",
            "http://127.0.0.1:5174",
            "https://127.0.0.1:5173",
            "http://127.0.0.1:5173.evil.example",
        ] {
            let request = gateway.request("GET", path).header("origin", origin);
            let (status, problem) = json_of(request).await;
            assert_eq!(
                (status, &problem["code"]),
                (403, &json!("origin_refused")),
                "{origin}"
            );
        }
        for host in [
            "evil.example".to_owned(),
            format!("evil.example:{port}"),
            "127.0.0.1".into(),
            format!("127.0.0.1:{}", port - 1),
            format!("127.0.0.1.evil.example:{port}"),
        ] {
            let request = gateway.request("GET", path).header("host", &host);
            let (status, problem) = json_of(request).await;
            assert_eq!(
                (status, &problem["code"]),
                (403, &json!("host_refused")),
                "{host}"
            );
        }
    }
    let request = gateway.request("GET", "/v1/health");
    let request = request.header("origin", "http://127.0.0.1:5173");
    let request = request.header("host", format!("localhost:{port}"));
    let response = request.send().await.unwrap();
    assert_eq!(response.status(), 200);
    assert_eq!(response.headers()["cache-control"], "no-store");

    // A browser sends the same headers when it opens a WebSocket.
    let url = format!("ws://{}/v1/stream?topics=runs", gateway.address);
    for (token, origin, expected) in [
        (gateway.token.as_str(), "http://evil.example", 403),
        ("wrong", "http://127.0.0.1:5173", 401),
    ] {
        let mut request = url.as_str().into_client_request().unwrap();
        let headers = request.headers_mut();
        headers.insert("authorization", format!("Bearer {token}").parse().unwrap());
        headers.insert("origin", origin.parse().unwrap());
        match tokio_tungstenite::connect_async(request).await {
            Err(tokio_tungstenite::tungstenite::Error::Http(response)) => {
                assert_eq!(response.status(), expected);
            }
            _ => panic!("the stream opened"),
        }
    }
    let seen = &engine.facts.lock().await.seen;
    assert!(seen.iter().all(|seen| seen.uri != "/health/live"));
}

#[tokio::test]
async fn engine_routes_are_passed_on() {
    let engine = FakeEngine::start().await;
    let gateway = gateway("pass", &engine).await;
    let page = json!({"requests": [], "next": null});
    engine.reply("/engine/v1/requests", 200, page.clone()).await;
    engine
        .reply("POST /engine/v1/requests", 201, json!({"state": "draft"}))
        .await;
    let answer = gateway
        .get("/engine/v1/requests?limit=5&before=req-1")
        .await;
    assert_eq!(answer, (200, page));
    let answer = gateway
        .post("/engine/v1/requests", json!({"goal": "x"}))
        .await;
    assert_eq!(answer, (201, json!({"state": "draft"})));
    {
        let facts = engine.facts.lock().await;
        let mut passed = facts
            .seen
            .iter()
            .filter(|s| s.uri.starts_with("/engine/v1/requests"))
            // The gateway's own look at the list.
            .filter(|s| s.uri != "/engine/v1/requests?limit=100" || s.method != "GET");
        let first = passed.next().unwrap();
        assert_eq!(first.uri, "/engine/v1/requests?limit=5&before=req-1");
        assert!(!first.headers.contains(&gateway.token), "ours stays here");
        assert!(!first.headers.contains("authorization"));
        let second = passed.next().unwrap();
        assert_eq!(second.body, r#"{"goal":"x"}"#);
        assert!(
            second.headers.contains("content-length"),
            "the engine wants a length"
        );
        assert!(!second.headers.contains("chunked"));
    }

    // The engine's errors in our one shape.
    for (status, body, expected, code) in [
        (
            409,
            json!({"detail": "not_finished: request is active"}),
            409,
            "not_finished",
        ),
        (
            404,
            json!({"detail": "Protocol not found"}),
            404,
            "not_found",
        ),
        (
            422,
            json!({"detail": [{"input": "private"}]}),
            422,
            "bad_request",
        ),
        (500, json!("Internal Server Error"), 500, "engine_error"),
        // Not the client's token but ours, so not a 401.
        (
            401,
            json!({"detail": "Invalid session token"}),
            502,
            "engine_denied",
        ),
        (302, json!({}), 502, "engine_answer_refused"),
        // The token never comes back, not even inside a good answer.
        (
            200,
            json!({"session_id": ENGINE_TOKEN}),
            502,
            "engine_answer_refused",
        ),
        (
            500,
            json!({"detail": format!("x: {ENGINE_TOKEN}")}),
            502,
            "engine_answer_refused",
        ),
        (
            200,
            json!("x".repeat(5 << 20)),
            502,
            "engine_answer_too_large",
        ),
    ] {
        engine
            .reply("/engine/v1/requests/req-1", status, body)
            .await;
        let (status, problem) = gateway.get("/engine/v1/requests/req-1").await;
        assert_eq!((status, &problem["code"]), (expected, &json!(code)));
        assert_eq!(problem.as_object().unwrap().len(), 3);
        assert!(!problem["say"].as_str().unwrap().contains("private"));
        assert!(!problem.to_string().contains(ENGINE_TOKEN));
    }
    // This 503 is a report and stays one.
    engine.facts.lock().await.not_ready = true;
    assert_eq!(
        gateway.get("/health/ready").await,
        (503, json!({"status": "x", "fixture": false}))
    );

    let large = gateway
        .post("/engine/v1/requests", json!("x".repeat(300_000)))
        .await;
    assert_eq!((large.0, &large.1["code"]), (413, &json!("body_too_large")));
    let form = gateway
        .request("POST", "/engine/v1/requests")
        .body("goal=x");
    assert_eq!(json_of(form).await.0, 415);
    let direct = gateway
        .post("/engine/v1/requests/req-1/approve", json!({}))
        .await;
    assert_eq!(
        (direct.0, &direct.1["code"]),
        (405, &json!("method_refused"))
    );
}

#[tokio::test]
async fn a_token_file_that_others_can_read_is_not_used() {
    let engine = FakeEngine::start().await;
    let gateway = gateway("token-file", &engine).await;
    let file = gateway.dir.join("engine.token");
    assert_eq!(gateway.get("/health/live").await.1["code"], "not_found");
    std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o644)).unwrap();
    let (status, problem) = gateway.get("/health/live").await;
    assert_eq!(
        (status, &problem["code"]),
        (503, &json!("engine_token_unusable"))
    );
    let text = problem.to_string();
    assert!(
        !text.contains(ENGINE_TOKEN) && !text.contains("engine.token"),
        "{text}"
    );
}

#[tokio::test]
async fn the_event_stream_stays_a_stream() {
    let engine = FakeEngine::start().await;
    let gateway = gateway_with("events", &engine, |config| {
        config.call_time = Duration::from_millis(1000);
    })
    .await;
    let path = "/engine/v1/requests/req-1/stream";
    let open = async || {
        let (sender, receiver) = mpsc::channel(4);
        engine.facts.lock().await.stream = Some(receiver);
        let request = gateway.request("GET", &format!("{path}?after=run-1:3"));
        (sender, request.send().await.unwrap())
    };

    let (sender, mut response) = open().await;
    assert_eq!(
        response.headers()["content-type"],
        "text/event-stream; charset=utf-8"
    );
    for n in 0..3 {
        // Each piece arrives while the engine still holds the stream open, also after the time
        // that a whole answer may take.
        let event = format!("id: run-1:{n}\nevent: event\ndata: {{}}\n\n");
        sender.send(Ok(event.clone().into())).await.unwrap();
        let wait = Duration::from_secs(5);
        let piece = tokio::time::timeout(wait, response.chunk()).await.unwrap();
        assert_eq!(piece.unwrap().unwrap(), event);
        tokio::time::sleep(Duration::from_millis(500)).await;
    }
    drop(sender);
    assert!(
        response.chunk().await.unwrap().is_none(),
        "a clean end stays clean"
    );

    // The engine breaks off: the client must not take this for the end.
    let (sender, mut response) = open().await;
    sender.send(Ok(Bytes::from("data: 1\n\n"))).await.unwrap();
    assert!(response.chunk().await.unwrap().is_some());
    sender
        .send(Err(std::io::Error::other("cut")))
        .await
        .unwrap();
    assert!(response.chunk().await.is_err());

    // The token in two halves.
    let (sender, mut response) = open().await;
    let (one, two) = ENGINE_TOKEN.split_at(9);
    sender
        .send(Ok(Bytes::from(format!("data: {one}"))))
        .await
        .unwrap();
    assert_eq!(response.chunk().await.unwrap().unwrap(), "data: ");
    sender
        .send(Ok(Bytes::from(format!("{two}\n\n"))))
        .await
        .unwrap();
    assert!(response.chunk().await.is_err());

    // The client leaves: the engine's side ends too.
    let (sender, response) = open().await;
    drop(response);
    let left = tokio::time::timeout(Duration::from_secs(5), sender.closed()).await;
    assert!(left.is_ok());

    // An error instead of a stream, and an engine that never answers.
    engine
        .reply(path, 404, json!({"detail": "request_not_found: no"}))
        .await;
    let (status, problem) = gateway.get(path).await;
    assert_eq!(
        (status, &problem["code"]),
        (404, &json!("request_not_found"))
    );
    engine
        .facts
        .lock()
        .await
        .waits
        .insert(path.into(), Duration::from_secs(5));
    let (status, problem) = gateway.get(path).await;
    assert_eq!(
        (status, &problem["code"]),
        (504, &json!("engine_timed_out"))
    );
}

/// Writes a config for the real program.
fn config(dir: &Path, listen: &str, handover: &str) -> String {
    let path = dir.join("config.toml");
    let (token, audit) = (dir.join("engine.token"), dir.join("audit.jsonl"));
    let text = format!(
        "listen = \"{listen}\"\nengine_url = \"http://127.0.0.1:9\"\nengine_token_file = {token:?}\n\
         workspace_id = \"space\"\naudit_file = {audit:?}\nhandover = {handover}\n"
    );
    std::fs::write(&path, text).unwrap();
    path.to_str().unwrap().to_owned()
}

/// The shell makes its standard output the program's fd 3, and `log` its real output.
fn start(config: &str, log: &Path, to: Stdio) -> Child {
    Command::new("sh")
        .args(["-c", "exec \"$0\" \"$1\" 3>&1 >\"$2\" 2>&1"])
        .args([
            env!("CARGO_BIN_EXE_veta-core"),
            config,
            log.to_str().unwrap(),
        ])
        .stdout(to)
        .spawn()
        .unwrap()
}

/// The token works, the log has the address but no token, and SIGTERM ends the program well.
async fn check_program(mut child: Child, token: &str, log: &Path) {
    assert_eq!(token.len(), 64);
    let mut text = String::new();
    while !text.contains("listening on ") {
        tokio::time::sleep(Duration::from_millis(20)).await;
        text = std::fs::read_to_string(log).unwrap();
        assert!(child.try_wait().unwrap().is_none(), "{text}");
    }
    let address = text.trim().rsplit(' ').next().unwrap();
    let http = reqwest::Client::builder().no_proxy().build().unwrap();
    let url = format!("http://{address}/v1/health");
    let (status, _) = json_of(http.get(url).bearer_auth(token)).await;
    assert_eq!(status, 200);
    let id = child.id().to_string();
    assert!(Command::new("kill").arg(id).status().unwrap().success());
    assert!(child.wait().unwrap().success());
    let text = std::fs::read_to_string(log).unwrap();
    assert!(
        !text.contains(token) && !text.contains(ENGINE_TOKEN),
        "{text}"
    );
}

#[tokio::test]
async fn the_token_goes_through_a_pipe_a_socket_or_a_private_file() {
    let dir = fresh_dir("handover");
    let log = dir.join("log");
    let by_fd = config(&dir, "127.0.0.1:0", "{ fd = 3 }");

    let mut child = start(&by_fd, &log, Stdio::piped());
    let mut token = String::new();
    // To the end, although the program lives on: it closed its side.
    let mut pipe = child.stdout.take().unwrap();
    pipe.read_to_string(&mut token).unwrap();
    check_program(child, token.strip_suffix('\n').unwrap(), &log).await;

    // What Node gives to a child.
    let (mut ours, theirs) = UnixStream::pair().unwrap();
    let theirs = std::os::fd::OwnedFd::from(theirs);
    let child = start(&by_fd, &log, theirs.into());
    let mut second = String::new();
    ours.read_to_string(&mut second).unwrap();
    assert_ne!(token, second, "a new one at every start");
    check_program(child, second.trim_end(), &log).await;

    let file = dir.join("gateway.token");
    std::fs::write(&file, "old and open to all").unwrap();
    let by_file = config(&dir, "127.0.0.1:0", &format!("{{ file = {file:?} }}"));
    let child = start(&by_file, &log, Stdio::null());
    let mut third = String::new();
    while third.len() != 65 {
        tokio::time::sleep(Duration::from_millis(20)).await;
        third = std::fs::read_to_string(&file).unwrap();
    }
    let mode = std::fs::metadata(&file).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o600);
    check_program(child, third.trim_end(), &log).await;
}

#[test]
fn a_bad_start_is_refused() {
    let dir = fresh_dir("bad-start");
    let log = dir.join("log");
    let open = dir.join("open");
    std::fs::create_dir(&open).unwrap();
    std::fs::set_permissions(&open, std::fs::Permissions::from_mode(0o777)).unwrap();
    let in_open = format!("{{ file = {:?} }}", open.join("token"));
    for (listen, handover, to, expected) in [
        (
            "127.0.0.1:8090",
            "{ fd = 3 }",
            Stdio::piped(),
            "refused port 8090",
        ),
        (
            "0.0.0.0:7820",
            "{ fd = 3 }",
            Stdio::piped(),
            "refused listen address",
        ),
        (
            "127.0.0.1:0",
            "{ fd = 1 }",
            Stdio::piped(),
            "refused handover fd",
        ),
        (
            "127.0.0.1:0",
            "{ fd = 9 }",
            Stdio::piped(),
            "the handover fd is not open",
        ),
        (
            "127.0.0.1:0",
            "{ fd = 3 }",
            Stdio::null(),
            "not a pipe or a socket",
        ),
        (
            "127.0.0.1:0",
            in_open.as_str(),
            Stdio::null(),
            "bad handover file",
        ),
    ] {
        let status = start(&config(&dir, listen, handover), &log, to)
            .wait()
            .unwrap();
        let text = std::fs::read_to_string(&log).unwrap();
        assert_eq!(status.code(), Some(1), "{text}");
        assert!(text.contains(expected), "{text}");
    }
    let bare = Command::new(env!("CARGO_BIN_EXE_veta-core"))
        .output()
        .unwrap();
    assert_eq!(bare.status.code(), Some(2));
}
