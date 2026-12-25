use std::sync::Arc;
use std::time::Duration;

use serde_json::{Value, json};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::time::timeout;
use veta_mind::{Config, Delta, Error, Local, Mind, Registry, Screen};

async fn fixture() -> (TcpListener, Config) {
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let config = Config {
        address: listener.local_addr().unwrap(),
        model: "fixture".into(),
    };
    (listener, config)
}

async fn receive(listener: &TcpListener, method: &str) -> (TcpStream, Vec<u8>) {
    let (mut socket, _) = listener.accept().await.unwrap();
    let mut header = Vec::new();
    while !header.ends_with(b"\r\n\r\n") {
        header.push(socket.read_u8().await.unwrap());
        assert!(header.len() < 8192);
    }
    let header = String::from_utf8(header).unwrap().to_lowercase();
    assert!(header.starts_with(method));
    assert!(!header.contains("authorization:"));
    let len = header
        .lines()
        .find_map(|s| s.strip_prefix("content-length: "))
        .map(|n| n.parse::<usize>().unwrap())
        .unwrap_or_default();
    let mut body = vec![0; len];
    socket.read_exact(&mut body).await.unwrap();
    (socket, body)
}

async fn reply(mut socket: TcpStream, status: &str, value: Value) {
    let body = value.to_string();
    let message = format!(
        "HTTP/1.1 {status}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    socket.write_all(message.as_bytes()).await.unwrap();
}

async fn start() -> (Mind, TcpListener) {
    let (listener, config) = fixture().await;
    let (local, ()) = tokio::join!(Local::connect(config), async {
        let (socket, _) = receive(&listener, "get /api/tags ").await;
        reply(
            socket,
            "200 OK",
            json!({"models":[{"name":"fixture:latest"}]}),
        )
        .await;
    });
    (
        Mind::new(Arc::new(local.unwrap()), Registry::default()),
        listener,
    )
}

#[tokio::test]
async fn startup_rejects_off_host_missing_and_remote_models() {
    let mut config = Config::new("fixture");
    config.address = "192.0.2.1:11434".parse().unwrap();
    assert!(matches!(
        Local::connect(config).await,
        Err(Error::BackendMissing)
    ));
    assert!(matches!(
        Local::connect(Config::new("fixture:cloud")).await,
        Err(Error::ModelMissing)
    ));
    for tag in [
        json!({"name":"fixture-other"}),
        json!({"name":"fixture","remote_host":"remote"}),
    ] {
        let (listener, config) = fixture().await;
        let (result, ()) = tokio::join!(Local::connect(config), async {
            let (socket, _) = receive(&listener, "get /api/tags ").await;
            reply(socket, "200 OK", json!({"models":[tag]})).await;
        });
        assert!(matches!(result, Err(Error::ModelMissing)));
    }
}

#[tokio::test]
async fn ollama_protocol_and_error_redaction() {
    for ok in [true, false] {
        let (mind, listener) = start().await;
        let mut turn = mind.ask("fixture question", Screen::default());
        let (socket, body) = receive(&listener, "post /api/chat ").await;
        let body: Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(body["model"], "fixture");
        assert_eq!(body["format"], "json");
        assert!(
            body["messages"][1]["content"]
                .as_str()
                .unwrap()
                .contains("fixture question")
        );
        if ok {
            reply(
                socket,
                "200 OK",
                json!({"done":true, "message":{"content":"{\"claims\":[]}"}}),
            )
            .await;
        } else {
            reply(
                socket,
                "500 Failed",
                json!({"error":"private-backend-detail"}),
            )
            .await;
        }
        let mut found = false;
        while let Some(event) = turn.recv().await {
            assert!(
                !serde_json::to_string(&event)
                    .unwrap()
                    .contains("private-backend-detail")
            );
            match event {
                Delta::Text { text, source_id } => {
                    assert!(ok && source_id.is_none());
                    assert_eq!(text, "I don't know.");
                    found = true;
                }
                Delta::Error { code, .. } => {
                    assert!(!ok);
                    assert_eq!(code, Error::BackendMissing);
                    found = true;
                }
                _ => {}
            }
        }
        assert!(found);
    }
}

#[tokio::test]
async fn cancel_and_drop_close_stalled_http_without_polling_again() {
    for explicit in [true, false] {
        let (mind, listener) = start().await;
        let mut turn = mind.ask("hello", Screen::default());
        let (mut socket, _) = receive(&listener, "post /api/chat ").await;
        if explicit {
            turn.cancel();
        } else {
            drop(turn);
        }
        let mut byte = [0];
        let read = timeout(Duration::from_secs(1), socket.read(&mut byte))
            .await
            .unwrap()
            .unwrap();
        assert_eq!(read, 0);
    }
}
