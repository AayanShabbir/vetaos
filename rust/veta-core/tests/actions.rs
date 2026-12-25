mod support;

use std::os::unix::fs::PermissionsExt;
use std::time::Duration;

use serde_json::{Value, json};
use support::*;

const APPROVE: &str = "/engine/v1/requests/req-1/approve";

async fn world(name: &str) -> (FakeEngine, Gateway) {
    let engine = FakeEngine::start().await;
    engine
        .set_request("req-1", "draft", "Fix it", json!([]))
        .await;
    let active = json!({"request_id": "req-1", "state": "active"});
    engine.reply(APPROVE, 200, active).await;
    let gateway = gateway(name, &engine).await;
    (engine, gateway)
}

async fn prepared(gateway: &Gateway, name: &str, input: Value) -> Value {
    let (status, body) = gateway.prepare(name, input).await;
    assert_eq!(status, 200, "{body}");
    body
}

fn events(audit: &[(String, Value)]) -> Vec<&str> {
    audit.iter().map(|(event, _)| event.as_str()).collect()
}

#[tokio::test]
async fn an_action_is_done_exactly_once() {
    let (engine, gateway) = world("double").await;
    let shown = prepared(&gateway, "approve_request", json!({"request_id": "req-1"})).await;
    assert_eq!(
        shown["will"],
        "Starts request req-1: tester works on demo, with at most 3 runs and 30 minutes."
    );
    assert_eq!(shown["target"]["terms"]["goal"], "Fix it");
    assert!(engine.posts().await.is_empty(), "prepare does nothing");

    // Slow, so that all of them are there at the same time.
    let wait = Duration::from_millis(200);
    engine.facts.lock().await.waits.insert(APPROVE.into(), wait);
    let all = futures_util::future::join_all((0..8).map(|_| gateway.confirm(&shown))).await;
    let (done, refused): (Vec<_>, Vec<_>) = all.into_iter().partition(|(status, _)| *status == 200);
    assert_eq!(done.len(), 1);
    assert_eq!(done[0].1["result"]["state"], "active");
    for (status, problem) in refused {
        assert_eq!(
            (status, &problem["code"]),
            (409, &json!("already_confirmed"))
        );
    }
    assert_eq!(gateway.confirm(&shown).await.1["code"], "already_confirmed");
    let digest = &shown["target"]["digest"];
    assert_eq!(
        engine.posts().await,
        [(APPROVE.into(), json!({ "digest": digest }).to_string())]
    );
    assert_eq!(
        events(&gateway.audit().await),
        ["prepared", "confirmed", "done"]
    );

    // The list holds no id that could still confirm, and only this user can read it.
    let file = gateway.dir.join("audit.jsonl");
    let text = std::fs::read_to_string(&file).unwrap();
    assert!(!text.contains(shown["confirm_id"].as_str().unwrap()));
    assert!(text.contains("\"target_id\":\"req-1\""));
    assert_eq!(
        std::fs::metadata(&file).unwrap().permissions().mode() & 0o777,
        0o600
    );
}

#[tokio::test]
async fn a_changed_target_stops_the_action() {
    let (engine, gateway) = world("changed").await;
    let input = json!({"request_id": "req-1"});
    let shown = prepared(&gateway, "approve_request", input.clone()).await;
    engine
        .set_request("req-1", "draft", "Something else", json!([]))
        .await;
    let (status, problem) = gateway.confirm(&shown).await;
    assert_eq!((status, &problem["code"]), (409, &json!("target_changed")));
    // Used up, also when everything is as before.
    engine
        .set_request("req-1", "draft", "Fix it", json!([]))
        .await;
    assert_eq!(gateway.confirm(&shown).await.1["code"], "already_confirmed");

    // Someone else approved it, or it is gone.
    let shown = prepared(&gateway, "approve_request", input.clone()).await;
    engine
        .set_request("req-1", "active", "Fix it", json!([]))
        .await;
    assert_eq!(gateway.confirm(&shown).await.1["code"], "target_changed");
    engine
        .set_request("req-1", "draft", "Fix it", json!([]))
        .await;
    let shown = prepared(&gateway, "approve_request", input.clone()).await;
    let gone = json!({"detail": "request_not_found: x"});
    engine.reply("/engine/v1/requests/req-1", 404, gone).await;
    assert_eq!(gateway.confirm(&shown).await.1["code"], "target_changed");
    assert!(
        engine.posts().await.is_empty(),
        "the engine was never asked to act"
    );

    let audit = gateway.audit().await;
    assert_eq!(events(&audit), ["prepared", "refused"].repeat(3));
    assert!(
        audit
            .iter()
            .all(|(event, code)| event == "prepared" || code == "target_changed")
    );
}

#[tokio::test]
async fn unknown_old_and_impossible_actions_are_refused() {
    let (engine, _) = world("unused").await;
    let gateway = gateway_with("refused", &engine, |config| {
        config.confirm_life = Duration::from_millis(100);
    })
    .await;
    let input = json!({"request_id": "req-1"});
    let shown = prepared(&gateway, "approve_request", input.clone()).await;
    tokio::time::sleep(Duration::from_millis(150)).await;
    for _ in 0..2 {
        let (status, problem) = gateway.confirm(&shown).await;
        assert_eq!((status, &problem["code"]), (410, &json!("confirm_expired")));
    }
    let never = json!({"confirm_id": "0123456789abcdef0123456789abcdef"});
    assert_eq!(gateway.confirm(&never).await.0, 404);

    for (name, input, status, code) in [
        ("launch", json!({}), 404, "action_unknown"),
        ("approve_request", json!({}), 400, "bad_input"),
        (
            "approve_request",
            json!({"request_id": "../x"}),
            400,
            "bad_input",
        ),
        (
            "approve_request",
            json!({"request_id": "req-1", "x": 1}),
            400,
            "bad_input",
        ),
        (
            "approve_request",
            json!({"request_id": "req-9"}),
            404,
            "not_found",
        ),
        ("stop_all", json!([]), 400, "bad_input"),
        (
            "stop_request",
            json!({"request_id": "req-1"}),
            409,
            "not_stoppable",
        ),
        (
            "stop_branch",
            json!({"request_id": "req-1", "run_id": "run-9"}),
            404,
            "run_not_found",
        ),
    ] {
        let (got, problem) = gateway.prepare(name, input).await;
        assert_eq!((got, &problem["code"]), (status, &json!(code)), "{name}");
    }
    // The shown terms are not what the digest stands for.
    let path = "/engine/v1/requests/req-1";
    let mut view = engine.facts.lock().await.replies[path].1.clone();
    view["terms"]["max_runs"] = json!(20);
    engine.reply(path, 200, view).await;
    let (status, problem) = gateway.prepare("approve_request", input).await;
    assert_eq!((status, &problem["code"]), (409, &json!("digest_mismatch")));
    assert!(engine.posts().await.is_empty());
}

#[tokio::test]
async fn an_unclear_end_is_called_unclear_and_never_repeated() {
    let (mut engine, gateway) = world("unclear").await;
    let input = json!({"request_id": "req-1"});

    engine.facts.lock().await.dies.push(APPROVE.into());
    let shown = prepared(&gateway, "approve_request", input.clone()).await;
    let (status, problem) = gateway.confirm(&shown).await;
    assert_eq!((status, &problem["code"]), (502, &json!("outcome_unknown")));
    assert_eq!(problem["retry_after_s"], Value::Null);
    assert_eq!(engine.posts().await.len(), 1);
    engine.facts.lock().await.dies.clear();

    // The engine decided: that is a clear no.
    let no = json!({"detail": "not_draft: request is not a draft"});
    engine.reply(APPROVE, 409, no).await;
    let shown = prepared(&gateway, "approve_request", input.clone()).await;
    assert_eq!(gateway.confirm(&shown).await.1["code"], "not_draft");
    // A crash is not.
    engine
        .reply(APPROVE, 500, json!("Internal Server Error"))
        .await;
    let shown = prepared(&gateway, "approve_request", input.clone()).await;
    assert_eq!(gateway.confirm(&shown).await.1["code"], "outcome_unknown");

    // Down before anything was sent: certainly not done.
    let shown = prepared(&gateway, "approve_request", input).await;
    engine.down().await;
    let (status, problem) = gateway.confirm(&shown).await;
    assert_eq!(
        (status, &problem["code"]),
        (503, &json!("engine_unreachable"))
    );
    let audit = gateway.audit().await;
    let expected = [
        ["prepared", "confirmed", "unknown"].as_slice(),
        &["prepared", "confirmed", "refused"],
        &["prepared", "confirmed", "unknown"],
        &["prepared", "refused"],
    ];
    assert_eq!(events(&audit), expected.concat());
}

#[tokio::test]
async fn a_client_that_hangs_up_does_not_cut_the_action() {
    let (engine, gateway) = world("hangup").await;
    let shown = prepared(&gateway, "approve_request", json!({"request_id": "req-1"})).await;
    let wait = Duration::from_millis(400);
    engine.facts.lock().await.waits.insert(APPROVE.into(), wait);
    let left = tokio::time::timeout(Duration::from_millis(150), gateway.confirm(&shown)).await;
    assert!(left.is_err());
    let mut audit = gateway.audit().await;
    for _ in 0..500 {
        if audit.len() == 3 {
            break;
        }
        tokio::time::sleep(Duration::from_millis(10)).await;
        audit = gateway.audit().await;
    }
    assert_eq!(events(&audit), ["prepared", "confirmed", "done"]);
    assert_eq!(engine.posts().await.len(), 1);
}

#[tokio::test]
async fn stopping_names_what_it_stops() {
    let (engine, gateway) = world("stop").await;
    let runs = json!([
        {"run_id": "run-1", "harness": "tester", "state": "running"},
        {"run_id": "run-0", "harness": "tester", "state": "failed"},
    ]);
    engine.set_request("req-1", "active", "Fix it", runs).await;
    let stopped = json!({"state": "stopped", "stopped": ["run-1"], "cancelled": []});
    engine
        .reply("/engine/v1/requests/req-1/stop", 200, stopped.clone())
        .await;
    let input = json!({"request_id": "req-1"});
    let shown = prepared(&gateway, "stop_request", input).await;
    assert_eq!(
        shown["will"],
        "Stops request req-1, now active. Unfinished runs: 1."
    );
    // Its runs move on while the person reads. It is still the same request in the same state.
    let runs = json!([{"run_id": "run-2", "harness": "tester", "state": "queued"}]);
    engine.set_request("req-1", "active", "Fix it", runs).await;
    let (status, done) = gateway.confirm(&shown).await;
    assert_eq!((status, &done["result"]), (200, &stopped));

    engine
        .reply(
            "/engine/v1/runs/run-2/stop-branch",
            200,
            json!({"stopped": ["run-2"]}),
        )
        .await;
    let input = json!({"request_id": "req-1", "run_id": "run-2"});
    let shown = prepared(&gateway, "stop_branch", input).await;
    assert_eq!(gateway.confirm(&shown).await.0, 200);

    let row = |id: &str, state: &str| json!({"request_id": id, "state": state});
    let list = json!({"requests": [row("req-1", "active"), row("req-2", "done")], "next": null});
    engine.reply("/engine/v1/requests", 200, list).await;
    let all = "/engine/v1/dispatch/stop-all";
    engine
        .reply(all, 200, json!({"stopped_requests": ["req-1"]}))
        .await;
    let shown = prepared(&gateway, "stop_all", json!({})).await;
    assert_eq!(shown["target"], json!({"request_ids": ["req-1"]}));
    let more = json!({"requests": [row("req-3", "active"), row("req-1", "active")], "next": null});
    engine.reply("/engine/v1/requests", 200, more).await;
    assert_eq!(gateway.confirm(&shown).await.1["code"], "target_changed");
    let shown = prepared(&gateway, "stop_all", json!({})).await;
    assert_eq!(gateway.confirm(&shown).await.0, 200);

    let posts: Vec<_> = engine
        .posts()
        .await
        .into_iter()
        .map(|(uri, _)| uri)
        .collect();
    let expected = [
        "/engine/v1/requests/req-1/stop",
        "/engine/v1/runs/run-2/stop-branch",
        all,
    ];
    assert_eq!(posts, expected);
}

#[tokio::test]
async fn commands_are_approved_cancelled_and_reconciled() {
    let (engine, gateway) = world("commands").await;
    let protocol = json!({
        "protocol_digest": DIGEST, "state": "approved", "tasks": [{"task_key": "build"}],
    });
    engine
        .reply("/engine/v1/protocols/prot-1", 200, protocol)
        .await;
    engine
        .reply(
            "/engine/v1/commands/cmd-1/approval",
            200,
            json!({"status": "approved"}),
        )
        .await;
    let input = json!({
        "command_id": "cmd-1", "task_key": "build", "command": "make \u{e9}",
        "protocol_id": "prot-1", "protocol_digest": DIGEST,
    });
    let shown = prepared(&gateway, "approve_command", input.clone()).await;
    assert_eq!(gateway.confirm(&shown).await.0, 200);
    // Made with `command_content_sha256` of the engine.
    let digest = "b5664894afa48c9a92c9e1919a79119a91f65d4f77d81294d5af28e254a3e5ec";
    assert_eq!(
        engine.posts().await[0].1,
        json!({"approved_digest": digest}).to_string()
    );

    // It has a run now.
    let run = |state: &str| json!({"run": {"run_id": "run-1", "command_id": "cmd-1", "state": state}, "readback": null});
    let path = "/engine/v1/commands/cmd-1";
    engine.reply(path, 200, run("running")).await;
    let (status, problem) = gateway.prepare("approve_command", input).await;
    assert_eq!(
        (status, &problem["code"]),
        (409, &json!("command_already_claimed"))
    );

    let cancel = json!({"command_id": "cmd-1"});
    engine
        .reply(
            &format!("{path}/cancel"),
            202,
            json!({"status": "stopping"}),
        )
        .await;
    let shown = prepared(&gateway, "cancel_command", cancel.clone()).await;
    let (status, done) = gateway.confirm(&shown).await;
    assert_eq!(
        (status, &done["result"]["status"]),
        (200, &json!("stopping"))
    );
    engine.reply(path, 200, run("unknown")).await;
    assert_eq!(
        gateway.prepare("cancel_command", cancel).await.1["code"],
        "not_cancellable"
    );

    engine
        .reply(
            &format!("{path}/reconcile"),
            200,
            json!({"status": "reconciled"}),
        )
        .await;
    let mut input = json!({
        "command_id": "cmd-1", "run_id": "run-1", "verdict": "not_applied", "evidence": "I looked",
    });
    let shown = prepared(&gateway, "reconcile_command", input.clone()).await;
    assert_eq!(gateway.confirm(&shown).await.0, 200);
    let last = engine.posts().await.pop().unwrap().1;
    let expected = json!({
        "verdict": "not_applied", "evidence": "I looked", "expected_run_id": "run-1",
    });
    assert_eq!(serde_json::from_str::<Value>(&last).unwrap(), expected);
    input["run_id"] = json!("run-0");
    let (_, problem) = gateway.prepare("reconcile_command", input).await;
    assert_eq!(problem["code"], "run_mismatch");
}

#[tokio::test]
async fn the_audit_list_is_only_added_to() {
    let (engine, _) = world("unused-audit").await;
    let dir = fresh_dir("audit-old");
    let file = dir.join("audit.jsonl");
    // From an earlier start, cut off by a crash.
    std::fs::write(&file, "{\"at\":\"x\"").unwrap();
    std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o600)).unwrap();
    let gateway = gateway_with("audit", &engine, |config| config.audit_file = file.clone()).await;
    prepared(&gateway, "approve_request", json!({"request_id": "req-1"})).await;
    let list = gateway.get("/v1/audit").await.1;
    assert_eq!(list["unreadable"], 1);
    assert_eq!(list["entries"][0]["event"], "prepared");
    let text = std::fs::read_to_string(&file).unwrap();
    assert!(text.starts_with("{\"at\":\"x\"\n{"), "{text}");
    for (method, status) in [("DELETE", 405), ("PUT", 405), ("POST", 405)] {
        assert_eq!(
            json_of(gateway.request(method, "/v1/audit")).await.0,
            status
        );
    }
}
