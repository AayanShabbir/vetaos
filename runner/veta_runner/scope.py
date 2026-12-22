"""Scope checks, .git snapshot and host-side patch building."""
import hashlib
import os
import subprocess
from pathlib import Path
from typing import List


class ScopeError(Exception):
    pass


class ScopeViolation(ScopeError):
    pass


def _hash_entries(entries) -> str:
    digest = hashlib.sha256()
    for rel, kind, payload in sorted(entries, key=lambda item: item[0]):
        digest.update(rel.encode("utf-8", "surrogateescape"))
        digest.update(b"\0" + kind.encode("ascii") + b"\0")
        digest.update(payload)
        digest.update(b"\0")
    return digest.hexdigest()


def snapshot_tree(root) -> str:
    """sha256 over the sorted relative paths and contents of a directory tree."""
    root = str(root)
    entries = []
    for dirpath, dirnames, filenames in os.walk(root, followlinks=False):
        dirnames.sort()
        filenames.sort()
        rel_dir = os.path.relpath(dirpath, root)
        if rel_dir != ".":
            entries.append((rel_dir.replace(os.sep, "/"), "d", b""))
        for name in list(dirnames):
            path = os.path.join(dirpath, name)
            if os.path.islink(path):
                rel = os.path.relpath(path, root).replace(os.sep, "/")
                target = os.readlink(path).encode("utf-8", "surrogateescape")
                entries.append((rel, "l", target))
                dirnames.remove(name)
        for name in filenames:
            path = os.path.join(dirpath, name)
            rel = os.path.relpath(path, root).replace(os.sep, "/")
            if os.path.islink(path):
                target = os.readlink(path).encode("utf-8", "surrogateescape")
                entries.append((rel, "l", target))
            else:
                with open(path, "rb") as handle:
                    data = handle.read()
                entries.append((rel, "f", hashlib.sha256(data).digest()))
    return _hash_entries(entries)


def path_in_scope(path: str, paths: List[str]) -> bool:
    for entry in paths:
        if entry.endswith("/"):
            if path.startswith(entry):
                return True
        elif path == entry:
            return True
    return False


def parse_porcelain_z(raw: bytes) -> List[str]:
    tokens = raw.split(b"\0")
    paths: List[str] = []
    index = 0
    while index < len(tokens):
        token = tokens[index]
        index += 1
        if not token:
            continue
        text = token.decode("utf-8", "surrogateescape")
        status = text[:2]
        path = text[3:] if len(text) > 3 else ""
        if path:
            paths.append(path)
        if "R" in status or "C" in status:
            if index < len(tokens):
                other = tokens[index]
                index += 1
                if other:
                    paths.append(other.decode("utf-8", "surrogateescape"))
    return paths


def find_escaping_symlinks(work_dir) -> List[str]:
    work_real = os.path.realpath(str(work_dir))
    prefix = work_real + os.sep
    escaping: List[str] = []
    for dirpath, dirnames, filenames in os.walk(work_real, followlinks=False):
        if dirpath == work_real and ".git" in dirnames:
            dirnames.remove(".git")
        for name in list(dirnames) + filenames:
            path = os.path.join(dirpath, name)
            if not os.path.islink(path):
                continue
            target = os.path.realpath(path)
            if target != work_real and not target.startswith(prefix):
                escaping.append(os.path.relpath(path, work_real))
    return sorted(escaping)


def git_status_paths(work_dir) -> List[str]:
    env = {**os.environ, "GIT_OPTIONAL_LOCKS": "0"}
    proc = subprocess.run(
        ["git", "-C", str(work_dir), "status", "--porcelain", "-z", "--untracked-files=all"],
        capture_output=True,
        env=env,
        timeout=60,
    )
    if proc.returncode != 0:
        detail = proc.stderr.decode("utf-8", "replace").strip()[:400]
        raise ScopeError(f"git status failed: {detail}")
    return parse_porcelain_z(proc.stdout)


def check_scope(work_dir, paths: List[str], snapshot_before: str) -> None:
    work = Path(work_dir)
    if snapshot_tree(work / ".git") != snapshot_before:
        raise ScopeViolation("git tree changed")
    escaping = find_escaping_symlinks(work)
    if escaping:
        raise ScopeViolation(f"symlink escapes the work dir: {escaping[0]}")
    for changed in git_status_paths(work):
        if not path_in_scope(changed, paths):
            raise ScopeViolation(f"path outside scope: {changed}")


def build_patch(work_dir, index_path) -> bytes:
    work = Path(work_dir)
    index = Path(index_path)
    index.unlink(missing_ok=True)
    env = {**os.environ, "GIT_OPTIONAL_LOCKS": "0", "GIT_INDEX_FILE": str(index)}
    commands = (
        ["read-tree", "HEAD"],
        ["add", "-A"],
        ["diff", "--cached", "--binary", "--full-index", "HEAD"],
    )
    result = b""
    for command in commands:
        proc = subprocess.run(
            ["git", "-C", str(work), *command],
            capture_output=True,
            env=env,
            timeout=120,
        )
        if proc.returncode != 0:
            detail = proc.stderr.decode("utf-8", "replace").strip()[:400]
            raise ScopeError(f"git {' '.join(command)} failed: {detail}")
        if command[0] == "diff":
            result = proc.stdout
    return result
