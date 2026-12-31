//! `GET /v1/stream`: one task for each client, so a slow one only ever holds up itself.
use std::pin::pin;
use std::sync::Arc;
use std::time::Duration;

use axum::extract::ws::rejection::WebSocketUpgradeRejection;
use axum::extract::ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade, close_code};
use axum::extract::{Query, State};
use axum::http::StatusCode;
use axum::response::Response;
use serde::Deserialize;
use tokio::time;
use tokio_stream::wrappers::BroadcastStream;
use tokio_stream::{StreamExt, StreamMap};

use crate::App;
use crate::error::Refusal;
use crate::wire::{Hello, Topic};

pub const MAX_SOCKETS: u32 = 32;
const STOPPING: &str = "stopping";
const HELLO_TIME: Duration = Duration::from_secs(5);
/// A client that takes nothing for this long is gone. It gets the rest when it comes back.
const SEND_TIME: Duration = Duration::from_secs(30);
const PING_EVERY: Duration = Duration::from_secs(20);
const MAX_MESSAGE: usize = 4096;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Wanted {
    topics: String,
}

pub async fn open(
    State(app): State<Arc<App>>,
    wanted: Result<Query<Wanted>, axum::extract::rejection::QueryRejection>,
    upgrade: Result<WebSocketUpgrade, WebSocketUpgradeRejection>,
) -> Result<Response, Refusal> {
    let bad_topics = || {
        Refusal::bad(
            "bad_topics",
            "Name the topics: ?topics=runs,tools,machines,health,veta, each once.",
        )
    };
    let Query(wanted) = wanted.map_err(|_| bad_topics())?;
    let mut topics = Vec::new();
    for name in wanted.topics.split(',') {
        match Topic::parse(name) {
            Some(topic) if !topics.contains(&topic) => topics.push(topic),
            _ => return Err(bad_topics()),
        }
    }
    let upgrade = upgrade
        .map_err(|_| Refusal::bad("websocket_required", "This address speaks WebSocket only."))?;
    let place = app.sockets.clone().try_acquire_owned().map_err(|_| {
        Refusal::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "too_many_streams",
            "Too many streams are open. Close one first.",
        )
        .retry(5)
    })?;
    Ok(upgrade
        .max_message_size(MAX_MESSAGE)
        .on_upgrade(async move |mut socket| {
            let _place = place;
            if let Err(Some(reason)) = follow(&app, &topics, &mut socket).await {
                let close = CloseFrame {
                    code: if reason == STOPPING {
                        close_code::AWAY
                    } else {
                        close_code::POLICY
                    },
                    reason: reason.into(),
                };
                let _ = send(&mut socket, Message::Close(Some(close))).await;
            }
        }))
}

/// Ends with the reason for a close, or `None` when the client is gone.
type End = Option<&'static str>;

async fn send(socket: &mut WebSocket, message: Message) -> Result<(), End> {
    match time::timeout(SEND_TIME, socket.send(message)).await {
        Ok(Ok(())) => Ok(()),
        _ => Err(None),
    }
}

async fn read_hello(socket: &mut WebSocket, topics: &[Topic]) -> Result<Hello, End> {
    loop {
        match socket.recv().await {
            Some(Ok(Message::Text(text))) => {
                let hello: Hello = serde_json::from_str(&text).map_err(|_| Some("bad_hello"))?;
                if !hello.last.keys().all(|topic| topics.contains(topic)) {
                    return Err(Some("bad_hello"));
                }
                return Ok(hello);
            }
            Some(Ok(Message::Ping(_) | Message::Pong(_))) => {}
            Some(Ok(Message::Binary(_))) => return Err(Some("bad_hello")),
            Some(Ok(Message::Close(_)) | Err(_)) | None => return Err(None),
        }
    }
}

async fn follow(app: &App, topics: &[Topic], socket: &mut WebSocket) -> Result<(), End> {
    let hello = time::timeout(HELLO_TIME, read_hello(socket, topics))
        .await
        .map_err(|_| Some("hello_missing"))??;
    let mut live = StreamMap::new();
    for topic in topics {
        let last = hello.last.get(topic).copied().flatten();
        let (first, receiver) = app.hub.join(*topic, last);
        live.insert(*topic, BroadcastStream::new(receiver));
        for sent in first {
            send(socket, Message::Text(sent.text)).await?;
        }
    }
    let mut ping = time::interval(PING_EVERY);
    let mut closed = pin!(crate::closed(app.closing.subscribe()));
    loop {
        tokio::select! {
            got = socket.recv() => match got {
                Some(Ok(Message::Ping(_) | Message::Pong(_))) => {}
                Some(Ok(Message::Text(_) | Message::Binary(_))) => return Err(Some("one_hello_only")),
                Some(Ok(Message::Close(_)) | Err(_)) | None => return Err(None),
            },
            Some((topic, next)) = live.next() => match next {
                Ok(sent) => send(socket, Message::Text(sent.text)).await?,
                // It fell out of the channel. The others never noticed.
                Err(_) => {
                    let (first, receiver) = app.hub.rejoin(topic);
                    live.insert(topic, BroadcastStream::new(receiver));
                    for sent in first {
                        send(socket, Message::Text(sent.text)).await?;
                    }
                }
            },
            () = &mut closed => return Err(Some(STOPPING)),
            _ = ping.tick() => send(socket, Message::Ping(Default::default())).await?,
        }
    }
}
