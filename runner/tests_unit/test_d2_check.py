"""D2 check-run units: JUnit parsing, config at base SHA, tests restore, report file, outcome mapping."""
import hashlib
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from veta_runner import check, lifecycle
from veta_runner.config import Config
from veta_runner.docker_cli import DockerError

GIT = ["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid"]
DIGEST = "sha256:" + "ab" * 32
CHECK_TOML = f'''[repo]
hosts = []

[check]
image = "{DIGEST}"
commands = ["python tests/run_tests.py"]
results = ["/results/junit.xml"]
tests = ["tests/"]
'''


def _sha(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _git(path, *args):
    return subprocess.run([*GIT, "-C", str(path), *args], check=True,
                          capture_output=True, text=True).stdout


def _make_repo(base: Path, files: dict):
    repo = base / "fixture"
    repo.mkdir(parents=True)
    for rel, text in files.items():
        (repo / rel).parent.mkdir(parents=True, exist_ok=True)
        (repo / rel).write_text(text)
    subprocess.run([*GIT, "init", "-q", "-b", "main", str(repo)], check=True)
    subprocess.run([*GIT, "-C", str(repo), "add", "."], check=True)
    subprocess.run([*GIT, "-C", str(repo), "commit", "-qm", "base"], check=True)
    sha = subprocess.run([*GIT, "-C", str(repo), "rev-parse", "HEAD"], check=True,
                         capture_output=True, text=True).stdout.strip()
    return repo, sha


def _make_patch(repo: Path, tmp: Path, changes: dict):
    work = tmp / f"patchwork-{len(list(tmp.glob('patchwork-*')))}"
    subprocess.run([*GIT, "clone", "-q", str(repo), str(work)], check=True)
    for rel, text in changes.items():
        target = work / rel
        if text is None:
            target.unlink()
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(text)
    subprocess.run([*GIT, "-C", str(work), "add", "-A"], check=True)
    return subprocess.run([*GIT, "-C", str(work), "diff", "--cached", "--no-color"],
                          check=True, capture_output=True, text=True).stdout


def _junit(*cases):
    parts = ["<testsuite>"]
    for classname, name, status in cases:
        inner = f"<{status}/>" if status else ""
        parts.append(f'<testcase classname="{classname}" name="{name}">{inner}</testcase>')
    parts.append("</testsuite>")
    return "".join(parts)


# ------------------------------------------------------------------ JUnit parsing

def test_d2x_junit_parsing_pass_failure_error_skipped(tmp_path):
    results = tmp_path / "results"
    results.mkdir()
    (results / "junit.xml").write_text(_junit(
        ("calc", "test_pass", None),
        ("calc", "test_fail", "failure"),
        ("calc", "test_error", "error"),
        ("calc", "test_skip", "skipped"),
    ))
    summary = check.read_junit_results(results, ["/results/junit.xml"])
    assert summary.passing == {"calc::test_pass"}
    assert summary.failing == ["calc::test_fail", "calc::test_error", "calc::test_skip"]
    assert summary.total == 4


def test_d2x_junit_doctype_and_entity_are_refused_before_parsing():
    good = '<testsuite><testcase classname="c" name="t"/></testsuite>'
    doctype = '<!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>' + good
    entity = '<!ENTITY x "y">' + good
    assert check.parse_junit_document(good.encode()).passing == {"c::t"}
    assert check.parse_junit_document(doctype.encode()) is None
    assert check.parse_junit_document(entity.encode()) is None


def test_d2x_junit_oversized_missing_empty_or_broken_file_gives_no_names(tmp_path):
    results = tmp_path / "results"
    results.mkdir()
    big = ("<testsuite>" + '<testcase classname="c" name="t"/>' * 40000 + "</testsuite>")
    assert len(big.encode()) > check.MAX_JUNIT_BYTES
    (results / "big.xml").write_text(big)
    (results / "empty.xml").write_text("")
    (results / "bad.xml").write_text("<testsuite><testcase")
    summary = check.read_junit_results(
        results, ["/results/big.xml", "/results/empty.xml", "/results/bad.xml", "/results/missing.xml"]
    )
    assert summary.passing == set() and summary.total == 0


# ------------------------------------------------------------------ config at base SHA

def test_d2x_config_is_read_at_the_base_sha_not_the_patch_or_tip(tmp_path):
    repo, base_sha = _make_repo(tmp_path / "repos", {
        "modules/repos/fixture.toml": CHECK_TOML,
        "src/a.txt": "a\n",
    })
    (repo / "modules/repos/fixture.toml").write_text(CHECK_TOML.replace("run_tests.py", "evil.py"))
    _git(repo, "add", ".")
    _git(repo, "commit", "-qm", "later")
    git_host = tmp_path / "git-host"
    subprocess.run([*GIT, "clone", "-q", "--no-hardlinks", str(repo), str(tmp_path / "clone")], check=True)
    shutil.copytree(tmp_path / "clone" / ".git", git_host)
    config, config_sha = check.read_base_config("fixture", base_sha, git_host, repo)
    assert config.commands == ["python tests/run_tests.py"]
    assert config.results == ["/results/junit.xml"] and config.tests == ["tests/"]
    assert config_sha == _sha(CHECK_TOML)


@pytest.mark.parametrize("body", [
    CHECK_TOML.replace(DIGEST, "python:3.12-slim-bookworm"),
    CHECK_TOML.replace('commands = ["python tests/run_tests.py"]', "commands = []"),
    CHECK_TOML.replace('results = ["/results/junit.xml"]', 'results = ["junit.xml"]'),
    CHECK_TOML.replace('results = ["/results/junit.xml"]', 'results = []'),
    CHECK_TOML.replace('tests = ["tests/"]', 'tests = "tests/"'),
    "[repo]\nhosts = []\n",
])
def test_d2x_invalid_check_config_is_refused(body):
    with pytest.raises(check.CheckError):
        check.parse_check_config(body.encode())


def test_d2x_config_missing_at_base_sha_is_refused(tmp_path):
    repo, base_sha = _make_repo(tmp_path / "repos", {"src/a.txt": "a\n"})
    git_host = tmp_path / "git-host"
    shutil.copytree(repo / ".git", git_host)
    with pytest.raises(check.CheckError):
        check.read_base_config("fixture", base_sha, git_host, repo)


# ------------------------------------------------------------------ tests restore

def test_d2x_restore_tests_puts_changed_added_and_deleted_paths_back(tmp_path):
    base_files = {
        "src/calc.py": "base\n",
        "tests/test_old.py": "old\n",
        "tests/test_keep.py": "keep\n",
        "tests/test_gone.py": "gone\n",
        "engine/pyproject.toml": "p=1\n",
    }
    repo, base_sha = _make_repo(tmp_path / "repos", base_files)
    patch = _make_patch(repo, tmp_path, {
        "src/calc.py": "patched\n",
        "tests/test_old.py": "changed\n",
        "tests/test_keep.py": None,
        "tests/test_new.py": "new\n",
        "engine/pyproject.toml": "p=2\n",
    })
    work = tmp_path / "work"
    subprocess.run([*GIT, "clone", "-q", str(repo), str(work)], check=True)
    shutil.rmtree(work / ".git")
    check.apply_patch(work, patch)
    diff = check.restore_tests(work, repo / ".git", base_sha, ["tests/", "engine/pyproject.toml"])
    assert diff == {
        "added": ["tests/test_new.py"],
        "modified": ["engine/pyproject.toml", "tests/test_old.py"],
        "deleted": ["tests/test_keep.py"],
    }
    assert (work / "tests/test_old.py").read_text() == "old\n"
    assert (work / "tests/test_keep.py").read_text() == "keep\n"
    assert (work / "tests/test_gone.py").read_text() == "gone\n"
    assert not (work / "tests/test_new.py").exists()
    assert (work / "engine/pyproject.toml").read_text() == "p=1\n"
    assert (work / "src/calc.py").read_text() == "patched\n"
    assert not (work / ".git").exists()


def test_d2x_apply_patch_refuses_a_patch_that_does_not_apply(tmp_path):
    repo, _base = _make_repo(tmp_path / "repos", {"src/a.txt": "a\n"})
    work = tmp_path / "work"
    subprocess.run([*GIT, "clone", "-q", str(repo), str(work)], check=True)
    import shutil
    shutil.rmtree(work / ".git")
    with pytest.raises(check.CheckError):
        check.apply_patch(work, "diff --git a/src/a.txt b/src/a.txt\n@@ -1 +1 @@\n-zzz\n+yyy\n")


# ------------------------------------------------------------------ report file

def test_d2x_report_reader_regular_file_only_link_refused_and_size_limit(tmp_path):
    out = tmp_path / "out"
    out.mkdir()
    assert check.read_report_text(out) is None
    (out / "report.json").write_text('{"verdict": "PASS"}')
    assert check.read_report_text(out) == '{"verdict": "PASS"}'
    limit = check.MAX_REPORT_BYTES
    (out / "report.json").write_bytes(b"a" * limit)
    assert check.read_report_text(out) == "a" * limit
    (out / "report.json").write_bytes(b"a" * (limit + 1))
    assert check.read_report_text(out) is None
    (out / "report.json").unlink()
    other = tmp_path / "other.json"
    other.write_text("SECRET")
    (out / "report.json").symlink_to(other)
    assert check.read_report_text(out) is None
    (out / "report.json").unlink()
    (out / "report.json").mkdir()
    assert check.read_report_text(out) is None
    (out / "report.json").rmdir()
    real = tmp_path / "real-out"
    real.mkdir()
    (real / "report.json").write_text("payload")
    out.rmdir()
    out.symlink_to(real)
    assert check.read_report_text(out) is None


# ------------------------------------------------------------------ outcome mapping (pure)

def test_d2x_outcome_mapping_reports_stage_failed_and_fingerprint():
    report_text = check.build_report("old_tests", ["calc::b"])
    report = json.loads(report_text)
    assert report["stage"] == "old_tests" and report["failed"] == ["calc::b"]
    assert report["failed_total"] == 1
    assert report["changed_files"] == [] and report["changed_files_total"] == 0
    assert report["changed_test_files"] == [] and report["changed_test_files_total"] == 0
    expected = hashlib.sha256(json.dumps(
        {"stage": "old_tests", "failed": ["calc::b"]}, sort_keys=True).encode()).hexdigest()
    assert report["fingerprint"] == expected == check.fingerprint("old_tests", ["calc::b"])
    outcome, code, built = check.outcome_for(["calc::a", "calc::b"], {"calc::a"}, 0, [], 2, True)
    assert (outcome, code, built) == ("failed", "tests_changed", report_text)
    outcome, code, built = check.outcome_for(["calc::a", "calc::b"], {"calc::a"}, 0, [], 2, False)
    assert (outcome, code) == ("failed", "check_failed") and json.loads(built)["stage"] == "old_tests"
    outcome, code, built = check.outcome_for(["calc::a", "calc::b"], {"calc::a"}, 1, ["calc::a"], 2, True)
    assert (outcome, code) == ("failed", "check_failed"), "run 3 failed too, so not tests_changed"
    outcome, code, built = check.outcome_for(["calc::a", "calc::b"], {"calc::a", "calc::b"}, 1,
                                            ["calc::a", "calc::c"], 2, True)
    assert (outcome, code) == ("failed", "check_failed")
    assert json.loads(built) == {
        "stage": "delivered", "failed": ["calc::a", "calc::c"], "failed_total": 2,
        "fingerprint": check.fingerprint("delivered", ["calc::a", "calc::c"]),
        "changed_files": [], "changed_files_total": 0,
        "changed_test_files": [], "changed_test_files_total": 0,
    }
    assert check.outcome_for(["calc::a"], {"calc::a"}, 0, ["calc::a"], 1, False)[0] == "failed"
    assert check.outcome_for(["calc::a"], {"calc::a"}, 0, [], 0, False)[0] == "failed"
    outcome, code, built = check.outcome_for(["calc::a"], {"calc::a"}, 0, [], 1, False)
    assert (outcome, code) == ("succeeded", None) and built is not None
    assert json.loads(built)["stage"] == "delivered" and json.loads(built)["failed"] == []


# ------------------------------------------------------------------ outcome mapping with faked docker

class _FakeClient:
    def __init__(self):
        self.finished = []

    def finish(self, run_id, payload):
        self.finished.append((run_id, payload))
        return 200, {}

    def events(self, run_id, runner_id, batch):
        return 200, {}


def _run_check_with_fake_docker(tmp_path, monkeypatch, behave, patch_text="", config_text=CHECK_TOML,
                                repo_files=None, runner=None, calls=None, exits=None,
                                existing_repo=None, deadline_at="2099-01-01T00:00:00Z",
                                command_times=None):
    files = {
        "modules/repos/fixture.toml": config_text,
        "src/calc.py": "base\n",
        "tests/run_tests.py": "x\n",
        "tests/test_old.py": "old\n",
    }
    if repo_files is not None:
        files = repo_files
    if runner is None:
        if existing_repo is not None:
            repo, base_sha = existing_repo
        else:
            repo, base_sha = _make_repo(tmp_path / "repos", files)
        runner = lifecycle.Runner(Config(
            engine_url="http://127.0.0.1:1", token="x", modules_dir=str(tmp_path / "modules"),
            state_dir=str(tmp_path / "state"), repo_base=str(tmp_path / "repos"),
        ))
        runner.client = _FakeClient()
    else:
        base_sha = runner._test_base_sha
    calls = calls if calls is not None else []
    exits = exits if exits is not None else {}

    def fake_docker(args, timeout=120, quiet=False):
        calls.append(list(args))
        if args[0] == "wait":
            return subprocess.CompletedProcess(args, 0, f"{exits.get(args[1], 0)}\n", "")
        if args[0] == "rm":
            return subprocess.CompletedProcess(args, 0, "", "")
        raise AssertionError(args)

    def fake_docker_ok(args, timeout=120, quiet=False):
        calls.append(list(args))
        if args[0] != "run":
            raise AssertionError(args)
        results_dir = None
        for i, token in enumerate(args):
            if token == "-v" and args[i + 1].endswith(":/results"):
                results_dir = Path(args[i + 1][: -len(":/results")])
        assert results_dir is not None and results_dir.is_dir() and not list(results_dir.iterdir()), \
            "/results must be an empty folder at the start of each run"
        index = sum(1 for c in calls if c and c[0] == "run")
        exit_code, xml_text = behave(index, args)
        if xml_text is not None:
            (results_dir / "junit.xml").write_text(xml_text)
        if command_times and index in command_times:
            (results_dir / "veta-command-times").write_text(command_times[index])
        cid = f"cid-{index}"
        exits[cid] = exit_code
        return cid + "\n"

    monkeypatch.setattr(lifecycle, "docker", fake_docker)
    monkeypatch.setattr(lifecycle, "docker_ok", fake_docker_ok)
    monkeypatch.setattr(lifecycle.Runner, "_start_logs", lambda self, run, cid: None)
    meta = {
        "run_id": f"check-{len(calls)}-{id(runner)}", "harness": "check", "repo": "fixture",
        "base_sha": base_sha, "deadline_at": deadline_at, "paths": [],
        "task": "t", "pass": "p", "account": None, "patch": patch_text,
        "patch_sha256": _sha(patch_text),
    }
    runner._run_worker(lifecycle.Run(meta))
    return runner, calls, exits, meta


def _make_check_patch(tmp_path, changes):
    repo = tmp_path / "repos" / "fixture"
    return _make_patch(repo, tmp_path, changes)


def test_d2x_check_run_tests_changed_with_faked_docker(tmp_path, monkeypatch):
    files = {"modules/repos/fixture.toml": CHECK_TOML, "src/calc.py": "base\n",
             "tests/run_tests.py": "x\n", "tests/test_old.py": "old\n"}
    repo, base_sha = _make_repo(tmp_path / "repos", files)
    patch = _make_patch(repo, tmp_path, {"tests/test_old.py": "changed\n"})

    def behave(index, args):
        if index == 1:
            return 0, _junit(("calc", "a", None), ("calc", "b", None))
        if index == 2:
            return 1, _junit(("calc", "a", None), ("calc", "b", "failure"))
        return 0, _junit(("calc", "a", None), ("calc", "b", None))

    runner, calls, _exits, meta = _run_check_with_fake_docker(
        tmp_path, monkeypatch, behave, patch_text=patch, existing_repo=(repo, base_sha))
    (run_id, payload), = runner.client.finished
    assert payload["outcome"] == "failed" and payload["code"] == "tests_changed"
    assert payload["patch_sha256"] == _sha(patch)
    report = json.loads(payload["report"])
    assert report["stage"] == "old_tests" and report["failed"] == ["calc::b"]
    assert report["fingerprint"] == check.fingerprint("old_tests", ["calc::b"])
    run_calls = [c for c in calls if c[0] == "run"]
    assert len(run_calls) == 3
    for call in run_calls:
        assert call[call.index("--network") + 1] == "none"
        assert call[call.index("--cap-drop") + 1] == "ALL"
        assert call[call.index("--security-opt") + 1] == "no-new-privileges"
        assert call[call.index("--pids-limit") + 1] == "512"
        assert call[call.index("--memory") + 1] == "1536m"
        assert call[call.index("--memory-swap") + 1] == "1536m"
        assert call[call.index("--cpus") + 1] == "2"
        assert call[call.index("--user") + 1] == "10001:10001"
        assert call[call.index("--entrypoint") + 1] == "timeout"
        assert "vetaos.role=harness" not in call and "vetaos.role=check" in call
        assert f"vetaos.run_id={meta['run_id']}" in call
        assert call[-3:] == ["sh", "-c", check.join_commands(["python tests/run_tests.py"])]
    removed = [c[2] for c in calls if c[0] == "rm" and c[1] == "-f"]
    assert sorted(removed) == ["cid-1", "cid-2", "cid-3"]


def test_d2x_check_run_check_failed_old_tests_and_delivered_with_faked_docker(tmp_path, monkeypatch):
    behave = lambda index, _args: (
        (0, _junit(("calc", "a", None), ("calc", "b", None))) if index == 1 else
        (1, _junit(("calc", "a", None), ("calc", "b", "failure")))
    )
    runner, calls, _exits, _ = _run_check_with_fake_docker(tmp_path, monkeypatch, behave)
    payload = runner.client.finished[0][1]
    assert (payload["outcome"], payload["code"]) == ("failed", "check_failed")
    assert json.loads(payload["report"])["stage"] == "old_tests"

    def behave2(index, _args):
        if index == 1:
            return 0, _junit(("calc", "a", None), ("calc", "b", None))
        if index == 2:
            return 0, _junit(("calc", "a", None), ("calc", "b", None))
        return 1, _junit(("calc", "a", None), ("calc", "b", None), ("calc", "c", "failure"))

    # The patch adds a test, so pass 3 has its own tree and runs on its own.
    repo, base_sha = _make_repo(tmp_path / "b" / "repos", {
        "modules/repos/fixture.toml": CHECK_TOML, "src/calc.py": "base\n",
        "tests/run_tests.py": "x\n", "tests/test_old.py": "old\n"})
    patch = _make_patch(repo, tmp_path / "b", {"tests/test_new.py": "new\n"})
    runner2, _calls, _exits, meta2 = _run_check_with_fake_docker(
        tmp_path / "b", monkeypatch, behave2, patch_text=patch, existing_repo=(repo, base_sha))
    payload2 = runner2.client.finished[0][1]
    assert (payload2["outcome"], payload2["code"]) == ("failed", "check_failed")
    assert json.loads(payload2["report"])["stage"] == "delivered"
    assert json.loads(payload2["report"])["failed"] == ["calc::c"]


def test_d2x_check_run_succeeds_and_caches_base_names(tmp_path, monkeypatch):
    behave = lambda _index, _args: (0, _junit(("calc", "a", None), ("calc", "b", None)))
    runner, calls, exits, meta = _run_check_with_fake_docker(tmp_path, monkeypatch, behave)
    payload = runner.client.finished[0][1]
    assert payload["outcome"] == "succeeded" and payload["code"] is None
    assert payload["patch_sha256"] == _sha("")
    report = json.loads(payload["report"])
    assert report["stage"] == "delivered" and report["failed"] == []
    assert report["changed_files"] == [] and report["changed_test_files"] == []
    assert len([c for c in calls if c[0] == "run"]) == 2
    runner._run_worker(lifecycle.Run({
        **meta, "run_id": "check-2", "patch_sha256": _sha(""),
    }))
    assert len([c for c in calls if c[0] == "run"]) == 3, "run 1's names are cached per base and config"


def test_d2x_gone_check_run_kills_and_removes_its_labelled_containers(tmp_path, monkeypatch):
    calls = []

    def fake_docker(args, timeout=120, quiet=False):
        calls.append(list(args))
        return subprocess.CompletedProcess(args, 0, "", "")

    monkeypatch.setattr(lifecycle, "docker", fake_docker)
    runner = lifecycle.Runner(Config(
        engine_url="http://127.0.0.1:1", token="x", modules_dir=str(tmp_path / "modules"),
        state_dir=str(tmp_path / "state"), repo_base=str(tmp_path),
    ))
    meta = {
        "run_id": "check-gone", "harness": "check", "repo": "fixture", "base_sha": "a" * 40,
        "deadline_at": "2099-01-01T00:00:00Z", "paths": [], "task": "t", "pass": "p",
        "account": None, "patch": "", "patch_sha256": _sha(""),
    }
    run = lifecycle.Run(meta)
    run.container_id = "cid-3"
    run.check_containers = ["cid-1", "cid-2", "cid-3"]
    runner.runs[run.run_id] = run
    runner._handle_gone(run.run_id)
    assert ["kill", "cid-3"] in calls
    removed = [c[2] for c in calls if c[:2] == ["rm", "-f"]]
    assert sorted(removed) == ["cid-1", "cid-2", "cid-3"]
    assert run.terminal_handled and run.forgotten
    assert (runner.evidence_dir / "check-gone" / "reason.txt").exists()


def test_d2x_finish_payload_carries_report_only_when_given(tmp_path):
    import types
    runner = lifecycle.Runner(Config(
        engine_url="http://127.0.0.1:1", token="x", modules_dir=str(tmp_path / "modules"),
        state_dir=str(tmp_path / "state"), repo_base=str(tmp_path),
    ))
    seen = []
    runner.client = type("Client", (), {
        "finish": lambda _self, run_id, payload: (seen.append((run_id, payload)) or (200, {})),
    })()
    run = types.SimpleNamespace(run_id="r", forgotten=False, terminal_handled=False)
    assert runner._finish_until_done(run, "succeeded", None, 0, None, None, report='{"ok": 1}')
    assert seen[-1][1]["report"] == '{"ok": 1}'
    run.terminal_handled = False
    assert runner._finish_until_done(run, "succeeded", None, 0, None, None)
    assert "report" not in seen[-1][1] and "usage" not in seen[-1][1]
    run.terminal_handled = False
    big = "r" * lifecycle.MAX_BODY_BYTES
    assert runner._finish_until_done(run, "succeeded", None, 0, None, None, report=big, usage={"tokens_in": 5})
    assert (seen[-1][1]["code"], seen[-1][1]["usage"]) == ("report_too_large", {"tokens_in": 5})


def test_e2_usage_file_is_read_and_what_is_not_known_is_left_out(tmp_path):
    def read(value):
        (tmp_path / "usage.json").write_text(value if isinstance(value, str) else json.dumps(value))
        return check.read_usage(tmp_path)

    assert check.read_usage(tmp_path) is None
    full = {"tokens_in": 9, "tokens_out": 2, "tokens_cached": 0, "cost_usd": 0.5, "cost_source": "tool"}
    assert read({**full, "extra": "x"}) == full
    assert read({"tokens_in": 9, "tokens_out": None, "cost_usd": 1.0}) == {"tokens_in": 9}  # a cost without a source
    for bad in ("", "[]", "{", "[" * 4000, {"tokens_in": -1}, {"tokens_in": True}, {"tokens_in": "9"},
                '{"cost_usd": NaN, "cost_source": "tool"}', {"cost_usd": 1, "cost_source": "A b"}, " " * 5000):
        assert read(bad) is None, bad
    (tmp_path / "usage.json").unlink()
    (tmp_path / "real").write_text(json.dumps(full))
    (tmp_path / "usage.json").symlink_to(tmp_path / "real")
    assert check.read_usage(tmp_path) is None


def test_d2x_check_runner_error_cases_with_faked_docker(tmp_path, monkeypatch):
    # invalid config: never starts a container
    runner, calls, _exits, _meta = _run_check_with_fake_docker(
        tmp_path / "badcfg", monkeypatch, lambda i, a: (0, _junit(("c", "t", None))),
        config_text=CHECK_TOML.replace(DIGEST, "python:3.12"))
    payload = runner.client.finished[0][1]
    assert (payload["outcome"], payload["code"]) == ("failed", "runner_error")
    assert "report" not in payload and payload["patch_sha256"] == _sha("")
    assert not [c for c in calls if c[0] == "run"]

    # patch that does not apply: only the base run happens, then runner_error, no report
    runner, calls, _exits, _meta = _run_check_with_fake_docker(
        tmp_path / "badpatch", monkeypatch,
        lambda i, a: (0, _junit(("calc", "a", None), ("calc", "b", None))),
        patch_text="not a patch\n")
    payload = runner.client.finished[0][1]
    assert (payload["outcome"], payload["code"]) == ("failed", "runner_error")
    assert "report" not in payload
    assert len([c for c in calls if c[0] == "run"]) == 1

    # base that gives no passing name is not testable: runner_error, no report, no run 2 or 3
    runner, calls, _exits, _meta = _run_check_with_fake_docker(
        tmp_path / "nobase", monkeypatch,
        lambda i, a: (1, _junit(("calc", "a", "failure"))))
    payload = runner.client.finished[0][1]
    assert (payload["outcome"], payload["code"]) == ("failed", "runner_error")
    assert "report" not in payload
    assert len([c for c in calls if c[0] == "run"]) == 1
