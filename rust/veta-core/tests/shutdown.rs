//! What a stop of the gateway does to those who are connected.
mod support;

use std::time::Duration;

use futures_util::StreamExt;
use serde_json::json;
use support::*;
use tokio_tungstenite::tungstenite::Message;

const APPROVE: &str = "/engine/v1/requests/req-1/approve";

async fn world(name: &str) -> (FakeEngine, Gateway) {
    let engine = FakeEngine::start().await;
    engine
        .set_request("req-1", "draft", "Fix it", json!([]))
        .await;
    engine.reply(APPROVE, 200, json!({"state": "active"})).await;
    let gateway = gateway(name, &engine).await;
    (engine, gateway)
}

/// Uses the connection that is open already. An error is fine: then nobody listened.
async fn try_confirm(gateway: &Gateway, prepared: &serde_json::Value) -> Option<u16> {
    let id = prepared["confirm_id"].as_str().unwrap();
    let request = gateway.request("POST", &format!("/v1/actions/{id}/confirm"));
    Some(request.send().await.ok()?.status().as_u16())
}

#[tokio::test]
async fn an_open_connection_begins_nothing_after_the_stop() {
    let (engine, mut gateway) = world("stopped").await;
    let input = json!({"request_id": "req-1"});
    let (_, shown) = gateway.prepare("approve_request", input).await;
    let mut events = gateway.stream("runs", json!({})).await;
    events.next().await;

    gateway.stop.take().unwrap().send(()).unwrap();
    let done = tokio::time::timeout(Duration::from_secs(5), &mut gateway.done).await;
    done.expect("a stop is quick").unwrap().unwrap();
    assert_ne!(try_confirm(&gateway, &shown).await, Some(200));
    assert!(engine.posts().await.is_empty());

    // A stream is told why.
    loop {
        match events.0.next().await.unwrap().unwrap() {
            Message::Close(Some(close)) => {
                assert_eq!(
                    (u16::from(close.code), close.reason.as_str()),
                    (1001, "stopping")
                );
                break;
            }
            Message::Close(None) => panic!("no reason"),
            _ => {}
        }
    }
}

#[tokio::test]
async fn an_action_under_way_ends_and_is_answered() {
    let (engine, mut gateway) = world("last-action").await;
    let input = json!({"request_id": "req-1"});
    let (_, first) = gateway.prepare("approve_request", input.clone()).await;
    let (_, second) = gateway.prepare("approve_request", input).await;
    let wait = Duration::from_millis(500);
    engine.facts.lock().await.waits.insert(APPROVE.into(), wait);

    let stop = gateway.stop.take().unwrap();
    let later = async {
        while engine.posts().await.is_empty() {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        stop.send(()).unwrap();
        tokio::time::sleep(Duration::from_millis(100)).await;
        try_confirm(&gateway, &second).await
    };
    let ((status, done), refused) = tokio::join!(gateway.confirm(&first), later);
    assert_eq!((status, &done["result"]["state"]), (200, &json!("active")));
    assert_ne!(refused, Some(200));
    let ended = tokio::time::timeout(Duration::from_secs(5), &mut gateway.done).await;
    ended.expect("it ends after the action").unwrap().unwrap();
    assert_eq!(engine.posts().await.len(), 1);
    let audit = std::fs::read_to_string(gateway.dir.join("audit.jsonl")).unwrap();
    assert!(audit.lines().last().unwrap().contains("\"event\":\"done\""));
}
