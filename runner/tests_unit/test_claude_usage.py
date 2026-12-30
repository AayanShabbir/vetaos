"""A Claude run takes its usage from the last stream-json {"type":"result"} line when no usage.json exists."""
import io
import json
from pathlib import Path

from veta_runner import check, lifecycle

from test_d2_start_order import DIGEST, _make_repo, _meta
from test_webgate import _client, _fake_docker, _runner

STREAM = Path(__file__).parent / "fixtures" / "claude_stream.jsonl"
RESULT = STREAM.read_text().splitlines()[-1]
EXPECTED = {
    "tokens_in": 920,
    "tokens_out": 340,
    "tokens_cached": 15000,
    "cost_usd": 0.0421,
    "cost_source": "claude_result",
    "model": "claude-sonnet-4-5-20250929",
}


def _setup_claude(tmp_path):
    base_sha = _make_repo(tmp_path / "repos")
    folder = tmp_path / "modules" / "claude"
    folder.mkdir(parents=True)
    (folder / "module.toml").write_text(
        f'version = "1"\nimage = "{DIGEST}"\ncommand = ["claude", "-p"]\n'
    )
    return base_sha


def test_the_result_line_is_read_and_mapped():
    assert check.as_result_line(RESULT.encode()) == RESULT
    assert check.read_result_usage(RESULT) == EXPECTED
    assert [check.as_result_line(line.encode()) for line in STREAM.read_text().splitlines()] == [
        None, None, RESULT,
    ]


def test_an_error_result_still_costs_and_bad_values_stay_unknown():
    error = json.dumps({
        "type": "result", "subtype": "error_max_turns", "is_error": True,
        "total_cost_usd": 0.02,
        "usage": {"input_tokens": 5, "output_tokens": "many", "cache_read_input_tokens": -1},
        "modelUsage": {"bad model name": {"costUSD": 1.0}},
    })
    assert check.read_result_usage(error) == {"cost_usd": 0.02, "cost_source": "claude_result"}
    for bad in (
        None, "", "[]", "{", "[" * 40000, RESULT * 200,
        json.dumps({"type": "assistant", "total_cost_usd": 1.0}),
        json.dumps({"type": "result", "total_cost_usd": True}),
        json.dumps({"type": "result", "total_cost_usd": float("nan")}),
        json.dumps({"type": "result", "total_cost_usd": 10**7}),
        json.dumps({"type": "result", "usage": {"input_tokens": True, "cache_creation_input_tokens": 1,
                                                "output_tokens": 1.5, "cache_read_input_tokens": 10**13}}),
    ):
        assert check.read_result_usage(bad) is None, bad
    assert len(RESULT) < check.MAX_RESULT_LINE_BYTES
    assert check.as_result_line((RESULT + " " * check.MAX_RESULT_LINE_BYTES).encode()) is None


def test_the_log_pump_keeps_the_last_result_line_of_a_claude_stdout(tmp_path, monkeypatch):
    runner = _runner(tmp_path)
    later = json.dumps({"type": "result", "subtype": "success", "total_cost_usd": 0.5})
    lines = STREAM.read_text() + later + "\nnot json\n"

    class FakeLogs:
        def __init__(self, *args, **kwargs):
            self.stdout = io.BytesIO(lines.encode())
            self.stderr = io.BytesIO(b'{"type":"result","total_cost_usd":9}\n')

        def wait(self, timeout=None):
            return 0

    monkeypatch.setattr(lifecycle.subprocess, "Popen", FakeLogs)
    run = lifecycle.Run({**_meta("a" * 40), "harness": "claude"})
    runner._start_logs(run, "cid")
    runner._finish_logs(run)
    assert run.claude_result_line == later
    other = lifecycle.Run({**_meta("a" * 40), "harness": "codex"})
    runner._start_logs(other, "cid")
    runner._finish_logs(other)
    assert other.claude_result_line is None


def test_a_claude_run_without_usage_json_reports_the_result_line_usage(tmp_path, monkeypatch):
    base_sha = _setup_claude(tmp_path)
    runner = _runner(tmp_path)
    finished, calls = [], []
    _fake_docker(monkeypatch, calls)
    monkeypatch.setattr(lifecycle.Runner, "_start_logs",
                        lambda _self, run, _cid: setattr(run, "claude_result_line", RESULT))
    runner._account_matches = lambda *a: True
    runner._wait_events = lambda run: True
    _client(runner, finished=finished)
    runner._run_worker(lifecycle.Run({
        **_meta(base_sha), "run_id": "cl-1", "harness": "claude", "account": "not verified",
    }))
    assert len(finished) == 1 and finished[0][1]["outcome"] == "succeeded"
    assert finished[0][1]["usage"] == EXPECTED


def test_a_usage_json_that_is_present_wins_over_the_result_line(tmp_path, monkeypatch):
    base_sha = _setup_claude(tmp_path)
    runner = _runner(tmp_path)
    finished, calls = [], []
    written = {"tokens_in": 7, "tokens_out": 3, "cost_usd": 0.01, "cost_source": "tool", "model": "claude-x"}

    def write_usage(role, _args):
        if role == "harness":
            (runner.runs_dir / "cl-2" / "out" / "usage.json").write_text(json.dumps(written))

    _fake_docker(monkeypatch, calls, on_run=write_usage)
    monkeypatch.setattr(lifecycle.Runner, "_start_logs",
                        lambda _self, run, _cid: setattr(run, "claude_result_line", RESULT))
    runner._account_matches = lambda *a: True
    runner._wait_events = lambda run: True
    _client(runner, finished=finished)
    runner._run_worker(lifecycle.Run({
        **_meta(base_sha), "run_id": "cl-2", "harness": "claude", "account": "not verified",
    }))
    assert len(finished) == 1 and finished[0][1]["outcome"] == "succeeded"
    assert finished[0][1]["usage"] == written


def test_a_wrong_usage_json_that_is_present_stays_unknown(tmp_path, monkeypatch):
    base_sha = _setup_claude(tmp_path)
    runner = _runner(tmp_path)
    finished, calls = [], []

    def write_usage(role, _args):
        if role == "harness":
            (runner.runs_dir / "cl-3" / "out" / "usage.json").write_text("{not json")

    _fake_docker(monkeypatch, calls, on_run=write_usage)
    monkeypatch.setattr(lifecycle.Runner, "_start_logs",
                        lambda _self, run, _cid: setattr(run, "claude_result_line", RESULT))
    runner._account_matches = lambda *a: True
    runner._wait_events = lambda run: True
    _client(runner, finished=finished)
    runner._run_worker(lifecycle.Run({
        **_meta(base_sha), "run_id": "cl-3", "harness": "claude", "account": "not verified",
    }))
    assert len(finished) == 1 and finished[0][1]["outcome"] == "succeeded"
    assert "usage" not in finished[0][1]
