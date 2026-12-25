//! The crates next door, over real HTTP. Everything in here is made up.
#![cfg(all(
    feature = "analyze",
    feature = "fit",
    feature = "github",
    feature = "health",
    feature = "veta"
))]
mod support;

use std::os::unix::fs::{PermissionsExt, symlink};
use std::path::Path;
use std::time::{Duration, SystemTime};

use serde_json::{Value, json};
use support::*;
use veta_core::config::{Fit, Github, Health, UsageLimit, Veta};
use veta_core::wire::UsageUnit;

fn code(answer: &(u16, Value)) -> (u16, &str) {
    (answer.0, answer.1["code"].as_str().unwrap_or("none"))
}

async fn whole(name: &str, engine: &FakeEngine) -> Gateway {
    gateway_with(name, engine, |config| {
        let dir = config.audit_file.parent().unwrap().to_owned();
        config.health = Some(Health {
            db: dir.join("health/health.db"),
        });
        config.fit = Some(Fit {
            sets: dir.join("fit/sets.db"),
        });
    })
    .await
}

/// Waits for the end of one import and gives it as it is then.
async fn import_end(gateway: &Gateway, id: &str) -> Value {
    let done = |snapshot: &Value| {
        let items = snapshot["items"].as_array().unwrap();
        items
            .iter()
            .find(|item| item["import_id"] == id && !item["ended_at"].is_null())
            .cloned()
    };
    let snapshot = gateway.snapshot_when("health", |s| done(s).is_some()).await;
    done(&snapshot).unwrap()
}

#[tokio::test]
async fn a_health_export_is_checked_imported_and_read() {
    let engine = FakeEngine::start().await;
    let gateway = whole("health", &engine).await;
    let export = gateway.dir.join("export.xml");
    write_export(&export);

    // Before any import nobody knows how many weights there are. That is not 0.
    let (status, body) = gateway.get("/v1/fit/body").await;
    assert_eq!((status, &body["weigh_ins"]), (200, &json!(null)));
    assert_eq!(body["problem"]["code"], "health_not_imported", "{body}");
    assert_eq!(body["weigh_ins_from"]["state"], "unknown");
    assert_eq!(body["newest_weigh_in"], json!(null));

    let before = gateway.get("/v1/health/summary").await;
    assert_eq!(
        (before.0, &before.1["source"]["state"]),
        (200, &json!("unknown"))
    );

    let mut client = gateway.stream("health", json!({})).await;
    assert_eq!(client.next().await["body"]["op"], "resync");
    let started = gateway
        .post("/v1/health/import", json!({ "path": export }))
        .await;
    assert_eq!(started.0, 202, "{started:?}");
    let id = started.1["import_id"].as_str().unwrap();
    let mut phases = Vec::new();
    let end = loop {
        let frame = client.next().await;
        let body = &frame["body"];
        assert_eq!((&body["op"], &body["id"]), (&json!("put"), &json!(id)));
        let phase = body["item"]["phase"].as_str().unwrap().to_owned();
        if phases.last() != Some(&phase) {
            phases.push(phase.clone());
        }
        if !body["item"]["ended_at"].is_null() {
            break body["item"].clone();
        }
    };
    assert_eq!(phases, ["checking", "importing", "done"]);
    assert_eq!(end["problem"], json!(null));
    assert_eq!(end["check"]["read"], end["receipt"]["read"]);
    assert_eq!(end["check"]["added"], json!(null), "a check writes nothing");
    assert_eq!(end["receipt"]["added"], json!(44));
    assert_eq!(end["read_bytes"], end["of_bytes"]);
    // The frames never name the file.
    assert!(!end.to_string().contains("export"), "{end}");

    let (status, summary) = gateway.get("/v1/health/summary?days=30").await;
    assert_eq!(status, 200);
    let signals = summary["signals"].as_array().unwrap();
    let heart = signals.iter().find(|s| s["id"] == "resting_hr").unwrap();
    assert_eq!(heart["latest"], json!({"day": "2026-06-30", "value": 55.0}));
    for file in ["health", "health/health.db"] {
        let mode = std::fs::metadata(gateway.dir.join(file)).unwrap();
        assert_eq!(mode.permissions().mode() & 0o077, 0, "{file}");
    }

    // The body weights of the export reach the body map.
    let (status, body) = gateway.get("/v1/fit/body?at=2026-06-30T12:00:00Z").await;
    assert_eq!((status, &body["weigh_ins"]), (200, &json!(22)));
    assert_eq!(body["problem"], json!(null));
    // With their age: the export is old by now, and only a weight from before `at` counts.
    assert_eq!(body["newest_weigh_in"], "2026-06-30T07:00:00Z");
    let from = &body["weigh_ins_from"];
    assert_eq!(from["as_of"], summary["source"]["as_of"]);
    assert_eq!(
        (&from["state"], from["reason"].is_string()),
        (&json!("stale"), true)
    );
    let (_, body) = gateway.get("/v1/fit/body?at=2026-06-20T06:00:00Z").await;
    assert_eq!(body["newest_weigh_in"], "2026-06-19T07:00:00Z");
}

#[tokio::test]
async fn a_bad_import_changes_nothing_and_says_why() {
    let engine = FakeEngine::start().await;
    let gateway = whole("bad-import", &engine).await;
    for days in ["0", "731", "x", "-1", ""] {
        let answer = gateway
            .get(&format!("/v1/health/summary?days={days}"))
            .await;
        assert_eq!(code(&answer), (400, "query_refused"), "{days}");
    }
    let folder = |name: &str| gateway.dir.join(name);
    std::fs::write(folder("broken.xml"), "<HealthData><Record").unwrap();
    std::fs::write(folder("other.xml"), "<Other/>").unwrap();
    std::fs::write(folder("empty.xml"), "<?xml version=\"1.0\"?>\n<HealthData>\n <ExportDate value=\"2026-06-30 09:00:00 +0000\"/>\n</HealthData>\n").unwrap();
    write_export(&folder("good.xml"));
    symlink(folder("good.xml"), folder("link.xml")).unwrap();
    for (input, want) in [
        (json!({}), "bad_input"),
        (json!([]), "bad_input"),
        (json!({"path": "good.xml"}), "bad_path"),
        (json!({"path": "/a\u{0}b"}), "bad_path"),
        (
            json!({"path": format!("/{}", "a".repeat(5000))}),
            "bad_path",
        ),
        (json!({"path": "/a", "more": 1}), "bad_input"),
    ] {
        let answer = gateway.post("/v1/health/import", input.clone()).await;
        assert_eq!(code(&answer), (400, want), "{input}");
    }

    let import = async |name: &str| {
        let input = json!({"path": folder(name), "replace": true});
        let answer = gateway.post("/v1/health/import", input).await;
        assert_eq!(answer.0, 202, "{answer:?}");
        import_end(&gateway, answer.1["import_id"].as_str().unwrap()).await
    };
    assert_eq!(import("good.xml").await["phase"], "done");
    let (_, before) = gateway.get("/v1/health/summary").await;
    for name in [
        "broken.xml",
        "other.xml",
        "empty.xml",
        "not-there.xml",
        "good.xml/x",
    ] {
        let end = import(name).await;
        assert_eq!(
            (&end["phase"], &end["receipt"]),
            (&json!("failed"), &json!(null)),
            "{name}"
        );
        let problem = &end["problem"];
        assert!(problem["code"].is_string() && problem["say"].as_str().unwrap().len() > 10);
        let dir = gateway.dir.to_str().unwrap();
        assert!(!end.to_string().contains(dir), "no path: {end}");
    }
    let (_, after) = gateway.get("/v1/health/summary").await;
    assert_eq!(before["signals"], after["signals"]);
    let (_, list) = gateway.get("/v1/snapshot/health").await;
    assert_eq!(list["items"].as_array().unwrap().len(), 5);
}

#[tokio::test]
async fn workout_sets_are_kept_and_counted() {
    let engine = FakeEngine::start().await;
    let gateway = whole("sets", &engine).await;
    let set = |time: &str| json!({"exercise": "bench_press", "weight_g": 100_000, "reps": 5, "effort": 8.5, "time": time});
    assert_eq!(
        gateway.get("/v1/fit/sets").await,
        (200, json!({"sets": [], "total": 0, "next": null}))
    );
    let mut ids = Vec::new();
    for day in 10..13 {
        let time = format!("2026-06-{day}T18:00:00-04:00");
        let (status, added) = gateway.post("/v1/fit/sets", set(&time)).await;
        assert_eq!((status, &added["time"]), (201, &json!(time)));
        ids.push(added["id"].as_i64().unwrap());
    }
    let file = std::fs::metadata(gateway.dir.join("fit/sets.db")).unwrap();
    assert_eq!(file.permissions().mode() & 0o777, 0o600);

    let (_, page) = gateway.get("/v1/fit/sets?limit=2").await;
    assert_eq!(
        (&page["total"], page["sets"][0]["id"].as_i64()),
        (&json!(3), Some(ids[2]))
    );
    let (_, rest) = gateway
        .get(&format!("/v1/fit/sets?limit=2&before={}", page["next"]))
        .await;
    assert_eq!(
        (rest["sets"].as_array().unwrap().len(), &rest["next"]),
        (1, &json!(null))
    );

    let mut other = set("2026-06-12T18:00:00-04:00");
    other["reps"] = json!(3);
    let put = async |id: i64, body: &Value| {
        let request = gateway.request("PUT", &format!("/v1/fit/sets/{id}"));
        json_of(
            request
                .header("content-type", "application/json")
                .body(body.to_string()),
        )
        .await
    };
    let edited = put(ids[2], &other).await;
    assert_eq!((edited.0, &edited.1["reps"]), (200, &json!(3)));

    let (status, body) = gateway
        .get("/v1/fit/body?at=2026-06-12T19:00:00-04:00")
        .await;
    assert_eq!((status, &body["sets"]), (200, &json!(3)));
    assert_eq!(body["day"]["regions"].as_object().unwrap().len(), 24);
    assert_eq!(body["day"]["overall"]["reason"], "short_history");
    let old = gateway
        .post("/v1/fit/sets", set("2026-05-01T18:00:00Z"))
        .await;
    assert_eq!(old.0, 201);
    let (_, body) = gateway
        .get("/v1/fit/body?at=2026-06-12T19:00:00-04:00")
        .await;
    // 100 kg for 5, 5 and, since the edit, 3. Without the edit it would be 1500.
    assert_eq!(body["day"]["overall"]["load_7d"], json!(1300.0), "{body}");
    let (_, page) = gateway.get("/v1/fit/sets?limit=1").await;
    let kept = &page["sets"][0];
    assert_eq!((&kept["id"], &kept["reps"]), (&json!(ids[2]), &json!(3)));
    // A plus in the address that nobody escaped.
    let answer = gateway
        .get("/v1/fit/body?at=2026-06-12T19:00:00+02:00")
        .await;
    assert_eq!(answer.0, 200);

    let delete = async |id: i64| {
        gateway
            .request("DELETE", &format!("/v1/fit/sets/{id}"))
            .send()
            .await
            .unwrap()
    };
    assert_eq!(delete(ids[0]).await.status(), 204);
    assert_eq!(delete(ids[0]).await.status(), 404);
    assert_eq!(code(&put(ids[0], &other).await), (404, "set_not_found"));
    assert_eq!(
        gateway
            .get("/v1/fit/body?at=2026-06-12T19:00:00-04:00")
            .await
            .1["sets"],
        json!(3)
    );

    for (key, value) in [
        ("exercise", json!("Back Squat")),
        ("reps", json!(0)),
        ("effort", json!(11)),
        ("weight_g", json!(5_000_000)),
        ("time", json!("yesterday")),
    ] {
        let mut bad = set("2026-06-12T18:00:00Z");
        bad[key] = value;
        assert_eq!(
            code(&gateway.post("/v1/fit/sets", bad).await),
            (422, "bad_set"),
            "{key}"
        );
    }
    for query in ["?limit=0", "?limit=501", "?x=1", "?before=a"] {
        let answer = gateway.get(&format!("/v1/fit/sets{query}")).await;
        assert_eq!(code(&answer), (400, "query_refused"), "{query}");
    }
    assert_eq!(
        code(&gateway.get("/v1/fit/body?at=soon").await),
        (400, "query_refused")
    );
}

#[tokio::test]
async fn a_set_that_was_refused_as_too_slow_is_not_stored_later() {
    let engine = FakeEngine::start().await;
    let gateway = whole("slow-set", &engine).await;
    let folder = gateway.dir.join("fit");
    std::fs::create_dir(&folder).unwrap();
    std::fs::set_permissions(&folder, std::fs::Permissions::from_mode(0o700)).unwrap();
    let held = std::fs::File::open(&folder).unwrap();
    held.lock().unwrap();
    let set = json!({"exercise": "dip", "weight_g": 0, "reps": 5, "effort": 8, "time": "2026-06-10T18:00:00Z"});
    let answer = gateway.post("/v1/fit/sets", set.clone()).await;
    assert_eq!(code(&answer), (503, "health_database"), "{answer:?}");
    assert!(answer.1["retry_after_s"].is_u64());
    held.unlock().unwrap();
    // Time for a write that was only late.
    tokio::time::sleep(Duration::from_millis(500)).await;
    assert_eq!(gateway.post("/v1/fit/sets", set).await.0, 201);
    assert_eq!(gateway.get("/v1/fit/sets").await.1["total"], json!(1));
}

/// The script of veta-github's own tests, with answers for a list of pull requests and nothing else.
fn fake_gh(dir: &Path) -> std::path::PathBuf {
    let home = dir.join("gh-home");
    std::fs::create_dir(&home).unwrap();
    let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("../veta-github/tests/fake-gh");
    symlink(script, home.join("gh")).unwrap();
    home
}

fn gh_knows(home: &Path, path: &str, body: &Value) {
    let plain = |c: char| if c.is_ascii_alphanumeric() { c } else { '_' };
    let name: String = path.chars().map(plain).collect();
    let text = format!("HTTP/2.0 200 OK\nX-Ratelimit-Limit: 5000\r\n\r\n{body}");
    std::fs::write(home.join(name), text).unwrap();
}

#[tokio::test]
async fn the_deck_is_made_once_for_everyone() {
    let engine = FakeEngine::start().await;
    let gateway = gateway_with("github", &engine, |config| {
        let home = fake_gh(config.audit_file.parent().unwrap());
        config.github = Some(Github {
            repos: vec!["o/n".into()],
            public: false,
            gh: home.join("gh"),
            cache: None,
            agents: Vec::new(),
        });
    })
    .await;
    let home = gateway.dir.join("gh-home");
    gh_knows(
        &home,
        "repos/o/n/issues?state=open&sort=updated&direction=desc&per_page=100",
        &json!([
            {"number": 5, "title": "Fresh", "labels": [], "user": {"login": "a"},
             "created_at": "2026-12-01T12:00:00Z", "updated_at": "2026-12-24T12:00:00Z"},
        ]),
    );
    let calls = || {
        std::fs::read_to_string(home.join("log"))
            .unwrap()
            .lines()
            .count()
    };
    let (one, two) = tokio::join!(
        gateway.get("/v1/github/deck"),
        gateway.get("/v1/github/deck")
    );
    assert_eq!((one.0, &one.1["transport"]), (200, &json!("gh")));
    assert_eq!(one, two);
    // One part is there, the others say that they are not. Nothing of what gh complains about gets out.
    assert_eq!(
        one.1["issues"]["items"][0]["title"],
        "Fresh",
        "{}",
        std::fs::read_to_string(home.join("log")).unwrap()
    );
    assert_eq!(one.1["pulls"]["source"]["state"], "unknown");
    assert_eq!(one.1["pulls"]["items"], json!(null));
    assert!(!one.1.to_string().contains("ghx_fake_secret"));
    let made = calls();
    assert_eq!(gateway.get("/v1/github/deck").await, one);
    assert_eq!(calls(), made, "a young deck is given again");
}

#[tokio::test]
async fn a_broken_run_is_explained() {
    let engine = FakeEngine::start().await;
    engine
        .set_story(
            "req-1",
            "run-1",
            "failed",
            &[
                ("claimed", json!({})),
                ("stdout", json!({"data": "private words"})),
                (
                    "finished",
                    json!({"outcome": "failed", "code": "deadline_exceeded", "exit_code": 137}),
                ),
            ],
        )
        .await;
    let gateway = gateway("autopsy", &engine).await;
    let (status, found) = gateway.get("/v1/runs/run-1/autopsy").await;
    assert_eq!(status, 200, "{found}");
    assert_eq!(
        (&found["request_id"], &found["complete"]),
        (&json!("req-1"), &json!(true))
    );
    assert_eq!(found["autopsy"]["cause"], "time_limit", "{found}");
    assert!(found["fingerprint"].is_string());
    assert!(!found.to_string().contains("private words"));
    for id in ["run-2", "..", "a%2Fb"] {
        let answer = gateway.get(&format!("/v1/runs/{id}/autopsy")).await;
        assert_eq!(answer.0, 404, "{id}");
    }

    // The engine's token in a log never gets out.
    let mut facts = engine.facts.lock().await;
    let story = facts.stories.get_mut("req-1").unwrap();
    *story = story.replace("private words", ENGINE_TOKEN);
    drop(facts);
    let answer = gateway.get("/v1/runs/run-1/autopsy").await;
    assert_eq!(code(&answer), (502, "engine_answer_refused"));
}

#[tokio::test]
async fn a_run_at_work_is_answered_without_waiting_for_its_end() {
    let engine = FakeEngine::start().await;
    engine
        .set_story("req-1", "run-1", "running", &[("claimed", json!({}))])
        .await;
    engine.facts.lock().await.stories_stay_open = true;
    let gateway = gateway("at-work", &engine).await;
    let begin = std::time::Instant::now();
    let (status, found) = gateway.get("/v1/runs/run-1/autopsy").await;
    assert_eq!(status, 200, "{found}");
    assert_eq!(
        (&found["complete"], &found["autopsy"]["cause"]),
        (&json!(false), &json!(null))
    );
    assert!(begin.elapsed() < Duration::from_secs(6));
}

fn day(ago: u64) -> String {
    let time = SystemTime::now() - Duration::from_secs(ago * 86_400);
    humantime::format_rfc3339_seconds(time).to_string()[..10].into()
}

#[tokio::test]
async fn a_forecast_counts_from_the_last_reset() {
    let mut engine = FakeEngine::start().await;
    engine.facts.lock().await.tools = Some(json!([{"harness": "tester"}, {"harness": "other"}]));
    let gateway = gateway_with("forecast", &engine, |config| {
        config.usage_limits = vec![UsageLimit {
            tool: "tester".into(),
            unit: UsageUnit::Tokens,
            limit: 1000.0,
            reset: format!("{}T00:00:00Z", day(6)),
            every_days: 30,
        }];
    })
    .await;
    gateway
        .snapshot_when("tools", |s| s["state"] == "live")
        .await;
    // An engine without this list: only the forecast is missing.
    assert_eq!(gateway.get("/v1/tools/tester/forecast").await.0, 404);
    let total = |known: Option<u64>, unknown: u64| json!({"known": known, "unknown_runs": unknown});
    let totals: Vec<_> = (0..20)
        .map(|ago| {
            json!({
                "day": day(ago), "harness": "tester", "runs": 2, "succeeded": 2, "failed": 0,
                "tokens_in": total(Some(60), 0), "tokens_out": total(Some(40), u64::from(ago == 1)),
                "cost_usd": total(None, 2),
            })
        })
        .collect();
    let mut daily = json!({"from": day(7), "to": day(0), "totals": totals});
    engine
        .reply("/engine/v1/usage/daily", 200, daily.clone())
        .await;
    // One run did not say what it used. Then nobody knows the total, and least of all that it will last.
    let (status, found) = gateway.get("/v1/tools/tester/forecast").await;
    assert_eq!((status, &found["forecast"]), (200, &json!(null)));
    assert_eq!(found["problem"]["code"], "usage_unknown");
    assert_eq!(
        (&found["used_at_least"], &found["unknown_runs"]),
        (&json!(700.0), &json!(1))
    );

    daily["totals"][1]["tokens_out"]["unknown_runs"] = json!(0);
    engine
        .reply("/engine/v1/usage/daily", 200, daily.clone())
        .await;
    let (status, found) = gateway.get("/v1/tools/tester/forecast").await;
    assert_eq!(status, 200, "{found}");
    assert_eq!(
        found["forecast"]["used"],
        json!(700.0),
        "seven days since the reset: {found}"
    );
    assert_eq!(
        (&found["limit"], &found["unknown_runs"]),
        (&json!(1000.0), &json!(0))
    );
    assert_eq!(found["problem"], json!(null));
    // Which outlook that is depends on the hour. The tests of `parts/forecast.rs` have a fixed one.
    assert!(found["forecast"]["outlook"].is_string());
    let asked = {
        let facts = engine.facts.lock().await;
        let mut asked = facts.seen.iter().rev().map(|seen| &seen.uri);
        asked.find(|uri| uri.contains("usage")).cloned()
    };
    assert_eq!(asked.unwrap(), "/engine/v1/usage/daily?days=8");
    // Numbers that start after the reset are not taken for all of it.
    daily["from"] = json!(day(5));
    engine.reply("/engine/v1/usage/daily", 200, daily).await;
    let (_, short) = gateway.get("/v1/tools/tester/forecast").await;
    assert_eq!(short["problem"]["code"], "history_too_short");
    assert_eq!(short["forecast"], json!(null));
    let (status, other) = gateway.get("/v1/tools/other/forecast").await;
    assert_eq!((status, &other["limit"]), (200, &json!(null)));
    assert_eq!(other["forecast"]["used"], json!(0.0));
    assert_eq!(
        code(&gateway.get("/v1/tools/nobody/forecast").await),
        (404, "tool_not_found")
    );
    engine.down().await;
    let answer = gateway.get("/v1/tools/tester/forecast").await;
    assert_eq!(code(&answer), (503, "engine_unreachable"));
}

#[tokio::test]
async fn since_tells_what_a_client_missed() {
    let engine = FakeEngine::start().await;
    engine.set_run("run-0", "running").await;
    let nothing = json!({"requests": [], "next": null});
    engine.reply("/engine/v1/requests", 200, nothing).await;
    let gateway = gateway("since", &engine).await;
    let first = gateway
        .snapshot_when("runs", |s| s["state"] == "live")
        .await;
    // What had ended before the first look at the requests would be history.
    while gateway.source("engine_requests").await["state"] != "live" {
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
    let from = seq(&first);
    let failed = json!({"code": "deadline_exceeded", "exit_code": 137});
    let story = [("claimed", json!({})), ("finished", failed)];
    engine.set_story("req-1", "run-1", "failed", &story).await;
    engine.set_run("run-1", "failed").await;
    let mut answer = Value::Null;
    for _ in 0..300 {
        answer = gateway
            .get(&format!("/v1/since?topic=runs&seq={from}"))
            .await
            .1;
        if answer["runs"]["broke"][0]["run_id"] == "run-1" && answer["changed"] == json!(["run-1"])
        {
            break;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert_eq!(answer["changed"], json!(["run-1"]), "{answer}");
    assert_eq!(
        answer["runs"]["broke"][0]["cause"], "time_limit",
        "{answer}"
    );
    assert_eq!(
        (&answer["complete"], &answer["runs"]["needs_owner"]),
        (&json!(true), &json!([]))
    );
    let now = seq(&answer);
    let (_, nothing) = gateway
        .get(&format!("/v1/since?topic=runs&seq={now}"))
        .await;
    assert_eq!(
        (&nothing["changed"], &nothing["runs"]["broke"]),
        (&json!([]), &json!([]))
    );
    let (_, old) = gateway.get("/v1/since?topic=runs&seq=1").await;
    assert_eq!(old["complete"], json!(false));
    let (_, machines) = gateway.get("/v1/since?topic=machines&seq=1").await;
    assert_eq!(machines["runs"], json!(null));
    for query in [
        "",
        "?topic=runs",
        "?topic=no&seq=1",
        "?topic=runs&seq=-1",
        "?topic=runs&seq=9007199254740991",
    ] {
        let answer = gateway.get(&format!("/v1/since{query}")).await;
        assert_eq!(code(&answer), (400, "query_refused"), "{query}");
    }
}

#[tokio::test]
async fn who_waits_for_the_owner_is_read_to_the_last_page_or_unknown() {
    let engine = FakeEngine::start().await;
    let page = |state: &str, id: &str, next: Value| {
        let row = json!({
            "request_id": id, "state": state, "reason": "over_budget", "goal": "Fix it",
            "runs_used": 1, "run_states": [],
        });
        json!({"requests": [row], "next": next})
    };
    let second = "/engine/v1/requests?limit=100&before=req-9";
    engine
        .reply(
            "/engine/v1/requests",
            200,
            page("done", "req-9", json!("req-9")),
        )
        .await;
    engine
        .reply(second, 200, page("needs_owner", "req-1", json!(null)))
        .await;
    let gateway = gateway("pages", &engine).await;
    let snapshot = gateway
        .snapshot_when("runs", |s| s["state"] == "live")
        .await;
    let since = format!("/v1/since?topic=runs&seq={}", seq(&snapshot));
    let waits = async || gateway.get(&since).await.1["runs"]["needs_owner"].clone();
    assert_eq!(
        waits().await,
        json!([{"request_id": "req-1", "reason": "over_budget"}])
    );
    // A page that fails, one that does not say whether it is the last, and a list without an end.
    engine.reply(second, 500, json!({})).await;
    assert_eq!(waits().await, json!(null));
    engine.reply(second, 200, json!({"requests": []})).await;
    assert_eq!(waits().await, json!(null));
    engine
        .reply(second, 200, page("done", "req-9", json!("req-9")))
        .await;
    assert_eq!(waits().await, json!(null));
}

/// What a GitHub deck that is part stale says to the model.
#[tokio::test]
async fn veta_hears_how_old_each_part_of_the_deck_is() {
    let engine = FakeEngine::start().await;
    let ollama = FakeOllama::start().await;
    let shelf = fresh_dir("deck-age-shelf");
    let home = fake_gh(&shelf);
    let path = "repos/o/n/issues?state=open&sort=updated&direction=desc&per_page=100";
    let list = json!([
        {"number": 5, "title": "Fresh", "labels": [], "user": {"login": "a"},
         "created_at": "2026-12-01T12:00:00Z", "updated_at": "2026-12-24T12:00:00Z"},
    ]);
    gh_knows(&home, path, &list);
    ollama
        .plan(json!([{"name": "github_deck", "args": {}}]))
        .await;
    let mut ages = Vec::new();
    for (name, state) in [("deck-age-1", "live"), ("deck-age-2", "stale")] {
        let gateway = gateway_with(name, &engine, |config| {
            config.github = Some(Github {
                repos: vec!["o/n".into()],
                public: false,
                gh: home.join("gh"),
                cache: Some(shelf.join("cache")),
                agents: Vec::new(),
            });
            config.veta = Some(Veta {
                model: "demo".into(),
                ollama: ollama.address,
                report: None,
            });
        })
        .await;
        let (_, deck) = gateway.get("/v1/github/deck").await;
        let source = &deck["issues"]["source"];
        assert_eq!(source["state"], state, "{source}");
        let ask = gateway
            .post("/v1/veta/ask", json!({"text": "What is new on GitHub?"}))
            .await;
        let id = ask.1["ask_id"].as_str().unwrap().to_owned();
        let ended = |s: &Value| s["items"][0]["ask_id"] == id && s["items"][0]["state"] == "done";
        gateway.snapshot_when("veta", ended).await;
        let text = ollama.evidence().await["github_deck"].1.clone();
        let (made, as_of) = (&deck["generated_at"], &source["as_of"]);
        let (made, as_of) = (made.as_str().unwrap(), as_of.as_str().unwrap());
        assert!(
            text.starts_with(&format!("This deck was put together at {made}")),
            "{text}"
        );
        let issues = format!("issues are {state}, last confirmed by GitHub at {as_of}");
        assert!(text.contains(&issues), "{text}");
        assert!(text.contains("pull requests are unknown, last confirmed by GitHub at unknown"));
        assert!(!text.contains("was read at"));
        ages.push((made.to_owned(), as_of.to_owned()));
        // From now on GitHub does not answer.
        std::fs::write(home.join("signed-out"), "").unwrap();
        tokio::time::sleep(Duration::from_millis(1100)).await;
    }
    assert_eq!(ages[0].1, ages[1].1, "the same old answer");
    assert_ne!(ages[0].0, ages[1].0, "in a new deck");
}

#[tokio::test]
async fn one_part_that_fails_leaves_the_others_alone() {
    let engine = FakeEngine::start().await;
    let gateway = whole("alone", &engine).await;
    // The folder of the Health database is open to others, so nothing in it is trusted.
    let folder = gateway.dir.join("health");
    std::fs::create_dir(&folder).unwrap();
    std::fs::write(folder.join("health.db"), "not a database").unwrap();
    let bad = gateway.get("/v1/health/summary").await;
    assert!(bad.0 >= 400 && bad.1["say"].is_string(), "{bad:?}");
    let (status, body) = gateway.get("/v1/fit/body").await;
    assert_eq!((status, &body["weigh_ins"]), (200, &json!(null)));
    assert_eq!(body["problem"]["code"], bad.1["code"]);
    assert_eq!(
        code(&gateway.get("/v1/github/deck").await),
        (503, "not_set_up")
    );
    let ask = gateway
        .post("/v1/veta/ask", json!({"text": "Hello?"}))
        .await;
    assert_eq!(code(&ask), (503, "veta_not_set_up"));
    assert_eq!(
        gateway.get("/v1/snapshot/veta").await.1["reason"],
        "not_set_up"
    );
    assert_eq!(gateway.source("veta").await["state"], "unknown");
    assert_eq!(gateway.get("/v1/snapshot/machines").await.0, 200);
    assert_eq!(gateway.get("/v1/fit/sets").await.0, 200);
}
