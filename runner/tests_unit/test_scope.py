import os
import subprocess

import pytest

from veta_runner.scope import (
    ScopeViolation,
    build_patch,
    check_scope,
    find_escaping_symlinks,
    parse_porcelain_z,
    path_in_scope,
    snapshot_tree,
)


def test_path_in_scope_rules():
    assert path_in_scope("src/a.txt", ["src/"])
    assert path_in_scope("src/sub/a.txt", ["src/"])
    assert not path_in_scope("src-evil/a.txt", ["src/"])
    assert path_in_scope("a.txt", ["a.txt"])
    assert not path_in_scope("a.txt.bak", ["a.txt"])


def test_parse_porcelain_z_includes_both_rename_paths():
    raw = b"R  c.txt\x00a.txt\x00?? new.txt\x00 M src/x.txt\x00"
    assert parse_porcelain_z(raw) == ["c.txt", "a.txt", "new.txt", "src/x.txt"]


def _git(repo, *args):
    return subprocess.run(
        ["git", "-C", str(repo), *args],
        check=True,
        capture_output=True,
        text=True,
    ).stdout.strip()


def _make_repo(tmp_path):
    source = tmp_path / "source"
    source.mkdir()
    subprocess.run(["git", "init", "-q", "-b", "main", str(source)], check=True)
    subprocess.run(["git", "-C", str(source), "config", "user.name", "t"], check=True)
    subprocess.run(
        ["git", "-C", str(source), "config", "user.email", "t@example.invalid"], check=True
    )
    (source / "src").mkdir()
    (source / "src" / "a.txt").write_text("a\n")
    subprocess.run(["git", "-C", str(source), "add", "."], check=True)
    subprocess.run(["git", "-C", str(source), "commit", "-q", "-m", "base"], check=True)
    work = tmp_path / "work"
    subprocess.run(["git", "clone", "-q", "--no-hardlinks", str(source), str(work)], check=True)
    return work


def test_snapshot_symlink_scope_and_patch(tmp_path):
    work = _make_repo(tmp_path)
    before = snapshot_tree(work / ".git")
    (work / "src" / "new.txt").write_text("inside\n")
    check_scope(work, ["src/"], before)
    assert snapshot_tree(work / ".git") == before

    outside = tmp_path / "outside"
    outside.write_text("x\n")
    os.symlink(outside, work / "src" / "escape")
    assert find_escaping_symlinks(work) == ["src/escape"]
    with pytest.raises(ScopeViolation):
        check_scope(work, ["src/"], before)
    os.unlink(work / "src" / "escape")

    (work / "outside.txt").write_text("out\n")
    with pytest.raises(ScopeViolation):
        check_scope(work, ["src/"], before)
    os.unlink(work / "outside.txt")

    config = work / ".git" / "config"
    original = config.read_text()
    with open(config, "a") as handle:
        handle.write("[x]\n\ty = 1\n")
    with pytest.raises(ScopeViolation):
        check_scope(work, ["src/"], before)
    config.write_text(original)

    patch = build_patch(work, tmp_path / "tmp.index")
    assert b"src/new.txt" in patch and b"+inside" in patch
