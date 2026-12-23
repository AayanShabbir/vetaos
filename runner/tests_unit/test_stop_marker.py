"""The marker of rust/veta-stop: no claim and no new container until a person removes it."""
import json
import re
import subprocess
from pathlib import Path

import pytest

import veta_runner.lifecycle as lifecycle
from veta_runner.config import Config

from test_d2_start_order import NETWORK_INFO, _make_module, _make_repo, _meta

META = {
    "run_id": "r1", "harness": "fake", "repo": "fixture", "base_sha": "a" * 40,
    "deadline_at": "2099-01-01T00:00:00.000Z", "paths": ["src/"], "task": "t", "pass": "p",
}


class _ClaimSpy:
    calls = 0

    def claim(self, *_args):
        self.calls += 1
        return 200, {"run": None}

    def events(self, *_args):
        return 200, {}


@pytest.fixture
def runner(tmp_path, monkeypatch):
    runner = lifecycle.Runner(Config(
        engine_url="http://127.0.0.1:1", token="x", modules_dir=str(tmp_path),
        state_dir=str(tmp_path / "state"), repo_base=str(tmp_path),
    ))
    monkeypatch.setattr(lifecycle, "read_mem_available_bytes", lambda path: 64 * 2**30)
    runner.client = _ClaimSpy()
    return runner


def test_no_claim_until_the_marker_is_removed(runner):
    marker = runner.state_dir / "STOP"
    marker.touch()
    runner._maybe_claim()
    assert runner.client.calls == 0
    marker.unlink()
    runner._maybe_claim()
    assert runner.client.calls == 1


def test_a_marker_that_cannot_be_read_counts_as_stop(runner, monkeypatch):
    def refuse(_path):
        raise PermissionError("no")
    monkeypatch.setattr(lifecycle.os, "lstat", refuse)
    runner._maybe_claim()
    assert runner.client.calls == 0


def test_a_run_claimed_before_the_stop_starts_no_container(runner, monkeypatch):
    calls = []
    monkeypatch.setattr(lifecycle, "docker", lambda args, **_: calls.append(args))
    monkeypatch.setattr(lifecycle, "docker_ok", lambda args, **_: calls.append(args))
    (runner.state_dir / "STOP").touch()
    run = lifecycle.Run(META)
    with pytest.raises(lifecycle.DockerError, match="stop marker"):
        runner._start_containers(run, None)
    with pytest.raises(lifecycle.DockerError, match="stop marker"):
        runner._run_check_container(run, None, None, None, None)
    assert calls == []


def _fake_docker(monkeypatch, on_run=lambda role: None, on_wait=lambda: None, exit_code=0):
    """Every `docker run` answers `<role>-1`. Returns the ids removed with `rm -f`."""
    removed = []

    def docker(args, timeout=120, quiet=False):
        out = ""
        if args[:2] == ["network", "inspect"]:
            out = json.dumps(NETWORK_INFO)
        elif args[0] == "run":
            role = next(a for a in args if a.startswith("vetaos.role=")).split("=")[1]
            on_run(role)
            out = f"{role}-1\n"
        elif args[0] == "wait":
            on_wait()
            out = f"{exit_code}\n"
        elif args[:2] == ["rm", "-f"]:
            removed.append(args[2])
        return subprocess.CompletedProcess(args, 0, out, "")

    monkeypatch.setattr(lifecycle, "docker", docker)
    monkeypatch.setattr(lifecycle, "docker_ok", lambda args, **kw: docker(args, **kw).stdout)
    monkeypatch.setattr(lifecycle.hostproof, "check_network", lambda *a: None)
    monkeypatch.setattr(lifecycle.Runner, "_start_logs", lambda *a: None)
    return removed


CHECK = lifecycle.check.CheckConfig(image="i", commands=["true"], results=[], tests=[])


@pytest.mark.parametrize("role", ["proxy", "harness", "check"])
def test_a_container_whose_start_was_on_its_way_at_the_stop_is_removed(runner, tmp_path, monkeypatch, role):
    def stop_during(started):
        if started == role:
            (runner.state_dir / "STOP").touch()

    removed = _fake_docker(monkeypatch, on_run=stop_during)
    run = lifecycle.Run(META)
    with pytest.raises(lifecycle.DockerError, match="stop marker"):
        if role == "check":
            runner._run_check_container(run, CHECK, tmp_path, tmp_path, tmp_path)
        else:
            _make_module(tmp_path)
            runner._start_containers(run, lifecycle.load_module(str(tmp_path), "fake"))
    # at once, not in the teardown: that waits for the engine, which may be down
    assert removed == [f"{role}-1"]


def test_a_harness_ended_by_the_stop_is_not_reported_as_succeeded(runner, tmp_path, monkeypatch):
    base_sha = _make_repo(tmp_path)
    _make_module(tmp_path)
    _fake_docker(monkeypatch, on_wait=(runner.state_dir / "STOP").touch)
    monkeypatch.setattr(runner, "_account_matches", lambda *a: True)
    monkeypatch.setattr(runner, "_wait_events", lambda run: True)
    reports = []
    monkeypatch.setattr(runner, "_report", lambda run, *result: reports.append(result))
    runner._run_worker(lifecycle.Run(_meta(base_sha)))
    assert [r[:2] for r in reports] == [("failed", "runner_error")]


def test_a_check_ended_by_the_stop_gives_no_verdict(runner, tmp_path, monkeypatch):
    _fake_docker(monkeypatch, on_wait=(runner.state_dir / "STOP").touch, exit_code=143)
    with pytest.raises(lifecycle.DockerError, match="stop marker"):
        runner._run_check_container(lifecycle.Run(META), CHECK, tmp_path, tmp_path, tmp_path)


def test_the_rust_program_uses_the_same_marker_name():
    source = Path(__file__).parents[2] / "rust/veta-stop/src/main.rs"
    name = re.search(r'const MARKER: &str = "([^"]+)"', source.read_text()).group(1)
    assert name == lifecycle.STOP_MARKER
