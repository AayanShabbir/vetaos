"""Check run fixes: deadline kills, persistent base names, merged 2+3 pass, log lines and command times."""
import hashlib
import json
import stat
from pathlib import Path

import pytest

from test_d2_check import CHECK_TOML, _FakeClient, _junit, _make_patch, _make_repo, _run_check_with_fake_docker
from veta_runner import check, lifecycle
from veta_runner.config import Config

PASS = _junit(("calc", "a", None), ("calc", "b", None))


def _runner(tmp_path, base_sha):
    runner = lifecycle.Runner(Config(
        engine_url="http://127.0.0.1:1", token="x", modules_dir=str(tmp_path / "modules"),
        state_dir=str(tmp_path / "state"), repo_base=str(tmp_path / "repos"),
    ))
    runner.client = _FakeClient()
    runner._test_base_sha = base_sha
    return runner


def _finished(runner):
    (_run_id, payload), = runner.client.finished
    return payload


def _cache_path(state_dir, base_sha):
    key = hashlib.sha256(f"fixture\0{base_sha}\0{hashlib.sha256(CHECK_TOML.encode()).hexdigest()}".encode())
    return state_dir / "check-base" / f"{key.hexdigest()}.json"


# ------------------------------------------------------------------ 1 deadline kill

@pytest.mark.parametrize("pass_no", [1, 2, 3])
def test_deadline_kill_in_any_pass_is_deadline_exceeded_and_never_check_failed(tmp_path, monkeypatch, pass_no):
    repo, base_sha = _make_repo(tmp_path / "repos", {
        "modules/repos/fixture.toml": CHECK_TOML, "src/calc.py": "base\n",
        "tests/run_tests.py": "x\n", "tests/test_old.py": "old\n"})
    patch = _make_patch(repo, tmp_path, {"tests/test_old.py": "changed\n"}) if pass_no > 1 else ""

    def behave(index, _args):
        if index == pass_no:
            return 137, PASS
        return 0, PASS

    runner, _calls, _exits, meta = _run_check_with_fake_docker(
        tmp_path, monkeypatch, behave, patch_text=patch, existing_repo=(repo, base_sha),
        deadline_at="2000-01-01T00:00:00Z")
    payload = _finished(runner)
    assert (payload["outcome"], payload["code"], payload["exit_code"]) == ("failed", "deadline_exceeded", 137)
    assert "report" not in payload
    if pass_no == 1:
        assert runner.check_cache == {}
        assert not _cache_path(runner.state_dir, base_sha).exists()


# ------------------------------------------------------------------ 2 base names survive a restart

def test_base_names_survive_a_runner_restart_and_file_is_private(tmp_path, monkeypatch):
    behave = lambda _i, _a: (0, PASS)
    runner, _calls, _exits, meta = _run_check_with_fake_docker(tmp_path, monkeypatch, behave)
    base_sha = meta["base_sha"]
    path = _cache_path(runner.state_dir, base_sha)
    assert path.is_file()
    data = json.loads(path.read_text())
    assert set(data) == {"repo", "base_sha", "config_sha", "names"}
    assert data["repo"] == "fixture" and data["base_sha"] == base_sha
    assert data["config_sha"] == hashlib.sha256(CHECK_TOML.encode()).hexdigest()
    assert data["names"] == ["calc::a", "calc::b"]
    assert stat.S_IMODE(path.stat().st_mode) == 0o600
    assert stat.S_IMODE((runner.state_dir / "check-base").stat().st_mode) == 0o700
    restarted = _runner(tmp_path, base_sha)
    calls = []
    _run_check_with_fake_docker(tmp_path, monkeypatch, behave, runner=restarted, calls=calls)
    assert len([c for c in calls if c[0] == "run"]) == 1, "base pass is not run again after a restart"
    assert _finished(restarted)["outcome"] == "succeeded"


def _damage(kind, path, base_sha):
    path.parent.mkdir(parents=True, exist_ok=True)
    # every other field is right, so that only the damage itself can make the file unusable
    good = {"repo": "fixture", "base_sha": base_sha, "names": ["calc::a"],
            "config_sha": hashlib.sha256(CHECK_TOML.encode()).hexdigest()}
    if kind == "bad_json":
        path.write_text("{not json")
    elif kind == "wrong_key":
        path.write_text(json.dumps({**good, "repo": "other"}))
    elif kind == "empty_names":
        path.write_text(json.dumps({**good, "names": []}))
    elif kind == "empty_name":
        path.write_text(json.dumps({**good, "names": [""]}))
    elif kind == "symlink":
        target = path.parent / "target.json"
        target.write_text(json.dumps(good))
        path.symlink_to(target)
    elif kind == "oversize":
        path.write_text(json.dumps({**good, "names": ["a" * (1024 * 1024 + 1)]}))


@pytest.mark.parametrize("kind", ["bad_json", "wrong_key", "empty_names", "empty_name", "symlink", "oversize"])
def test_a_damaged_or_wrong_base_names_file_counts_as_missing(tmp_path, monkeypatch, kind):
    _repo, base_sha = _make_repo(tmp_path / "repos", {
        "modules/repos/fixture.toml": CHECK_TOML, "src/calc.py": "base\n",
        "tests/run_tests.py": "x\n", "tests/test_old.py": "old\n"})
    _damage(kind, _cache_path(tmp_path / "state", base_sha), base_sha)
    runner = _runner(tmp_path, base_sha)
    calls = []
    _run_check_with_fake_docker(tmp_path, monkeypatch, lambda _i, _a: (0, PASS), runner=runner, calls=calls)
    assert len([c for c in calls if c[0] == "run"]) == 2, "base pass runs again when the saved names are not usable"


# ------------------------------------------------------------------ 3 merged 2+3 pass

def test_no_test_change_runs_pass_two_three_once_and_uses_its_result_for_both(tmp_path, monkeypatch):
    def behave(index, _args):
        if index == 1:
            return 0, PASS
        return 1, _junit(("calc", "a", None), ("calc", "b", None), ("calc", "c", "failure"))

    runner, calls, _exits, _meta = _run_check_with_fake_docker(tmp_path, monkeypatch, behave)
    assert len([c for c in calls if c[0] == "run"]) == 2
    payload = _finished(runner)
    assert (payload["outcome"], payload["code"]) == ("failed", "check_failed")
    report = json.loads(payload["report"])
    assert report["stage"] == "delivered" and report["failed"] == ["calc::c"]


def test_changed_test_path_still_runs_all_three_passes(tmp_path, monkeypatch):
    repo, base_sha = _make_repo(tmp_path / "repos", {
        "modules/repos/fixture.toml": CHECK_TOML, "src/calc.py": "base\n",
        "tests/run_tests.py": "x\n", "tests/test_old.py": "old\n"})
    patch = _make_patch(repo, tmp_path, {"tests/test_old.py": "changed\n"})
    behave = lambda _i, _a: (0, PASS)
    runner, calls, _exits, _meta = _run_check_with_fake_docker(
        tmp_path, monkeypatch, behave, patch_text=patch, existing_repo=(repo, base_sha))
    assert len([c for c in calls if c[0] == "run"]) == 3
    assert _finished(runner)["outcome"] == "succeeded"


# ------------------------------------------------------------------ 4 logs, command script, times

def _expected_script(commands):
    blocks = []
    for i, command in enumerate(commands, 1):
        blocks.append(
            f"start=$(date +%s)\n(\n{command}\n) || rc=1\nend=$(date +%s)\n"
            "{ printf '%s %s\\n' " + str(i) + " $((end-start)) >> /results/veta-command-times; } 2>/dev/null || :"
        )
    return "\n".join(["rc=0", *blocks, "exit $rc"])


@pytest.mark.parametrize("commands", [["python tests/run_tests.py"], ["echo a", "false"]])
def test_join_commands_builds_the_timing_script_byte_for_byte(commands):
    assert check.join_commands(commands) == _expected_script(commands)


def test_runner_logs_pass_and_command_seconds(tmp_path, monkeypatch):
    logs = []
    monkeypatch.setattr(lifecycle, "log", logs.append)
    runner, _calls, _exits, meta = _run_check_with_fake_docker(
        tmp_path, monkeypatch, lambda _i, _a: (0, PASS),
        command_times={1: "1 2\n", 2: "1 3\n2 4\n"})
    run_id = meta["run_id"]
    assert f"run {run_id}: check pass 1 start" in logs
    assert f"run {run_id}: check pass 2+3 start" in logs
    assert any(line.startswith(f"run {run_id}: check pass 1 end exit 0 seconds ") for line in logs)
    assert any(line.startswith(f"run {run_id}: check pass 2+3 end exit 0 seconds ") for line in logs)
    assert f"run {run_id}: check pass 1 command 1 seconds 2" in logs
    assert f"run {run_id}: check pass 2+3 command 1 seconds 3" in logs
    assert f"run {run_id}: check pass 2+3 command 2 seconds 4" in logs


def test_bad_or_oversized_command_times_never_fail_a_run(tmp_path, monkeypatch):
    logs = []
    monkeypatch.setattr(lifecycle, "log", logs.append)
    runner, _calls, _exits, _meta = _run_check_with_fake_docker(
        tmp_path, monkeypatch, lambda _i, _a: (0, PASS),
        command_times={1: "bad line\n", 2: "1 " + "9" * 5000 + "\n"})
    assert _finished(runner)["outcome"] == "succeeded"
    assert not any(": check pass " in line and " command " in line for line in logs)


def test_one_wrong_line_makes_the_command_times_unusable_as_in_the_rust_runner(tmp_path):
    def read(data):
        (tmp_path / "veta-command-times").write_bytes(data)
        return check.read_command_times(tmp_path)

    assert read(b"1 5\n2 7\n") == [(1, 5), (2, 7)] and read(b"1024 0") == [(1024, 0)] and read(b"") == []
    for data in (b"1025 3\n", b"0 1\n1 2\n", b"1 5\n2 7\nx 3\n", b"1 5\n3 -1\n", b"1  2\n", b"1 2\n\n",
                 b"1 5\r2 7\n", b"1 5\r\n", b"1 " + b"9" * 19 + b"\n", b"4 9 extra\n", b"5\n", b"6 4.5\n"):
        assert read(data) == [], data


# ------------------------------------------------------------------ 5 a result file that a pass did not write

@pytest.mark.parametrize("lost_in", [2, 3])
def test_a_result_file_missing_in_pass_two_or_three_fails_the_check(tmp_path, monkeypatch, lost_in):
    files = {"modules/repos/fixture.toml": CHECK_TOML.replace('"/results/junit.xml"', '"/results/junit.xml", "/results/b.xml"'),
             "src/calc.py": "base\n", "tests/run_tests.py": "x\n", "tests/test_old.py": "old\n"}
    repo, base_sha = _make_repo(tmp_path / "repos", files)
    patch = _make_patch(repo, tmp_path, {"tests/test_new.py": "new\n"})  # passes 2 and 3 run apart

    def behave(index, args):
        if index != lost_in:
            mount = next(arg for arg in args if arg.endswith(":/results"))
            Path(mount.removesuffix(":/results"), "b.xml").write_text(PASS)
        return 0, PASS

    runner, _calls, _exits, _meta = _run_check_with_fake_docker(
        tmp_path, monkeypatch, behave, patch_text=patch, existing_repo=(repo, base_sha))
    payload = _finished(runner)
    assert (payload["outcome"], payload["code"]) == ("failed", "check_failed")
    report = json.loads(payload["report"])
    assert report["failed"] == ["/results/b.xml"]
    assert report["stage"] == {2: "old_tests", 3: "delivered"}[lost_in]


def test_missing_result_in_pass_two_reports_the_missing_test_names_not_the_path(tmp_path, monkeypatch):
    repo, base_sha = _make_repo(tmp_path / "repos", {
        "modules/repos/fixture.toml": CHECK_TOML, "src/calc.py": "base\n",
        "tests/run_tests.py": "x\n", "tests/test_old.py": "old\n"})
    patch = _make_patch(repo, tmp_path, {"tests/test_new.py": "new\n"})  # passes 2 and 3 run apart

    def behave(index, _args):
        return (0, None) if index == 2 else (0, PASS)

    runner, _calls, _exits, _meta = _run_check_with_fake_docker(
        tmp_path, monkeypatch, behave, patch_text=patch, existing_repo=(repo, base_sha))
    payload = _finished(runner)
    assert (payload["outcome"], payload["code"]) == ("failed", "check_failed")
    report = json.loads(payload["report"])
    assert report["failed"] == ["calc::a", "calc::b"]
    assert report["stage"] == "old_tests"
