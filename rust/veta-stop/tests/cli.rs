//! Runs the real program against a fake `docker` script. Each container is one file: state|name|role|run id.
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

const FAKE: &str = r#"#!/bin/sh
cd "$FAKE_DIR" || exit 9
echo "$*" >> calls
[ -e hang ] && exec sleep 60
[ -e down ] && { echo "Cannot connect to the Docker daemon" >&2; exit 1; }
verb=$1; shift
case "$verb" in
ps)
  echo x >> looks
  # "late" shows up at the fourth look, right after one clean look
  [ -e late ] && [ "$(wc -l < looks)" -ge 4 ] && mv late "c/$(printf 'e%.0s' 1 2 3 4 5 6 7 8 9 10 11 12)"
  for f in c/*; do [ -e "$f" ] && echo "${f#c/}|$(cat "$f")"; done
  exit 0 ;;
stop|kill|rm)
  for id in "$@"; do
    [ -e "c/$id" ] || continue
    case "$verb:$(cat "c/$id")" in
      stop:*ignores-stop*|*:*immortal*) echo "cannot $verb $id" >&2; bad=1 ;;
      stop:created*|kill:created*) bad=1 ;;
      *) rm "c/$id" ;;
    esac
  done
  exit ${bad:-0} ;;
esac
exit 9
"#;

struct Fake(PathBuf);

impl Fake {
    fn new(name: &str) -> Self {
        let dir = Path::new(env!("CARGO_TARGET_TMPDIR")).join(name);
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("c")).unwrap();
        fs::create_dir_all(dir.join("state/runs")).unwrap();
        fs::write(dir.join("docker"), FAKE).unwrap();
        fs::set_permissions(dir.join("docker"), fs::Permissions::from_mode(0o755)).unwrap();
        Fake(dir)
    }
    fn container(&self, digit: char, line: &str) {
        fs::write(self.0.join("c").join(digit.to_string().repeat(12)), line).unwrap();
    }
    fn alive(&self) -> usize {
        fs::read_dir(self.0.join("c")).unwrap().count()
    }
    fn calls(&self) -> String {
        fs::read_to_string(self.0.join("calls")).unwrap_or_default()
    }
    fn marked(&self) -> bool {
        self.0.join("state/STOP").is_file()
    }
    fn run_in(&self, state: &str, args: &[&str]) -> Output {
        Command::new(env!("CARGO_BIN_EXE_veta-stop"))
            .args(args)
            .env("PATH", format!("{}:/usr/bin:/bin", self.0.display()))
            .env("FAKE_DIR", &self.0)
            .env("VETA_RUNNER_STATE_DIR", self.0.join(state))
            .output()
            .unwrap()
    }
    fn run(&self) -> (Option<i32>, serde_json::Value, String) {
        let out = self.run_in("state", &[]);
        let json = serde_json::from_slice(&out.stdout).unwrap();
        (
            out.status.code(),
            json,
            String::from_utf8(out.stderr).unwrap(),
        )
    }
}

#[test]
fn ends_every_run_container_and_leaves_the_marker() {
    let fake = Fake::new("all");
    fake.container('a', "running|veta-harness-1|harness|r1");
    fake.container('b', "running|veta-proxy-1|proxy|r1");
    fake.container('c', "paused|veta-check-1|check|r2");
    fake.container('d', "created|veta-harness-2|harness|r3");
    let (code, json, text) = fake.run();
    assert_eq!(
        (code, fake.alive(), fake.marked()),
        (Some(0), 0, true),
        "{json} {text}"
    );
    assert_eq!(json["ok"], true);
    assert_eq!(json["stopped"].as_array().unwrap().len(), 4);
    assert!(text.contains("All VetaOS runs are stopped"));
    // a second use with the marker in place is fine
    assert_eq!(fake.run().0, Some(0));
}

#[test]
fn never_touches_a_container_that_is_not_a_run_container() {
    let fake = Fake::new("others");
    // the fake does not filter, so the program itself must refuse these
    fake.container('a', "running|postgres||");
    fake.container('b', "running|other|harness|");
    fake.container('c', "exited|veta-harness-0|harness|r0");
    let (code, json, _) = fake.run();
    assert_eq!((code, fake.alive()), (Some(0), 3), "{json}");
    let calls = fake.calls();
    assert!(calls.contains("--filter label=vetaos.run_id"));
    assert!(calls.lines().all(|call| call.starts_with("ps ")), "{calls}");
}

#[test]
fn an_unknown_role_is_named_but_not_touched() {
    let fake = Fake::new("role");
    fake.container('a', "running|mystery|engine|r1");
    let (code, json, text) = fake.run();
    assert_eq!((code, fake.alive()), (Some(1), 1));
    assert_eq!(json["not_touched"][0], "mystery");
    assert!(text.contains("mystery"));
}

#[test]
fn kills_a_container_that_ignores_stop() {
    let fake = Fake::new("ignores");
    fake.container('a', "running|ignores-stop|harness|r1");
    assert_eq!(fake.run().0, Some(0));
    assert_eq!(fake.alive(), 0);
    let calls = fake.calls();
    assert!(calls.find("stop -t 5").unwrap() < calls.find("kill aaaaaaaaaaaa").unwrap());
}

#[test]
fn catches_a_container_that_appears_after_a_clean_look() {
    let fake = Fake::new("late");
    // looks: 1 sees it, 2 is the look after stop, 3 is clean, 4 finds the late one
    fake.container('a', "running|veta-harness-1|harness|r1");
    fs::write(fake.0.join("late"), "running|veta-harness-late|harness|r9").unwrap();
    let (code, json, _) = fake.run();
    assert_eq!((code, fake.alive()), (Some(0), 0));
    assert_eq!(json["stopped"].as_array().unwrap().len(), 2, "{json}");
}

#[test]
fn names_what_is_still_alive() {
    let fake = Fake::new("partial");
    fake.container('a', "running|immortal|harness|r1");
    fake.container('b', "running|veta-proxy-1|proxy|r1");
    let (code, json, text) = fake.run();
    assert_eq!((code, fake.alive(), fake.marked()), (Some(1), 1, true));
    assert_eq!(json["still_alive"], serde_json::json!(["immortal"]));
    assert_eq!(json["stopped"], serde_json::json!(["veta-proxy-1"]));
    assert!(text.contains("NOT ALL STOPPED: still alive: immortal"));
}

#[test]
fn docker_down_or_silent_is_a_failure_with_the_marker_left() {
    for mode in ["down", "hang"] {
        let fake = Fake::new(mode);
        fs::write(fake.0.join(mode), "").unwrap();
        let (code, json, text) = fake.run();
        assert_eq!((code, fake.marked()), (Some(1), true), "{mode}");
        assert!(json["docker_error"].is_string());
        assert!(text.contains("NOT PROVEN STOPPED"));
    }
}

#[test]
fn a_wrong_state_folder_still_ends_runs_but_fails() {
    let fake = Fake::new("nostate");
    fake.container('a', "running|veta-harness-1|harness|r1");
    let out = fake.run_in("elsewhere", &[]);
    assert_eq!((out.status.code(), fake.alive()), (Some(1), 0));
    assert!(String::from_utf8_lossy(&out.stderr).contains("CAN STILL START NEW RUNS"));
}

#[test]
fn an_argument_never_stops_anything() {
    let fake = Fake::new("help");
    fake.container('a', "running|veta-harness-1|harness|r1");
    let out = fake.run_in("state", &["--help"]);
    assert_eq!((out.status.code(), fake.marked()), (Some(2), false));
    assert_eq!(fake.calls(), "");
}
