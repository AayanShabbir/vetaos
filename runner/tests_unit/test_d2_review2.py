"""Slice D2, rulings of 2026-12-22 (runner side): old tests come back without reading the patch, test settings,
a finish that can never be accepted, a patch that is not UTF-8, wide encodings of a result file.

Contract: DISPATCH-CONTRACT-V3.md section 14, entries "D2, old tests come back without reading the patch",
"D2, test settings", "D2, a finish that can never be accepted", "D2, a patch that is not UTF-8" and the lead's
wide-encoding fix. These rows replace tests_unit/test_d2_headerless.py (see evidence/D2-relock-reason.txt).

Interface (decided in the D2 repair brief, binding for the builder):
  check.matches_tests(rel, tests) -> bool          `tests/` = every file below the folder, `name` = that exact path,
                                                   `**/name` = that file name in every folder, root included. Any other
                                                   use of `**` is invalid in the config (check.CheckError).
  check.restore_tests(work, git_host, base_sha, tests) -> {"added": [...], "modified": [...], "deleted": [...]}
        After the patch is applied: remove EVERYTHING in `work` that matches `tests` (never following a link), then put
        the base version of everything that matches `tests` at base_sha back (from the private git folder). The result
        compares the files that matched, before the removal, with the base, as sorted repo paths.
        `check.changed_paths` and `check.tests_touched` (parsers of patch text) no longer exist.
  check.changed_files(base_dir, patched_dir) -> sorted list of every file path that differs (added, changed,
        deleted, link target changed), compared tree against tree, no link followed.
  check.build_report(stage, failed, changed_files=(), changed_test_files=()) -> JSON text with keys stage, failed
        (at most 200 names, each cut to 300 characters), failed_total, fingerprint (over ALL full names), changed_files,
        changed_files_total, changed_test_files, changed_test_files_total (the two lists capped the same way).
  check.outcome_for(base_names, pass2, exit3, fail3, total3, tests_changed, changed_files=(), changed_test_files=())
        a success now carries a report too (stage "delivered", failed []), with the two changed lists.
  Runner._finish_until_done: when the engine answers 400, 413 or 422 it sends once more, without patch, patch hash
        and report, as failed with code runner_error, then drops the run. Never a third request.
  Runner._evaluate: a patch whose bytes are not UTF-8 is ("failed", "patch_not_utf8", exit_code, None, None).
"""
import json
import shutil
import subprocess
import types
from pathlib import Path

import pytest

from veta_runner import check, lifecycle
from veta_runner.config import Config
from veta_runner.scope import build_patch, snapshot_tree

GIT = ["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid"]
ROOT = Path(__file__).resolve().parents[2]
REAL_TESTS = __import__("tomllib").loads((ROOT / "modules/repos/vetaos.toml").read_text())["check"]["tests"]


def _git(path, *args):
    return subprocess.run([*GIT, "-C", str(path), *args], check=True, capture_output=True, text=True).stdout


def _repo(tmp_path, files):
    repo = tmp_path / "w"
    for rel, text in files.items():
        (repo / rel).parent.mkdir(parents=True, exist_ok=True)
        (repo / rel).write_text(text)
    subprocess.run([*GIT, "init", "-q", "-b", "main", str(repo)], check=True)
    _git(repo, "add", "-A")
    _git(repo, "commit", "-qm", "base")
    return repo, _git(repo, "rev-parse", "HEAD").strip()


def _deliver(tmp_path, repo, sha, change):
    """Our own build_patch on the changed repo, applied to a clone without .git, like the check run does."""
    clone = tmp_path / "c"
    subprocess.run([*GIT, "clone", "-q", str(repo), str(clone)], check=True)
    shutil.rmtree(clone / ".git")
    change(repo)
    patch = build_patch(repo, tmp_path / "index").decode("utf-8")
    check.apply_patch(clone, patch)
    return clone


# ---------------------------------------------------------------- matching and config

@pytest.mark.parametrize("rel,tests,expected", [
    ("tests/a.py", ["tests/"], True),
    ("tests/x b/é.py", ["tests/"], True),
    ("tests", ["tests/"], False),
    ("src/tests/a.py", ["tests/"], False),
    ("pytest.ini", ["**/pytest.ini"], True),
    ("runner/pytest.ini", ["**/pytest.ini"], True),
    ("a/b/c/pytest.ini", ["**/pytest.ini"], True),
    ("pytest.ini.bak", ["**/pytest.ini"], False),
    ("x-pytest.ini", ["**/pytest.ini"], False),
    ("a/conftest.py", ["**/conftest.py"], True),
    ("a/conftest.pyc", ["**/conftest.py"], False),
    ("engine/pyproject.toml", ["engine/pyproject.toml"], True),
    ("engine/pyproject.toml.x", ["engine/pyproject.toml"], False),
])
def test_d2x_matches_tests(rel, tests, expected):
    assert check.matches_tests(rel, tests) is expected


def test_d2x_the_vetaos_config_lists_the_test_settings_by_file_name_in_every_folder():
    for name in ("conftest.py", "pytest.ini", ".pytest.ini", "tox.ini", "setup.cfg", "pyproject.toml"):
        assert f"**/{name}" in REAL_TESTS, name
    for folder in ("runner/tests_unit/", "runner/tests/", "engine/tests/", "tests/"):
        assert folder in REAL_TESTS, folder


def _config_with(tests):
    items = ", ".join(json.dumps(t) for t in tests)
    return (f'[repo]\nhosts = []\n[check]\nimage = "sha256:{"ab" * 32}"\ncommands = ["true"]\n'
            f'results = ["/results/j.xml"]\ntests = [{items}]\n').encode()


def test_d2x_the_config_accepts_a_file_name_entry_and_refuses_any_other_use_of_stars():
    assert check.parse_check_config(_config_with(["tests/", "**/conftest.py"])).tests == ["tests/", "**/conftest.py"]
    for bad in ("**", "**/", "**/a/b", "a/**/b", "*.py", "tests/**", "**/a*"):
        with pytest.raises(check.CheckError):
            check.parse_check_config(_config_with([bad]))


def test_d2x_both_parsers_of_patch_text_are_gone():
    assert not hasattr(check, "changed_paths") and not hasattr(check, "tests_touched")


# ---------------------------------------------------------------- the second run does not read the patch

@pytest.mark.parametrize("name", [
    "tests/test_a.py", "tests/test_é.py", "tests/x b/test_a.py", "tests/te\tst.py", "tests/sp ace.py",
    "tests/é/dir.py", "tests/q\"uote.py",
])
def test_d22_an_old_test_comes_back_whatever_its_name(tmp_path, name):
    repo, sha = _repo(tmp_path, {"src.py": "base\n", name: "old\n", "tests/keep.py": "k\n"})
    clone = _deliver(tmp_path, repo, sha, lambda r: (r / name).write_text("weakened\n"))
    assert (clone / name).read_text() == "weakened\n"  # the patch applied
    diff = check.restore_tests(clone, repo / ".git", sha, ["tests/"])
    assert (clone / name).read_text() == "old\n"
    assert diff["modified"] == [name] and diff["added"] == [] and diff["deleted"] == []


def test_d22_a_deleted_old_test_comes_back_and_is_reported_as_deleted(tmp_path):
    repo, sha = _repo(tmp_path, {"src.py": "base\n", "tests/gone.py": "g\n", "tests/keep.py": "k\n"})
    clone = _deliver(tmp_path, repo, sha, lambda r: (r / "tests/gone.py").unlink())
    assert not (clone / "tests/gone.py").exists()
    diff = check.restore_tests(clone, repo / ".git", sha, ["tests/"])
    assert (clone / "tests/gone.py").read_text() == "g\n"
    assert diff == {"added": [], "modified": [], "deleted": ["tests/gone.py"]}


def test_d22_a_test_that_is_moved_out_of_the_test_folder_comes_back(tmp_path):
    repo, sha = _repo(tmp_path, {"src.py": "base\n", "tests/a.py": "old\n"})

    def move(r):
        (r / "tests/a.py").rename(r / "src_a.py")

    clone = _deliver(tmp_path, repo, sha, move)
    check.restore_tests(clone, repo / ".git", sha, ["tests/"])
    assert (clone / "tests/a.py").read_text() == "old\n"


def test_d2x_a_new_conftest_or_pytest_ini_below_a_folder_is_gone_in_the_second_run(tmp_path):
    base = {"src.py": "base\n", "tests/a.py": "old\n", "engine/pyproject.toml": "p=1\n", "tests/conftest.py": "c=1\n"}
    repo, sha = _repo(tmp_path, base)
    new_files = ["runner/conftest.py", "pytest.ini", "a/b/tox.ini", ".pytest.ini", "x/setup.cfg", "y/pyproject.toml"]

    def change(r):
        for rel in new_files:
            (r / rel).parent.mkdir(parents=True, exist_ok=True)
            (r / rel).write_text("evil\n")
        (r / "engine/pyproject.toml").write_text("p=2\n")
        (r / "tests/conftest.py").write_text("c=evil\n")
        (r / "src.py").write_text("patched\n")

    clone = _deliver(tmp_path, repo, sha, change)
    for rel in new_files:
        assert (clone / rel).exists(), rel
    diff = check.restore_tests(clone, repo / ".git", sha, REAL_TESTS)
    for rel in new_files:
        assert not (clone / rel).exists(), rel
    assert (clone / "engine/pyproject.toml").read_text() == "p=1\n"
    assert (clone / "tests/conftest.py").read_text() == "c=1\n"
    assert (clone / "src.py").read_text() == "patched\n"
    assert diff["added"] == sorted(new_files)
    assert diff["modified"] == ["engine/pyproject.toml", "tests/conftest.py"] and diff["deleted"] == []


def test_d2x_restore_never_follows_a_link_in_the_work_copy(tmp_path):
    repo, sha = _repo(tmp_path, {"src.py": "base\n", "tests/a.py": "old\n"})
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "secret.txt").write_text("keep\n")
    clone = tmp_path / "c"
    subprocess.run([*GIT, "clone", "-q", str(repo), str(clone)], check=True)
    shutil.rmtree(clone / ".git")
    shutil.rmtree(clone / "tests")
    (clone / "tests").symlink_to(outside)  # the patch replaced the test folder with a link
    check.restore_tests(clone, repo / ".git", sha, ["tests/"])
    assert (outside / "secret.txt").read_text() == "keep\n"
    assert not (clone / "tests").is_symlink() and (clone / "tests/a.py").read_text() == "old\n"


def test_d2x_changed_files_compares_two_trees_without_reading_names_from_text(tmp_path):
    base, patched = tmp_path / "base", tmp_path / "patched"
    for root in (base, patched):
        (root / "d/x b").mkdir(parents=True)
    (base / "same.txt").write_text("s\n")
    (patched / "same.txt").write_text("s\n")
    (base / "é.txt").write_text("1\n")
    (patched / "é.txt").write_text("2\n")
    (base / "d/x b/gone.py").write_text("g\n")
    (patched / "d/x b/new.py").write_text("n\n")
    (base / "link").symlink_to("a")
    (patched / "link").symlink_to("b")
    (base / "te\tst.py").write_text("t\n")
    assert check.changed_files(base, patched) == sorted(["é.txt", "d/x b/gone.py", "d/x b/new.py", "link", "te\tst.py"])
    assert check.changed_files(base, base) == []


# ---------------------------------------------------------------- the report

def test_d2x_a_check_report_holds_at_most_200_names_of_300_characters_and_stays_under_the_limit():
    names = [f"c::test_{i}_" + "x" * 400 for i in range(900)]
    files = [f"src/f{i}_" + "y" * 400 for i in range(900)]
    text = check.build_report("delivered", names, changed_files=files, changed_test_files=files)
    report = json.loads(text)
    assert len(text) < 262144
    assert len(report["failed"]) == 200 and report["failed_total"] == 900
    assert all(len(n) <= 300 for n in report["failed"])
    assert report["fingerprint"] == check.fingerprint("delivered", names)
    assert report["fingerprint"] != check.fingerprint("delivered", report["failed"])
    for key in ("changed_files", "changed_test_files"):
        assert len(report[key]) == 200 and report[key + "_total"] == 900
        assert all(len(n) <= 300 for n in report[key])


def test_d2x_a_small_report_keeps_every_name_and_the_counts():
    report = json.loads(check.build_report("old_tests", ["c::b", "c::a"], changed_files=["z", "a"], changed_test_files=["a"]))
    assert report["failed"] == ["c::a", "c::b"] and report["failed_total"] == 2
    assert report["changed_files"] == ["a", "z"] and report["changed_files_total"] == 2
    assert report["changed_test_files"] == ["a"] and report["changed_test_files_total"] == 1
    assert report["stage"] == "old_tests"


def test_d2x_a_success_carries_the_changed_lists_too():
    outcome, code, report = check.outcome_for(
        ["c::a"], {"c::a"}, 0, [], 1, False, changed_files=["src/a.txt", "tests/t.py"], changed_test_files=["tests/t.py"])
    assert (outcome, code) == ("succeeded", None) and report is not None
    body = json.loads(report)
    assert body["stage"] == "delivered" and body["failed"] == []
    assert body["changed_files"] == ["src/a.txt", "tests/t.py"] and body["changed_test_files"] == ["tests/t.py"]
    outcome, code, report = check.outcome_for(
        ["c::a", "c::b"], {"c::a"}, 0, [], 2, True, changed_files=["tests/t.py"], changed_test_files=["tests/t.py"])
    assert (outcome, code) == ("failed", "tests_changed")
    assert json.loads(report)["changed_test_files"] == ["tests/t.py"]


# ---------------------------------------------------------------- a finish that can never be accepted

def _runner(tmp_path, monkeypatch, statuses):
    runner = lifecycle.Runner(Config(
        engine_url="http://127.0.0.1:1", token="x", modules_dir=str(tmp_path / "modules"),
        state_dir=str(tmp_path / "state"), repo_base=str(tmp_path)))
    seen = []

    def finish(_self, run_id, payload):
        seen.append(dict(payload))
        return statuses[min(len(seen), len(statuses)) - 1], {}

    runner.client = type("Client", (), {"finish": finish})()
    monkeypatch.setattr(runner.stop_event, "wait", lambda *_a, **_k: False)
    return runner, seen


@pytest.mark.parametrize("status", [400, 413, 422])
def test_d2x_after_a_400_413_or_422_the_runner_sends_once_more_as_runner_error_and_drops_the_run(
        tmp_path, monkeypatch, status):
    runner, seen = _runner(tmp_path, monkeypatch, [status, 200])
    run = types.SimpleNamespace(run_id="r", forgotten=False, terminal_handled=False)
    runner._finish_until_done(run, "failed", "check_failed", 1, "patch text", "a" * 64, report="{" + "x" * 10 + "}")
    assert len(seen) == 2, seen
    assert seen[0]["report"] and seen[0]["patch"] == "patch text"
    second = seen[1]
    assert (second["outcome"], second["code"]) == ("failed", "runner_error")
    assert second.get("patch") is None and second.get("patch_sha256") is None and "report" not in second


@pytest.mark.parametrize("status", [400, 413, 422])
def test_d2x_a_second_refusal_ends_it_no_third_request(tmp_path, monkeypatch, status):
    runner, seen = _runner(tmp_path, monkeypatch, [status, status, status, 200])
    run = types.SimpleNamespace(run_id="r", forgotten=False, terminal_handled=False)
    result = runner._finish_until_done(run, "succeeded", None, 0, "p", "b" * 64, report="{}")
    assert len(seen) == 2 and not result


def test_d2x_a_server_error_still_sends_the_same_payload_again(tmp_path, monkeypatch):
    runner, seen = _runner(tmp_path, monkeypatch, [500, 502, 200])
    run = types.SimpleNamespace(run_id="r", forgotten=False, terminal_handled=False)
    assert runner._finish_until_done(run, "succeeded", None, 0, "p", "b" * 64, report="{}")
    assert len(seen) == 3 and seen[0] == seen[1] == seen[2]


# ---------------------------------------------------------------- a patch that is not UTF-8

def _evaluate_with(tmp_path, monkeypatch, writer):
    repo, _sha = _repo(tmp_path, {"src/a.txt": "a\n"})
    work = tmp_path / "work"
    subprocess.run([*GIT, "clone", "-q", str(repo), str(work)], check=True)
    scratch = tmp_path / "scratch"
    scratch.mkdir()
    git_host = scratch / "git-host"
    shutil.copytree(work / ".git", git_host)
    before = snapshot_tree(work / ".git")  # like the run: .git stays in the work copy, git-host is the private copy
    writer(work)
    runner = lifecycle.Runner(Config(
        engine_url="http://127.0.0.1:1", token="x", modules_dir=str(tmp_path / "modules"),
        state_dir=str(tmp_path / "state"), repo_base=str(tmp_path)))
    run = types.SimpleNamespace(run_id="r", work=work, scratch=scratch, paths=["src/"], snapshot_before=before,
                                deadline=9e12)
    return runner._evaluate(run, 0)


def test_d2x_a_patch_that_is_not_utf8_is_failed_patch_not_utf8_and_nothing_is_replaced(tmp_path, monkeypatch):
    result = _evaluate_with(tmp_path, monkeypatch, lambda w: (w / "src/latin.txt").write_bytes("café\n".encode("latin-1")))
    assert result == ("failed", "patch_not_utf8", 0, None, None)


def test_d2x_a_utf8_patch_is_delivered_exactly(tmp_path, monkeypatch):
    result = _evaluate_with(tmp_path, monkeypatch, lambda w: (w / "src/é.txt").write_text("café\n", encoding="utf-8"))
    outcome, code, exit_code, patch, patch_sha = result
    assert (outcome, code, exit_code) == ("succeeded", None, 0)
    assert "café" in patch and patch_sha


# ---------------------------------------------------------------- wide encodings of a result file (low finding)

def test_d2x_junit_in_a_wide_encoding_is_refused_so_the_doctype_refusal_cannot_be_skipped():
    text = ('<?xml version="1.0"?><!DOCTYPE suite [<!ENTITY n "test_a">]>'
            '<testsuite><testcase classname="c" name="&n;"/></testsuite>')
    assert check.parse_junit_document(text.encode("utf-16")) is None
    assert check.parse_junit_document(text.encode("utf-16-le")) is None
    assert check.parse_junit_document(text.encode("utf-32")) is None
    plain = '<?xml version="1.0"?><testsuite><testcase classname="c" name="test_a"/></testsuite>'
    assert check.parse_junit_document(plain.encode("utf-8")).passing == {"c::test_a"}
    assert check.parse_junit_document(plain.encode("utf-16")) is None
    assert check.parse_junit_document(plain.encode("utf-8") + b"\x00") is None
    assert check.parse_junit_document(b"\xff\xfe" + plain.encode("utf-8")) is None
    assert check.parse_junit_document(plain.encode("latin-1").replace(b"test_a", b"caf\xe9")) is None
