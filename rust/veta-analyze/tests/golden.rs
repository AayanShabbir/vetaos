//! Every file in tests/golden holds a command, its input and the answer, checked by hand.
use std::fs;
use std::path::Path;

use serde_json::Value;
use veta_analyze::{COMMANDS, answer};

fn cases() -> Vec<(String, Value)> {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/golden");
    let mut cases: Vec<_> = fs::read_dir(folder)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .map(|path| {
            let name = path.file_stem().unwrap().to_str().unwrap().to_string();
            let case = serde_json::from_str(&fs::read_to_string(path).unwrap()).unwrap();
            (name, case)
        })
        .collect();
    cases.sort_by(|a, b| a.0.cmp(&b.0));
    cases
}

fn run(command: &str, input: &Value) -> Value {
    serde_json::from_str(&answer(command, &input.to_string()).unwrap()).unwrap()
}

#[test]
fn golden() {
    let cases = cases();
    for (name, case) in &cases {
        let got = run(case["command"].as_str().unwrap(), &case["input"]);
        assert_eq!(got, case["output"], "{name}");
    }
    // The test below covers `fingerprint`.
    for command in COMMANDS.into_iter().filter(|c| *c != "fingerprint") {
        let used = cases.iter().any(|(_, case)| case["command"] == command);
        assert!(used, "no golden case for {command}");
    }
}

/// The key must not change between versions: old groups would fall apart.
#[test]
fn fingerprints_of_the_golden_autopsies() {
    let keys: Vec<String> = cases()
        .iter()
        .filter(|(_, case)| case["command"] == "autopsy")
        .map(|(name, case)| format!("{name} {}", run("fingerprint", &case["output"])))
        .collect();
    let want = include_str!("fingerprints.txt");
    assert_eq!(keys.join("\n"), want.trim_end());
}
