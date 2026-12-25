"""Slice D3: the runner gives the proxy the engine address from its own settings, and keeps the pass and
the login out of events, evidence logs and reports. No Docker."""
import hashlib
import io
import json
import subprocess

import pytest

from veta_runner import lifecycle
from veta_runner.config import Config, ConfigError, load_config
from veta_runner.docker_cli import DockerError

from test_config import _env
from test_d2_start_order import NETWORK_INFO, _make_module, _make_repo, _meta

PASS = "-".join(("runner", "test", "pass")) + "-" + "p" * 20
LOGIN = "-".join(("login", "test", "value")) + "-" + "q" * 20


def test_the_proxy_engine_address_is_a_runner_setting_with_the_engine_url_as_default():
    assert load_config(_env()).proxy_engine_url == "http://127.0.0.1:9"
    env = {**_env(), "VETA_RUNNER_PROXY_ENGINE_URL": "http://172.17.0.1:8000/"}
    assert load_config(env).proxy_engine_url == "http://172.17.0.1:8000"
    for bad in ("ftp://x", "engine:8000", "http://", "http://user:pw@engine", "http://engine/?a=1",
                "http://engine:notaport", "http://engine/#x", "http://eng ine"):
        with pytest.raises(ConfigError):
            load_config({**_env(), "VETA_RUNNER_PROXY_ENGINE_URL": bad})


def _runner(tmp_path, **config):
    return lifecycle.Runner(Config(
        engine_url="http://engine.internal:8000", token="t", modules_dir=str(tmp_path / "modules"),
        state_dir=str(tmp_path / "state"), repo_base=str(tmp_path / "repos"), **config,
    ))


def test_the_proxy_container_gets_the_address_from_the_settings_never_from_the_run(tmp_path, monkeypatch):
    base_sha = _make_repo(tmp_path / "repos")
    _make_module(tmp_path / "modules")
    calls = []

    def fake_docker(args, timeout=120, quiet=False):
        calls.append(list(args))
        if args[:2] == ["network", "inspect"]:
            return subprocess.CompletedProcess(args, 0, json.dumps(NETWORK_INFO), "")
        if args[0] == "exec" and len(args) > 5:
            return subprocess.CompletedProcess(args, 0, "noroute\n", "")
        return subprocess.CompletedProcess(args, 0, "cid-1\n", "")

    def fake_docker_ok(args, timeout=120, quiet=False):
        fake_docker(args)
        if args[0] == "run" and "vetaos.role=harness" in args:
            raise DockerError("stop here")
        return "cid-1\n"

    monkeypatch.setattr(lifecycle, "docker", fake_docker)
    monkeypatch.setattr(lifecycle, "docker_ok", fake_docker_ok)
    monkeypatch.setattr(lifecycle.hostproof, "check_network", lambda *a: None)
    runner = _runner(tmp_path, proxy_engine_url="http://10.1.2.3:8000")
    meta = {**_meta(base_sha), "engine_url": "http://evil.example.test", "PROXY_ENGINE_URL": "http://evil"}
    run = lifecycle.Run(meta)
    module = lifecycle.load_module(str(tmp_path / "modules"), "fake")
    runner._prepare_scratch(run, module)
    with pytest.raises(DockerError):
        runner._start_containers(run, module)
    proxy = next(c for c in calls if c[0] == "run" and "vetaos.role=proxy" in c)
    harness = next(c for c in calls if c[0] == "run" and "vetaos.role=harness" in c)
    assert "PROXY_ENGINE_URL=http://10.1.2.3:8000" in proxy
    assert not any("evil" in part for part in proxy)
    assert not any("10.1.2.3" in part or "engine.internal" in part for part in harness)
    assert proxy[-1] == lifecycle.PROXY_IMAGE
    assert not any(":/proxy" in part or "proxy.py" in part for part in proxy)
    assert "--entrypoint" not in proxy


def _login_run(tmp_path, run_pass=PASS):
    run = lifecycle.Run({**_meta("a" * 40), "pass": run_pass})
    home = tmp_path / "home"
    home.mkdir(exist_ok=True)
    (home / "creds.json").write_text(json.dumps({"account": "a@b.c", "tokens": {"access": [LOGIN]}}))
    run.home_cred_path = home / "creds.json"
    return run


def test_log_lines_lose_the_pass_and_the_login_before_they_are_split_into_events(tmp_path, monkeypatch):
    runner = _runner(tmp_path)
    run = _login_run(tmp_path)
    long_line = "x" * 8180 + PASS + "y"  # the pass lies across the 8192 byte border

    class FakeLogs:
        def __init__(self, *args, **kwargs):
            self.stdout = io.BytesIO((long_line + f"\nkey {LOGIN} end\n").encode())
            self.stderr = io.BytesIO(f"{PASS}\n".encode())

        def wait(self, timeout=None):
            return 0

    monkeypatch.setattr(lifecycle.subprocess, "Popen", FakeLogs)
    runner._start_logs(run, "cid")
    runner._finish_logs(run)
    chunks = []
    while not run.events_q.empty():
        chunks.append(run.events_q.get())
    text = "".join(chunk for kind, chunk in chunks if kind == "stdout")
    assert PASS not in "".join(c for _, c in chunks) and LOGIN not in "".join(c for _, c in chunks)
    assert "key [secret] end" in text and "[secret]" in "".join(c for k, c in chunks if k == "stderr")


def test_evidence_logs_and_reports_lose_the_pass(tmp_path, monkeypatch):
    runner = _runner(tmp_path)
    scratch = tmp_path / "scratch"
    (scratch / "veta").mkdir(parents=True)
    (scratch / "veta" / "pass").write_text(PASS)
    monkeypatch.setattr(lifecycle, "_docker_logs_capped", lambda *a: f"printed {PASS} here\n")
    runner._save_evidence("r-1", "cid", scratch)  # also the path of a restarted runner: no Run object
    assert (runner.evidence_dir / "r-1" / "container.log").read_text() == "printed [secret] here\n"

    sent = []
    monkeypatch.setattr(runner.client, "finish", lambda run_id, payload: sent.append(payload) or (200, {}))
    run = _login_run(tmp_path)
    runner._finish_until_done(run, "succeeded", None, 0, None, None, report=f"{PASS} and {LOGIN}")
    assert sent[0]["report"] == "[secret] and [secret]"


def test_a_renewed_login_the_container_user_left_private_is_opened_and_stored(tmp_path, monkeypatch):
    runner = _runner(tmp_path)
    run = _login_run(tmp_path)
    run.home = run.home_cred_path.parent
    (run.home / ".tool").mkdir()
    run.home_cred_path = run.home_cred_path.rename(run.home / ".tool" / "creds.json")
    run.stored_cred_path = tmp_path / "stored.json"
    run.stored_cred_path.write_text("old")
    run.cred_before = hashlib.sha256(b"old").hexdigest()
    run.home_cred_path.chmod(0)  # to a runner that is not root: the same as another user's 0600 file
    (run.home / ".tool").chmod(0)  # and a folder the tool made anew, private to it
    calls = []

    def fake_docker(args, timeout=120, quiet=False):
        calls.append(list(args))
        run.home_cred_path.parent.chmod(0o755)
        run.home_cred_path.chmod(0o644)
        return subprocess.CompletedProcess(args, 0, "", "")

    monkeypatch.setattr(lifecycle, "docker", fake_docker)
    runner._copy_back_credential(run)
    assert run.stored_cred_path.read_text() == run.home_cred_path.read_text()
    assert len(calls) == 1
    assert calls[0][calls[0].index("--user") + 1] == "10001:10001"
    assert calls[0][-3:] == ["a+rX", "/run-home/.tool", "/run-home/.tool/creds.json"]
