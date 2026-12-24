"""E1: the check image and the vetaos check config run every suite, offline, and refuse a planted bad patch."""
import subprocess
import tomllib
from pathlib import Path

import pytest

from veta_runner import check

ROOT = Path(__file__).resolve().parents[2]
CONFIG = tomllib.loads((ROOT / "modules/repos/vetaos.toml").read_text())["check"]
IMAGE_DIR = ROOT / "runner/check_image"


def test_e1_config_is_valid_and_every_result_file_is_written_by_a_command():
    config = check.parse_check_config((ROOT / "modules/repos/vetaos.toml").read_bytes())
    commands = "\n".join(config.commands)
    for result in config.results:
        assert commands.count(result) == 1, result
    for suite in ("tests_unit", "cd engine", "node --test", "vitest run", "tsc --noEmit", "eslint", "stylelint"):
        assert suite in commands, suite


def test_e1_every_web_and_cli_test_file_is_put_back_by_the_old_tests_run():
    files = [path.relative_to(ROOT).as_posix()
             for folder in ("web/src", "web/scripts", "web/server", "cli")
             for path in (ROOT / folder).rglob("*") if ".test." in path.name]
    assert len(files) > 80
    assert [f for f in files if not check.matches_tests(f, CONFIG["tests"])] == []
    started = [word for command in CONFIG["commands"] if "node --test" in command
               for word in command.split() if word.startswith("cli/")]
    assert started and all((ROOT / f).is_file() and check.matches_tests(f, CONFIG["tests"]) for f in started), started
    for settings in ("web/vitest.config.ts", "web/src/test-setup.ts", "cli/index.js"):
        assert check.matches_tests(settings, CONFIG["tests"]), settings


def test_e1_code_that_no_command_runs_is_named_as_untested():
    config = check.parse_check_config((ROOT / "modules/repos/vetaos.toml").read_bytes())
    folders = {path.parent.relative_to(ROOT).as_posix() for path in (ROOT / "rust").glob("*/Cargo.toml")} | {"desktop"}
    assert len(folders) > 4
    commands = "\n".join(config.commands)
    for folder in folders:
        assert check.matches_tests(f"{folder}/src/main.x", config.untested), folder
    for rel in ("start.sh", "scripts/x.py", "engine/deploy/rig/backup-drill.sh", "runner/check_image/prove.py", "engine/Dockerfile",
                "runner/tests_tools/conftest.py", "web/scripts/test-headed.sh", "design/figma/a/App.tsx"):
        assert check.matches_tests(rel, config.untested), rel
    assert "cargo" not in commands and "desktop" not in commands, "a command runs it now: shorten `untested`"


def test_e1_image_is_locked_and_runs_as_the_check_user():
    text = (IMAGE_DIR / "Dockerfile").read_text()
    froms = [line for line in text.splitlines() if line.startswith("FROM ")]
    assert froms and all("@sha256:" in line for line in froms)
    assert "--require-hashes" in text and "npm ci --ignore-scripts" in text
    assert text.rstrip().splitlines()[-1] == "USER 10001:10001"


@pytest.mark.parametrize("commands,code,ran", [
    (["echo a >> log", "echo b >> log"], 0, "a\nb\n"),
    (["echo a >> log; false", "echo b >> log"], 1, "a\nb\n"),
    (["exit 3", "echo b >> log"], 1, "b\n"),
    (["echo a >> log", "false"], 1, "a\n"),
    (["mkdir d && cd d", "echo b >> log # note"], 0, "b\n"),
])
def test_e1_every_command_runs_and_one_failure_fails_the_check(tmp_path, commands, code, ran):
    proc = subprocess.run(["sh", "-c", check.join_commands(commands)], cwd=tmp_path)
    assert proc.returncode == code
    assert (tmp_path / "log").read_text() == ran
