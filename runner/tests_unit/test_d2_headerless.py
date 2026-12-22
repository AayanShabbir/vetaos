"""Slice D2, review finding (reviews/D2.json, high): the check run must find every path a patch changes.

`git apply` accepts a unified diff with no `diff --git` line, and a `diff --git` line whose names differ from the
`---` / `+++` names (then the `---` / `+++` names win). `check.changed_paths` read only the `diff --git` lines, so such
a patch could change an old test without the second check run putting it back: D22 ("a patch deletes an assertion in
an old test: never done") was open. Contract section 9: the second run puts every `tests` file back to its base version.

Interface (unchanged): check.changed_paths(patch_text) -> list of repo paths, check.tests_touched(patch_text, tests),
check.apply_patch(work, patch_text), check.restore_tests(work, git_host, base_sha, patch_text, tests).
Paths of both sides count (old and new name). `/dev/null` is never a path.
Second finding (low, same file): a document that is not plain ASCII or UTF-8 text (UTF-16, a byte order mark of
UTF-16 or UTF-32, NUL bytes) is refused by check.parse_junit_document (returns None), so the DOCTYPE refusal
cannot be skipped by an encoding.
"""
import subprocess

import pytest

from veta_runner import check

GIT = ["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid"]

HEADERLESS = "--- a/tests/test_old.py\n+++ b/tests/test_old.py\n@@ -1 +1 @@\n-old\n+weakened\n"
NEW_FILE = "--- /dev/null\n+++ b/tests/test_new.py\n@@ -0,0 +1 @@\n+x\n"
DELETED = "--- a/tests/test_gone.py\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone\n"
LYING_HEADER = (
    "diff --git a/README.md b/README.md\n--- a/tests/test_old.py\n+++ b/tests/test_old.py\n"
    "@@ -1 +1 @@\n-old\n+weakened\n"
)
TIMESTAMPS = "--- a/tests/test_old.py\t2026-12-22 10:00:00.000000000 +0000\n+++ b/tests/test_old.py\t2026-12-22 10:00:01.000000000 +0000\n@@ -1 +1 @@\n-old\n+weakened\n"
TWO_FILES = (
    "--- a/src/calc.py\n+++ b/src/calc.py\n@@ -1 +1 @@\n-base\n+patched\n"
    "--- a/tests/test_old.py\n+++ b/tests/test_old.py\n@@ -1 +1 @@\n-old\n+weakened\n"
)


@pytest.mark.parametrize("patch,expected", [
    (HEADERLESS, "tests/test_old.py"),
    (NEW_FILE, "tests/test_new.py"),
    (DELETED, "tests/test_gone.py"),
    (LYING_HEADER, "tests/test_old.py"),
    (TIMESTAMPS, "tests/test_old.py"),
    (TWO_FILES, "tests/test_old.py"),
])
def test_d22_every_path_a_patch_changes_is_found_with_or_without_git_headers(patch, expected):
    paths = check.changed_paths(patch)
    assert expected in paths, paths
    assert not any("/dev/null" in p or p == "dev/null" for p in paths), paths
    assert check.tests_touched(patch, ["tests/"])


def test_d22_a_patch_that_touches_no_test_path_is_not_a_tests_change():
    patch = "--- a/src/calc.py\n+++ b/src/calc.py\n@@ -1 +1 @@\n-base\n+patched\n"
    assert "src/calc.py" in check.changed_paths(patch)
    assert not check.tests_touched(patch, ["tests/"])


def _repo(tmp_path):
    repo = tmp_path / "repo"
    (repo / "tests").mkdir(parents=True)
    (repo / "src").mkdir()
    (repo / "tests/test_old.py").write_text("old\n")
    (repo / "src/calc.py").write_text("base\n")
    subprocess.run([*GIT, "init", "-q", "-b", "main", str(repo)], check=True)
    subprocess.run([*GIT, "-C", str(repo), "add", "."], check=True)
    subprocess.run([*GIT, "-C", str(repo), "commit", "-q", "-m", "base"], check=True)
    sha = subprocess.run(["git", "-C", str(repo), "rev-parse", "HEAD"], check=True,
                         capture_output=True, text=True).stdout.strip()
    return repo, sha


@pytest.mark.parametrize("patch", [HEADERLESS, LYING_HEADER, TIMESTAMPS, TWO_FILES])
def test_d22_a_patch_without_usable_git_headers_cannot_change_an_old_test_for_the_second_run(tmp_path, patch):
    repo, base_sha = _repo(tmp_path)
    work = tmp_path / "work"
    subprocess.run([*GIT, "clone", "-q", str(repo), str(work)], check=True)
    subprocess.run(["rm", "-rf", str(work / ".git")], check=True)
    check.apply_patch(work, patch)
    assert (work / "tests/test_old.py").read_text() == "weakened\n"  # the patch does apply
    check.restore_tests(work, repo / ".git", base_sha, patch, ["tests/"])
    assert (work / "tests/test_old.py").read_text() == "old\n"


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
