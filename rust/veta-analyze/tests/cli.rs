use std::io::Write;
use std::process::{Command, Output, Stdio};

fn run(args: &[&str], input: &[u8]) -> Output {
    let mut child = Command::new(env!("CARGO_BIN_EXE_veta-analyze"))
        .args(args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    // A wrong command ends without reading, so a closed pipe is fine here.
    let _ = child.stdin.take().unwrap().write_all(input);
    child.wait_with_output().unwrap()
}

#[test]
fn answers_on_stdout() {
    let out = run(&["critical-path"], br#"{"tasks":[]}"#);
    assert_eq!(out.status.code(), Some(0));
    assert!(out.stdout.starts_with(br#"{"minutes":null,"#));
    assert!(out.stdout.ends_with(b"}\n"));
    assert!(out.stderr.is_empty());
}

#[test]
fn autopsy_pipes_into_fingerprint() {
    let input = br#"{"run":{"run_id":"r","parent_run_id":null,"harness":"claude","kind":"lead",
        "state":"failed","retry_of":null},"events":[{"run_id":"r","seq":1,"type":"finished",
        "state":"failed","at":"2026-12-24T10:00:00Z","payload":{"code":"deadline_exceeded"}}]}"#;
    let found = run(&["autopsy"], input);
    let key = run(&["fingerprint"], &found.stdout);
    assert!(key.stdout.starts_with(b"\"time_limit-"), "{key:?}");
}

#[test]
fn errors_have_their_own_codes_and_quote_nothing() {
    let secret = "hunter-two";
    for (args, input, code) in [
        (vec![], String::new(), 2),
        (vec![secret], String::new(), 2),
        (vec!["risk", secret], String::new(), 2),
        (vec!["risk"], secret.to_string(), 3),
        (vec!["forecast"], format!(r#"{{"samples":"{secret}"}}"#), 3),
        (
            vec!["since"],
            format!(r#"{{"last_seen":"{secret}","events":[]}}"#),
            3,
        ),
        (
            vec!["risk"],
            format!(r#"{{"reviews":[{{"reviewer":"a","verdict":"{secret}"}}]}}"#),
            3,
        ),
        (
            vec!["waterfall"],
            r#"{"events":[],"width":0}"#.to_string(),
            3,
        ),
        (
            vec!["critical-path"],
            r#"{"tasks":[{"task_key":"a","predecessors":[]},{"task_key":"a","predecessors":[]}]}"#
                .to_string(),
            3,
        ),
    ] {
        let out = run(&args, input.as_bytes());
        assert_eq!(out.status.code(), Some(code), "{out:?}");
        assert!(out.stdout.is_empty());
        let text = String::from_utf8(out.stderr).unwrap();
        assert!(!text.is_empty() && !text.contains(secret), "{text}");
    }
    let out = run(&["risk"], b"\xff\xfe");
    assert_eq!(out.status.code(), Some(3));
}
