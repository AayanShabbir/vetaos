"""D1 rulings 'nothing a run leaves behind may act on the host' and 'image digest'.

Everything a container can write (its home, its /work, its /work/.git) is hostile data for the runner.
The host may only: copy back one regular login file of at most 1 MiB reached without any link, run git
against a git folder the container never could write (system and user config off), and refuse anything
special (named pipe, socket, device) or any .git below the top one as out_of_scope. Nothing may block.

Signatures pinned here (Root's probe D1-root-probe.py uses the same):
  Runner._copy_back_credential(self, run)           run: run_id, home_cred_path, stored_cred_path, cred_before, home, harness
  Runner._save_evidence(self, run_id, harness_id, scratch)   uses scratch/work and, only if present, scratch/git-host
  scope.snapshot_tree(path), scope.check_scope(work, paths, snapshot, git_dir=None),
  scope.build_patch(work, index_path, git_dir=None)
  The lifecycle makes scratch/git-host (a copy of the clone's .git, never mounted) and passes it as git_dir.
"""
import os
import shutil
import socket
import subprocess
import threading
import types
from pathlib import Path

import pytest

from veta_runner import scope
from veta_runner.config import ConfigError, parse_module
from veta_runner.lifecycle import Runner, _file_sha256

GIT = ["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid"]


def _git(path, *args):
    return subprocess.run([*GIT, "-C", str(path), *args], check=True, capture_output=True, text=True).stdout


def _unix_socket(path):
    """Bind a unix socket at path; chdir keeps the name short (the path limit is about 104 bytes)."""
    path = Path(path)
    sock = socket.socket(socket.AF_UNIX)
    previous = os.getcwd()
    os.chdir(path.parent)
    try:
        sock.bind(path.name)
    finally:
        os.chdir(previous)
    return sock


def _within(seconds, fn):
    """Run fn in a thread; return ('done', value|exception) or ('hang', None). A hang fails the test."""
    box = {}

    def target():
        try:
            box["value"] = fn()
        except BaseException as exc:  # noqa: BLE001 - the test reports any outcome
            box["value"] = exc

    thread = threading.Thread(target=target, daemon=True)
    thread.start()
    thread.join(seconds)
    return ("hang", None) if thread.is_alive() else ("done", box.get("value"))


def _work_repo(tmp_path, name="s"):
    """scratch/work (a clone-like repo) and scratch/git-host (host-only copy of its .git)."""
    scratch = tmp_path / name
    work = scratch / "work"
    work.mkdir(parents=True)
    _git(work, "init", "-q", "-b", "main")
    (work / "src").mkdir()
    (work / "src" / "a.txt").write_text("a\n")
    (work / "README.md").write_text("r\n")
    _git(work, "add", ".")
    _git(work, "commit", "-qm", "base")
    shutil.copytree(work / ".git", scratch / "git-host", symlinks=True)
    return scratch, work, scratch / "git-host"


# ------------------------------------------------------------------ (a) login copy-back

def _login(tmp_path, content="old"):
    host_secret = tmp_path / "host-secret"
    host_secret.write_text("HOST-ONLY")
    store = tmp_path / "creds" / "cred"
    store.parent.mkdir()
    store.write_text(content)
    home = tmp_path / "home"
    (home / ".fake").mkdir(parents=True)
    cred = home / ".fake" / "cred"
    cred.write_text(content)
    run = types.SimpleNamespace(
        run_id="r", home_cred_path=cred, stored_cred_path=store, cred_before=_file_sha256(cred),
        home=home, harness="h",
    )
    return run, store, cred, host_secret


def _copy_back(run):
    return _within(5, lambda: Runner._copy_back_credential(types.SimpleNamespace(), run))


def test_d1_login_changed_regular_file_is_copied_back(tmp_path):
    run, store, cred, _ = _login(tmp_path)
    cred.write_text("new login")
    assert _copy_back(run)[0] == "done"
    assert store.read_text() == "new login"


def test_d1_login_that_another_run_renewed_meanwhile_is_kept(tmp_path):
    run, store, cred, _ = _login(tmp_path)
    store.write_text("renewed by the other run")
    cred.write_text("renewed by this run")
    assert _copy_back(run)[0] == "done"
    assert store.read_text() == "renewed by the other run"


def test_d1_login_unchanged_is_not_written(tmp_path):
    run, store, _cred, _ = _login(tmp_path)
    before = store.stat().st_mtime_ns
    assert _copy_back(run)[0] == "done"
    assert store.read_text() == "old" and store.stat().st_mtime_ns == before


def test_d1_login_swapped_for_a_link_to_a_host_file_is_not_copied(tmp_path):
    run, store, cred, secret = _login(tmp_path)
    cred.unlink()
    cred.symlink_to(secret)
    assert _copy_back(run)[0] == "done"
    assert store.read_text() == "old"


def test_d1_login_with_a_link_in_a_parent_folder_is_not_copied(tmp_path):
    run, store, cred, _ = _login(tmp_path)
    elsewhere = tmp_path / "host-dir"
    elsewhere.mkdir()
    (elsewhere / "cred").write_text("HOST-ONLY")
    shutil.rmtree(cred.parent)
    cred.parent.symlink_to(elsewhere)
    assert cred.read_text() == "HOST-ONLY"  # the link works for anyone who follows it
    assert _copy_back(run)[0] == "done"
    assert store.read_text() == "old"


def test_d1_login_with_a_link_in_the_home_folder_itself_is_not_copied(tmp_path):
    run, store, cred, _ = _login(tmp_path)
    real_home = tmp_path / "real-home"
    shutil.copytree(run.home, real_home)
    (real_home / ".fake" / "cred").write_text("HOST-ONLY")
    shutil.rmtree(run.home)
    run.home.symlink_to(real_home)
    assert _copy_back(run)[0] == "done"
    assert store.read_text() == "old"


def test_d1_login_over_one_mebibyte_is_not_copied(tmp_path):
    run, store, cred, _ = _login(tmp_path)
    cred.write_bytes(b"x" * (1024 * 1024 + 1))
    assert _copy_back(run)[0] == "done"
    assert store.read_text() == "old"
    cred.write_bytes(b"y" * (1024 * 1024))
    assert _copy_back(run)[0] == "done"
    assert store.read_bytes() == b"y" * (1024 * 1024), "exactly 1 MiB is still accepted"


def test_d1_login_replaced_by_a_named_pipe_does_not_block_and_is_not_copied(tmp_path):
    run, store, cred, _ = _login(tmp_path)
    cred.unlink()
    os.mkfifo(cred)
    status, _ = _copy_back(run)
    assert status == "done", "copy-back must never block on a special file"
    assert store.read_text() == "old"


def test_d1_login_replaced_by_a_directory_or_a_socket_is_not_copied(tmp_path):
    run, store, cred, _ = _login(tmp_path)
    cred.unlink()
    cred.mkdir()
    assert _copy_back(run)[0] == "done" and store.read_text() == "old"
    cred.rmdir()
    sock = _unix_socket(cred)
    try:
        assert _copy_back(run)[0] == "done" and store.read_text() == "old"
    finally:
        sock.close()


# ------------------------------------------------------------------ (c) (d) special files and nested .git

def _check(work, snap, git_dir=None, paths=("src/",)):
    return _within(8, lambda: scope.check_scope(work, list(paths), snap, git_dir=git_dir))


def _violation(result):
    status, value = result
    return status == "done" and isinstance(value, scope.ScopeViolation)


def test_d1_named_pipe_in_git_is_out_of_scope_and_does_not_block(tmp_path):
    scratch, work, private = _work_repo(tmp_path)
    snap = scope.snapshot_tree(work / ".git")
    os.mkfifo(work / ".git" / "pipe")
    assert _violation(_check(work, snap, private)), "a pipe in .git must be out_of_scope, not a hang"


def test_d1_named_pipe_or_socket_in_the_work_tree_is_out_of_scope(tmp_path):
    scratch, work, private = _work_repo(tmp_path)
    snap = scope.snapshot_tree(work / ".git")
    os.mkfifo(work / "src" / "pipe")
    assert _violation(_check(work, snap, private))
    (work / "src" / "pipe").unlink()
    sock = _unix_socket(work / "src" / "s")
    try:
        assert _violation(_check(work, snap, private))
    finally:
        sock.close()


@pytest.mark.parametrize("kind", ["new-repo", "git-file", "tracked-submodule"])
def test_d1_a_git_entry_below_the_top_is_out_of_scope_and_no_command_runs(tmp_path, kind):
    scratch, work, private = _work_repo(tmp_path)
    marker = tmp_path / "ran"
    if kind == "tracked-submodule":
        inner = tmp_path / "inner"
        inner.mkdir()
        _git(inner, "init", "-q")
        (inner / "f").write_text("x")
        _git(inner, "add", ".")
        _git(inner, "commit", "-qm", "i")
        head = _git(inner, "rev-parse", "HEAD").strip()
        _git(work, "update-index", "--add", "--cacheinfo", f"160000,{head},src/sub")
        _git(work, "commit", "-qm", "submodule")
        shutil.rmtree(scratch / "git-host")
        shutil.copytree(work / ".git", scratch / "git-host", symlinks=True)
    snap = scope.snapshot_tree(work / ".git")
    sub = work / "src" / "sub"
    if kind == "git-file":
        sub.mkdir(parents=True)
        (sub / ".git").write_text(f"gitdir: {tmp_path}/elsewhere\n")
    else:
        if kind == "new-repo":
            shutil.copytree(_make_inner(tmp_path), sub)
        else:
            shutil.copytree(_make_inner(tmp_path), sub, dirs_exist_ok=True)
        _git(sub, "config", "core.fsmonitor", f"touch {marker}; false")
    result = _check(work, snap, private)
    assert _violation(result), result
    patch = _within(8, lambda: scope.build_patch(work, scratch / "x.index", git_dir=private))
    assert not marker.exists(), "no command from a run's repository may run on the host"
    assert patch[0] == "done"


def _make_inner(tmp_path):
    inner = tmp_path / f"inner-{len(list(tmp_path.iterdir()))}"
    inner.mkdir()
    _git(inner, "init", "-q")
    (inner / "f").write_text("x")
    _git(inner, "add", ".")
    _git(inner, "commit", "-qm", "i")
    return inner


# ------------------------------------------------------------------ (b) git on the host

def test_d1_edited_git_config_never_runs_a_command_for_scope_patch_or_evidence(tmp_path):
    scratch, work, private = _work_repo(tmp_path)
    snap = scope.snapshot_tree(work / ".git")
    marker = tmp_path / "ran"
    _git(work, "config", "filter.p.clean", f"touch {marker}; cat")
    _git(work, "config", "core.fsmonitor", f"touch {marker}; false")
    (work / ".gitattributes").write_text("* filter=p\n")
    (work / "src" / "a.txt").write_text("changed\n")
    assert _violation(_check(work, snap, private)), "the edited .git is out_of_scope"
    assert not marker.exists()
    status, patch = _within(10, lambda: scope.build_patch(work, scratch / "x.index", git_dir=private))
    assert status == "done" and not marker.exists()
    assert isinstance(patch, bytes) and b"changed" in patch
    ev = types.SimpleNamespace(evidence_dir=tmp_path / "ev")
    status, _ = _within(15, lambda: Runner._save_evidence(ev, "r4", None, scratch))
    assert status == "done" and not marker.exists()
    saved = tmp_path / "ev" / "r4" / "work.patch"
    assert saved.exists() and b"changed" in saved.read_bytes()


def test_d1_evidence_without_a_private_git_folder_runs_no_git_at_all(tmp_path):
    scratch, work, _private = _work_repo(tmp_path)
    shutil.rmtree(scratch / "git-host")
    marker = tmp_path / "ran"
    _git(work, "config", "filter.p.clean", f"touch {marker}; cat")
    (work / ".gitattributes").write_text("* filter=p\n")
    (work / "src" / "a.txt").write_text("changed\n")
    ev = types.SimpleNamespace(evidence_dir=tmp_path / "ev")
    status, _ = _within(15, lambda: Runner._save_evidence(ev, "r4", None, scratch))
    assert status == "done" and not marker.exists()
    assert (tmp_path / "ev" / "r4" / "reason.txt").exists()


def test_d1_evidence_survives_a_named_pipe_in_the_work_tree(tmp_path):
    scratch, work, private = _work_repo(tmp_path)
    os.mkfifo(work / ".git" / "pipe")
    os.mkfifo(work / "src" / "pipe")
    ev = types.SimpleNamespace(evidence_dir=tmp_path / "ev")
    status, _ = _within(15, lambda: Runner._save_evidence(ev, "r5", None, scratch))
    assert status == "done", "saving evidence must not block on a special file"
    assert (tmp_path / "ev" / "r5" / "reason.txt").exists()


def test_d1_host_git_runs_with_system_and_user_config_off(tmp_path, monkeypatch):
    scratch, work, private = _work_repo(tmp_path)
    marker = tmp_path / "ran"
    home = tmp_path / "fake-home"
    home.mkdir()
    (home / ".gitconfig").write_text(f"[core]\n\tfsmonitor = touch {marker}; false\n")
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("XDG_CONFIG_HOME", str(home))
    snap = scope.snapshot_tree(work / ".git")
    (work / "src" / "a.txt").write_text("changed\n")
    status, value = _within(10, lambda: scope.check_scope(work, ["src/"], snap, git_dir=private))
    assert status == "done" and value is None
    assert not marker.exists(), "the user's git config must not be read by host git"
    status, _ = _within(10, lambda: scope.build_patch(work, scratch / "x.index", git_dir=private))
    assert status == "done" and not marker.exists()


# ------------------------------------------------------------------ image digest

def _module(tmp_path, image):
    path = tmp_path / "module.toml"
    path.write_text(f'image = "{image}"\ncommand = ["run"]\n')
    return str(path)


DIGEST = "sha256:" + "ab" * 32


@pytest.mark.parametrize("image", [
    "python:3.12-slim-bookworm", "python", "ghcr.io/x/y:latest", "python@sha256:abc",
    "sha256:" + "ab" * 31, "sha256:" + "AB" * 32, "python@md5:" + "ab" * 16, "",
])
def test_d1_module_image_without_a_digest_is_refused(tmp_path, image):
    with pytest.raises(ConfigError):
        parse_module(_module(tmp_path, image))


@pytest.mark.parametrize("image", [DIGEST, "python@" + DIGEST, "docker.io/library/python@" + DIGEST])
def test_d1_module_image_with_a_digest_is_accepted(tmp_path, image):
    assert parse_module(_module(tmp_path, image)).image == image
