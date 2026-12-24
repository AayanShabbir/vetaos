//! `veta hook before` and `veta hook after`: the rules of Veta Brief and Veta Proof (Engine plan section 6).
//! Both read one JSON object on stdin and decide from it alone. Who collects the facts is the caller's job.
//!
//! `before` prints the Brief, or refuses with exit 3: then the model call must not go out. Any input that it
//! cannot read is refused too, because then the checks did not run.
//! `after` prints `{"decision", "gaps"}` with `accept`, `send_back`, `ask` or `not_checked`. Input that it
//! cannot read is `not_checked`, never `accept`. `accept` says the claims match the facts, not that a code
//! change is done: the tests and the second model still decide that.

use std::collections::HashSet;
use std::io::{Read, Write};

use serde::Deserialize;
use serde_json::json;

use crate::{Exit, Res, refused, usage};

const MAX_INPUT_BYTES: u64 = 1024 * 1024;
/// About 1,000 tokens at 4 bytes each.
/// shortcut: an estimate, count real tokens once the first runs show how far off it is.
const MAX_BRIEF_BYTES: usize = 4000;
const MAX_GOAL_WORDS: usize = 60;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Note {
    id: String,
    title: String,
}

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
struct Before {
    /// Role and rules. It comes first and never changes within a role, so the vendor's cache keeps working.
    #[serde(default)]
    rules: String,
    goal: String,
    done_when: String,
    task: String,
    #[serde(default)]
    limits: Vec<String>,
    #[serde(default)]
    knowledge: Vec<Note>,
    #[serde(default)]
    code: Vec<String>,
    #[serde(default)]
    skills: Vec<String>,
    #[serde(default)]
    tools: Vec<String>,
    #[serde(default)]
    traps: Vec<String>,
    /// `fine`, `low`, `out` or `unknown`.
    account: String,
    /// Tasks that already failed the same way.
    #[serde(default)]
    failed_tasks: Vec<String>,
}

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
struct Claims {
    changed_files: Option<Vec<String>>,
    tests_passed: Option<bool>,
    #[serde(default)]
    sources: Vec<String>,
    #[serde(default)]
    done: bool,
}

/// What really happened. Null means nobody knows.
#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
struct Facts {
    changed_files: Option<Vec<String>>,
    test_exit: Option<i64>,
    opened_sources: Option<Vec<String>>,
    finish_line_met: Option<bool>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct After {
    claims: Claims,
    facts: Facts,
    /// Files and folders (ending in `/`) that the task may change.
    allowed_paths: Vec<String>,
    /// The whole answer of the model.
    text: String,
    /// A choice that only the owner can make.
    question: Option<String>,
    /// The fingerprint of this failure and of the one before it.
    failure: Option<String>,
    earlier_failure: Option<String>,
}

/// Well-known key shapes. It does not see every secret: gitleaks still scans what gets published.
fn holds_secret(text: &str) -> bool {
    if text.contains("PRIVATE KEY-----") {
        return true;
    }
    const PREFIXES: [(&str, usize); 10] = [
        ("sk-", 20),
        ("ghp_", 30),
        ("gho_", 30),
        ("ghs_", 30),
        ("github_pat_", 30),
        ("xoxb-", 20),
        ("xoxp-", 20),
        ("AIza", 30),
        ("AKIA", 16),
        ("eyJhbGciOi", 40),
    ];
    text.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_' || c == '-'))
        .any(|word| {
            PREFIXES.iter().any(|(start, rest)| {
                word.strip_prefix(start)
                    .is_some_and(|tail| tail.len() >= *rest)
            })
        })
}

fn any_secret(value: &serde_json::Value) -> bool {
    match value {
        serde_json::Value::String(text) => holds_secret(text),
        serde_json::Value::Array(items) => items.iter().any(any_secret),
        serde_json::Value::Object(map) => map.iter().any(|(k, v)| holds_secret(k) || any_secret(v)),
        _ => false,
    }
}

fn brief(input: &[u8]) -> Res<String> {
    let unread = |e: serde_json::Error| refused(&format!("bad_input: {e}"));
    let raw: serde_json::Value = serde_json::from_slice(input).map_err(unread)?;
    // the text of a parse error could repeat a secret, so the scan comes first
    if any_secret(&raw) {
        return Err(refused("secret_in_text: take the key out of the task"));
    }
    let b: Before = serde_json::from_value(raw).map_err(unread)?;
    match b.account.as_str() {
        "fine" | "low" | "unknown" => {}
        "out" => return Err(refused("account_out: use the stand-in")),
        _ => return Err(refused("bad_input: account is fine, low, out or unknown")),
    }
    if b.failed_tasks.contains(&b.task) {
        return Err(refused(
            "same_failure: this task already failed the same way",
        ));
    }
    let goal: Vec<&str> = b.goal.split_whitespace().take(MAX_GOAL_WORDS).collect();
    let mut head = String::new();
    if !b.rules.is_empty() {
        head = format!("{}\n\n", b.rules.trim_end());
    }
    head += &format!("Goal: {}\nDone when: {}\n", goal.join(" "), b.done_when);
    let knowledge = b
        .knowledge
        .iter()
        .map(|n| format!("{} ({})", n.title, n.id));
    let sections: [(&str, usize, Vec<String>); 6] = [
        ("Limit", 5, b.limits),
        ("Open in Savant", 3, knowledge.collect()),
        ("Look at", 5, b.code),
        ("Load skill", 3, b.skills),
        ("Use tool", 3, b.tools),
        ("Known trap", 2, b.traps),
    ];
    // the goal and the finish line must fit; hints go in order until the room is used up
    if head.len() > MAX_BRIEF_BYTES {
        return Err(refused(
            "brief_too_large: shorten the rules or the finish line",
        ));
    }
    for (label, most, items) in sections {
        for item in items.into_iter().take(most) {
            let line = format!("{label}: {item}\n");
            if head.len() + line.len() <= MAX_BRIEF_BYTES {
                head += &line;
            }
        }
    }
    Ok(head)
}

// shortcut: scans `allowed` per file, which the caller writes and keeps short. Index it if that changes.
fn covered(path: &str, allowed: &[String]) -> bool {
    let climbs = path.split('/').any(|part| part == "..");
    !climbs
        && allowed
            .iter()
            .any(|a| a == path || (a.ends_with('/') && path.starts_with(a.as_str())))
}

/// The decision and what is missing. A gap never repeats a secret.
fn proof(a: &After) -> (&'static str, Vec<String>) {
    let mut gaps = Vec::new();
    let mut unknown = Vec::new();
    if holds_secret(&a.text) {
        gaps.push("Your answer holds a key. Answer again without it.".to_owned());
    }
    match (&a.claims.changed_files, &a.facts.changed_files) {
        (Some(said), Some(real)) => {
            // sets: an input of 1 MiB holds lists long enough to make a nested scan hang
            let real: HashSet<&String> = real.iter().collect();
            for file in said.iter().filter(|f| !real.contains(f)) {
                gaps.push(format!(
                    "You say you changed {file}, but it did not change."
                ));
            }
        }
        (Some(_), None) => unknown.push("which files changed"),
        _ => {}
    }
    for file in a.facts.changed_files.iter().flatten() {
        if !covered(file, &a.allowed_paths) {
            gaps.push(format!("{file} changed, but the task does not allow it."));
        }
    }
    match (a.claims.tests_passed, a.facts.test_exit) {
        (Some(true), Some(code)) if code != 0 => gaps.push(format!(
            "You say the tests pass, but they ended with exit {code}."
        )),
        (Some(false), Some(0)) => {
            gaps.push("You say the tests fail, but they ended with exit 0.".to_owned());
        }
        (Some(_), None) => unknown.push("whether the tests ran"),
        _ => {}
    }
    match &a.facts.opened_sources {
        Some(opened) => {
            let opened: HashSet<&String> = opened.iter().collect();
            for source in a.claims.sources.iter().filter(|s| !opened.contains(s)) {
                gaps.push(format!("You cite {source}, but it was never opened."));
            }
        }
        None if !a.claims.sources.is_empty() => unknown.push("which sources were opened"),
        None => {}
    }
    if a.claims.done {
        match a.facts.finish_line_met {
            Some(true) => {}
            Some(false) => gaps.push("You say done, but the finish line is not met.".to_owned()),
            None => unknown.push("whether the finish line is met"),
        }
    }
    // a gap quotes file and source names, and those come from the model too
    for gap in gaps.iter_mut().filter(|g| holds_secret(g)) {
        *gap = "A name in your claims or changes holds a key, so it is not shown.".to_owned();
    }
    let stuck = a.failure.is_some() && a.failure == a.earlier_failure;
    let decision = if a.question.is_some() || (stuck && !gaps.is_empty()) {
        // a second try of the same failure goes to the owner, switching tools comes with E6
        "ask"
    } else if !gaps.is_empty() {
        "send_back"
    } else if !unknown.is_empty() {
        gaps = unknown
            .iter()
            .map(|u| format!("Nobody knows {u}."))
            .collect();
        "not_checked"
    } else if stuck {
        "ask"
    } else {
        "accept"
    };
    (decision, gaps)
}

pub fn run(words: &[String], input: impl Read, out: &mut dyn Write) -> Res<u8> {
    let [when] = words else {
        return Err(usage("hook needs before or after"));
    };
    if when != "before" && when != "after" {
        return Err(usage("hook needs before or after"));
    }
    let mut bytes = Vec::new();
    let read = input.take(MAX_INPUT_BYTES + 1).read_to_end(&mut bytes);
    let whole = read.is_ok() && bytes.len() as u64 <= MAX_INPUT_BYTES;
    if when == "before" {
        if !whole {
            return Err(refused("bad_input: the input is too large or unreadable"));
        }
        let _ = out.write_all(brief(&bytes)?.as_bytes());
        return Ok(0);
    }
    let parsed = whole
        .then(|| serde_json::from_slice::<After>(&bytes).ok())
        .flatten();
    let (decision, gaps) = match &parsed {
        Some(after) => proof(after),
        None => (
            "not_checked",
            vec!["The Proof input could not be read.".to_owned()],
        ),
    };
    let _ = writeln!(out, "{}", json!({ "decision": decision, "gaps": gaps }));
    match parsed {
        Some(_) => Ok(0),
        None => Err(Exit(1, "not checked: bad input".to_owned())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn key() -> String {
        ["gh", "p_", &"a1".repeat(18)].concat()
    }

    fn call(when: &str, input: &Value) -> (u8, String) {
        let mut out = Vec::new();
        let words = [when.to_owned()];
        let code = match run(&words, input.to_string().as_bytes(), &mut out) {
            Ok(code) => code,
            Err(Exit(code, message)) => {
                out.extend_from_slice(message.as_bytes());
                code
            }
        };
        (code, String::from_utf8(out).unwrap())
    }

    fn before(change: Value) -> (u8, String) {
        let mut input = json!({"goal": "Dark map", "done_when": "test X passes", "task": "do it", "account": "fine"});
        input
            .as_object_mut()
            .unwrap()
            .extend(change.as_object().unwrap().clone());
        call("before", &input)
    }

    #[test]
    fn the_brief_holds_the_goal_and_hints_in_order_and_stays_small() {
        let (code, text) = before(
            json!({"rules": "You are the builder.", "traps": ["a", "b", "c"],
            "knowledge": [{"id": "k1", "title": "Map notes"}]}),
        );
        assert_eq!(code, 0);
        assert_eq!(
            text,
            "You are the builder.\n\nGoal: Dark map\nDone when: test X passes\n\
            Open in Savant: Map notes (k1)\nKnown trap: a\nKnown trap: b\n"
        );
        let (code, text) = before(
            json!({"goal": "word ".repeat(100), "code": ["x".repeat(3000), "y".repeat(3000), "z"]}),
        );
        assert_eq!(code, 0);
        assert!(text.len() <= MAX_BRIEF_BYTES && text.matches("word").count() == 60);
        assert!(text.contains("Look at: z") && !text.contains("yyy"));
    }

    #[test]
    fn the_call_does_not_go_out() {
        for (change, word) in [
            (json!({"task": format!("use {}", key())}), "secret_in_text"),
            (json!({"surprise": key()}), "secret_in_text"),
            (json!({"account": "out"}), "account_out"),
            (json!({"account": "great"}), "bad_input"),
            (json!({"failed_tasks": ["do it"]}), "same_failure"),
            (json!({"surprise": 1}), "bad_input"),
        ] {
            let (code, text) = before(change);
            assert_eq!(code, 3, "{word}");
            assert!(text.contains(word) && !text.contains(&key()), "{text}");
        }
        assert_eq!(call("before", &json!("nothing")).0, 3);
    }

    fn after(claims: Value, facts: Value, extra: Value) -> Value {
        let mut input = json!({"claims": claims, "facts": facts, "allowed_paths": ["src/", "a.md"], "text": "ok"});
        input
            .as_object_mut()
            .unwrap()
            .extend(extra.as_object().unwrap().clone());
        let (code, text) = call("after", &input);
        assert_eq!(code, 0, "{text}");
        assert!(!text.contains(&key()));
        serde_json::from_str(&text).unwrap()
    }

    #[test]
    fn proof_compares_what_was_said_with_what_happened() {
        let claims = json!({"changed_files": ["src/a"], "tests_passed": true, "sources": ["u"], "done": true});
        let facts = json!({"changed_files": ["src/a"], "test_exit": 0, "opened_sources": ["u"], "finish_line_met": true});
        assert_eq!(
            after(claims.clone(), facts.clone(), json!({}))["decision"],
            "accept"
        );
        for (field, value) in [
            ("changed_files", json!([])),
            ("changed_files", json!(["src/a", "other/b"])),
            ("changed_files", json!(["src/a", "src/../b"])),
            ("test_exit", json!(1)),
            ("opened_sources", json!([])),
            ("finish_line_met", json!(false)),
        ] {
            let mut wrong = facts.clone();
            wrong[field] = value;
            assert_eq!(
                after(claims.clone(), wrong, json!({}))["decision"],
                "send_back",
                "{field}"
            );
        }
        for field in [
            "changed_files",
            "test_exit",
            "opened_sources",
            "finish_line_met",
        ] {
            let mut blind = facts.clone();
            blind[field] = Value::Null;
            assert_eq!(
                after(claims.clone(), blind, json!({}))["decision"],
                "not_checked",
                "{field}"
            );
        }
        // `after` also asserts that no key comes back in a gap
        for claim in [
            json!({"sources": [key()]}),
            json!({"changed_files": [key()]}),
        ] {
            assert_eq!(
                after(claim, facts.clone(), json!({}))["decision"],
                "send_back"
            );
        }
        for (exit, decision) in [
            (json!(0), "send_back"),
            (json!(1), "accept"),
            (Value::Null, "not_checked"),
        ] {
            let got = after(
                json!({"tests_passed": false}),
                json!({"test_exit": exit}),
                json!({}),
            );
            assert_eq!(got["decision"], decision, "{exit}");
        }
        assert_eq!(
            after(json!({}), json!({}), json!({"text": key()}))["decision"],
            "send_back"
        );
        assert_eq!(
            after(json!({}), json!({}), json!({"question": "Which colour?"}))["decision"],
            "ask"
        );
        let same = json!({"failure": "f1", "earlier_failure": "f1"});
        assert_eq!(
            after(claims.clone(), facts, same.clone())["decision"],
            "ask"
        );
        assert_eq!(
            after(claims, json!({"test_exit": 1}), same)["decision"],
            "ask"
        );
    }

    #[test]
    fn input_that_proof_cannot_read_is_never_accepted() {
        let (code, text) = call("after", &json!({"claims": {}}));
        assert_eq!(code, 1);
        assert!(text.starts_with("{\"decision\":\"not_checked\""), "{text}");
    }
}
