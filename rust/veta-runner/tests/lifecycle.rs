//! Slice (d) lifecycle cases with a fake docker program and a recording engine.
use std::collections::VecDeque;
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tempfile::TempDir;

use veta_runner::config::{Config, GIB, MIB};
use veta_runner::engine::{EngineApi, MAX_BODY_BYTES, NetworkError, encode_body, split_event_data};
use veta_runner::lifecycle::{Run, Runner, owner_label};
use veta_runner::memory::claim_allowance;

fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

#[derive(Default)]
struct FakeState {
    claims: VecDeque<Value>,
    heartbeats: VecDeque<Value>,
    finish_statuses: VecDeque<u16>,
    claim_calls: usize,
    finish_payloads: Vec<Value>,
    event_payloads: Vec<Value>,
    heartbeat_payloads: Vec<Value>,
}

#[derive(Clone)]
struct FakeEngine {
    state: Arc<Mutex<FakeState>>,
}

impl FakeEngine {
    fn new() -> FakeEngine {
        FakeEngine {
            state: Arc::new(Mutex::new(FakeState::default())),
        }
    }

    fn push_claim(&self, meta: Value) {
        self.state.lock().unwrap().claims.push_back(meta);
    }

    fn push_heartbeat(&self, body: Value) {
        self.state.lock().unwrap().heartbeats.push_back(body);
    }

    fn push_finish_status(&self, status: u16) {
        self.state.lock().unwrap().finish_statuses.push_back(status);
    }

    fn finish_payloads(&self) -> Vec<Value> {
        self.state.lock().unwrap().finish_payloads.clone()
    }

    fn claim_calls(&self) -> usize {
        self.state.lock().unwrap().claim_calls
    }

    fn events_text(&self) -> String {
        self.state
            .lock()
            .unwrap()
            .event_payloads
            .iter()
            .filter_map(|payload| payload.get("events").and_then(Value::as_array))
            .flatten()
            .map(|event| {
                format!(
                    "{} {}",
                    event.get("type").and_then(Value::as_str).unwrap_or(""),
                    event.get("data").and_then(Value::as_str).unwrap_or("")
                )
            })
            .collect::<Vec<_>>()
            .join("")
    }
}

impl EngineApi for FakeEngine {
    fn claim(
        &self,
        _runner_id: &str,
        _allow_child: bool,
        _allow_lead: bool,
    ) -> Result<(u16, Value), NetworkError> {
        let mut guard = self.state.lock().unwrap();
        guard.claim_calls += 1;
        let run = guard.claims.pop_front().unwrap_or(Value::Null);
        Ok((200, json!({"run": run})))
    }

    fn heartbeat(
        &self,
        runner_id: &str,
        runs: &[(String, String)],
        accounts: Option<&std::collections::BTreeMap<String, String>>,
    ) -> Result<(u16, Value), NetworkError> {
        let mut guard = self.state.lock().unwrap();
        let entries: Vec<Value> = runs
            .iter()
            .map(|(run_id, container)| json!({"run_id": run_id, "container": container}))
            .collect();
        let mut payload = json!({"runner_id": runner_id, "runs": entries});
        if let Some(accounts) = accounts {
            payload["accounts"] = json!(accounts);
        }
        guard.heartbeat_payloads.push(payload);
        let body = guard
            .heartbeats
            .pop_front()
            .unwrap_or_else(|| json!({"stop": [], "gone": []}));
        Ok((200, body))
    }

    fn events(
        &self,
        _run_id: &str,
        _runner_id: &str,
        batch: &[(&str, &str)],
    ) -> Result<(u16, Value), NetworkError> {
        let events: Vec<Value> = batch
            .iter()
            .map(|(kind, data)| json!({"type": kind, "data": data}))
            .collect();
        self.state
            .lock()
            .unwrap()
            .event_payloads
            .push(json!({"events": events}));
        Ok((200, json!({})))
    }

    fn finish(&self, _run_id: &str, payload: &Value) -> Result<(u16, Value), NetworkError> {
        let mut guard = self.state.lock().unwrap();
        guard.finish_payloads.push(payload.clone());
        let status = guard.finish_statuses.pop_front().unwrap_or(200);
        Ok((status, json!({})))
    }
}

struct World {
    tmp: TempDir,
    engine: FakeEngine,
    state_dir: PathBuf,
    modules: PathBuf,
    repo_base: PathBuf,
    fake_state: PathBuf,
    docker_script: PathBuf,
    base_sha: String,
}

impl World {
    fn new() -> World {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().to_path_buf();
        let state_dir = root.join("state");
        let modules = root.join("modules");
        let repo_base = root.join("repos");
        let fake_state = root.join("docker-state");
        for folder in [&state_dir, &modules.join("fake"), &repo_base, &fake_state] {
            fs::create_dir_all(folder).unwrap();
        }
        let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fake_docker.py");
        let docker_script = root.join("docker");
        fs::write(
            &docker_script,
            format!(
                "#!/bin/sh\nFAKE_DOCKER_STATE='{}' exec python3 '{}' \"$@\"\n",
                fake_state.display(),
                script.display()
            ),
        )
        .unwrap();
        fs::set_permissions(&docker_script, fs::Permissions::from_mode(0o755)).unwrap();
        let digest = format!("sha256:{}", "ab".repeat(32));
        fs::write(
            modules.join("fake/module.toml"),
            format!(
                "version = \"test-1\"\nimage = \"{digest}\"\n\
                 command = [\"python\", \"/opt/fake/harness.py\"]\n\n\
                 [limits]\nmemory = \"256m\"\n\n\
                 [login]\ncredential_file = \".fake/creds.json\"\naccount_field = \"account\"\n\n\
                 [network]\nhosts = [\"registry.example.test\"]\n"
            ),
        )
        .unwrap();
        let creds = state_dir.join("creds/fake/.fake/creds.json");
        fs::create_dir_all(creds.parent().unwrap()).unwrap();
        fs::write(&creds, r#"{"account": "account@example.com", "n": 0}"#).unwrap();
        let base_sha = make_repo(&repo_base);
        World {
            tmp,
            engine: FakeEngine::new(),
            state_dir,
            modules,
            repo_base,
            fake_state,
            docker_script,
            base_sha,
        }
    }

    fn config(&self, patch: Value) {
        let path = self.fake_state.join("config.json");
        let mut current: Value = fs::read_to_string(&path)
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_else(|| json!({}));
        if let (Some(target), Some(source)) = (current.as_object_mut(), patch.as_object()) {
            for (key, value) in source {
                target.insert(key.clone(), value.clone());
            }
        }
        fs::write(path, current.to_string()).unwrap();
    }

    fn runner(&self, webgate: Option<(&str, &Path)>) -> Runner {
        let config = Config {
            engine_url: "http://127.0.0.1:1".into(),
            token: "test-token".into(),
            modules_dir: self.modules.to_string_lossy().into_owned(),
            state_dir: self.state_dir.to_string_lossy().into_owned(),
            repo_base: self.repo_base.to_string_lossy().into_owned(),
            heartbeat_s: 0.05,
            claim_s: 0.05,
            proxy_engine_url: Some("http://127.0.0.1:8000".into()),
            webgate_url: webgate.map(|(url, _)| url.to_string()),
            webgate_passes: webgate.map(|(_, passes)| passes.to_string_lossy().into_owned()),
        };
        let mut runner = Runner::new(config).unwrap();
        runner.client = Arc::new(self.engine.clone());
        runner.docker_program = self.docker_script.to_string_lossy().into_owned();
        runner.mem_available_override = Some(64 * GIB);
        runner
    }

    fn meta(&self, run_id: &str, extra: Value) -> Value {
        let mut meta = json!({
            "run_id": run_id,
            "harness": "fake",
            "repo": "fixture",
            "base_sha": self.base_sha,
            "deadline_at": "2099-01-01T00:00:00Z",
            "paths": ["src/"],
            "task": "t",
            "pass": "p",
            "account": "account@example.com",
        });
        if let Some(map) = extra.as_object() {
            for (key, value) in map {
                meta[key] = value.clone();
            }
        }
        meta
    }

    fn calls(&self) -> Vec<Vec<String>> {
        let Ok(text) = fs::read_to_string(self.fake_state.join("calls.jsonl")) else {
            return Vec::new();
        };
        text.lines()
            .filter_map(|line| serde_json::from_str::<Vec<String>>(line).ok())
            .collect()
    }
}

async fn wait_until(what: &str, timeout: f64, mut check: impl FnMut() -> bool) {
    let deadline = Instant::now() + Duration::from_secs_f64(timeout);
    while Instant::now() < deadline {
        if check() {
            return;
        }
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    panic!("timed out waiting for {what}");
}

fn make_repo(repo_base: &Path) -> String {
    let repo = repo_base.join("fixture");
    fs::create_dir_all(repo.join("src")).unwrap();
    fs::create_dir_all(repo.join("tests")).unwrap();
    fs::write(repo.join("src/a.txt"), "a\n").unwrap();
    fs::write(repo.join("README.md"), "r\n").unwrap();
    fs::write(repo.join("tests/test_old.py"), "old\n").unwrap();
    fs::write(repo.join("tests/run_tests.py"), "x\n").unwrap();
    let digest = format!("sha256:{}", "ab".repeat(32));
    fs::create_dir_all(repo.join("modules/repos")).unwrap();
    fs::write(
        repo.join("modules/repos/fixture.toml"),
        format!(
            "[repo]\nhosts = []\n\n[check]\nimage = \"{digest}\"\n\
             commands = [\"python tests/run_tests.py\"]\n\
             results = [\"/results/junit.xml\"]\ntests = [\"tests/\"]\n"
        ),
    )
    .unwrap();
    let git = ["-c", "user.name=t", "-c", "user.email=t@example.invalid"];
    let run = |args: &[&str]| {
        let output = Command::new("git")
            .args(git)
            .arg("-C")
            .arg(&repo)
            .args(args)
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "git {args:?}: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8_lossy(&output.stdout).into_owned()
    };
    let output = Command::new("git")
        .args(git)
        .args(["init", "-q", "-b", "main"])
        .arg(&repo)
        .output()
        .unwrap();
    assert!(output.status.success());
    run(&["add", "."]);
    run(&["commit", "-qm", "base"]);
    run(&["rev-parse", "HEAD"]).trim().to_string()
}

fn make_patch(repo_base: &Path, tmp: &Path, changes: &[(&str, &str)]) -> String {
    let work = tmp.join(format!("patchwork-{}", changes.len()));
    let _ = fs::remove_dir_all(&work);
    let output = Command::new("git")
        .args(["clone", "-q"])
        .arg(repo_base.join("fixture"))
        .arg(&work)
        .output()
        .unwrap();
    assert!(output.status.success());
    for (rel, text) in changes {
        let path = work.join(rel);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }
    let git = ["-c", "user.name=t", "-c", "user.email=t@example.invalid"];
    let output = Command::new("git")
        .args(git)
        .arg("-C")
        .arg(&work)
        .args(["add", "-A"])
        .output()
        .unwrap();
    assert!(output.status.success());
    let output = Command::new("git")
        .args(git)
        .arg("-C")
        .arg(&work)
        .args(["diff", "--cached", "--no-color"])
        .output()
        .unwrap();
    assert!(output.status.success());
    String::from_utf8(output.stdout).unwrap()
}

async fn claim_and_wait(runner: &Arc<Runner>, engine: &FakeEngine, meta: Value) -> Value {
    engine.push_claim(meta);
    runner.maybe_claim().await.unwrap();
    wait_until("finish", 20.0, || !engine.finish_payloads().is_empty()).await;
    engine.finish_payloads()[0].clone()
}

#[test]
fn test_event_split_memory_and_owner_label() {
    let short = "hello";
    assert_eq!(split_event_data(short, 8192), vec![short.to_string()]);
    let line = "x".repeat(20000);
    let chunks = split_event_data(&line, 8192);
    assert_eq!(chunks.concat(), line);
    assert!(chunks.iter().all(|chunk| chunk.len() <= 8192));
    let mixed = "é".repeat(5000);
    let chunks = split_event_data(&mixed, 8192);
    assert_eq!(chunks.concat(), mixed);
    assert!(chunks.iter().all(|chunk| chunk.len() <= 8192));

    let limit = 1536 * MIB;
    assert_eq!(claim_allowance(2 * GIB + limit, limit, 0), (true, false));
    assert_eq!(
        claim_allowance(2 * GIB + limit - 1, limit, 0),
        (false, false)
    );
    assert_eq!(claim_allowance(2 * GIB + 2 * limit, limit, 0), (true, true));
    assert_eq!(
        claim_allowance(2 * GIB + 2 * limit - 1, limit, 0),
        (true, false)
    );

    let tmp = tempfile::tempdir().unwrap();
    let first = owner_label(&tmp.path().join("state"));
    assert_eq!(first, owner_label(&tmp.path().join("state")));
    assert_ne!(first, owner_label(&tmp.path().join("other")));
    assert!(first.starts_with("vetaos.runner="));
    assert_eq!(first.len(), "vetaos.runner=".len() + 16);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_a_run_is_one_container_reports_success_and_tears_down() {
    let world = World::new();
    world.config(json!({"harness_files": {"src/new.txt": "inside\n"}}));
    let runner = Arc::new(world.runner(None));
    let meta = world.meta("ok-run", json!({}));
    let payload = claim_and_wait(&runner, &world.engine, meta).await;
    assert_eq!(payload["outcome"], "succeeded");
    let patch = payload["patch"].as_str().unwrap();
    assert!(patch.contains("src/new.txt") && patch.contains("+inside"));
    assert_eq!(payload["patch_sha256"], sha256_hex(patch.as_bytes()));
    wait_until("teardown", 5.0, || {
        !world.state_dir.join("runs/ok-run").exists()
    })
    .await;
    let owner = owner_label(&world.state_dir);
    let calls = world.calls();
    let harness = calls
        .iter()
        .find(|call| {
            call.first().map(String::as_str) == Some("run")
                && call.iter().any(|arg| arg == "vetaos.role=harness")
        })
        .expect("harness run");
    assert!(harness.contains(&"vetaos.run_id=ok-run".to_string()));
    assert!(
        harness.contains(&owner),
        "owner label on harness {harness:?}"
    );
    assert!(harness.iter().any(|arg| arg == "no-new-privileges"));
    let proxy = calls
        .iter()
        .find(|call| {
            call.first().map(String::as_str) == Some("run")
                && call.iter().any(|arg| arg == "vetaos.role=proxy")
        })
        .expect("proxy run");
    assert!(proxy.contains(&owner), "owner label on proxy");
    assert!(proxy.contains(&"PROXY_ENGINE_URL=http://127.0.0.1:8000".to_string()));
    let network = calls
        .iter()
        .find(|call| {
            call.first().map(String::as_str) == Some("network")
                && call.get(1).map(String::as_str) == Some("create")
        })
        .expect("network create");
    assert!(network.contains(&owner));
    assert!(network.contains(&"vetaos.run_id=ok-run".to_string()));
    let removed: Vec<&String> = calls
        .iter()
        .filter(|call| call.starts_with(&["rm".to_string(), "-f".to_string()]))
        .map(|call| &call[2])
        .collect();
    assert!(removed.iter().any(|id| id.starts_with("harness-")));
    assert!(removed.iter().any(|id| id.starts_with("proxy-")));
    assert!(
        calls
            .iter()
            .any(|call| call.starts_with(&["network".to_string(), "rm".to_string()]))
    );
    let events = world.engine.events_text();
    assert!(events.contains("container_started") || events.contains("container"));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_report_run_gets_a_pass_and_the_line_is_removed() {
    let world = World::new();
    let passes = world.tmp.path().join("passes");
    let existing = format!("other-run {}\n", "a".repeat(64));
    fs::write(&passes, &existing).unwrap();
    world.config(json!({
        "harness_files": {"src/new.txt": "inside\n"},
        "passes_path": passes.to_string_lossy(),
    }));
    let runner = Arc::new(world.runner(Some(("http://127.0.0.1:7819", &passes))));
    let report_pass = ["secret", "pass", "value-1234567890"].join("-");
    let meta = world.meta(
        "wg-ok",
        json!({"request_kind": "report", "pass": report_pass}),
    );
    let payload = claim_and_wait(&runner, &world.engine, meta).await;
    assert_eq!(payload["outcome"], "succeeded");
    let captured: Value =
        serde_json::from_str(&fs::read_to_string(world.fake_state.join("captured.json")).unwrap())
            .unwrap();
    let webgate_pass = captured["webgate_pass"].as_str().unwrap();
    assert!(webgate_pass.len() >= 32);
    assert_eq!(captured["webgate_url"], "http://127.0.0.1:7819");
    let pass_line = format!("wg-ok {}\n", sha256_hex(webgate_pass.as_bytes()));
    let seen_passes = captured["passes"].as_str().unwrap();
    assert_eq!(seen_passes, format!("{existing}{pass_line}"));
    assert!(!seen_passes.contains(webgate_pass));
    wait_until("line removal", 5.0, || {
        fs::read_to_string(&passes).unwrap_or_default() == existing
    })
    .await;
    let calls = world.calls();
    let proxy = calls
        .iter()
        .find(|call| call.iter().any(|arg| arg == "vetaos.role=proxy"))
        .unwrap();
    assert!(proxy.contains(&"PROXY_WEBGATE_URL=http://127.0.0.1:7819".to_string()));
    let harness = calls
        .iter()
        .find(|call| call.iter().any(|arg| arg == "vetaos.role=harness"))
        .unwrap();
    assert!(!harness.iter().any(|arg| arg.contains("WEBGATE")));
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_change_run_gets_no_pass() {
    let world = World::new();
    let passes = world.tmp.path().join("passes");
    let existing = format!("other-run {}\n", "c".repeat(64));
    fs::write(&passes, &existing).unwrap();
    world.config(json!({
        "harness_files": {"src/new.txt": "inside\n"},
        "passes_path": passes.to_string_lossy(),
    }));
    let runner = Arc::new(world.runner(Some(("http://127.0.0.1:7819", &passes))));
    let meta = world.meta("wg-change", json!({"request_kind": "change"}));
    let payload = claim_and_wait(&runner, &world.engine, meta).await;
    assert_eq!(payload["outcome"], "succeeded");
    let captured: Value =
        serde_json::from_str(&fs::read_to_string(world.fake_state.join("captured.json")).unwrap())
            .unwrap();
    assert!(captured.get("webgate_pass").is_none());
    assert!(captured.get("webgate_url").is_none());
    let calls = world.calls();
    let proxy = calls
        .iter()
        .find(|call| call.iter().any(|arg| arg == "vetaos.role=proxy"))
        .unwrap();
    assert!(!proxy.iter().any(|arg| arg.contains("PROXY_WEBGATE_URL")));
    assert_eq!(fs::read_to_string(&passes).unwrap(), existing);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_stop_marker_skips_claims_until_removed() {
    let world = World::new();
    let runner = Arc::new(world.runner(None));
    let marker = world.state_dir.join("STOP");
    fs::write(&marker, "").unwrap();
    runner.maybe_claim().await.unwrap();
    assert_eq!(world.engine.claim_calls(), 0);
    fs::remove_file(&marker).unwrap();
    runner.maybe_claim().await.unwrap();
    assert_eq!(world.engine.claim_calls(), 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_host_proof_blocks_harness_with_runner_error() {
    let world = World::new();
    world.config(json!({"hostproof_word": "refused"}));
    let runner = Arc::new(world.runner(None));
    let meta = world.meta("r-proof", json!({}));
    let payload = claim_and_wait(&runner, &world.engine, meta).await;
    assert_eq!(payload["outcome"], "failed");
    assert_eq!(payload["code"], "runner_error");
    wait_until("teardown", 5.0, || {
        !world.state_dir.join("runs/r-proof").exists()
    })
    .await;
    let calls = world.calls();
    assert!(
        !calls
            .iter()
            .any(|call| call.first().map(String::as_str) == Some("run")
                && call.iter().any(|arg| arg == "vetaos.role=harness")),
        "no harness container may start when the host answers"
    );
    let ready = calls
        .iter()
        .position(|call| call.first().map(String::as_str) == Some("exec") && call.len() == 5)
        .expect("proxy readiness probe");
    let proof = calls
        .iter()
        .position(|call| call.first().map(String::as_str) == Some("exec") && call.len() > 5)
        .expect("host proof probe");
    assert!(ready < proof);
    assert!(
        calls
            .iter()
            .any(|call| call.starts_with(&["rm".to_string(), "-f".to_string()]))
    );
    assert!(
        calls
            .iter()
            .any(|call| call.starts_with(&["network".to_string(), "rm".to_string()]))
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_out_of_scope_and_not_utf8_patches_fail() {
    let world = World::new();
    world.config(json!({"harness_files": {"README.md": "changed\n"}}));
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(&runner, &world.engine, world.meta("scope", json!({}))).await;
    assert_eq!(payload["outcome"], "failed");
    assert_eq!(payload["code"], "out_of_scope");
    assert!(payload["patch"].is_null());
    let evidence = world.state_dir.join("evidence/scope");
    assert!(evidence.join("container.log").is_file());
    let reason = fs::read_to_string(evidence.join("reason.txt")).unwrap();
    assert_eq!(reason.lines().next(), Some("out_of_scope"));

    let world = World::new();
    let non_utf8 = base64_encode(&[0xff, 0xfe, b'a']);
    world.config(json!({"harness_bytes": {"src/x.bin": non_utf8}}));
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(&runner, &world.engine, world.meta("utf8", json!({}))).await;
    assert_eq!(payload["outcome"], "failed");
    assert_eq!(payload["code"], "patch_not_utf8");
    assert!(payload["patch"].is_null());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_harness_mounts_exclude_git_host_and_set_git_optional_locks() {
    let world = World::new();
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(&runner, &world.engine, world.meta("mounts", json!({}))).await;
    assert_eq!(payload["outcome"], "succeeded", "{payload}");
    let calls = world.calls();
    let harness = calls
        .iter()
        .find(|call| {
            call.first().map(String::as_str) == Some("run")
                && call.iter().any(|arg| arg == "vetaos.role=harness")
        })
        .expect("harness run");
    let mut mounts = Vec::new();
    let mut env = Vec::new();
    let mut index = 0;
    while index + 1 < harness.len() {
        match harness[index].as_str() {
            "-v" => {
                mounts.push(harness[index + 1].clone());
                index += 2;
            }
            "-e" => {
                env.push(harness[index + 1].clone());
                index += 2;
            }
            _ => index += 1,
        }
    }
    assert!(
        !mounts.is_empty() && mounts.iter().all(|mount| !mount.contains("git-host")),
        "{mounts:?}"
    );
    assert!(
        env.iter().any(|item| item == "GIT_OPTIONAL_LOCKS=0"),
        "{env:?}"
    );
}

fn base64_encode(data: &[u8]) -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for chunk in data.chunks(3) {
        let b = [
            chunk[0],
            *chunk.get(1).unwrap_or(&0),
            *chunk.get(2).unwrap_or(&0),
        ];
        let triple = ((b[0] as u32) << 16) | ((b[1] as u32) << 8) | b[2] as u32;
        out.push(ALPHABET[((triple >> 18) & 63) as usize] as char);
        out.push(ALPHABET[((triple >> 12) & 63) as usize] as char);
        if chunk.len() > 1 {
            out.push(ALPHABET[((triple >> 6) & 63) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(ALPHABET[(triple & 63) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

fn junit(cases: &[(&str, &str, Option<&str>)]) -> String {
    let mut out = String::from("<testsuite>");
    for (classname, name, status) in cases {
        let inner = status.map(|tag| format!("<{tag}/>")).unwrap_or_default();
        out.push_str(&format!(
            r#"<testcase classname="{classname}" name="{name}">{inner}</testcase>"#
        ));
    }
    out.push_str("</testsuite>");
    out
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_check_run_succeeds_with_three_stages() {
    let world = World::new();
    let patch = make_patch(&world.repo_base, world.tmp.path(), &[("src/a.txt", "b\n")]);
    let pass = junit(&[("calc", "a", None), ("calc", "b", None)]);
    world.config(json!({
        "check_exits": [0, 0, 0],
        "junit": [pass, pass, pass],
    }));
    let meta = json!({
        "run_id": "check-ok",
        "harness": "check",
        "repo": "fixture",
        "base_sha": world.base_sha,
        "deadline_at": "2099-01-01T00:00:00Z",
        "paths": [],
        "task": "t",
        "pass": "p",
        "account": null,
        "patch": patch,
    });
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(&runner, &world.engine, meta).await;
    assert_eq!(payload["outcome"], "succeeded", "{payload}");
    assert!(payload["code"].is_null());
    assert_eq!(payload["patch_sha256"], sha256_hex(patch.as_bytes()));
    let report: Value = serde_json::from_str(payload["report"].as_str().unwrap()).unwrap();
    assert_eq!(report["stage"], "delivered");
    assert_eq!(report["failed"], json!([]));
    assert_eq!(report["changed_files"], json!(["src/a.txt"]));
    wait_until("teardown", 5.0, || {
        !world.state_dir.join("runs/check-ok").exists()
    })
    .await;
    let calls = world.calls();
    let check_runs: Vec<&Vec<String>> = calls
        .iter()
        .filter(|call| {
            call.first().map(String::as_str) == Some("run")
                && call.iter().any(|arg| arg == "vetaos.role=check")
        })
        .collect();
    assert_eq!(check_runs.len(), 2, "unchanged tests run one shared pass");
    for call in &check_runs {
        assert!(call.contains(&"none".to_string()));
        assert!(call.contains(&"ALL".to_string()));
        assert!(call.contains(&"no-new-privileges".to_string()));
        assert!(call.contains(&"10001:10001".to_string()));
        assert!(call.contains(&"timeout".to_string()));
        assert!(!call.iter().any(|arg| arg == "vetaos.role=harness"));
        assert_eq!(call[call.len() - 3..call.len() - 1], ["sh", "-c"]);
        let script = &call[call.len() - 1];
        assert!(script.contains("python tests/run_tests.py"));
        assert!(script.contains("/results/veta-command-times"));
    }
    let removed = calls
        .iter()
        .filter(|call| call.starts_with(&["rm".to_string(), "-f".to_string()]))
        .count();
    assert_eq!(removed, 2);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_check_run_tests_changed() {
    let world = World::new();
    let patch = make_patch(
        &world.repo_base,
        world.tmp.path(),
        &[("tests/test_old.py", "changed\n")],
    );
    let passed = junit(&[("calc", "a", None)]);
    let failed = junit(&[("calc", "a", None), ("calc", "b", Some("failure"))]);
    world.config(json!({
        "check_exits": [0, 1, 0],
        "junit": [junit(&[("calc", "a", None), ("calc", "b", None)]), failed, passed],
    }));
    let meta = json!({
        "run_id": "check-changed",
        "harness": "check",
        "repo": "fixture",
        "base_sha": world.base_sha,
        "deadline_at": "2099-01-01T00:00:00Z",
        "paths": [],
        "task": "t",
        "pass": "p",
        "account": null,
        "patch": patch,
    });
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(&runner, &world.engine, meta).await;
    assert_eq!(payload["outcome"], "failed", "{payload}");
    assert_eq!(payload["code"], "tests_changed");
    let report: Value = serde_json::from_str(payload["report"].as_str().unwrap()).unwrap();
    assert_eq!(report["stage"], "old_tests");
    assert_eq!(report["failed"], json!(["calc::b"]));
    assert_eq!(report["changed_test_files"], json!(["tests/test_old.py"]));
    let runs = world
        .calls()
        .iter()
        .filter(|call| {
            call.first().map(String::as_str) == Some("run")
                && call.iter().any(|arg| arg == "vetaos.role=check")
        })
        .count();
    assert_eq!(runs, 3, "changed tests need separate old and new passes");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_credential_is_copied_back_and_logs_are_redacted() {
    let world = World::new();
    let secret = format!("{}-{}", ["secret", "pass-value"].join("-"), "p".repeat(20));
    world.config(json!({
        "harness_files": {"src/new.txt": "inside\n"},
        "home_files": {".fake/creds.json": r#"{"account": "account@example.com", "n": 1}"#},
        "log_lines": [format!("line {secret} end"), "plain line"],
    }));
    let runner = Arc::new(world.runner(None));
    let meta = world.meta("redact", json!({"pass": secret}));
    let payload = claim_and_wait(&runner, &world.engine, meta).await;
    assert_eq!(payload["outcome"], "succeeded");
    let events = world.engine.events_text();
    assert!(events.contains("[secret]"), "events: {events}");
    assert!(!events.contains(&secret));
    let stored: Value = serde_json::from_str(
        &fs::read_to_string(world.state_dir.join("creds/fake/.fake/creds.json")).unwrap(),
    )
    .unwrap();
    assert_eq!(stored["n"], 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_finish_body_too_large_and_refusals() {
    let engine = FakeEngine::new();
    let tmp = tempfile::tempdir().unwrap();
    let config = Config {
        engine_url: "http://127.0.0.1:1".into(),
        token: "t".into(),
        modules_dir: tmp.path().join("modules").to_string_lossy().into_owned(),
        state_dir: tmp.path().join("state").to_string_lossy().into_owned(),
        repo_base: tmp.path().join("repos").to_string_lossy().into_owned(),
        heartbeat_s: 0.05,
        claim_s: 0.05,
        proxy_engine_url: Some("http://127.0.0.1:1".into()),
        webgate_url: None,
        webgate_passes: None,
    };
    let mut runner = Runner::new(config).unwrap();
    runner.client = Arc::new(engine.clone());
    let meta = |run_id: &str| {
        json!({
            "run_id": run_id, "harness": "fake", "repo": "fixture", "base_sha": "a".repeat(40),
            "deadline_at": "2099-01-01T00:00:00Z", "paths": ["src/"], "task": "t", "pass": "p",
        })
    };
    let run = Run::new(&meta("too-big")).unwrap();
    let patch = format!("+{}", "a".repeat(150_000));
    let report = "r".repeat(150_000);
    assert!(encode_body(&json!({"patch": patch})).len() < MAX_BODY_BYTES);
    runner
        .finish_until_done(
            &run,
            "succeeded",
            None,
            Some(0),
            Some(&patch),
            Some(&"a".repeat(64)),
            false,
            Some(&report),
            None,
        )
        .await;
    let payloads = engine.finish_payloads();
    assert_eq!(payloads.len(), 1);
    assert_eq!(payloads[0]["outcome"], "failed");
    assert_eq!(payloads[0]["code"], "report_too_large");
    assert!(payloads[0]["patch"].is_null());
    assert!(payloads[0]["patch_sha256"].is_null());
    assert!(payloads[0].get("report").is_none());

    let run = Run::new(&meta("retry-400")).unwrap();
    engine.push_finish_status(400);
    engine.push_finish_status(200);
    let result = runner
        .finish_until_done(
            &run,
            "failed",
            Some("check_failed"),
            Some(1),
            Some("patch"),
            Some(&"a".repeat(64)),
            false,
            Some("{}"),
            None,
        )
        .await;
    assert_eq!(result, Some(false));
    let payloads = engine.finish_payloads();
    let last_two = &payloads[payloads.len() - 2..];
    assert_eq!(last_two[1]["outcome"], "failed");
    assert_eq!(last_two[1]["code"], "runner_error");
    assert!(last_two[1]["patch"].is_null());
    assert!(last_two[1].get("report").is_none());

    let run = Run::new(&meta("drop-401")).unwrap();
    engine.push_finish_status(401);
    let result = runner
        .finish_until_done(
            &run,
            "succeeded",
            None,
            Some(0),
            None,
            None,
            false,
            None,
            None,
        )
        .await;
    assert_eq!(result, Some(false));
    assert_eq!(engine.finish_payloads().len(), 4);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_startup_recovery_removes_a_leftover_helper_and_an_empty_network() {
    let world = World::new();
    fs::write(world.fake_state.join("ps_output"), "cid-helper||||exited\n").unwrap();
    fs::write(
        world.fake_state.join("network_ls_output"),
        "net-1|run-crashed\n",
    )
    .unwrap();
    world.runner(None).recover_startup().await;
    let calls = world.calls();
    for expected in [["rm", "-f", "cid-helper"], ["network", "rm", "net-1"]] {
        assert!(calls.iter().any(|call| call == &expected), "{calls:?}");
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_a_renewed_login_left_private_is_opened_and_stored() {
    let world = World::new();
    let renewed = r#"{"account": "account@example.com", "n": 2}"#;
    world.config(json!({
        "home_files": {".fake/creds.json": renewed},
        "home_private": true,
    }));
    let runner = Arc::new(world.runner(None));
    claim_and_wait(&runner, &world.engine, world.meta("run-private", json!({}))).await;
    assert_eq!(
        fs::read_to_string(world.state_dir.join("creds/fake/.fake/creds.json")).unwrap(),
        renewed
    );
    let calls = world.calls();
    let helper = calls
        .iter()
        .find(|call| call.iter().any(|arg| arg == "/usr/bin/chmod"))
        .unwrap();
    assert!(
        helper
            .windows(2)
            .any(|pair| pair == ["--user", "10001:10001"])
    );
    assert_eq!(
        helper[helper.len() - 2..],
        ["/run-home/.fake", "/run-home/.fake/creds.json"]
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_startup_recovery_kills_removes_and_saves_evidence() {
    let world = World::new();
    let passes = world.tmp.path().join("passes");
    fs::write(
        &passes,
        format!("other-run {}\nold-run {}\n", "a".repeat(64), "b".repeat(64)),
    )
    .unwrap();
    fs::write(
        world.fake_state.join("ps_output"),
        "cid-1|old-run|harness|0|running\n",
    )
    .unwrap();
    world
        .engine
        .push_heartbeat(json!({"stop": [], "gone": ["old-run"]}));
    let runner = world.runner(Some(("http://127.0.0.1:7819", &passes)));
    let scratch = world.state_dir.join("runs/old-run");
    fs::create_dir_all(scratch.join("veta")).unwrap();
    fs::write(
        scratch.join("veta/pass"),
        ["old", "pass", "value-1234567890"].join("-"),
    )
    .unwrap();
    runner.recover_startup().await;
    let calls = world.calls();
    assert!(
        calls
            .iter()
            .any(|call| call == &vec!["kill".to_string(), "cid-1".to_string()])
    );
    assert!(
        calls.iter().any(
            |call| call.starts_with(&["rm".to_string(), "-f".to_string()]) && call[2] == "cid-1"
        )
    );
    assert!(calls.iter().any(|call| {
        call.first().map(String::as_str) == Some("ps")
            && call
                .iter()
                .any(|arg| arg.starts_with("label=vetaos.runner="))
    }));
    assert!(calls.iter().any(|call| {
        call.starts_with(&["network".to_string(), "ls".to_string()])
            && call
                .iter()
                .any(|arg| arg.starts_with("label=vetaos.runner="))
    }));
    assert!(world.state_dir.join("evidence/old-run/reason.txt").exists());
    assert!(!scratch.exists());
    assert_eq!(
        fs::read_to_string(&passes).unwrap(),
        format!("other-run {}\n", "a".repeat(64))
    );
    let state = world.engine.state.lock().unwrap();
    let first_hb = &state.heartbeat_payloads[0];
    assert_eq!(first_hb["runs"][0]["run_id"], "old-run");
    assert_eq!(first_hb["runs"][0]["container"], "running");
    assert!(first_hb.get("accounts").is_none());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_a_container_whose_start_was_on_its_way_at_the_stop_is_removed() {
    let world = World::new();
    let marker = world.state_dir.join("STOP");
    world.config(json!({"stop_on_role": "harness", "stop_path": marker.to_string_lossy()}));
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(&runner, &world.engine, world.meta("stopped", json!({}))).await;
    assert_eq!(payload["outcome"], "failed");
    assert_eq!(payload["code"], "runner_error");
    let calls = world.calls();
    let removed: Vec<&String> = calls
        .iter()
        .filter(|call| call.starts_with(&["rm".to_string(), "-f".to_string()]))
        .map(|call| &call[2])
        .collect();
    assert!(
        removed.iter().any(|id| id.starts_with("harness-")),
        "{removed:?}"
    );
    assert!(
        !calls
            .iter()
            .any(|call| call.first().map(String::as_str) == Some("wait"))
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_check_runner_error_cases_without_a_report() {
    let world = World::new();
    let toml_path = world.repo_base.join("fixture/modules/repos/fixture.toml");
    fs::write(
        &toml_path,
        "[repo]\nhosts = []\n\n[check]\nimage = \"python:3.12\"\ncommands = [\"true\"]\nresults = [\"/results/junit.xml\"]\ntests = [\"tests/\"]\n",
    )
    .unwrap();
    let output = Command::new("git")
        .args([
            "-c",
            "user.name=t",
            "-c",
            "user.email=t@example.invalid",
            "-C",
        ])
        .arg(world.repo_base.join("fixture"))
        .args(["commit", "-qam", "bad"])
        .output()
        .unwrap();
    assert!(output.status.success());
    let sha = String::from_utf8(
        Command::new("git")
            .arg("-C")
            .arg(world.repo_base.join("fixture"))
            .args(["rev-parse", "HEAD"])
            .output()
            .unwrap()
            .stdout,
    )
    .unwrap()
    .trim()
    .to_string();
    let meta = json!({
        "run_id": "check-bad", "harness": "check", "repo": "fixture", "base_sha": sha,
        "deadline_at": "2099-01-01T00:00:00Z", "paths": [], "task": "t", "pass": "p",
        "account": null, "patch": "",
    });
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(&runner, &world.engine, meta).await;
    assert_eq!(payload["outcome"], "failed");
    assert_eq!(payload["code"], "runner_error");
    assert!(payload.get("report").is_none());
    assert_eq!(payload["patch_sha256"], sha256_hex(b""));
    let runs = world
        .calls()
        .iter()
        .filter(|call| call.first().map(String::as_str) == Some("run"))
        .count();
    assert_eq!(runs, 0);

    let world = World::new();
    let one = junit(&[("calc", "a", None)]);
    world.config(json!({
        "check_exits": [0, 0, 0],
        "junit": [one, one, one],
    }));
    let meta = json!({
        "run_id": "check-badpatch", "harness": "check", "repo": "fixture", "base_sha": world.base_sha,
        "deadline_at": "2099-01-01T00:00:00Z", "paths": [], "task": "t", "pass": "p",
        "account": null, "patch": "not a patch\n",
    });
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(&runner, &world.engine, meta).await;
    assert_eq!(payload["outcome"], "failed");
    assert_eq!(payload["code"], "runner_error");
    assert!(payload.get("report").is_none());
    let runs = world
        .calls()
        .iter()
        .filter(|call| call.first().map(String::as_str) == Some("run"))
        .count();
    assert_eq!(runs, 1);

    let world = World::new();
    world.config(json!({
        "check_exits": [1, 0, 0],
        "junit": [junit(&[("calc", "a", Some("failure"))])],
    }));
    let meta = json!({
        "run_id": "check-nobase", "harness": "check", "repo": "fixture", "base_sha": world.base_sha,
        "deadline_at": "2099-01-01T00:00:00Z", "paths": [], "task": "t", "pass": "p",
        "account": null, "patch": "",
    });
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(&runner, &world.engine, meta).await;
    assert_eq!(payload["outcome"], "failed");
    assert_eq!(payload["code"], "runner_error");
    assert!(payload.get("report").is_none());
    let runs = world
        .calls()
        .iter()
        .filter(|call| call.first().map(String::as_str) == Some("run"))
        .count();
    assert_eq!(runs, 1);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_check_failed_old_tests_and_node_modules_refusal() {
    let world = World::new();
    let patch = make_patch(&world.repo_base, world.tmp.path(), &[("src/a.txt", "b\n")]);
    let passed = junit(&[("calc", "a", None)]);
    let failed = junit(&[("calc", "a", None), ("calc", "b", Some("failure"))]);
    world.config(json!({
        "check_exits": [0, 1, 0],
        "junit": [junit(&[("calc", "a", None), ("calc", "b", None)]), failed, passed],
    }));
    let meta = json!({
        "run_id": "check-old", "harness": "check", "repo": "fixture", "base_sha": world.base_sha,
        "deadline_at": "2099-01-01T00:00:00Z", "paths": [], "task": "t", "pass": "p",
        "account": null, "patch": patch,
    });
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(&runner, &world.engine, meta).await;
    assert_eq!(payload["outcome"], "failed");
    assert_eq!(payload["code"], "check_failed");
    let report: Value = serde_json::from_str(payload["report"].as_str().unwrap()).unwrap();
    assert_eq!(report["stage"], "old_tests");
    assert_eq!(report["failed"], json!(["calc::b"]));

    let world = World::new();
    let patch = make_patch(
        &world.repo_base,
        world.tmp.path(),
        &[("web/node_modules/x/index.js", "evil\n")],
    );
    let one = junit(&[("calc", "a", None)]);
    world.config(json!({
        "check_exits": [0, 0, 0],
        "junit": [one, one, one],
    }));
    let meta = json!({
        "run_id": "check-nm", "harness": "check", "repo": "fixture", "base_sha": world.base_sha,
        "deadline_at": "2099-01-01T00:00:00Z", "paths": [], "task": "t", "pass": "p",
        "account": null, "patch": patch,
    });
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(&runner, &world.engine, meta).await;
    assert_eq!(payload["outcome"], "failed");
    assert_eq!(payload["code"], "check_failed");
    let report: Value = serde_json::from_str(payload["report"].as_str().unwrap()).unwrap();
    assert_eq!(report["failed"], json!(["web/node_modules/x/index.js"]));
    let runs = world
        .calls()
        .iter()
        .filter(|call| call.first().map(String::as_str) == Some("run"))
        .count();
    assert_eq!(runs, 1, "only the base run may start");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_check_deadline_kill_in_any_pass_is_deadline_exceeded() {
    let changed_tests = |world: &World| {
        make_patch(
            &world.repo_base,
            world.tmp.path(),
            &[("tests/test_old.py", "changed\n")],
        )
    };
    let run_check = |world: &World, run_id: &str, patch: String, deadline: &str| {
        json!({
            "run_id": run_id, "harness": "check", "repo": "fixture",
            "base_sha": world.base_sha, "deadline_at": deadline, "paths": [],
            "task": "t", "pass": "p", "account": null, "patch": patch,
        })
    };
    let names = junit(&[("calc", "a", None), ("calc", "b", None)]);

    // pass 3 (the delivered pass) killed at the deadline
    let world = World::new();
    let patch = changed_tests(&world);
    world.config(json!({
        "check_exits": [0, 0, 137],
        "junit": [names.clone(), names.clone(), names.clone()],
    }));
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(
        &runner,
        &world.engine,
        run_check(&world, "deadline-3", patch, "2000-01-01T00:00:00Z"),
    )
    .await;
    assert_eq!(payload["outcome"], "failed", "{payload}");
    assert_eq!(payload["code"], "deadline_exceeded");
    assert_eq!(payload["exit_code"], 137);

    // pass 2 killed at the deadline
    let world = World::new();
    let patch = changed_tests(&world);
    world.config(json!({
        "check_exits": [0, 137, 0],
        "junit": [names.clone(), names.clone(), names.clone()],
    }));
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(
        &runner,
        &world.engine,
        run_check(&world, "deadline-2", patch, "2000-01-01T00:00:00Z"),
    )
    .await;
    assert_eq!(payload["outcome"], "failed", "{payload}");
    assert_eq!(payload["code"], "deadline_exceeded");
    let runs = world
        .calls()
        .iter()
        .filter(|call| {
            call.first().map(String::as_str) == Some("run")
                && call.iter().any(|arg| arg == "vetaos.role=check")
        })
        .count();
    assert_eq!(runs, 2, "the third pass must not start");

    // pass 1 killed at the deadline: no base names are cached
    let world = World::new();
    let patch = changed_tests(&world);
    world.config(json!({
        "check_exits": [137, 0, 0],
        "junit": [names.clone(), names.clone(), names.clone()],
    }));
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(
        &runner,
        &world.engine,
        run_check(&world, "deadline-1", patch, "2000-01-01T00:00:00Z"),
    )
    .await;
    assert_eq!(payload["outcome"], "failed", "{payload}");
    assert_eq!(payload["code"], "deadline_exceeded");
    assert!(
        fs::read_dir(world.state_dir.join("check-base")).is_err(),
        "a killed base pass must not write a base cache"
    );

    // exit 137 before the deadline is still a normal check failure
    let world = World::new();
    let patch = changed_tests(&world);
    world.config(json!({
        "check_exits": [0, 0, 137],
        "junit": [names.clone(), names.clone(), names.clone()],
    }));
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(
        &runner,
        &world.engine,
        run_check(&world, "deadline-future", patch, "2099-01-01T00:00:00Z"),
    )
    .await;
    assert_eq!(payload["outcome"], "failed", "{payload}");
    assert_eq!(payload["code"], "check_failed");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_check_base_names_survive_a_restart() {
    let world = World::new();
    let patch = make_patch(
        &world.repo_base,
        world.tmp.path(),
        &[("tests/test_old.py", "changed\n")],
    );
    let names = junit(&[("calc", "a", None), ("calc", "b", None)]);
    world.config(json!({
        "check_exits": [0, 0, 0, 0, 0],
        "junit": [names.clone(), names.clone(), names.clone(), names.clone(), names.clone()],
    }));
    let meta = |run_id: &str| {
        json!({
            "run_id": run_id, "harness": "check", "repo": "fixture",
            "base_sha": world.base_sha, "deadline_at": "2099-01-01T00:00:00Z",
            "paths": [], "task": "t", "pass": "p", "account": null, "patch": patch,
        })
    };
    let check_runs = || {
        world
            .calls()
            .iter()
            .filter(|call| {
                call.first().map(String::as_str) == Some("run")
                    && call.iter().any(|arg| arg == "vetaos.role=check")
            })
            .count()
    };
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(&runner, &world.engine, meta("check-restart-1")).await;
    assert_eq!(payload["outcome"], "succeeded", "{payload}");
    assert_eq!(check_runs(), 3);
    let dir = world.state_dir.join("check-base");
    let dir_mode = fs::metadata(&dir).unwrap().permissions().mode() & 0o777;
    assert_eq!(dir_mode, 0o700, "check-base folder must be private");
    let files: Vec<_> = fs::read_dir(&dir)
        .unwrap()
        .map(|entry| entry.unwrap())
        .collect();
    assert_eq!(files.len(), 1);
    let file_mode = files[0].metadata().unwrap().permissions().mode() & 0o777;
    assert_eq!(file_mode, 0o600, "check-base file must be private");

    let runner = Arc::new(world.runner(None));
    world.engine.push_claim(meta("check-restart-2"));
    runner.maybe_claim().await.unwrap();
    wait_until("second finish", 20.0, || {
        world.engine.finish_payloads().len() >= 2
    })
    .await;
    let payload = world.engine.finish_payloads()[1].clone();
    assert_eq!(payload["outcome"], "succeeded", "{payload}");
    assert_eq!(
        check_runs(),
        5,
        "the restarted runner must skip the base pass"
    );
}

#[test]
fn test_non_ascii_deadline_is_an_error_not_a_panic() {
    let meta = json!({
        "run_id": "bad-deadline",
        "harness": "fake",
        "repo": "fixture",
        "base_sha": "0",
        "deadline_at": "2024-12-2é",
    });
    let err = match Run::new(&meta) {
        Ok(_) => panic!("non-ASCII deadline accepted"),
        Err(err) => err,
    };
    assert!(err.contains("invalid isoformat string"), "{err}");
}

#[tokio::test(flavor = "current_thread")]
async fn test_slow_docker_call_does_not_stall_the_runtime() {
    let world = World::new();
    let slow_docker = world.tmp.path().join("slow-docker");
    fs::write(&slow_docker, "#!/bin/sh\nsleep 1\nexit 0\n").unwrap();
    fs::set_permissions(&slow_docker, fs::Permissions::from_mode(0o755)).unwrap();
    let mut runner = world.runner(None);
    runner.docker_program = slow_docker.to_string_lossy().into_owned();
    let runner = Arc::new(runner);

    let max_gap_ms = Arc::new(AtomicU64::new(0));
    let last = Arc::new(Mutex::new(Instant::now()));
    let stop = Arc::new(AtomicBool::new(false));
    let ticker = tokio::spawn({
        let max_gap_ms = Arc::clone(&max_gap_ms);
        let last = Arc::clone(&last);
        let stop = Arc::clone(&stop);
        async move {
            while !stop.load(Ordering::SeqCst) {
                tokio::time::sleep(Duration::from_millis(10)).await;
                let gap = {
                    let mut last = last.lock().unwrap();
                    let gap = last.elapsed().as_millis() as u64;
                    *last = Instant::now();
                    gap
                };
                max_gap_ms.fetch_max(gap, Ordering::SeqCst);
            }
        }
    });
    tokio::time::sleep(Duration::from_millis(50)).await;
    runner.recover_startup().await;
    stop.store(true, Ordering::SeqCst);
    ticker.await.unwrap();
    let max_gap = max_gap_ms.load(Ordering::SeqCst);
    assert!(
        max_gap < 500,
        "the runtime stalled for {max_gap} ms during a blocking docker call"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_startup_recovery_removes_a_leftover_run_folder_and_its_web_gate_line() {
    let world = World::new();
    let passes = world.tmp.path().join("passes");
    let other_line = format!("other-run {}\n", "d".repeat(64));
    fs::write(&passes, format!("{other_line}crashed {}\n", "e".repeat(64))).unwrap();
    let leftover = world.state_dir.join("runs/crashed");
    fs::create_dir_all(leftover.join("home/.fake")).unwrap();
    fs::write(leftover.join("home/.fake/creds.json"), "{}").unwrap();
    let runner = world.runner(Some(("http://127.0.0.1:7819", &passes)));
    runner.recover_startup().await;
    assert!(!leftover.exists());
    assert_eq!(fs::read_to_string(&passes).unwrap(), other_line);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_startup_recovery_keeps_leftover_runs_when_the_container_listing_failed() {
    let world = World::new();
    let leftover = world.state_dir.join("runs/crashed");
    fs::create_dir_all(leftover.join("home/.fake")).unwrap();
    fs::write(leftover.join("home/.fake/creds.json"), "{}").unwrap();
    let failing = world.tmp.path().join("failing-docker");
    fs::write(&failing, "#!/bin/sh\nexit 1\n").unwrap();
    fs::set_permissions(&failing, fs::Permissions::from_mode(0o755)).unwrap();
    let mut runner = world.runner(None);
    runner.docker_program = failing.to_string_lossy().into_owned();
    runner.recover_startup().await;
    assert!(leftover.exists());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_a_patch_holding_a_home_login_token_fails_with_secret_in_patch() {
    let world = World::new();
    let token = format!("{}-{}", ["home", "token"].join("-"), "h".repeat(20));
    world.config(json!({
        "home_files": {".fake/creds.json": json!({"access_token": token}).to_string()},
        "harness_files": {"src/a.txt": format!("leak {token}\n")},
    }));
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(
        &runner,
        &world.engine,
        world.meta("r-patch-home", json!({})),
    )
    .await;
    assert_eq!(payload["outcome"], "failed");
    assert_eq!(payload["code"], "secret_in_patch");
    assert!(payload["patch"].is_null());
    assert!(payload["patch_sha256"].is_null());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_a_patch_holding_a_stored_login_token_fails_with_secret_in_patch() {
    let world = World::new();
    let token = format!("{}-{}", ["stored", "token"].join("-"), "s".repeat(20));
    fs::write(
        world.state_dir.join("creds/fake/.fake/creds.json"),
        json!({"account": "account@example.com", "access_token": token}).to_string(),
    )
    .unwrap();
    world.config(json!({
        "harness_files": {"src/a.txt": format!("leak {token}\n")},
    }));
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(
        &runner,
        &world.engine,
        world.meta("r-patch-store", json!({})),
    )
    .await;
    assert_eq!(payload["outcome"], "failed");
    assert_eq!(payload["code"], "secret_in_patch");
    assert!(payload["patch"].is_null());
    assert!(payload["patch_sha256"].is_null());
}

fn clone_work(scratch: &Path, repo: &Path) {
    let work = scratch.join("work");
    let output = Command::new("git")
        .args(["clone", "-q"])
        .arg(repo)
        .arg(&work)
        .output()
        .unwrap();
    assert!(output.status.success());
    let status = Command::new("cp")
        .args(["-R"])
        .arg(work.join(".git"))
        .arg(scratch.join("git-host"))
        .status()
        .unwrap();
    assert!(status.success());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_evidence_redacts_login_tokens_from_home_and_store_and_withholds_secret_patch() {
    let world = World::new();
    let runner = world.runner(None);
    let scratch = world.state_dir.join("runs/r-secret");
    let renewed = format!("{}-{}", ["renewed", "login"].join("-"), "r".repeat(20));
    let stored = format!("{}-{}", ["stored", "login"].join("-"), "s".repeat(20));
    let home_creds = scratch.join("home/.fake/creds.json");
    fs::create_dir_all(home_creds.parent().unwrap()).unwrap();
    fs::write(
        &home_creds,
        json!({"token_type": "Bearer", "scope": "read:org", "access_token": renewed}).to_string(),
    )
    .unwrap();
    fs::write(
        world.state_dir.join("creds/fake/.fake/creds.json"),
        json!({"refresh_token": stored}).to_string(),
    )
    .unwrap();
    clone_work(&scratch, &world.repo_base.join("fixture"));
    fs::write(scratch.join("work/src/a.txt"), format!("secret {stored}\n")).unwrap();
    world.config(json!({
        "log_lines": [format!("log {renewed} and {stored} scope read:org")],
    }));
    runner
        .save_evidence("r-secret", Some("cid"), Some(&scratch), &[])
        .await;
    let ev = world.state_dir.join("evidence/r-secret");
    for entry in fs::read_dir(&ev).unwrap() {
        let path = entry.unwrap().path();
        if path.is_file() {
            let text = fs::read_to_string(&path).unwrap_or_default();
            assert!(
                !text.contains(&renewed),
                "{} leaks renewed login",
                path.display()
            );
            assert!(
                !text.contains(&stored),
                "{} leaks stored login",
                path.display()
            );
        }
    }
    let log = fs::read_to_string(ev.join("container.log")).unwrap();
    assert!(
        log.contains("[secret]") && log.contains("scope read:org"),
        "{log}"
    );
    let patch = fs::read_to_string(ev.join("work.patch")).unwrap();
    assert!(
        !patch.contains("a.txt") && patch.contains("not saved"),
        "{patch}"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_evidence_redacts_a_login_token_seen_earlier_in_the_run() {
    for after in ["cleared", "rotated"] {
        let world = World::new();
        let runner = world.runner(None);
        let run_id = format!("r-mid-{after}");
        let scratch = world.state_dir.join("runs").join(&run_id);
        let first = format!("{}-{}", ["first", "login"].join("-"), "f".repeat(20));
        let seen = format!("{}-{}", ["middle", "login"].join("-"), "m".repeat(20));
        let last = format!("{}-{}", ["last", "login"].join("-"), "l".repeat(20));
        let home_creds = scratch.join("home/.fake/creds.json");
        fs::create_dir_all(home_creds.parent().unwrap()).unwrap();
        let later = if after == "cleared" {
            "{}".to_string()
        } else {
            json!({"access_token": last}).to_string()
        };
        fs::write(&home_creds, &later).unwrap();
        fs::write(world.state_dir.join("creds/fake/.fake/creds.json"), &later).unwrap();
        clone_work(&scratch, &world.repo_base.join("fixture"));
        fs::write(scratch.join("work/src/a.txt"), format!("leak {seen}\n")).unwrap();
        world.config(json!({"log_lines": [format!("log {seen}")]}));
        runner
            .save_evidence(
                &run_id,
                Some("cid"),
                Some(&scratch),
                &[first, seen.clone(), last],
            )
            .await;
        let ev = world.state_dir.join("evidence").join(&run_id);
        let log = fs::read_to_string(ev.join("container.log")).unwrap();
        assert!(
            !log.contains(&seen) && log.contains("[secret]"),
            "{after}: {log}"
        );
        let patch = fs::read_to_string(ev.join("work.patch")).unwrap();
        assert!(
            !patch.contains(&seen) && patch.contains("not saved"),
            "{after}: {patch}"
        );
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_evidence_notes_an_unreadable_login_and_does_not_crash() {
    let world = World::new();
    let runner = world.runner(None);
    let scratch = world.state_dir.join("runs/r-unreadable");
    let home = scratch.join("home/.fake");
    fs::create_dir_all(&home).unwrap();
    let host_secret = world.tmp.path().join("host-secret");
    let host_token = format!("{}-{}", ["host", "token"].join("-"), "h".repeat(20));
    fs::write(
        &host_secret,
        json!({"access_token": host_token}).to_string(),
    )
    .unwrap();
    std::os::unix::fs::symlink(&host_secret, home.join("creds.json")).unwrap();
    let stored_token = format!("{}-{}", ["stored", "token"].join("-"), "s".repeat(20));
    fs::write(
        world.state_dir.join("creds/fake/.fake/creds.json"),
        json!({"access_token": stored_token}).to_string(),
    )
    .unwrap();
    world.config(json!({"log_lines": [format!("leak {stored_token}")]}));
    runner
        .save_evidence("r-unreadable", Some("cid"), Some(&scratch), &[])
        .await;
    let ev = world.state_dir.join("evidence/r-unreadable");
    let reason = fs::read_to_string(ev.join("reason.txt")).unwrap();
    let lower = reason.to_lowercase();
    assert!(
        lower.contains("login") && lower.contains("not read"),
        "{reason}"
    );
    assert!(!reason.contains(&host_token) && !reason.contains(&stored_token));
    let logged = fs::read_to_string(ev.join("container.log")).unwrap();
    assert!(
        logged.to_lowercase().contains("not saved")
            && logged.to_lowercase().contains("login")
            && !logged.contains(&stored_token),
        "{logged}"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_unreadable_login_leaves_no_container_log_or_patch() {
    let world = World::new();
    let runner = world.runner(None);
    let scratch = world.state_dir.join("runs/r-unreadable-work");
    let home = scratch.join("home/.fake");
    fs::create_dir_all(&home).unwrap();
    let host_secret = world.tmp.path().join("host-secret");
    let host_token = format!("{}-{}", ["host", "token"].join("-"), "h".repeat(20));
    fs::write(
        &host_secret,
        json!({"access_token": host_token}).to_string(),
    )
    .unwrap();
    std::os::unix::fs::symlink(&host_secret, home.join("creds.json")).unwrap();
    let stored_token = format!("{}-{}", ["stored", "token"].join("-"), "s".repeat(20));
    fs::write(
        world.state_dir.join("creds/fake/.fake/creds.json"),
        json!({"access_token": stored_token}).to_string(),
    )
    .unwrap();
    clone_work(&scratch, &world.repo_base.join("fixture"));
    fs::write(scratch.join("work/src/a.txt"), "changed\n").unwrap();
    world.config(json!({"log_lines": [format!("leak {stored_token}")]}));
    runner
        .save_evidence("r-unreadable-work", Some("cid"), Some(&scratch), &[])
        .await;
    let ev = world.state_dir.join("evidence/r-unreadable-work");
    let logged = fs::read_to_string(ev.join("container.log")).unwrap();
    assert_eq!(
        logged,
        "container.log not saved: a login file could not be read\n"
    );
    let patch = fs::read_to_string(ev.join("work.patch")).unwrap();
    assert_eq!(
        patch,
        "work.patch not saved: a login file could not be read\n"
    );
    for name in ["reason.txt", "container.log", "work.patch"] {
        let text = fs::read_to_string(ev.join(name)).unwrap();
        assert!(
            !text.contains(&stored_token) && !text.contains(&host_token),
            "{name}: {text}"
        );
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_evidence_opens_a_renewed_private_login_before_redaction() {
    let world = World::new();
    let runner = world.runner(None);
    let scratch = world.state_dir.join("runs/r-renewed");
    let creds = scratch.join("home/.fake/creds.json");
    fs::create_dir_all(creds.parent().unwrap()).unwrap();
    let renewed = format!("{}-{}", ["renewed", "login"].join("-"), "r".repeat(20));
    fs::write(&creds, json!({"accessToken": renewed}).to_string()).unwrap();
    fs::set_permissions(&creds, fs::Permissions::from_mode(0o000)).unwrap();
    fs::write(scratch.join("credential_path"), ".fake/creds.json").unwrap();
    world.config(json!({"log_lines": [format!("renewed {renewed}")]}));
    runner
        .save_evidence("r-renewed", Some("cid"), Some(&scratch), &[])
        .await;
    let ev = world.state_dir.join("evidence/r-renewed");
    assert!(
        world
            .calls()
            .iter()
            .any(|call| call.iter().any(|arg| arg == "/usr/bin/chmod"))
    );
    let log = fs::read_to_string(ev.join("container.log")).unwrap();
    assert!(!log.contains(&renewed) && log.contains("[secret]"), "{log}");
    let reason = fs::read_to_string(ev.join("reason.txt")).unwrap();
    assert!(!reason.to_lowercase().contains("not read"), "{reason}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_login_file_subscription_type_is_not_a_secret() {
    let world = World::new();
    let runner = world.runner(None);
    let scratch = world.state_dir.join("runs/r-tier");
    let creds = scratch.join("home/.fake/creds.json");
    fs::create_dir_all(creds.parent().unwrap()).unwrap();
    let token = format!("{}-{}", ["renewed", "login"].join("-"), "t".repeat(20));
    fs::write(
        &creds,
        json!({
            "subscriptionType": "enterprise-annual-subscription",
            "rateLimitTier": "default_standard-tier",
            "accessToken": token,
        })
        .to_string(),
    )
    .unwrap();
    fs::write(scratch.join("credential_path"), ".fake/creds.json").unwrap();
    world.config(json!({
        "log_lines": [format!(
            "tier enterprise-annual-subscription tier default_standard-tier token {token}"
        )],
    }));
    runner
        .save_evidence("r-tier", Some("cid"), Some(&scratch), &[])
        .await;
    let log = fs::read_to_string(world.state_dir.join("evidence/r-tier/container.log")).unwrap();
    assert!(!log.contains(&token), "{log}");
    assert!(
        log.contains("tier enterprise-annual-subscription")
            && log.contains("tier default_standard-tier"),
        "{log}"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_evidence_redacts_a_non_json_login_file() {
    let world = World::new();
    let runner = world.runner(None);
    let scratch = world.state_dir.join("runs/r-plain");
    let creds = scratch.join("home/.fake/creds.json");
    fs::create_dir_all(creds.parent().unwrap()).unwrap();
    let token = format!("{}-{}", ["plain", "line"].join("-"), "l".repeat(20));
    fs::write(&creds, format!("short\n{token}\n")).unwrap();
    fs::write(scratch.join("credential_path"), ".fake/creds.json").unwrap();
    world.config(json!({"log_lines": [format!("plain {token}")]}));
    runner
        .save_evidence("r-plain", Some("cid"), Some(&scratch), &[])
        .await;
    let log = fs::read_to_string(world.state_dir.join("evidence/r-plain/container.log")).unwrap();
    assert!(!log.contains(&token) && log.contains("[secret]"), "{log}");
}

// ------------------------------------------------------------------ review of 7afeb51

fn made_up(name: &str) -> String {
    format!("{}-{}", [name, "login"].join("-"), "v".repeat(20))
}

/// A run folder with a clone, a login file in its home and one change that holds `token`.
fn leaking_scratch(world: &World, run_id: &str, token: &str) -> PathBuf {
    let scratch = world.state_dir.join("runs").join(run_id);
    fs::create_dir_all(scratch.join("home/.fake")).unwrap();
    let login = json!({"access_token": token}).to_string();
    fs::write(scratch.join("home/.fake/creds.json"), login).unwrap();
    clone_work(&scratch, &world.repo_base.join("fixture"));
    fs::write(scratch.join("work/src/a.txt"), format!("leaked {token}\n")).unwrap();
    world.config(json!({"log_lines": [format!("log {token}")]}));
    scratch
}

fn saved(world: &World, run_id: &str, name: &str) -> String {
    fs::read_to_string(world.state_dir.join("evidence").join(run_id).join(name)).unwrap()
}

fn assert_withheld(world: &World, run_id: &str) {
    let reason = saved(world, run_id, "reason.txt");
    assert!(reason.contains("login file not read"), "{reason}");
    for name in ["container.log", "work.patch"] {
        let text = saved(world, run_id, name);
        assert!(text.starts_with(&format!("{name} not saved")), "{text}");
    }
}

fn commit_all(world: &mut World) {
    let repo = world.repo_base.join("fixture");
    let git = |args: &[&str]| {
        let output = Command::new("git")
            .args(["-c", "user.name=t", "-c", "user.email=t@example.invalid"])
            .arg("-C")
            .arg(&repo)
            .args(args)
            .output()
            .unwrap();
        assert!(output.status.success());
        String::from_utf8(output.stdout).unwrap().trim().to_string()
    };
    git(&["add", "."]);
    git(&["commit", "-qm", "more"]);
    world.base_sha = git(&["rev-parse", "HEAD"]);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_a_login_in_a_folder_closed_to_the_runner_is_opened_once_or_counts_as_unreadable() {
    let world = World::new();
    let runner = world.runner(None);
    let token = made_up("closed");
    for (count, recorded) in [(1, false), (2, true)] {
        let run_id = format!("closed-{recorded}");
        let scratch = leaking_scratch(&world, &run_id, &token);
        if recorded {
            fs::write(scratch.join("credential_path"), ".fake/creds.json").unwrap();
        }
        let folder = scratch.join("home/.fake");
        fs::set_permissions(&folder, fs::Permissions::from_mode(0o000)).unwrap();
        runner
            .save_evidence(&run_id, Some("cid"), Some(&scratch), &[])
            .await;
        fs::set_permissions(&folder, fs::Permissions::from_mode(0o755)).unwrap();
        assert_eq!(saved(&world, &run_id, "container.log"), "log [secret]\n");
        assert!(saved(&world, &run_id, "work.patch").contains("contained a secret value"));
        let helpers = world.calls();
        let helpers = helpers
            .iter()
            .filter(|call| call.iter().any(|arg| arg == "/usr/bin/chmod"));
        assert_eq!(helpers.count(), count, "one try for each evidence");
    }
    // an error that the helper cannot mend: the folder is a file now
    let scratch = leaking_scratch(&world, "not-a-folder", &token);
    fs::write(scratch.join("credential_path"), ".fake/creds.json").unwrap();
    fs::remove_dir_all(scratch.join("home/.fake")).unwrap();
    fs::write(scratch.join("home/.fake"), "").unwrap();
    runner
        .save_evidence("not-a-folder", Some("cid"), Some(&scratch), &[])
        .await;
    assert_withheld(&world, "not-a-folder");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_a_login_value_inside_a_binary_file_is_refused() {
    let token = made_up("binary");
    let plain = [b"\0start\n".as_slice(), &b"x\n".repeat(50), b"end\n"].concat();
    let secret = [&plain, token.as_bytes(), b"\n", &b"x\n".repeat(50)].concat();
    let longer = [secret.as_slice(), b"more\n"].concat();
    for (side, old, new, code) in [
        ("new", &plain, &secret, json!("secret_in_patch")),
        ("old", &secret, &plain, json!("secret_in_patch")),
        ("unchanged-part", &secret, &longer, json!("secret_in_patch")),
        (
            "none",
            &plain,
            &[&plain[..], b"more\n"].concat(),
            json!(null),
        ),
    ] {
        let mut world = World::new();
        fs::write(world.repo_base.join("fixture/src/b.bin"), old).unwrap();
        commit_all(&mut world);
        world.config(json!({
            "home_files": {".fake/creds.json": json!({"access_token": token}).to_string()},
            "harness_bytes": {"src/b.bin": base64_encode(new)},
        }));
        let runner = Arc::new(world.runner(None));
        let payload = claim_and_wait(&runner, &world.engine, world.meta(side, json!({}))).await;
        assert_eq!(payload["code"], code, "{side}: {payload}");
        let patch = payload["patch"].as_str().unwrap_or("none");
        assert_eq!(patch.contains("GIT binary patch"), side == "none", "{side}");

        let scratch = leaking_scratch(&world, "binary", &token);
        fs::write(scratch.join("work/src/a.txt"), "a\n").unwrap();
        fs::write(scratch.join("work/src/b.bin"), new).unwrap();
        fs::write(scratch.join("credential_path"), ".fake/creds.json").unwrap();
        runner
            .save_evidence("binary", None, Some(&scratch), &[])
            .await;
        let patch = saved(&world, "binary", "work.patch");
        assert_eq!(patch.contains("GIT binary patch"), side == "none", "{side}");
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_a_login_renewed_during_the_run_does_not_go_out_in_events_or_the_report() {
    let world = World::new();
    let (old, new) = (made_up("old"), made_up("new"));
    let login =
        |token: &str| json!({"account": "account@example.com", "access_token": token}).to_string();
    fs::write(
        world.state_dir.join("creds/fake/.fake/creds.json"),
        login(&old),
    )
    .unwrap();
    let text = format!("old={old} new={new}");
    world.config(json!({
        "home_files": {".fake/creds.json": login(&new)},
        "log_lines": [text, format!("{}{new}", "x".repeat(8180))],
        "out_files": {"report.json": json!({"text": text}).to_string()},
    }));
    let runner = Arc::new(world.runner(None));
    let payload = claim_and_wait(&runner, &world.engine, world.meta("renewed", json!({}))).await;
    assert_eq!(payload["outcome"], "succeeded", "{payload}");
    let report = payload["report"].as_str().unwrap();
    assert_eq!(report, r#"{"text":"old=[secret] new=[secret]"}"#);
    let events = world.engine.events_text().replace("stdout ", "");
    assert!(events.contains("old=[secret] new=[secret]"), "{events}");
    assert!(events.contains("xxx[secret]"), "{events}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_a_login_unreadable_at_the_verdict_fails_the_run_without_patch_or_report() {
    let token = made_up("hidden");
    for changed in [true, false] {
        let world = World::new();
        let hidden = world.tmp.path().join("hidden");
        fs::write(&hidden, json!({"access_token": token}).to_string()).unwrap();
        let files = if changed {
            json!({"src/a.txt": format!("leak {token}\n")})
        } else {
            json!({})
        };
        world.config(json!({
            "home_links": {".fake/creds.json": hidden},
            "harness_files": files,
            "log_lines": [format!("one {token}"), "two"],
            "out_files": {"report.json": json!({"text": token}).to_string()},
        }));
        let runner = Arc::new(world.runner(None));
        let payload = claim_and_wait(&runner, &world.engine, world.meta("hidden", json!({}))).await;
        assert_eq!(payload["outcome"], "failed", "{payload}");
        assert_eq!(payload["code"], "login_unreadable");
        assert!(payload["patch"].is_null() && payload["patch_sha256"].is_null());
        assert!(payload.get("report").is_none());
        // the live output is withheld too, and not with one helper container for each line
        let events = world.engine.events_text();
        let withheld = "stdout [output withheld: a login file could not be read]";
        assert_eq!(events.matches(withheld).count(), 2, "{events}");
        assert!(!events.contains(&token) && !events.contains("two"));
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_a_stored_login_that_cannot_be_read_fails_the_run_too() {
    let world = World::new();
    let stored = world.state_dir.join("creds/fake/.fake/creds.json");
    fs::remove_file(&stored).unwrap();
    fs::create_dir(&stored).unwrap();
    world.config(json!({
        "harness_files": {"src/new.txt": "inside\n"},
        "out_files": {"report.json": json!({"text": "t"}).to_string()},
    }));
    let runner = Arc::new(world.runner(None));
    let meta = world.meta("stored", json!({"account": "not verified"}));
    let payload = claim_and_wait(&runner, &world.engine, meta).await;
    assert_eq!(payload["code"], "login_unreadable", "{payload}");
    assert!(payload["patch"].is_null() && payload.get("report").is_none());
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_a_log_cut_at_the_limit_does_not_end_in_half_a_login_value() {
    let world = World::new();
    let runner = world.runner(None);
    let token = made_up("cut");
    let scratch = leaking_scratch(&world, "cut", &token);
    let filler = "x".repeat(1024 * 1024 - "first\n".len() - 15);
    world.config(json!({"log_lines": ["first", format!("{filler}{token}"), "last"]}));
    runner
        .save_evidence("cut", Some("cid"), Some(&scratch), &[])
        .await;
    let log = saved(&world, "cut", "container.log");
    let tail = log.get(log.len().saturating_sub(80)..).unwrap();
    assert_eq!(tail, "first\n[log cut here: the rest is not saved]\n");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_a_recorded_login_path_that_is_not_utf8_counts_as_an_unreadable_login() {
    let world = World::new();
    let runner = world.runner(None);
    let scratch = leaking_scratch(&world, "bad-path", &made_up("path"));
    fs::remove_dir_all(scratch.join("home/.fake")).unwrap();
    fs::write(scratch.join("credential_path"), b"\xff\xfe").unwrap();
    runner
        .save_evidence("bad-path", Some("cid"), Some(&scratch), &[])
        .await;
    assert_withheld(&world, "bad-path");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn test_a_result_file_missing_in_pass_two_or_three_fails_the_check() {
    for (lost_in, stage) in [(1, "old_tests"), (2, "delivered")] {
        let mut world = World::new();
        let config = world.repo_base.join("fixture/modules/repos/fixture.toml");
        let text = fs::read_to_string(&config).unwrap();
        let first = r#""/results/junit.xml""#;
        fs::write(
            &config,
            text.replace(first, &format!(r#"{first}, "/results/b.xml""#)),
        )
        .unwrap();
        commit_all(&mut world);
        let patch = make_patch(
            &world.repo_base,
            world.tmp.path(),
            &[("tests/test_new.py", "new\n")], // passes 2 and 3 run apart
        );
        let names = junit(&[("calc", "a", None)]);
        let present: Vec<usize> = (0..3).filter(|index| *index != lost_in).collect();
        world.config(json!({
            "check_exits": [0, 0, 0],
            "junit": [names, names, names],
            "second_result_in": present,
        }));
        let runner = Arc::new(world.runner(None));
        let meta = json!({"harness": "check", "account": null, "paths": [], "patch": patch});
        let payload = claim_and_wait(&runner, &world.engine, world.meta("lost", meta)).await;
        assert_eq!(payload["code"], "check_failed", "{payload}");
        let report: Value = serde_json::from_str(payload["report"].as_str().unwrap()).unwrap();
        assert_eq!(report["stage"], stage);
        assert_eq!(report["failed"], json!(["/results/b.xml"]));
    }
}
