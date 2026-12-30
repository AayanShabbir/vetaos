use std::collections::BTreeSet;
use std::fs;
use std::os::unix::fs::{PermissionsExt, symlink};
use std::path::{Path, PathBuf};
use std::process::Command;

use serde_json::Value;
use sha2::{Digest, Sha256};
use veta_runner::check::{
    CHECK_BASE_DIR, COMMAND_TIMES_NAME, MAX_COMMAND_TIMES_BYTES, MAX_JUNIT_BYTES, MAX_REPORT_BYTES,
    RestoreDiff, apply_patch, build_report, fingerprint, installed_package_paths, join_commands,
    killed_at_deadline, load_check_base, matches_tests, outcome_for, parse_check_config,
    parse_command_times, parse_junit_document, read_base_config, read_command_times,
    read_junit_results, read_report_text, read_usage, restore_tests, save_check_base,
};

fn digest() -> String {
    format!("sha256:{}", "ab".repeat(32))
}

fn check_toml() -> String {
    format!(
        "[repo]\nhosts = []\n\n[check]\nimage = \"{}\"\ncommands = [\"python tests/run_tests.py\"]\nresults = [\"/results/junit.xml\"]\ntests = [\"tests/\"]\n",
        digest()
    )
}

fn sha(text: &str) -> String {
    Sha256::digest(text.as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn git_command() -> Command {
    let mut command = Command::new("git");
    command.args(["-c", "user.name=t", "-c", "user.email=t@example.invalid"]);
    command
}

fn git_at(path: &Path, args: &[&str]) -> String {
    let output = git_command()
        .arg("-C")
        .arg(path)
        .args(args)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "git {args:?} failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    String::from_utf8_lossy(&output.stdout).into_owned()
}

fn git_clone(source: &Path, target: &Path, extra: &[&str]) {
    let output = git_command()
        .args(["clone", "-q"])
        .args(extra)
        .arg(source)
        .arg(target)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "git clone failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
}

fn make_repo(base: &Path, files: &[(&str, &str)]) -> (PathBuf, String) {
    let repo = base.join("fixture");
    fs::create_dir_all(&repo).unwrap();
    for (rel, text) in files {
        let target = repo.join(rel);
        fs::create_dir_all(target.parent().unwrap()).unwrap();
        fs::write(&target, text).unwrap();
    }
    let output = git_command()
        .args(["init", "-q", "-b", "main"])
        .arg(&repo)
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "git init failed: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    git_at(&repo, &["add", "."]);
    git_at(&repo, &["commit", "-qm", "base"]);
    let sha = git_at(&repo, &["rev-parse", "HEAD"]).trim().to_string();
    (repo, sha)
}

fn make_patch(repo: &Path, tmp: &Path, changes: &[(&str, Option<&str>)]) -> String {
    let count = fs::read_dir(tmp)
        .unwrap()
        .filter(|entry| {
            entry
                .as_ref()
                .unwrap()
                .file_name()
                .to_string_lossy()
                .starts_with("patchwork-")
        })
        .count();
    let work = tmp.join(format!("patchwork-{count}"));
    git_clone(repo, &work, &[]);
    for (rel, text) in changes {
        let target = work.join(rel);
        match text {
            None => fs::remove_file(&target).unwrap(),
            Some(text) => {
                fs::create_dir_all(target.parent().unwrap()).unwrap();
                fs::write(&target, text).unwrap();
            }
        }
    }
    git_at(&work, &["add", "-A"]);
    git_at(&work, &["diff", "--cached", "--no-color"])
}

fn junit(cases: &[(&str, &str, Option<&str>)]) -> String {
    let mut parts = vec!["<testsuite>".to_string()];
    for (classname, name, status) in cases {
        let inner = match status {
            Some(status) => format!("<{status}/>"),
            None => String::new(),
        };
        parts.push(format!(
            "<testcase classname=\"{classname}\" name=\"{name}\">{inner}</testcase>"
        ));
    }
    parts.push("</testsuite>".to_string());
    parts.concat()
}

// ------------------------------------------------------------------ JUnit parsing

#[test]
fn test_d2x_junit_parsing_pass_failure_error_skipped() {
    let tmp = tempfile::tempdir().unwrap();
    let results = tmp.path().join("results");
    fs::create_dir(&results).unwrap();
    fs::write(
        results.join("junit.xml"),
        junit(&[
            ("calc", "test_pass", None),
            ("calc", "test_fail", Some("failure")),
            ("calc", "test_error", Some("error")),
            ("calc", "test_skip", Some("skipped")),
        ]),
    )
    .unwrap();
    let summary = read_junit_results(&results, &["/results/junit.xml".to_string()]);
    assert_eq!(
        summary.passing,
        BTreeSet::from(["calc::test_pass".to_string()])
    );
    assert_eq!(
        summary.failing,
        vec![
            "calc::test_fail".to_string(),
            "calc::test_error".to_string(),
            "calc::test_skip".to_string()
        ]
    );
    assert_eq!(summary.total, 4);
}

#[test]
fn test_d2x_junit_doctype_and_entity_are_refused_before_parsing() {
    let good = r#"<testsuite><testcase classname="c" name="t"/></testsuite>"#;
    let doctype = format!(
        r#"<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>{}"#,
        good
    );
    let entity = format!(r#"<!ENTITY x "y">{}"#, good);
    assert_eq!(
        parse_junit_document(good.as_bytes()).unwrap().passing,
        BTreeSet::from(["c::t".to_string()])
    );
    assert!(parse_junit_document(doctype.as_bytes()).is_none());
    assert!(parse_junit_document(entity.as_bytes()).is_none());
}

#[test]
fn test_deeply_nested_junit_is_refused_without_overflowing() {
    let depth = 1000;
    let mut xml = String::new();
    for _ in 0..depth {
        xml.push_str("<a>");
    }
    xml.push_str("<testcase classname=\"c\" name=\"t\"/>");
    for _ in 0..depth {
        xml.push_str("</a>");
    }
    assert!(parse_junit_document(xml.as_bytes()).is_none());
    let shallow = "<testsuite><testcase classname=\"c\" name=\"t\"/></testsuite>";
    assert_eq!(
        parse_junit_document(shallow.as_bytes()).unwrap().passing,
        BTreeSet::from(["c::t".to_string()])
    );
}

#[test]
fn test_d2x_junit_oversized_missing_empty_or_broken_file_gives_no_names() {
    let tmp = tempfile::tempdir().unwrap();
    let results = tmp.path().join("results");
    fs::create_dir(&results).unwrap();
    let big = format!(
        "<testsuite>{}</testsuite>",
        "<testcase classname=\"c\" name=\"t\"/>".repeat(40000)
    );
    assert!(big.len() > MAX_JUNIT_BYTES);
    fs::write(results.join("big.xml"), &big).unwrap();
    fs::write(results.join("empty.xml"), "").unwrap();
    fs::write(results.join("bad.xml"), "<testsuite><testcase").unwrap();
    let summary = read_junit_results(
        &results,
        &[
            "/results/big.xml".to_string(),
            "/results/empty.xml".to_string(),
            "/results/bad.xml".to_string(),
            "/results/missing.xml".to_string(),
        ],
    );
    assert!(summary.passing.is_empty());
    assert_eq!(summary.total, 0);
}

// ------------------------------------------------------------------ config at base SHA

#[test]
fn test_d2x_config_is_read_at_the_base_sha_not_the_patch_or_tip() {
    let tmp = tempfile::tempdir().unwrap();
    let toml = check_toml();
    let (repo, base_sha) = make_repo(
        &tmp.path().join("repos"),
        &[("modules/repos/fixture.toml", &toml), ("src/a.txt", "a\n")],
    );
    fs::write(
        repo.join("modules/repos/fixture.toml"),
        toml.replace("run_tests.py", "evil.py"),
    )
    .unwrap();
    git_at(&repo, &["add", "."]);
    git_at(&repo, &["commit", "-qm", "later"]);
    let clone = tmp.path().join("clone");
    git_clone(&repo, &clone, &["--no-hardlinks"]);
    let git_host = clone.join(".git");
    let (config, config_sha) = read_base_config("fixture", &base_sha, &git_host, &repo).unwrap();
    assert_eq!(config.commands, vec!["python tests/run_tests.py"]);
    assert_eq!(config.results, vec!["/results/junit.xml"]);
    assert_eq!(config.tests, vec!["tests/"]);
    assert_eq!(config_sha, sha(&toml));
}

#[test]
fn test_d2x_invalid_check_config_is_refused() {
    let good = check_toml();
    let cases = [
        good.replace(&digest(), "python:3.12-slim-bookworm"),
        good.replace(
            r#"commands = ["python tests/run_tests.py"]"#,
            "commands = []",
        ),
        good.replace(
            r#"results = ["/results/junit.xml"]"#,
            r#"results = ["junit.xml"]"#,
        ),
        good.replace(r#"results = ["/results/junit.xml"]"#, "results = []"),
        good.replace(r#"tests = ["tests/"]"#, r#"tests = "tests/""#),
        "[repo]\nhosts = []\n".to_string(),
    ];
    for body in cases {
        assert!(
            parse_check_config(body.as_bytes()).is_err(),
            "accepted: {body}"
        );
    }
}

#[test]
fn test_d2x_config_missing_at_base_sha_is_refused() {
    let tmp = tempfile::tempdir().unwrap();
    let (repo, base_sha) = make_repo(&tmp.path().join("repos"), &[("src/a.txt", "a\n")]);
    let git_host = repo.join(".git");
    assert!(read_base_config("fixture", &base_sha, &git_host, &repo).is_err());
}

// ------------------------------------------------------------------ tests restore

#[test]
fn test_d2x_restore_tests_puts_changed_added_and_deleted_paths_back() {
    let tmp = tempfile::tempdir().unwrap();
    let (repo, base_sha) = make_repo(
        &tmp.path().join("repos"),
        &[
            ("src/calc.py", "base\n"),
            ("tests/test_old.py", "old\n"),
            ("tests/test_keep.py", "keep\n"),
            ("tests/test_gone.py", "gone\n"),
            ("engine/pyproject.toml", "p=1\n"),
        ],
    );
    let patch = make_patch(
        &repo,
        tmp.path(),
        &[
            ("src/calc.py", Some("patched\n")),
            ("tests/test_old.py", Some("changed\n")),
            ("tests/test_keep.py", None),
            ("tests/test_new.py", Some("new\n")),
            ("engine/pyproject.toml", Some("p=2\n")),
        ],
    );
    let work = tmp.path().join("work");
    git_clone(&repo, &work, &[]);
    fs::remove_dir_all(work.join(".git")).unwrap();
    apply_patch(&work, &patch).unwrap();
    let diff = restore_tests(
        &work,
        &repo.join(".git"),
        &base_sha,
        &["tests/".to_string(), "engine/pyproject.toml".to_string()],
    )
    .unwrap();
    assert_eq!(
        diff,
        RestoreDiff {
            added: vec!["tests/test_new.py".to_string()],
            modified: vec![
                "engine/pyproject.toml".to_string(),
                "tests/test_old.py".to_string()
            ],
            deleted: vec!["tests/test_keep.py".to_string()],
        }
    );
    assert_eq!(
        fs::read_to_string(work.join("tests/test_old.py")).unwrap(),
        "old\n"
    );
    assert_eq!(
        fs::read_to_string(work.join("tests/test_keep.py")).unwrap(),
        "keep\n"
    );
    assert_eq!(
        fs::read_to_string(work.join("tests/test_gone.py")).unwrap(),
        "gone\n"
    );
    assert!(!work.join("tests/test_new.py").exists());
    assert_eq!(
        fs::read_to_string(work.join("engine/pyproject.toml")).unwrap(),
        "p=1\n"
    );
    assert_eq!(
        fs::read_to_string(work.join("src/calc.py")).unwrap(),
        "patched\n"
    );
    assert!(!work.join(".git").exists());
}

#[test]
fn test_d2x_apply_patch_refuses_a_patch_that_does_not_apply() {
    let tmp = tempfile::tempdir().unwrap();
    let (repo, _base) = make_repo(&tmp.path().join("repos"), &[("src/a.txt", "a\n")]);
    let work = tmp.path().join("work");
    git_clone(&repo, &work, &[]);
    fs::remove_dir_all(work.join(".git")).unwrap();
    assert!(
        apply_patch(
            &work,
            "diff --git a/src/a.txt b/src/a.txt\n@@ -1 +1 @@\n-zzz\n+yyy\n"
        )
        .is_err()
    );
}

// ------------------------------------------------------------------ report file

#[test]
fn test_d2x_report_reader_regular_file_only_link_refused_and_size_limit() {
    let tmp = tempfile::tempdir().unwrap();
    let out = tmp.path().join("out");
    fs::create_dir(&out).unwrap();
    assert_eq!(read_report_text(&out), None);
    fs::write(out.join("report.json"), r#"{"verdict": "PASS"}"#).unwrap();
    assert_eq!(
        read_report_text(&out).as_deref(),
        Some(r#"{"verdict": "PASS"}"#)
    );
    let limit = MAX_REPORT_BYTES;
    fs::write(out.join("report.json"), "a".repeat(limit)).unwrap();
    assert_eq!(read_report_text(&out).unwrap(), "a".repeat(limit));
    fs::write(out.join("report.json"), "a".repeat(limit + 1)).unwrap();
    assert_eq!(read_report_text(&out), None);
    fs::remove_file(out.join("report.json")).unwrap();
    let other = tmp.path().join("other.json");
    fs::write(&other, "SECRET").unwrap();
    symlink(&other, out.join("report.json")).unwrap();
    assert_eq!(read_report_text(&out), None);
    fs::remove_file(out.join("report.json")).unwrap();
    fs::create_dir(out.join("report.json")).unwrap();
    assert_eq!(read_report_text(&out), None);
    fs::remove_dir(out.join("report.json")).unwrap();
    let real = tmp.path().join("real-out");
    fs::create_dir(&real).unwrap();
    fs::write(real.join("report.json"), "payload").unwrap();
    fs::remove_dir(&out).unwrap();
    symlink(&real, &out).unwrap();
    assert_eq!(read_report_text(&out), None);
}

// ------------------------------------------------------------------ outcome mapping (pure)

#[test]
fn test_d2x_outcome_mapping_reports_stage_failed_and_fingerprint() {
    let report_text = build_report("old_tests", &["calc::b".to_string()], &[], &[]);
    let report: Value = serde_json::from_str(&report_text).unwrap();
    assert_eq!(report["stage"], "old_tests");
    assert_eq!(report["failed"], serde_json::json!(["calc::b"]));
    assert_eq!(report["failed_total"], 1);
    assert_eq!(report["changed_files"], serde_json::json!([]));
    assert_eq!(report["changed_files_total"], 0);
    assert_eq!(report["changed_test_files"], serde_json::json!([]));
    assert_eq!(report["changed_test_files_total"], 0);
    let expected = sha(r#"{"failed": ["calc::b"], "stage": "old_tests"}"#);
    assert_eq!(report["fingerprint"], expected);
    assert_eq!(fingerprint("old_tests", &["calc::b".to_string()]), expected);

    let base = vec!["calc::a".to_string(), "calc::b".to_string()];
    let pass_a: BTreeSet<String> = ["calc::a".to_string()].into();
    let outcome = outcome_for(&base, &pass_a, 0, &[], 2, true, &[], &[]);
    assert_eq!(outcome.0, "failed");
    assert_eq!(outcome.1, Some("tests_changed"));
    assert_eq!(outcome.2, report_text);

    let outcome = outcome_for(&base, &pass_a, 0, &[], 2, false, &[], &[]);
    assert_eq!((outcome.0, outcome.1), ("failed", Some("check_failed")));
    assert_eq!(
        serde_json::from_str::<Value>(&outcome.2).unwrap()["stage"],
        "old_tests"
    );

    let outcome = outcome_for(
        &base,
        &pass_a,
        1,
        &["calc::a".to_string()],
        2,
        true,
        &[],
        &[],
    );
    assert_eq!((outcome.0, outcome.1), ("failed", Some("check_failed")));

    let pass_ab: BTreeSet<String> = ["calc::a".to_string(), "calc::b".to_string()].into();
    let outcome = outcome_for(
        &base,
        &pass_ab,
        1,
        &["calc::a".to_string(), "calc::c".to_string()],
        2,
        true,
        &[],
        &[],
    );
    assert_eq!((outcome.0, outcome.1), ("failed", Some("check_failed")));
    assert_eq!(
        serde_json::from_str::<Value>(&outcome.2).unwrap(),
        serde_json::json!({
            "stage": "delivered",
            "failed": ["calc::a", "calc::c"],
            "failed_total": 2,
            "fingerprint": fingerprint(
                "delivered",
                &["calc::a".to_string(), "calc::c".to_string()]
            ),
            "changed_files": [],
            "changed_files_total": 0,
            "changed_test_files": [],
            "changed_test_files_total": 0,
        })
    );

    assert_eq!(
        outcome_for(
            &["calc::a".to_string()],
            &pass_a,
            0,
            &["calc::a".to_string()],
            1,
            false,
            &[],
            &[]
        )
        .0,
        "failed"
    );
    assert_eq!(
        outcome_for(
            &["calc::a".to_string()],
            &pass_a,
            0,
            &[],
            0,
            false,
            &[],
            &[]
        )
        .0,
        "failed"
    );
    let outcome = outcome_for(
        &["calc::a".to_string()],
        &pass_a,
        0,
        &[],
        1,
        false,
        &[],
        &[],
    );
    assert_eq!((outcome.0, outcome.1), ("succeeded", None));
    let report: Value = serde_json::from_str(&outcome.2).unwrap();
    assert_eq!(report["stage"], "delivered");
    assert_eq!(report["failed"], serde_json::json!([]));
}

#[test]
fn test_e1_a_name_that_failed_is_not_passing_because_a_second_test_has_the_same_name() {
    let tmp = tempfile::tempdir().unwrap();
    fs::write(
        tmp.path().join("junit.xml"),
        junit(&[
            ("test", "a", Some("failure")),
            ("test", "a", None),
            ("test", "b", None),
        ]),
    )
    .unwrap();
    let summary = read_junit_results(tmp.path(), &["/results/junit.xml".to_string()]);
    assert_eq!(summary.passing, BTreeSet::from(["test::b".to_string()]));
}

#[test]
fn test_e2_usage_file_is_read_and_what_is_not_known_is_left_out() {
    let tmp = tempfile::tempdir().unwrap();
    let root = tmp.path();
    assert_eq!(read_usage(root), None);
    let full = serde_json::json!({
        "tokens_in": 9,
        "tokens_out": 2,
        "tokens_cached": 0,
        "cost_usd": 0.5,
        "cost_source": "tool",
    });
    let read = |value: String| {
        fs::write(root.join("usage.json"), value).unwrap();
        read_usage(root)
    };
    let with_extra = serde_json::json!({
        "tokens_in": 9,
        "tokens_out": 2,
        "tokens_cached": 0,
        "cost_usd": 0.5,
        "cost_source": "tool",
        "extra": "x",
    });
    assert_eq!(read(with_extra.to_string()), full.as_object().cloned());
    assert_eq!(
        read(serde_json::json!({"tokens_in": 9, "tokens_out": null, "cost_usd": 1.0}).to_string()),
        serde_json::json!({"tokens_in": 9}).as_object().cloned()
    );
    let bad = [
        String::new(),
        "[]".to_string(),
        "{".to_string(),
        "[".repeat(4000),
        serde_json::json!({"tokens_in": -1}).to_string(),
        serde_json::json!({"tokens_in": true}).to_string(),
        serde_json::json!({"tokens_in": "9"}).to_string(),
        r#"{"cost_usd": NaN, "cost_source": "tool"}"#.to_string(),
        serde_json::json!({"cost_usd": 1, "cost_source": "A b"}).to_string(),
        " ".repeat(5000),
    ];
    for value in bad {
        assert!(read(value.clone()).is_none(), "{value:?}");
    }
    fs::remove_file(root.join("usage.json")).unwrap();
    let real = root.join("real");
    fs::write(&real, full.to_string()).unwrap();
    symlink(&real, root.join("usage.json")).unwrap();
    assert_eq!(read_usage(root), None);
}

// ------------------------------------------------------------------ helpers and settings

#[test]
fn test_e1_every_command_runs_and_one_failure_fails_the_check() {
    let cases: [(&[&str], i32, &str); 5] = [
        (&["echo a >> log", "echo b >> log"], 0, "a\nb\n"),
        (&["echo a >> log; false", "echo b >> log"], 1, "a\nb\n"),
        (&["exit 3", "echo b >> log"], 1, "b\n"),
        (&["echo a >> log", "false"], 1, "a\n"),
        (&["mkdir d && cd d", "echo b >> log # note"], 0, "b\n"),
    ];
    for (commands, code, ran) in cases {
        let tmp = tempfile::tempdir().unwrap();
        let commands: Vec<String> = commands.iter().map(|c| c.to_string()).collect();
        let joined = join_commands(&commands);
        let status = Command::new("sh")
            .arg("-c")
            .arg(&joined)
            .current_dir(tmp.path())
            .status()
            .unwrap();
        assert_eq!(status.code(), Some(code), "{joined}");
        assert_eq!(fs::read_to_string(tmp.path().join("log")).unwrap(), ran);
    }
}

#[test]
fn test_e1_node_modules_paths_are_installed_package_paths() {
    for path in [
        "node_modules/@vitejs/plugin-react/index.js",
        "web/src/node_modules/x/index.js",
        "web/node_modules",
    ] {
        assert_eq!(
            installed_package_paths(&[path.to_string()]),
            vec![path.to_string()],
            "{path}"
        );
    }
    assert!(
        installed_package_paths(&["src/a.ts".to_string(), "mynode_modules/x.js".to_string()])
            .is_empty()
    );
}

#[test]
fn test_check_base_cache_round_trip_permissions_and_bad_files() {
    let tmp = tempfile::tempdir().unwrap();
    let state = tmp.path();
    let names = vec!["calc::a".to_string(), "calc::b".to_string()];
    assert_eq!(load_check_base(state, "repo", "base", "cfg"), None);
    save_check_base(state, "repo", "base", "cfg", &names).unwrap();
    assert_eq!(
        load_check_base(state, "repo", "base", "cfg"),
        Some(names.clone())
    );

    let dir = state.join(CHECK_BASE_DIR);
    assert_eq!(
        fs::metadata(&dir).unwrap().permissions().mode() & 0o777,
        0o700
    );
    let files: Vec<PathBuf> = fs::read_dir(&dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .collect();
    assert_eq!(files.len(), 1);
    assert_eq!(
        fs::metadata(&files[0]).unwrap().permissions().mode() & 0o777,
        0o600
    );
    // overwrite is atomic: still one file, no temp leftovers
    save_check_base(state, "repo", "base", "cfg", &["calc::a".into()]).unwrap();
    let after: Vec<PathBuf> = fs::read_dir(&dir)
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .collect();
    assert_eq!(after.len(), 1);
    assert_eq!(
        load_check_base(state, "repo", "base", "cfg"),
        Some(vec!["calc::a".to_string()])
    );

    // wrong key: other repo, base or config SHA is a miss
    assert_eq!(load_check_base(state, "other", "base", "cfg"), None);
    assert_eq!(load_check_base(state, "repo", "other", "cfg"), None);
    assert_eq!(load_check_base(state, "repo", "base", "other"), None);
    // damaged file
    fs::write(&files[0], b"{not json").unwrap();
    assert_eq!(load_check_base(state, "repo", "base", "cfg"), None);
    // wrong-key content inside the right file name
    let wrong = serde_json::json!({
        "repo": "other", "base_sha": "base", "config_sha": "cfg", "names": ["calc::a"],
    })
    .to_string();
    fs::write(&files[0], wrong).unwrap();
    assert_eq!(load_check_base(state, "repo", "base", "cfg"), None);
    // an empty name is damage
    let blank = serde_json::json!({
        "repo": "repo", "base_sha": "base", "config_sha": "cfg", "names": [""],
    })
    .to_string();
    fs::write(&files[0], blank).unwrap();
    assert_eq!(load_check_base(state, "repo", "base", "cfg"), None);
    // symlink is not read
    let real = tmp.path().join("real.json");
    fs::write(
        &real,
        r#"{"repo":"repo","base_sha":"base","config_sha":"cfg","names":["x"]}"#,
    )
    .unwrap();
    fs::remove_file(&files[0]).unwrap();
    symlink(&real, &files[0]).unwrap();
    assert_eq!(load_check_base(state, "repo", "base", "cfg"), None);
}

#[test]
fn test_check_base_names_are_sorted_on_save_and_on_load() {
    let tmp = tempfile::tempdir().unwrap();
    let names = ["z::1".to_string(), "a::1".to_string()];
    save_check_base(tmp.path(), "r", "b", "c", &names).unwrap();
    let dir = tmp.path().join(CHECK_BASE_DIR);
    let file = fs::read_dir(dir).unwrap().next().unwrap().unwrap().path();
    let text = fs::read_to_string(&file).unwrap();
    assert!(text.contains(r#"["a::1","z::1"]"#), "{text}");
    fs::write(
        &file,
        text.replace(r#"["a::1","z::1"]"#, r#"["z::1","a::1"]"#),
    )
    .unwrap();
    assert_eq!(
        load_check_base(tmp.path(), "r", "b", "c").unwrap(),
        ["a::1", "z::1"]
    );
}

#[test]
fn test_command_times_script_and_untrusted_reader() {
    let tmp = tempfile::tempdir().unwrap();
    let results = tmp.path().join("results");
    fs::create_dir(&results).unwrap();
    let commands: Vec<String> = ["echo a >> log", "false", "echo c >> log"]
        .iter()
        .map(|c| c.to_string())
        .collect();
    let joined = join_commands(&commands).replace("/results/", &format!("{}/", results.display()));
    let status = Command::new("sh")
        .arg("-c")
        .arg(&joined)
        .current_dir(tmp.path())
        .status()
        .unwrap();
    assert_eq!(status.code(), Some(1));
    assert_eq!(
        fs::read_to_string(tmp.path().join("log")).unwrap(),
        "a\nc\n"
    );
    let times = read_command_times(&results);
    assert_eq!(
        times.iter().map(|(index, _)| *index).collect::<Vec<_>>(),
        vec![1, 2, 3]
    );
    assert!(times.iter().all(|(_, seconds)| *seconds >= 0));

    // finished commands survive a kill: the second command never returns
    let results = tmp.path().join("killed-results");
    fs::create_dir(&results).unwrap();
    let commands: Vec<String> = ["echo a >> log2", "sleep 30"]
        .iter()
        .map(|c| c.to_string())
        .collect();
    let joined = join_commands(&commands).replace("/results/", &format!("{}/", results.display()));
    let mut child = Command::new("perl")
        .args(["-e", "setpgrp(0,0); exec @ARGV", "sh", "-c", &joined])
        .current_dir(tmp.path())
        .spawn()
        .unwrap();
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
    loop {
        if !read_command_times(&results).is_empty() {
            break;
        }
        assert!(
            std::time::Instant::now() < deadline,
            "first command time missing"
        );
        std::thread::sleep(std::time::Duration::from_millis(20));
    }
    let _ = Command::new("kill")
        .args(["-9", &format!("-{}", child.id())])
        .status();
    let _ = child.wait();
    let times = read_command_times(&results);
    assert_eq!(times.len(), 1);
    assert_eq!(times[0].0, 1);

    // bad, oversized, symlinked and missing timing files never fail a read
    assert_eq!(parse_command_times(b"1 5\n2 7\n"), vec![(1, 5), (2, 7)]);
    assert_eq!(parse_command_times(b"1024 0"), vec![(1024, 0)]);
    assert_eq!(parse_command_times(b""), Vec::new());
    // one wrong line makes the file unusable, as in the Python runner
    let too_long = format!("1 {}\n", "9".repeat(19));
    for data in [
        "1025 3\n",
        "0 1\n1 2\n",
        "1 5\n2 7\nx 3\n",
        "1 5\n3 -1\n",
        "1  2\n",
        "1 2\n\n",
        "1 5\r2 7\n",
        "1 5\r\n",
        "4 9 extra\n",
        "5\n",
        "6 4.5\n",
        &too_long,
    ] {
        assert_eq!(parse_command_times(data.as_bytes()), Vec::new(), "{data:?}");
    }
    let bad_dir = tmp.path().join("bad");
    fs::create_dir(&bad_dir).unwrap();
    fs::write(bad_dir.join(COMMAND_TIMES_NAME), b"junk\n1 two\n").unwrap();
    assert_eq!(read_command_times(&bad_dir), Vec::new());
    fs::write(
        bad_dir.join(COMMAND_TIMES_NAME),
        vec![b'1'; MAX_COMMAND_TIMES_BYTES + 1],
    )
    .unwrap();
    assert_eq!(read_command_times(&bad_dir), Vec::new());
    fs::remove_file(bad_dir.join(COMMAND_TIMES_NAME)).unwrap();
    symlink(
        tmp.path().join("real.json"),
        bad_dir.join(COMMAND_TIMES_NAME),
    )
    .unwrap();
    assert_eq!(read_command_times(&bad_dir), Vec::new());
    assert_eq!(read_command_times(&tmp.path().join("missing")), Vec::new());
}

#[test]
fn test_killed_at_deadline_rule() {
    assert!(killed_at_deadline(137, 100.0, 102.0));
    assert!(killed_at_deadline(137, 102.0, 102.0));
    assert!(!killed_at_deadline(137, 99.9, 102.0));
    assert!(!killed_at_deadline(143, 102.0, 102.0));
}

#[test]
fn test_e1_settings_that_steer_the_web_checks_are_put_back() {
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR"));
    let config_path = manifest.join("../../modules/repos/vetaos.toml");
    let config = parse_check_config(&fs::read(&config_path).unwrap()).unwrap();
    for path in [
        "web/eslint.config.js",
        "web/tsconfig.json",
        "web/stylelint.config.mjs",
        "web/.stylelintignore",
        "web/vite.config.ts",
        "web/vite.config.js",
        "web/vite.config.mjs",
        "runner/pytest.toml",
        ".pytest.toml",
        "web/package.json",
        "web/src/package.json",
        "package.json",
    ] {
        assert!(matches_tests(path, &config.tests), "{path}");
    }
}
