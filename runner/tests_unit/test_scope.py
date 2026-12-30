import json
import os
import shutil
import subprocess
import time
import types

import pytest

from veta_runner import lifecycle
from veta_runner.config import Config
from veta_runner.lifecycle import Runner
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
    (source / "tracked.txt").write_text("base\n")
    subprocess.run(["git", "-C", str(source), "add", "."], check=True)
    subprocess.run(["git", "-C", str(source), "commit", "-q", "-m", "base"], check=True)
    work = tmp_path / "work"
    subprocess.run(["git", "clone", "-q", "--no-hardlinks", str(source), str(work)], check=True)
    _git(work, "config", "user.name", "t")
    _git(work, "config", "user.email", "t@example.invalid")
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


def test_git_index_rewrite_by_git_status_is_allowed_but_a_commit_is_not(tmp_path):
    work = _make_repo(tmp_path)
    time.sleep(1.1)  # past the index's racy-clean second, so git status rewrites its stat cache
    os.chmod(work / "src" / "a.txt", 0o666)
    before = snapshot_tree(work / ".git")
    _git(work, "status", "--porcelain")
    check_scope(work, ["src/"], before)
    _git(work, "commit", "--allow-empty", "-q", "-m", "later")
    with pytest.raises(ScopeViolation):
        check_scope(work, ["src/"], before)


def test_out_of_scope_evaluate_saves_evidence_with_reason(tmp_path):
    work = _make_repo(tmp_path)
    scratch = tmp_path / "scratch"
    scratch.mkdir()
    shutil.copytree(work / ".git", scratch / "git-host", symlinks=True)
    before = snapshot_tree(work / ".git")
    (work / "outside.txt").write_text("out\n")
    runner = Runner(Config(
        engine_url="http://127.0.0.1:1", token="x", modules_dir=str(tmp_path / "modules"),
        state_dir=str(tmp_path / "state"), repo_base=str(tmp_path)))
    run = types.SimpleNamespace(run_id="r-scope", work=work, scratch=scratch, paths=["src/"],
                                snapshot_before=before, deadline=9e12)
    assert runner._evaluate(run, 0) == ("failed", "out_of_scope", 0, None, None)
    reason = tmp_path / "state" / "evidence" / "r-scope" / "reason.txt"
    assert reason.read_text().splitlines()[0] == "out_of_scope"


@pytest.mark.parametrize("flag", ["--skip-worktree", "--assume-unchanged"])
def test_index_flags_on_changed_file_outside_scope_still_fail(tmp_path, flag):
    work = _make_repo(tmp_path)
    scratch = tmp_path / "scratch"
    scratch.mkdir()
    git_host = scratch / "git-host"
    shutil.copytree(work / ".git", git_host, symlinks=True)
    before = snapshot_tree(work / ".git")
    (work / "tracked.txt").write_text("changed\n")
    _git(work, "update-index", flag, "tracked.txt")
    with pytest.raises(ScopeViolation) as info:
        check_scope(work, ["src/"], before, git_dir=git_host)
    assert "path outside scope: tracked.txt" in str(info.value)


def test_changed_git_entries_are_named_without_contents_and_capped(tmp_path):
    cases = [
        ("config", "config", lambda work: with_open(work / ".git" / "config", "[x]\n\ty = SECRET\n")),
        ("hook", "hooks/pre-commit",
         lambda work: (work / ".git" / "hooks").mkdir(exist_ok=True)
         or (work / ".git" / "hooks" / "pre-commit").write_text("#!/bin/sh\necho SECRET\n")),
        ("ref", "refs/heads/later",
         lambda work: (work / ".git" / "refs" / "heads" / "later").write_text("SECRET\n")),
    ]
    for name, expected, mutate in cases:
        root = tmp_path / name
        root.mkdir()
        work = _make_repo(root)
        before = snapshot_tree(work / ".git")
        mutate(work)
        with pytest.raises(ScopeViolation) as info:
            check_scope(work, ["src/"], before)
        message = str(info.value)
        assert expected in message and "SECRET" not in message, message

    root = tmp_path / "many"
    root.mkdir()
    work = _make_repo(root)
    hooks = work / ".git" / "hooks"
    hooks.mkdir(exist_ok=True)
    before = snapshot_tree(work / ".git")
    for index in range(25):
        (hooks / f"extra-{index:02d}").write_text("x")
    with pytest.raises(ScopeViolation) as info:
        check_scope(work, ["src/"], before)
    message = str(info.value)
    assert message.count("hooks/extra-") == 20 and "(+5 more)" in message, message


def with_open(path, text):
    with open(path, "a") as handle:
        handle.write(text)


def test_harness_mounts_exclude_git_host_and_set_git_optional_locks(tmp_path, monkeypatch):
    from test_d2_start_order import NETWORK_INFO, _make_module, _make_repo, _meta

    base_sha = _make_repo(tmp_path / "repos")
    _make_module(tmp_path / "modules")
    calls = []

    def docker(args, timeout=120, quiet=False):
        calls.append(list(args))
        out = ""
        if args[:2] == ["network", "inspect"]:
            out = json.dumps(NETWORK_INFO)
        elif args[0] == "run":
            out = "cid-1\n"
        elif args[0] == "exec":
            out = "refused\n" if len(args) > 5 else ""
        elif args[0] == "inspect":
            out = "0\n"
        return subprocess.CompletedProcess(args, 0, out, "")

    def docker_ok(args, timeout=120, quiet=False):
        return docker(args, timeout, quiet).stdout

    monkeypatch.setattr(lifecycle, "docker", docker)
    monkeypatch.setattr(lifecycle, "docker_ok", docker_ok)
    monkeypatch.setattr(lifecycle, "inspect_field", lambda *a, **k: "0")
    monkeypatch.setattr(lifecycle.hostproof, "check_network", lambda *a: None)
    monkeypatch.setattr(lifecycle.Runner, "_start_logs", lambda *a: None)
    runner = Runner(Config(
        engine_url="http://127.0.0.1:1", token="x", modules_dir=str(tmp_path / "modules"),
        state_dir=str(tmp_path / "state"), repo_base=str(tmp_path / "repos")))
    module = lifecycle.load_module(str(tmp_path / "modules"), "fake")
    run = lifecycle.Run({**_meta(base_sha), "run_id": "mounts"})
    runner._prepare_scratch(run, module)
    runner._start_containers(run, module)
    harness = next(call for call in calls
                   if call[0] == "run" and "vetaos.role=harness" in call)
    mounts = [harness[i + 1] for i, arg in enumerate(harness) if arg == "-v"]
    env = [harness[i + 1] for i, arg in enumerate(harness) if arg == "-e"]
    assert mounts and not any("git-host" in mount for mount in mounts)
    assert "GIT_OPTIONAL_LOCKS=0" in env


def test_a_file_name_that_is_not_utf8_is_refused_as_in_the_rust_runner(tmp_path):
    work = _make_repo(tmp_path)
    before = snapshot_tree(work / ".git")
    with open(os.fsencode(work / "src") + b"/bad\xff.txt", "w") as handle:
        handle.write("x\n")
    with pytest.raises(ScopeViolation, match="^file name is not UTF-8: src/bad\ufffd.txt$"):
        check_scope(work, ["src/"], before)
    with pytest.raises(ScopeViolation, match="not UTF-8"):
        build_patch(work, tmp_path / "tmp.index")
