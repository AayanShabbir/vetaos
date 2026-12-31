//! One test for each defect that a review or the first version's own report named.
use serde_json::{Value, json};
use veta_analyze::*;

fn run(command: &str, input: Value) -> Value {
    serde_json::from_str(&answer(command, &input.to_string()).unwrap()).unwrap()
}

/// One lead run with these events; the seconds follow the order.
fn autopsy_of(run_facts: Value, events: &[(&str, Option<&str>, Value)]) -> Value {
    let mut facts = json!({"run_id": "r", "parent_run_id": null, "harness": "claude", "kind": "lead",
        "state": "failed", "retry_of": null});
    for (key, value) in run_facts.as_object().unwrap() {
        facts[key] = value.clone();
    }
    let events: Vec<Value> = events
        .iter()
        .enumerate()
        .map(|(i, (kind, state, payload))| {
            json!({"run_id": "r", "seq": i + 1, "type": kind, "state": state,
                "at": format!("2026-12-24T10:00:{i:02}Z"), "payload": payload})
        })
        .collect();
    run("autopsy", json!({"run": facts, "events": events}))
}

/// A tool that printed these lines and then gave up.
fn gave_up(lines: &[(&str, &str)], exit: i64) -> Value {
    let mut events: Vec<_> = lines
        .iter()
        .map(|(stream, text)| (*stream, None, json!({"data": text})))
        .collect();
    events.push((
        "finished",
        Some("failed"),
        json!({"code": "harness_exit", "exit_code": exit}),
    ));
    autopsy_of(json!({}), &events)
}

fn cost_run(id: &str, state: &str, usd: Option<f64>) -> Value {
    json!({"run_id": id, "parent_run_id": null, "harness": "codex", "kind": "core", "state": state,
        "retry_of": null, "usage": {"tokens_in": null, "tokens_out": null, "tokens_cached": null,
        "cost_usd": usd, "cost_source": null}})
}

/// Finding 2: only the engine knows that no runner took a run, and its own total says so.
#[test]
fn a_run_stopped_in_the_queue_costs_nothing() {
    let request = |unknown_runs| {
        json!({"requests": [{"request_id": "q", "state": "done", "checked": true,
            "runs": [cost_run("a", "succeeded", Some(1.5)), cost_run("b", "cancelled", None)],
            "usage": {"cost_usd": {"known": 1.5, "unknown_runs": unknown_runs}}}]})
    };
    let found = run("cost-per-accepted", request(0));
    assert_eq!(found["usd_per_accepted"], 1.5);
    assert_eq!(found["unknown_runs"], 0);
    // The same run list, but a runner had started the second run.
    let found = run("cost-per-accepted", request(1));
    assert_eq!(found["usd_per_accepted"], Value::Null);
    assert_eq!(found["unknown_runs"], 1);

    let item = |id, state, usd, started: Value| {
        json!({"request_id": "q", "accepted": true, "started": started,
            "run": cost_run(id, state, usd)})
    };
    for (started, want) in [(json!(false), json!(1.5)), (json!(null), json!(null))] {
        let runs = [
            item("a", "succeeded", Some(1.5), json!(true)),
            item("b", "failed", None, started),
        ];
        let found = run("cost-per-accepted", json!({"runs": runs}));
        assert_eq!(found["usd_per_accepted"], want);
    }
}

/// Finding 7.
#[test]
fn requests_without_runs_are_counted() {
    let request = |id, state, checked| json!({"request_id": id, "state": state, "checked": checked, "runs": []});
    let found = run(
        "cost-per-accepted",
        json!({"requests": [request("a", "draft", false), request("b", "stopped", false)]}),
    );
    assert_eq!(
        (&found["undecided"], &found["rejected"]),
        (&json!(1), &json!(1))
    );
    // Accepted work had a run, so without one its cost is unknown and not 0.
    let mut paid = request("c", "done", true);
    paid["runs"] = json!([cost_run("a", "succeeded", Some(2.0))]);
    let found = run(
        "cost-per-accepted",
        json!({"requests": [paid, request("d", "done", true)]}),
    );
    assert_eq!(found["accepted"], 2);
    assert_eq!(found["usd_per_accepted"], Value::Null);
    assert_eq!(found["at_least_usd_per_accepted"], 1.0);
}

/// Finding 3: a line that is almost as long as the limit is still one whole line.
#[test]
fn a_long_whole_line_hides_nothing() {
    for length in 8180..=8192 {
        let long = "x".repeat(length);
        let found = gave_up(
            &[
                ("stdout", &long),
                ("stdout", "FAILED tests/x.py::test_y - no"),
            ],
            1,
        );
        assert_eq!(found["cause"], "test_failed", "{length}");
        assert_eq!(found["first_bad"]["seq"], 2);
        assert_eq!(found["last_good"]["seq"], 1);
    }
    // The long line itself can be the one that says why.
    let long = format!("{} usage limit reached", "x".repeat(8168));
    assert_eq!(gave_up(&[("stdout", &long)], 1)["cause"], "quota");
}

/// The other side of finding 3: the rest of a cut JSON line is what the agent read, however long it is.
#[test]
fn the_rest_of_a_cut_json_line_proves_nothing() {
    let start = r#"{"type":"user","text":""#;
    // One case ends early because the next character has three bytes.
    for (fill, rest) in [
        (8192, "usage limit reached"),
        (8190, "€ usage limit reached"),
    ] {
        let head = format!("{start}{}", "x".repeat(fill - start.len()));
        let middle = "y".repeat(8192);
        let one = gave_up(&[("stdout", &head), ("stdout", rest)], 1);
        assert_eq!(one["cause"], "tool_crash");
        let head = format!("{start}{}", "x".repeat(8192 - start.len()));
        let two = gave_up(
            &[("stdout", &head), ("stdout", &middle), ("stdout", rest)],
            1,
        );
        assert_eq!(two["cause"], "tool_crash");
    }
}

/// Finding 5.
#[test]
fn a_huge_plan_does_not_overflow() {
    let tasks: Vec<Task> = (0..200_000)
        .map(|i| Task {
            task_key: i.to_string(),
            predecessors: (i > 0).then(|| (i - 1).to_string()).into_iter().collect(),
            minutes: Some(1e9),
        })
        .collect();
    let found = critical_path(&tasks).unwrap();
    assert_eq!(found.minutes, Some(2e14));
    assert_eq!(found.chain.len(), 200_000);
    assert_eq!(found.tasks[7].slack_minutes, Some(0.0));
    assert_eq!(found.savings[0].minutes, 1e9);
}

/// Finding 6.
#[test]
fn every_task_of_a_waiting_group_is_named() {
    let task =
        |key, before: &[&str]| json!({"task_key": key, "predecessors": before, "minutes": 1});
    let found = run(
        "critical-path",
        json!({"tasks": [task("a", &["b", "c"]), task("b", &["a"]), task("c", &["a"]),
            task("free", &["c"])]}),
    );
    assert_eq!(found["cycles"], json!([["a", "b"]]));
    assert_eq!(found["cycle_groups"], json!([["a", "b", "c"]]));
}

/// Finding 8.
#[test]
fn auth_files_are_found_in_any_spelling() {
    let reasons = |file: &str| {
        let facts = ChangeFacts {
            changed_files: Some(vec![file.into()]),
            ..ChangeFacts::default()
        };
        let found = risk(&facts);
        found.reasons.iter().any(|r| r.name == "auth_file")
    };
    for file in [
        "src/JWTAuth.ts",
        "src/OAuth2.ts",
        "src/oauth2_client.py",
        "src/HTTPSession.ts",
        "src/SignIn.tsx",
        "src/sign-in.css",
        "src/log_in.rs",
        "auth0/config.ts",
        "src/AuthGate.tsx",
    ] {
        assert!(reasons(file), "{file}");
    }
    for file in [
        "src/author.rs",
        "web/src/tokens/tokens.css",
        "src/log/in.rs",
        "src/design.ts",
        "src/Obsession.ts",
    ] {
        assert!(!reasons(file), "{file}");
    }
}

/// Own weak point 1: the error codes of the three tools count before any wording.
#[test]
fn error_codes_of_the_tools_are_proof() {
    let claude = |status: Value, text: &str| {
        json!({"type": "result", "subtype": "success", "is_error": true,
            "api_error_status": status, "result": text})
        .to_string()
    };
    let assistant = |code: &str| {
        json!({"type": "assistant", "message": {"content": []}, "error": code}).to_string()
    };
    let dsh = |code: &str| {
        json!({"type": "final", "sessionId": "s", "text": "",
            "reason": {"kind": "error", "error": {"code": code, "message": "new words"}}})
        .to_string()
    };
    for (stream, line, want) in [
        ("stdout", claude(json!(401), "new words"), "sign_in"),
        ("stdout", claude(json!(429), "new words"), "quota"),
        ("stdout", assistant("authentication_failed"), "sign_in"),
        ("stdout", assistant("billing_error"), "quota"),
        ("stdout", dsh("ACCOUNT_QUOTA"), "quota"),
        ("stdout", dsh("AUTH"), "sign_in"),
        ("stdout", dsh("HTTP_429"), "quota"),
        ("stderr", "dsh: QUOTA: new words".into(), "quota"),
    ] {
        let found = gave_up(&[(stream, &line)], 1);
        assert_eq!(found["cause"], want, "{line}");
        assert_eq!(found["certainty"], "proven", "{line}");
    }
    // Without a code that decides, the words count, and they are no proof.
    let sentence = r#"{"type":"error","error":"Not logged in"}"#;
    for line in [
        claude(json!(null), "Not logged in"),
        claude(json!(403), "Not logged in"),
        sentence.into(),
    ] {
        let found = gave_up(&[("stdout", &line)], 1);
        assert_eq!(found["cause"], "sign_in", "{line}");
        assert_eq!(found["certainty"], "likely", "{line}");
    }
    // A general status after or beside an exact code takes nothing away.
    let general = claude(json!(400), "new words");
    let exact = assistant("billing_error");
    let found = gave_up(&[("stdout", &exact), ("stdout", &general)], 1);
    assert_eq!(found["cause"], "quota");
    let both = r#"{"type":"error","error":{"code":"other","type":"rate_limit_error"}}"#;
    assert_eq!(gave_up(&[("stdout", both)], 1)["cause"], "quota");
}

/// Own weak point 1: a tool that reports an error in good order did not crash.
#[test]
fn an_error_that_no_rule_knows_is_unknown() {
    let codex = r#"{"type":"turn.failed","error":{"message":"stream disconnected"}}"#;
    let server = r#"{"type":"result","is_error":true,"api_error_status":529,"result":"API Error"}"#;
    for lines in [
        vec![("stdout", codex)],
        vec![("stdout", server)],
        // An older warning does not outweigh the code of the last error.
        vec![
            ("stderr", "rate limit is near, waiting"),
            ("stdout", server),
        ],
    ] {
        let found = gave_up(&lines, 1);
        assert_eq!(found["cause"], "unknown", "{lines:?}");
        assert_eq!(found["certainty"], Value::Null);
        assert_eq!(found["first_bad"]["seq"], lines.len());
        assert_ne!(found["shape"], Value::Null, "it must still group");
    }
    assert_eq!(gave_up(&[("stdout", codex)], 139)["cause"], "tool_crash");
    assert_eq!(gave_up(&[("stderr", "boom")], 1)["cause"], "tool_crash");
}

/// Own weak point 2: agents stop only what is below them, and the engine only what is left when a lead ended.
/// So nobody but the owner stops a lead or a check run.
#[test]
fn who_stopped_a_run() {
    let stopped = |parent: Value, kind: &str, request: Value| {
        // A tool that writes outside ends as `unknown` when it was stopped while it ran.
        let mut all = Vec::new();
        for (state, code) in [("cancelled", json!("stopped")), ("unknown", json!(null))] {
            let facts = json!({"parent_run_id": parent, "kind": kind, "state": state,
                "request_state": request});
            let end = (
                "finished",
                Some(state),
                json!({"code": code, "exit_code": null}),
            );
            let found = autopsy_of(facts, &[end]);
            assert_eq!(found["stopped"], true);
            all.push((found["cause"].clone(), found["certainty"].clone()));
        }
        assert_eq!(all[0], all[1]);
        all.remove(0)
    };
    let owner = |certainty: &str| (json!("stopped_by_owner"), json!(certainty));
    let unknown = (json!("unknown"), Value::Null);
    for request in [
        json!(null),
        json!("active"),
        json!("needs_owner"),
        json!("stopped"),
    ] {
        assert_eq!(
            stopped(json!(null), "lead", request.clone()),
            owner("proven")
        );
        assert_eq!(stopped(json!("p"), "check", request), owner("proven"));
    }
    assert_eq!(
        stopped(json!("p"), "core", json!("stopped")),
        owner("likely")
    );
    for request in [
        json!(null),
        json!("active"),
        json!("needs_owner"),
        json!("done"),
    ] {
        assert_eq!(stopped(json!("p"), "core", request), unknown);
    }
}

/// Finding 4: `since` cannot know who stopped a run, so it says only that it was stopped.
#[test]
fn since_does_not_say_who_stopped_a_run() {
    let end = |run: &str, state: &str, code: Value| {
        json!({"run_id": run, "seq": 1, "type": "finished", "state": state,
            "at": "2026-12-24T10:00:00Z", "payload": {"code": code, "exit_code": null}})
    };
    let found = run(
        "since",
        json!({"last_seen": null, "events": [end("a", "cancelled", json!("stopped")),
            end("b", "unknown", json!(null)), end("c", "failed", json!("out_of_scope"))]}),
    );
    assert_eq!(found["stopped"], json!(["a", "b"]));
    assert_eq!(found["broke"].as_array().unwrap().len(), 1);
    assert!(!found.to_string().contains("stopped_by_owner"));
}

/// Own weak point 3: tools work in bursts, and the 80 % range must hold there too.
#[test]
fn the_forecast_range_holds_for_bursts() {
    let mut seed = 1_u64;
    let mut random = || {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        (seed >> 11) as f64 / (1_u64 << 53) as f64
    };
    let start = Instant::parse("2026-12-24T00:00:00Z").unwrap().micros();
    let at = |step: usize| Instant::from_micros(start + step as i64 * 1_800_000_000).unwrap();
    for (name, change) in [("steady", 1.0), ("bursts", 0.15)] {
        let (mut held, mut all) = (0, 0);
        for _ in 0..1500 {
            let (mut busy, mut used) = (true, 0.0);
            let mut line = vec![0.0];
            for _ in 0..72 {
                if random() < change {
                    busy = random() < 0.5;
                }
                used += if busy { random() * 10.0 } else { 0.0 };
                line.push(used);
            }
            let samples: Vec<UsageSample> = (0..=48)
                .map(|i| UsageSample {
                    at: at(i),
                    used: Some(line[i]),
                })
                .collect();
            // The limit is what was really used 24 steps later.
            let Some(found) = forecast(&samples, Some(line[72]), None) else {
                continue;
            };
            let Some(range) = found
                .runs_out
                .filter(|_| found.outlook != Outlook::AlreadyOut)
            else {
                continue;
            };
            all += 1;
            let (first, last) = (line.partition_point(|u| *u < line[72]), 72);
            held += usize::from(
                range.earliest <= at(last) && range.latest.is_none_or(|end| end >= at(first)),
            );
        }
        let share = f64::from(held as u32) / f64::from(all);
        assert!(all > 1200 && share > 0.78, "{name}: {share:.2} of {all}");
    }
}
