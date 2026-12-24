"""E1: an incomplete base run is no guard, node_modules in a patch is refused, lint counts in the old-tests run."""
import json
import os
import re
import subprocess

import pytest

from test_d2_check import CHECK_TOML, _junit, _make_patch, _make_repo, _run_check_with_fake_docker
from test_e1_check_image import CONFIG, ROOT
from veta_runner import check

TWO_RESULTS = CHECK_TOML.replace('["/results/junit.xml"]', '["/results/junit.xml", "/results/web.xml"]')


def _finish(runner):
    (_run_id, payload), = runner.client.finished
    return payload["outcome"], payload["code"]


def test_e1_a_killed_second_suite_in_the_base_run_is_no_guard_and_is_not_cached(tmp_path, monkeypatch):
    # Run 1: the web suite dies without a result file. Later runs would show nothing missing.
    runner, calls, _exits, _meta = _run_check_with_fake_docker(
        tmp_path, monkeypatch, lambda i, a: (1 if i == 1 else 0, _junit(("e", "a", None))), config_text=TWO_RESULTS)
    assert _finish(runner) == ("failed", "runner_error")
    assert runner.check_cache == {}
    assert len([c for c in calls if c[0] == "run"]) == 1


def test_e1_a_base_run_that_fails_without_a_failing_name_is_no_guard(tmp_path, monkeypatch):
    runner, _calls, _exits, _meta = _run_check_with_fake_docker(
        tmp_path, monkeypatch, lambda i, a: (137 if i == 1 else 0, _junit(("e", "a", None))))
    assert _finish(runner) == ("failed", "runner_error")
    assert runner.check_cache == {}


def test_e1_a_patch_can_still_repair_a_base_with_a_failing_test(tmp_path, monkeypatch):
    runner, _calls, _exits, _meta = _run_check_with_fake_docker(
        tmp_path, monkeypatch,
        lambda i, a: (1, _junit(("e", "a", None), ("e", "b", "failure"))) if i == 1
        else (0, _junit(("e", "a", None), ("e", "b", None))))
    assert _finish(runner) == ("succeeded", None)


@pytest.mark.parametrize("path", [
    "node_modules/@vitejs/plugin-react/index.js", "web/src/node_modules/x/index.js", "web/node_modules",
])
def test_e1_a_patch_with_a_node_modules_path_is_refused_before_it_runs(tmp_path, monkeypatch, path):
    repo, sha = _make_repo(tmp_path / "repos", {
        "modules/repos/fixture.toml": CHECK_TOML, "web/src/a.ts": "a\n", "tests/run_tests.py": "x\n"})
    patch = _make_patch(repo, tmp_path, {path: "evil\n"})
    runner, calls, _exits, _meta = _run_check_with_fake_docker(
        tmp_path, monkeypatch, lambda i, a: (0, _junit(("e", "a", None))), patch_text=patch, existing_repo=(repo, sha))
    assert _finish(runner) == ("failed", "check_failed")
    assert path in runner.client.finished[0][1]["report"]
    assert len([c for c in calls if c[0] == "run"]) == 1, "only the base run may start"


def test_e1_a_patch_to_code_that_no_command_runs_is_never_called_checked(tmp_path, monkeypatch):
    config = CHECK_TOML + 'untested = ["rust/"]\n'
    repo, sha = _make_repo(tmp_path / "repos", {
        "modules/repos/fixture.toml": config, "rust/a.rs": "a\n", "src/a.txt": "a\n", "tests/run_tests.py": "x\n"})
    patch = _make_patch(repo, tmp_path, {"rust/a.rs": "b\n", "src/a.txt": "b\n"})
    runner, calls, _exits, _meta = _run_check_with_fake_docker(
        tmp_path, monkeypatch, lambda i, a: (0, _junit(("e", "a", None))), patch_text=patch, existing_repo=(repo, sha))
    assert _finish(runner) == ("failed", "untested_code")
    assert json.loads(runner.client.finished[0][1]["report"])["failed"] == ["rust/a.rs"]
    assert len([c for c in calls if c[0] == "run"]) == 1, "only the base run may start"


def test_e1_a_name_that_failed_is_not_passing_because_a_second_test_has_the_same_name(tmp_path):
    (tmp_path / "junit.xml").write_text(_junit(("test", "a", "failure"), ("test", "a", None), ("test", "b", None)))
    assert check.read_junit_results(tmp_path, ["/results/junit.xml"]).passing == {"test::b"}


@pytest.mark.parametrize("suite", ["cd runner && ", "cd engine && ", ""])
def test_e1_a_pytest_file_in_a_patch_does_not_replace_pytest(tmp_path, suite):
    """The real command text of each Python suite, on a small suite with one failing test."""
    command, = [c for c in CONFIG["commands"] if c.startswith(f"{suite}python ")]
    root = tmp_path / "work" / suite.removeprefix("cd ").removesuffix(" && ")
    tests = root / command.split()[-1]
    tests.mkdir(parents=True)
    (tmp_path / "results").mkdir()
    (root / "product.py").write_text("ANSWER = 1\n")
    (root / "pytest.py").write_text("raise SystemExit(0)\n")
    (tests / "test_x.py").write_text("import product\n\n\ndef test_x():\n    assert product.ANSWER == 2\n")
    result = command.split("--junitxml=")[1].split()[0]
    proc = subprocess.run(["sh", "-c", command.replace("/results/", f"{tmp_path}/results/")], cwd=tmp_path / "work")
    summary = check.read_junit_results(tmp_path / "results", [result])
    assert proc.returncode == 1 and len(summary.failing) == 1 and summary.failing[0].endswith("test_x::test_x")


def test_e1_vite_reads_no_settings_that_a_patch_can_add():
    for name in ("vite.config.ts", "vitest.config.ts"):
        assert re.search(r"postcss: \{\}", (ROOT / "web" / name).read_text()), name


def _run_static_checks(tmp_path, failing):
    """The real command text with stand-in tools; returns exit code and results."""
    command, = [c for c in CONFIG["commands"] if "eslint" in c]
    for folder in ("bin", "work/web", "results"):
        (tmp_path / folder).mkdir(parents=True)
    for tool in ("tsc", "eslint", "stylelint", "vite"):
        (tmp_path / "bin" / tool).write_text(f"#!/bin/sh\nexit {1 if tool in failing else 0}\n")
        (tmp_path / "bin" / tool).chmod(0o755)
    proc = subprocess.run(
        ["sh", "-c", check.join_commands([command.replace("/results/", f"{tmp_path}/results/"), "true"])],
        cwd=tmp_path / "work", env={"PATH": f"{tmp_path}/bin:{os.environ['PATH']}"})
    return proc.returncode, check.read_junit_results(tmp_path / "results", ["/results/web-static.xml"])


@pytest.mark.parametrize("bad", ["tsc", "eslint", "stylelint", "vite"])
def test_e1_each_static_tool_gives_a_name_that_the_old_tests_run_must_pass(tmp_path, bad):
    exit_code, summary = _run_static_checks(tmp_path, {bad})
    assert exit_code == 1
    assert summary.failing == [f"web-static::{bad}"]
    assert len(summary.passing) == 3, "a failing tool must not hide the others"


def test_e1_static_tools_all_pass(tmp_path):
    exit_code, summary = _run_static_checks(tmp_path, set())
    assert exit_code == 0 and len(summary.passing) == 4 and summary.failing == []
    assert "/results/web-static.xml" in CONFIG["results"]


@pytest.mark.parametrize("path", [
    "web/eslint.config.js", "web/tsconfig.json", "web/stylelint.config.mjs", "web/.stylelintignore",
    "web/vite.config.ts", "web/vite.config.js", "web/vite.config.mjs", "runner/pytest.toml", ".pytest.toml", "web/package.json", "web/src/package.json", "package.json",
])
def test_e1_settings_that_steer_the_web_checks_are_put_back(path):
    assert check.matches_tests(path, CONFIG["tests"])


def test_e1_lint_uses_the_named_config_not_one_nearer_to_the_code():
    commands = "\n".join(CONFIG["commands"])
    assert "eslint --config eslint.config.js" in commands
    assert "stylelint --config stylelint.config.mjs" in commands
