mod support;

use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use support::*;
use tokio_tungstenite::tungstenite::Message;

fn has_state(state: &str) -> impl Fn(&Value) -> bool {
    move |snapshot| snapshot["state"] == state
}

#[tokio::test]
async fn a_client_that_comes_back_misses_nothing() {
    let engine = FakeEngine::start().await;
    engine.set_run("run-0", "running").await;
    let gateway = gateway("reconnect", &engine).await;
    gateway.snapshot_when("runs", has_state("live")).await;

    let mut client = gateway.stream("runs", json!({})).await;
    let first = client.next().await;
    assert_eq!(first["body"], json!({"op": "resync", "why": "first"}));
    assert_eq!(first["v"], 1);
    assert_eq!(first["source"], "engine_ledger");
    let snapshot = gateway.get("/v1/snapshot/runs").await.1;
    let mut items = items_of(&snapshot);
    let mut last = seq(&snapshot);
    assert_eq!(last, seq(&first));

    // Five times: read a little, leave in the middle, let things happen, come back.
    let mut wanted = 0;
    for round in 1..=5 {
        for n in 0..20 {
            engine.set_run(&format!("run-{round}-{n}"), "queued").await;
            wanted += 1;
        }
        for _ in 0..7 {
            let frame = client.next().await;
            assert_eq!(seq(&frame), last + 1, "no hole and no repeat");
            last += 1;
            apply(&mut items, &[frame]);
        }
        drop(client);
        engine.facts.lock().await.runs.remove("run-0");
        engine.set_run(&format!("run-{round}-0"), "succeeded").await;
        gateway
            .snapshot_when("runs", |s| {
                let items = items_of(s);
                items.len() == wanted && items[&format!("run-{round}-0")]["state"] == "succeeded"
            })
            .await;
        client = gateway.stream("runs", json!({ "runs": last })).await;
    }
    let now = gateway.get("/v1/snapshot/runs").await.1;
    for frame in client.until(seq(&now)).await {
        assert_eq!(seq(&frame), last + 1, "no hole and no repeat");
        last += 1;
        apply(&mut items, &[frame]);
    }
    assert_eq!(items, items_of(&now));
    assert_eq!(items.len(), 100);

    // With nothing missed there is nothing to send: the next frame is the next event.
    let mut client = gateway.stream("runs", json!({ "runs": last })).await;
    engine.set_run("run-new", "queued").await;
    assert_eq!(seq(&client.next().await), last + 1);
}

#[tokio::test]
async fn what_the_ring_no_longer_has_is_a_resync() {
    let engine = FakeEngine::start().await;
    let gateway = gateway_with("ring", &engine, |config| config.ring = 8).await;
    let start = seq(&gateway.snapshot_when("runs", has_state("live")).await);
    for n in 0..20 {
        engine.set_run(&format!("run-{n}"), "queued").await;
    }
    let full = |s: &Value| s["items"].as_array().is_some_and(|i| i.len() == 20);
    let head = seq(&gateway.snapshot_when("runs", full).await);

    // The oldest frame that is left is head - 7, so head - 8 is the last good place.
    let mut client = gateway.stream("runs", json!({ "runs": head - 8 })).await;
    assert_eq!(client.until(head).await.len(), 8);
    // Too old, from an earlier start, and from the future.
    for last in [head - 9, start, 5, head + 1] {
        let mut client = gateway.stream("runs", json!({ "runs": last })).await;
        let frame = client.next().await;
        assert_eq!(frame["body"], json!({"op": "resync", "why": "gone"}));
        assert_eq!(seq(&frame), head);
    }
}

#[tokio::test]
async fn topics_are_counted_apart() {
    let engine = FakeEngine::start().await;
    engine.facts.lock().await.tools = Some(json!([]));
    let gateway = gateway("topics", &engine).await;
    let runs = seq(&gateway.snapshot_when("runs", has_state("live")).await);
    let tools = seq(&gateway.snapshot_when("tools", has_state("live")).await);
    let machine = gateway.snapshot_when("machines", has_state("live")).await;
    assert_eq!(machine["items"][0]["machine_id"], "local");

    let last = json!({ "runs": runs, "tools": tools, "machines": seq(&machine) });
    let mut client = gateway.stream("runs,tools,machines", last).await;
    engine.set_run("run-1", "queued").await;
    let frame = client.next().await;
    assert_eq!(
        (&frame["topic"], seq(&frame)),
        (&json!("runs"), runs + 1),
        "{frame}"
    );
    engine.facts.lock().await.tools = Some(json!([{
        "harness": "tester", "enabled": true, "version": null, "queued": 0,
        "last_run_at": null, "last_run_ok": null, "last_error": null,
    }]));
    let frame = client.next().await;
    assert_eq!((&frame["topic"], seq(&frame)), (&json!("tools"), tools + 1));
    let item = &frame["body"]["item"];
    assert_eq!(
        (&item["version"], &item["queued"]),
        (&Value::Null, &json!(0))
    );
}

#[tokio::test]
async fn engine_down_and_back() {
    let mut engine = FakeEngine::start().await;
    engine.down().await;
    let gateway = gateway("down", &engine).await;

    // Never reached: unknown, and not an empty list.
    let unreached = |s: &Value| s["reason"] == "engine_unreachable";
    let never = gateway.snapshot_when("runs", unreached).await;
    assert_eq!(
        (&never["state"], &never["as_of"], &never["items"]),
        (&json!("unknown"), &Value::Null, &Value::Null)
    );
    let source = gateway.source("engine").await;
    assert_eq!(
        (&source["state"], &source["last_answer"]),
        (&json!("unknown"), &Value::Null)
    );
    let (status, problem) = gateway.get("/engine/v1/requests").await;
    assert_eq!(
        (status, &problem["code"]),
        (503, &json!("engine_unreachable"))
    );
    assert_eq!(problem["retry_after_s"], 2);

    let mut client = gateway.stream("runs", json!({ "runs": seq(&never) })).await;
    engine.set_run("run-1", "running").await;
    engine.up().await;
    let frame = client.next().await;
    assert_eq!(frame["body"]["op"], "put", "items come before their state");
    let frame = client.next().await;
    assert_eq!(
        (&frame["body"]["op"], &frame["body"]["state"]),
        (&json!("state"), &json!("live"))
    );
    assert!(frame["body"].get("reason").is_none());

    // Down again: what was known stays, with its age.
    engine.down().await;
    let frame = client.next().await;
    assert_eq!(frame["body"]["state"], "stale");
    assert_eq!(frame["body"]["reason"], "engine_unreachable");
    let stale = gateway.get("/v1/snapshot/runs").await.1;
    assert_eq!(stale["as_of"], frame["body"]["as_of"]);
    assert_eq!(items_of(&stale)["run-1"]["state"], "running");
    let source = gateway.source("engine_ledger").await;
    assert_eq!(
        (&source["state"], &source["last_answer"]["http_status"]),
        (&json!("stale"), &json!(200))
    );

    // What changed meanwhile arrives after the return, in the same count.
    engine.set_run("run-1", "succeeded").await;
    engine.set_run("run-2", "queued").await;
    engine.up().await;
    let back = gateway.snapshot_when("runs", has_state("live")).await;
    let frames = client.until(seq(&back)).await;
    let mut items = items_of(&stale);
    apply(&mut items, &frames);
    assert_eq!(items, items_of(&back));
    assert_eq!(frames.len(), 3);
    assert_eq!(seq(&frames[0]), seq(&stale) + 1);
}

#[tokio::test]
async fn sources_are_never_called_better_than_they_are() {
    let engine = FakeEngine::start().await;
    engine.set_run("run-1", "a-state-from-the-future").await;
    engine.facts.lock().await.fixture = true;
    let gateway = gateway("honest", &engine).await;
    let sample = gateway.snapshot_when("runs", has_state("sample")).await;
    assert_eq!(items_of(&sample)["run-1"]["state"], "unknown");
    assert_eq!(gateway.source("engine").await["state"], "sample");
    // The engine has no such route today.
    let tools = gateway
        .snapshot_when("tools", |s| s["reason"] == "engine_has_no_such_route")
        .await;
    assert_eq!(
        (&tools["state"], &tools["items"]),
        (&json!("unknown"), &Value::Null)
    );
    assert_eq!(
        gateway.source("engine_tools").await["last_answer"]["http_status"],
        404
    );

    // It runs, but says itself that it is not ready.
    engine.facts.lock().await.not_ready = true;
    engine.facts.lock().await.fixture = false;
    gateway.snapshot_when("runs", has_state("live")).await;
    assert_eq!(gateway.source("engine").await["reason"], "engine_not_ready");

    // A list with one bad row is no list.
    let path = "/api/ledger/runs";
    engine
        .reply(
            path,
            200,
            json!({"runs": [{"run_id": "a", "state": "queued"}, {"state": 1}]}),
        )
        .await;
    let bad = gateway.snapshot_when("runs", has_state("stale")).await;
    assert_eq!(bad["reason"], "engine_answer_malformed");
    assert_eq!(items_of(&bad).len(), 1);

    // Without access, what was read earlier is gone too.
    engine.reply(path, 401, json!({"detail": "no"})).await;
    let denied = gateway.snapshot_when("runs", has_state("unknown")).await;
    assert_eq!(denied["reason"], "engine_denied");
    assert_eq!(
        (&denied["items"], &denied["as_of"]),
        (&Value::Null, &Value::Null)
    );
}

#[tokio::test(flavor = "multi_thread")]
async fn a_slow_client_gets_a_resync_and_blocks_nobody() {
    const ROUNDS: usize = 40;
    let engine = FakeEngine::start().await;
    let gateway = gateway_with("slow", &engine, |config| config.ring = 1000).await;
    gateway.snapshot_when("runs", has_state("live")).await;
    let mut slow = gateway.stream("runs", json!({})).await;
    let mut quick = gateway.stream("runs", json!({})).await;
    assert_eq!(slow.next().await["body"]["why"], "first");
    let mut last = seq(&quick.next().await);

    // 200 runs change 40 times, with 4 KiB each: far more than the sockets hold for the slow one.
    for round in 0..ROUNDS {
        {
            let mut facts = engine.facts.lock().await;
            for n in 0..200 {
                let id = format!("run-{n:03}");
                let run = json!({
                    "run_id": id, "command_id": "c", "state": "running", "started_at": null,
                    "ended_at": null, "receipt_ref": format!("{round}-{}", "x".repeat(4096)),
                });
                facts.runs.insert(id, run);
            }
        }
        for _ in 0..200 {
            let frame = quick.next().await;
            assert_eq!(seq(&frame), last + 1, "the quick one misses nothing");
            assert_eq!(frame["body"]["op"], "put");
            last += 1;
        }
    }

    // The slow one reads at last: some frames in order, then a resync to the newest, then new ones.
    let mut before = None;
    let resync = loop {
        let frame = slow.next().await;
        if frame["body"]["op"] == "resync" {
            break frame;
        }
        assert!(before.is_none_or(|b| seq(&frame) == b + 1));
        before = Some(seq(&frame));
    };
    assert_eq!(resync["body"]["why"], "slow");
    assert!(seq(&resync) > before.unwrap() + 1000);
    engine.set_run("run-last", "queued").await;
    let end = seq(&quick.next().await);
    let rest = slow.until(end).await;
    assert_eq!(rest.last().unwrap()["body"]["id"], "run-last");
    assert_eq!(rest.len() as u64, end - seq(&resync));
}

#[tokio::test]
async fn a_bad_hello_or_query_is_refused() {
    let engine = FakeEngine::start().await;
    let gateway = gateway("hello", &engine).await;
    for topics in ["", "runs,runs", "runs,", "secrets", "runs&x=1"] {
        let (status, problem) = gateway.get(&format!("/v1/stream?topics={topics}")).await;
        assert_eq!(
            (status, &problem["code"]),
            (400, &json!("bad_topics")),
            "{topics}"
        );
    }
    let (status, problem) = gateway.get("/v1/stream?topics=runs").await;
    assert_eq!(
        (status, &problem["code"]),
        (400, &json!("websocket_required"))
    );

    async fn closed(client: &mut Client) -> String {
        loop {
            let message = tokio::time::timeout(Duration::from_secs(10), client.0.next());
            match message.await.unwrap().unwrap().unwrap() {
                Message::Close(Some(close)) => {
                    assert_eq!(u16::from(close.code), 1008);
                    return close.reason.to_string();
                }
                Message::Close(None) => panic!("no reason"),
                _ => {}
            }
        }
    }
    let mut client = gateway.stream("runs", json!({"runs": -1})).await;
    assert_eq!(closed(&mut client).await, "bad_hello");
    let mut client = gateway.stream("runs", json!({"tools": 1})).await;
    assert_eq!(closed(&mut client).await, "bad_hello");
    let mut client = gateway.stream("runs", json!({})).await;
    client.0.send(Message::text("{}")).await.unwrap();
    assert_eq!(closed(&mut client).await, "one_hello_only");
}
