"""Slice D2, second review (reviews/D2.json of tree a59571e4, FAIL): a mode-only change is a change.

check.changed_files compared size and hash only, so a patch that only switched an executable bit was not in the list
that the check run sends to the engine (and the reviewer reads). restore_tests compared content and link target only,
so a test file whose mode changed was not reported as modified. Both now count the file mode (the executable bit; git
records no other bit) beside the content and the link target. The other findings of that review are in
engine/tests/test_d_matrix.py (rows named test_d27_a_finished_run_that_delivered_...).
"""
import os
import shutil
import subprocess
from pathlib import Path

from veta_runner import check
from veta_runner.scope import build_patch

GIT = ["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid"]


def _tree(root: Path, mode):
    root.mkdir(parents=True)
    (root / "run.sh").write_text("echo hi\n")
    os.chmod(root / "run.sh", mode)
    (root / "plain.txt").write_text("same\n")


def test_d2x_a_mode_only_change_is_listed_and_an_identical_tree_is_not(tmp_path):
    base, patched, twin = tmp_path / "base", tmp_path / "patched", tmp_path / "twin"
    _tree(base, 0o644)
    _tree(patched, 0o755)
    _tree(twin, 0o644)
    assert check.changed_files(base, patched) == ["run.sh"]
    assert check.changed_files(base, twin) == []


def test_d2x_a_test_file_whose_only_change_is_its_mode_is_modified_and_gets_its_base_mode_back(tmp_path):
    repo = tmp_path / "w"
    (repo / "tests").mkdir(parents=True)
    (repo / "tests/run.sh").write_text("echo hi\n")
    os.chmod(repo / "tests/run.sh", 0o644)
    (repo / "src.py").write_text("base\n")
    subprocess.run([*GIT, "init", "-q", "-b", "main", str(repo)], check=True)
    subprocess.run([*GIT, "-C", str(repo), "add", "-A"], check=True)
    subprocess.run([*GIT, "-C", str(repo), "commit", "-qm", "base"], check=True)
    sha = subprocess.run(["git", "-C", str(repo), "rev-parse", "HEAD"], check=True, capture_output=True,
                         text=True).stdout.strip()
    clone = tmp_path / "c"
    subprocess.run([*GIT, "clone", "-q", str(repo), str(clone)], check=True)
    shutil.rmtree(clone / ".git")
    os.chmod(repo / "tests/run.sh", 0o755)
    patch = build_patch(repo, tmp_path / "index").decode("utf-8")
    check.apply_patch(clone, patch)
    assert os.stat(clone / "tests/run.sh").st_mode & 0o111  # the patch did switch the bit
    diff = check.restore_tests(clone, repo / ".git", sha, ["tests/"])
    assert diff == {"added": [], "modified": ["tests/run.sh"], "deleted": []}
    assert not os.stat(clone / "tests/run.sh").st_mode & 0o111
