"""D03 on the runner side: the limit of 4 working runs belongs to the engine, which exempts waiting parents.

The runner cannot see which of its runs wait, so a local cap on active runs can lock the system up
(contract section 5: 'this limit applies only when a run is claimed'). Only the memory rule may stop a claim.
"""
import pytest

import veta_runner.lifecycle as lifecycle
from veta_runner.config import Config


class _ClaimSpy:
    def __init__(self):
        self.calls = []

    def claim(self, runner_id, allow_child, allow_lead):
        self.calls.append((runner_id, allow_child, allow_lead))
        return 200, {"run": None}


def _runner(tmp_path, monkeypatch, memory_bytes):
    config = Config(
        engine_url="http://127.0.0.1:1", token="x", modules_dir=str(tmp_path),
        state_dir=str(tmp_path / "state"), repo_base=str(tmp_path),
    )
    runner = lifecycle.Runner(config)
    monkeypatch.setattr(lifecycle, "read_mem_available_bytes", lambda path: memory_bytes)
    runner.client = _ClaimSpy()
    return runner


def _hold(runner, count):
    for i in range(count):
        meta = {
            "run_id": f"waiting-{i}", "harness": "fake", "repo": "fixture", "base_sha": "a" * 40,
            "deadline_at": "2099-01-01T00:00:00.000Z", "paths": ["src/"], "task": "t", "pass": "p",
        }
        runner.runs[meta["run_id"]] = lifecycle.Run(meta)


@pytest.mark.parametrize("held", [4, 7])
def test_d03_runner_still_claims_while_its_runs_wait_for_children(tmp_path, monkeypatch, held):
    runner = _runner(tmp_path, monkeypatch, memory_bytes=64 * 2**30)
    _hold(runner, held)
    runner._maybe_claim()
    assert len(runner.client.calls) == 1, "claim must be asked; the engine decides who works"
    assert runner.client.calls[0][1:] == (True, True)


def test_d21_runner_still_calls_claim_when_memory_refuses_everything(tmp_path, monkeypatch):
    """Ruling 'D1, D21': both flags false still reaches the engine, which keeps the first refusal time."""
    runner = _runner(tmp_path, monkeypatch, memory_bytes=1 * 2**30)
    runner._maybe_claim()
    assert [call[1:] for call in runner.client.calls] == [(False, False)]
