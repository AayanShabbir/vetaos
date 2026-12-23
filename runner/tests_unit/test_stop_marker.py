"""The marker of rust/veta-stop: no claim and no new container until a person removes it."""
import re
from pathlib import Path

import pytest

import veta_runner.lifecycle as lifecycle
from veta_runner.config import Config

META = {
    "run_id": "r1", "harness": "fake", "repo": "fixture", "base_sha": "a" * 40,
    "deadline_at": "2099-01-01T00:00:00.000Z", "paths": ["src/"], "task": "t", "pass": "p",
}


class _ClaimSpy:
    calls = 0

    def claim(self, *_args):
        self.calls += 1
        return 200, {"run": None}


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


def test_the_rust_program_uses_the_same_marker_name():
    source = Path(__file__).parents[2] / "rust/veta-stop/src/main.rs"
    name = re.search(r'const MARKER: &str = "([^"]+)"', source.read_text()).group(1)
    assert name == lifecycle.STOP_MARKER
