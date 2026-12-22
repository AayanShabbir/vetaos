"""D2 extra checks: a rejected runner token does not loop for ever, and a non-folder at a test path is restored."""
import subprocess
import types
from pathlib import Path

from veta_runner import check, lifecycle
from veta_runner.config import Config

GIT = ["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid"]


def _runner(tmp_path, statuses):
    runner = lifecycle.Runner(Config(
        engine_url="http://127.0.0.1:1", token="x", modules_dir=str(tmp_path / "modules"),
        state_dir=str(tmp_path / "state"), repo_base=str(tmp_path)))
    seen = []

    def finish(_self, run_id, payload):
        seen.append(dict(payload))
        return statuses[min(len(seen), len(statuses)) - 1], {}

    runner.client = type("Client", (), {"finish": finish})()
    runner.stop_event.wait = lambda *_a, **_k: False
    return runner, seen


def test_d2x_a_401_finish_drops_the_run_once(tmp_path):
    runner, seen = _runner(tmp_path, [401, 200])
    run = types.SimpleNamespace(run_id="r", forgotten=False, terminal_handled=False)
    assert not runner._finish_until_done(run, "succeeded", None, 0, None, None)
    assert len(seen) == 1


def test_d2x_restore_tests_puts_a_folder_back_where_a_file_stood(tmp_path):
    repo = tmp_path / "repo"
    repo.mkdir()
    (repo / "tests").mkdir()
    (repo / "tests" / "a.py").write_text("old\n")
    subprocess.run([*GIT, "init", "-q", "-b", "main", str(repo)], check=True)
    subprocess.run([*GIT, "-C", str(repo), "add", "-A"], check=True)
    subprocess.run([*GIT, "-C", str(repo), "commit", "-qm", "base"], check=True)
    sha = subprocess.run([*GIT, "-C", str(repo), "rev-parse", "HEAD"], check=True,
                         capture_output=True, text=True).stdout.strip()
    clone = tmp_path / "clone"
    subprocess.run([*GIT, "clone", "-q", str(repo), str(clone)], check=True)
    (clone / "tests" / "a.py").unlink()
    (clone / "tests").rmdir()
    (clone / "tests").write_text("not a folder\n")
    restored = check.restore_tests(clone, repo / ".git", sha, ["tests/"])
    assert (clone / "tests" / "a.py").read_text() == "old\n"
    assert restored["deleted"] == ["tests/a.py"]
