"""Report runs get a web gate pass and nothing else does; the gate line follows the run to every end."""
import hashlib
import io
import json
import subprocess
import types

import pytest

from veta_runner import lifecycle
from veta_runner.config import Config, ConfigError, load_config

from test_config import _env
from test_d2_start_order import NETWORK_INFO, _make_module, _make_repo, _meta

URL = "http://127.0.0.1:7819"


def _runner(tmp_path, **config):
    return lifecycle.Runner(Config(
        engine_url="http://127.0.0.1:1", token="t", modules_dir=str(tmp_path / "modules"),
        state_dir=str(tmp_path / "state"), repo_base=str(tmp_path / "repos"), **config,
    ))


def _setup(tmp_path):
    base_sha = _make_repo(tmp_path / "repos")
    _make_module(tmp_path / "modules")
    return base_sha


def _module(tmp_path):
    return lifecycle.load_module(str(tmp_path / "modules"), "fake")


def _fake_docker(monkeypatch, calls, on_run=None, on_wait=None, exit_code=0):
    def docker(args, timeout=120, quiet=False):
        calls.append(list(args))
        out = ""
        if args[:2] == ["network", "inspect"]:
            out = json.dumps(NETWORK_INFO)
        elif args[0] == "run":
            role = next(a for a in args if a.startswith("vetaos.role=")).split("=")[1]
            if on_run is not None:
                on_run(role, args)
            out = f"{role}-1\n"
        elif args[0] == "exec":
            out = "refused\n" if len(args) > 5 else ""
        elif args[0] == "wait":
            if on_wait is not None:
                on_wait()
            out = f"{exit_code}\n"
        elif args[0] == "inspect":
            out = "false\n" if "State.Running" in args[2] else "0\n"
        return subprocess.CompletedProcess(args, 0, out, "")

    def docker_ok(args, timeout=120, quiet=False):
        return docker(args, timeout, quiet).stdout

    monkeypatch.setattr(lifecycle, "docker", docker)
    monkeypatch.setattr(lifecycle, "docker_ok", docker_ok)
    monkeypatch.setattr(
        lifecycle, "inspect_field",
        lambda cid, template, quiet=True: "false" if "State.Running" in template else "0",
    )
    monkeypatch.setattr(lifecycle.hostproof, "check_network", lambda *a: None)
    monkeypatch.setattr(lifecycle.Runner, "_start_logs", lambda *a: None)


def _client(runner, finished=None):
    def finish(run_id, payload):
        if finished is not None:
            finished.append((run_id, payload))
        return 200, {}

    runner.client = types.SimpleNamespace(finish=finish, events=lambda *a: (200, {}))


def test_a_passes_file_without_a_final_newline_is_not_joined_to_the_new_line(tmp_path):
    passes = tmp_path / "passes"
    original = f"other-run {'a' * 64}"
    passes.write_text(original)
    line = lifecycle._webgate_line("wg-new", "p" * 40)
    assert lifecycle._change_webgate_passes(passes, "wg-new", line)
    assert passes.read_text() == original + "\n" + line


def test_teardown_removes_containers_when_the_passes_file_is_not_utf8(tmp_path, monkeypatch):
    passes = tmp_path / "passes"
    passes.write_bytes(b"\xff\xfe not utf8\n")
    runner = _runner(tmp_path, webgate_url=URL, webgate_passes=str(passes))
    calls = []
    _fake_docker(monkeypatch, calls)
    run = lifecycle.Run({**_meta("a" * 40), "run_id": "wg-bad", "request_kind": "report"})
    run.webgate_active = True
    run.container_id = "cid-1"
    run.proxy_id = "proxy-1"
    runner._teardown(run)
    assert ["rm", "-f", "cid-1"] in calls
    assert ["rm", "-f", "proxy-1"] in calls


def test_report_run_gets_a_pass_and_the_line_is_removed_at_the_end(tmp_path, monkeypatch):
    base_sha = _setup(tmp_path)
    passes = tmp_path / "passes"
    existing = f"other-run {'a' * 64}\n"
    passes.write_text(existing)
    runner = _runner(tmp_path, webgate_url=URL, webgate_passes=str(passes))
    finished, calls, seen = [], [], {}

    def on_run(role, args):
        if role == "harness":
            veta = runner.runs_dir / "wg-ok" / "veta"
            seen["url"] = (veta / "webgate_url").read_text()
            seen["pass"] = (veta / "webgate_pass").read_text()
            seen["passes"] = passes.read_text()

    _fake_docker(monkeypatch, calls, on_run=on_run, exit_code=0)
    runner._account_matches = lambda *a: True
    runner._wait_events = lambda run: True
    _client(runner, finished=finished)
    runner._run_worker(lifecycle.Run({
        **_meta(base_sha), "run_id": "wg-ok", "request_kind": "report",
    }))
    assert seen["url"] == URL
    assert len(seen["pass"]) >= 32
    digest = hashlib.sha256(seen["pass"].encode("utf-8")).hexdigest()
    line = f"wg-ok {digest}\n"
    assert seen["passes"] == existing + line
    assert seen["pass"] not in seen["passes"]
    proxy = next(c for c in calls if c[0] == "run" and "vetaos.role=proxy" in c)
    harness = next(c for c in calls if c[0] == "run" and "vetaos.role=harness" in c)
    assert f"PROXY_WEBGATE_URL={URL}" in proxy
    assert not any("WEBGATE" in part for part in harness)
    assert passes.read_text() == existing
    assert finished and finished[0][1]["outcome"] == "succeeded"


def test_a_failed_report_run_still_removes_the_line(tmp_path, monkeypatch):
    base_sha = _setup(tmp_path)
    passes = tmp_path / "passes"
    passes.write_text("")
    runner = _runner(tmp_path, webgate_url=URL, webgate_passes=str(passes))
    finished, calls, seen = [], [], {}

    def on_wait():
        seen["passes"] = passes.read_text()

    _fake_docker(monkeypatch, calls, on_wait=on_wait, exit_code=3)
    runner._account_matches = lambda *a: True
    runner._wait_events = lambda run: True
    _client(runner, finished=finished)
    runner._run_worker(lifecycle.Run({
        **_meta(base_sha), "run_id": "wg-fail", "request_kind": "report",
    }))
    assert "wg-fail " in seen["passes"]
    assert passes.read_text() == ""
    assert finished and finished[0][1]["outcome"] == "failed"


def test_a_stopped_report_run_removes_the_line_on_stop(tmp_path, monkeypatch):
    base_sha = _setup(tmp_path)
    passes = tmp_path / "passes"
    existing = f"other-run {'b' * 64}\n"
    passes.write_text(existing)
    runner = _runner(tmp_path, webgate_url=URL, webgate_passes=str(passes))
    calls = []
    _fake_docker(monkeypatch, calls)
    _client(runner)
    run = lifecycle.Run({**_meta(base_sha), "run_id": "wg-stop", "request_kind": "report"})
    runner._prepare_scratch(run, _module(tmp_path))
    cid = runner._start_containers(run, _module(tmp_path))
    assert cid
    assert "wg-stop " in passes.read_text()
    runner.runs[run.run_id] = run
    runner._handle_stop(run.run_id)
    assert passes.read_text() == existing
    assert run.terminal_handled


def test_runner_restart_removes_the_line_of_a_recovered_run(tmp_path, monkeypatch):
    passes = tmp_path / "passes"
    existing = f"other-run {'d' * 64}\n"
    passes.write_text(existing + f"wg-old {'e' * 64}\n")
    runner = _runner(tmp_path, webgate_url=URL, webgate_passes=str(passes))

    def fake_docker(args, timeout=120, quiet=False):
        out = ""
        if args[0] == "ps":
            out = "cid-1|wg-old|harness|0|running\n"
        return subprocess.CompletedProcess(args, 0, out, "")

    monkeypatch.setattr(lifecycle, "docker", fake_docker)
    monkeypatch.setattr(lifecycle, "inspect_field", lambda *a, **k: "false")
    monkeypatch.setattr(runner, "_save_evidence", lambda *a: None)
    runner.client = types.SimpleNamespace(
        heartbeat=lambda *a: (200, {"stop": [], "gone": ["wg-old"]})
    )
    runner._recover_startup()
    assert passes.read_text() == existing


def test_runner_restart_removes_its_own_leftover_helper_and_empty_network(tmp_path, monkeypatch):
    runner = _runner(tmp_path)
    calls = []

    def fake_docker(args, timeout=120, quiet=False):
        calls.append(list(args))
        out = ""
        if args[0] == "ps":
            out = "cid-helper||||exited\n"
        elif args[:2] == ["network", "ls"]:
            out = "net-1|run-crashed\n"
        return subprocess.CompletedProcess(args, 0, out, "")

    monkeypatch.setattr(lifecycle, "docker", fake_docker)
    runner._recover_startup()
    assert ["rm", "-f", "cid-helper"] in calls
    assert ["network", "rm", "net-1"] in calls
    assert f"label={runner.owner_label}" in calls[-2]


def test_a_change_run_gets_no_pass_and_no_gate(tmp_path, monkeypatch):
    base_sha = _setup(tmp_path)
    passes = tmp_path / "passes"
    existing = f"other-run {'c' * 64}\n"
    passes.write_text(existing)
    runner = _runner(tmp_path, webgate_url=URL, webgate_passes=str(passes))
    finished, calls, seen = [], [], {}

    def on_run(role, args):
        if role == "harness":
            veta = runner.runs_dir / "wg-change" / "veta"
            seen["files"] = sorted(p.name for p in veta.iterdir())
            seen["passes"] = passes.read_text()

    _fake_docker(monkeypatch, calls, on_run=on_run, exit_code=0)
    runner._account_matches = lambda *a: True
    runner._wait_events = lambda run: True
    _client(runner, finished=finished)
    runner._run_worker(lifecycle.Run({
        **_meta(base_sha), "run_id": "wg-change", "request_kind": "change",
    }))
    assert "webgate_pass" not in seen["files"] and "webgate_url" not in seen["files"]
    assert seen["passes"] == existing
    proxy = next(c for c in calls if c[0] == "run" and "vetaos.role=proxy" in c)
    assert not any("PROXY_WEBGATE_URL" in part for part in proxy)
    assert passes.read_text() == existing
    assert finished and finished[0][1]["outcome"] == "succeeded"


def test_a_review_run_of_a_report_request_counts_as_a_report_run(tmp_path, monkeypatch):
    base_sha = _setup(tmp_path)
    passes = tmp_path / "passes"
    passes.write_text("")
    runner = _runner(tmp_path, webgate_url=URL, webgate_passes=str(passes))
    finished, calls, seen = [], [], {}

    def on_wait():
        seen["passes"] = passes.read_text()

    _fake_docker(monkeypatch, calls, on_wait=on_wait, exit_code=0)
    runner._account_matches = lambda *a: True
    runner._wait_events = lambda run: True
    _client(runner, finished=finished)
    runner._run_worker(lifecycle.Run({
        **_meta(base_sha), "run_id": "wg-review", "request_kind": "report",
        "kind": "review", "paths": [],
    }))
    assert "wg-review " in seen["passes"]
    assert passes.read_text() == ""


def test_without_gate_settings_nothing_changes(tmp_path, monkeypatch):
    base_sha = _setup(tmp_path)
    runner = _runner(tmp_path)
    assert runner.cfg.webgate_url is None and runner.cfg.webgate_passes is None
    finished, calls, seen = [], [], {}

    def on_run(role, args):
        if role == "harness":
            veta = runner.runs_dir / "wg-off" / "veta"
            seen["files"] = sorted(p.name for p in veta.iterdir())

    _fake_docker(monkeypatch, calls, on_run=on_run, exit_code=0)
    runner._account_matches = lambda *a: True
    runner._wait_events = lambda run: True
    _client(runner, finished=finished)
    runner._run_worker(lifecycle.Run({
        **_meta(base_sha), "run_id": "wg-off", "request_kind": "report",
    }))
    assert "webgate_pass" not in seen["files"] and "webgate_url" not in seen["files"]
    proxy = next(c for c in calls if c[0] == "run" and "vetaos.role=proxy" in c)
    assert not any("PROXY_WEBGATE_URL" in part for part in proxy)
    assert not (tmp_path / "passes").exists()
    assert finished and finished[0][1]["outcome"] == "succeeded"


def test_the_gate_pass_is_hidden_from_events_reports_and_evidence(tmp_path, monkeypatch):
    runner = _runner(tmp_path, webgate_url=URL, webgate_passes=str(tmp_path / "passes"))
    (tmp_path / "passes").write_text("")
    run = lifecycle.Run({**_meta("a" * 40), "run_id": "wg-hide", "request_kind": "report"})
    scratch = tmp_path / "state" / "runs" / "wg-hide"
    (scratch / "veta").mkdir(parents=True)
    run.scratch = scratch
    run.veta = scratch / "veta"
    secret = "-".join(("webgate", "test", "pass")) + "-" + "w" * 20
    run.webgate_pass = secret
    run.secrets = None
    assert secret in lifecycle._run_secrets(run)

    class FakeLogs:
        def __init__(self, *args, **kwargs):
            self.stdout = io.BytesIO(f"out {secret} line\n".encode())
            self.stderr = io.BytesIO(f"err {secret}\n".encode())

        def wait(self, timeout=None):
            return 0

    monkeypatch.setattr(lifecycle.subprocess, "Popen", FakeLogs)
    runner._start_logs(run, "cid")
    runner._finish_logs(run)
    chunks = []
    while not run.events_q.empty():
        chunks.append(run.events_q.get())
    text = "".join(chunk for _, chunk in chunks)
    assert secret not in text and "[secret]" in text

    sent = []
    monkeypatch.setattr(runner.client, "finish", lambda run_id, payload: sent.append(payload) or (200, {}))
    runner._finish_until_done(run, "succeeded", None, 0, None, None, report=f"see {secret}")
    assert sent and secret not in json.dumps(sent[0]) and "[secret]" in sent[0]["report"]

    (scratch / "veta" / "pass").write_text("engine-secret-value-1234567890")
    (scratch / "veta" / "webgate_pass").write_text(secret)
    monkeypatch.setattr(lifecycle, "_docker_logs_capped", lambda *a: f"leak {secret}\n")
    runner._save_evidence("wg-hide", "cid", scratch)
    saved = (runner.evidence_dir / "wg-hide" / "container.log").read_text()
    assert secret not in saved and "[secret]" in saved


def test_gate_settings_must_be_complete_and_plain_http():
    env = {**_env(), "VETA_RUNNER_WEBGATE_URL": URL + "/",
           "VETA_RUNNER_WEBGATE_PASSES": "/tmp/passes"}
    cfg = load_config(env)
    assert cfg.webgate_url == URL and cfg.webgate_passes == "/tmp/passes"
    assert load_config(_env()).webgate_url is None
    assert load_config(_env()).webgate_passes is None
    for partial in (
        {**_env(), "VETA_RUNNER_WEBGATE_URL": URL},
        {**_env(), "VETA_RUNNER_WEBGATE_PASSES": "/tmp/passes"},
    ):
        with pytest.raises(ConfigError):
            load_config(partial)
    for bad in ("https://127.0.0.1:7819", "ftp://x", "x", "http://", "http://u:p@x",
                "http://x/path", "http://x?a=1", "http://x#f", "http://x:notaport", "http://x y"):
        with pytest.raises(ConfigError):
            load_config({**_env(), "VETA_RUNNER_WEBGATE_URL": bad,
                         "VETA_RUNNER_WEBGATE_PASSES": "/tmp/passes"})
