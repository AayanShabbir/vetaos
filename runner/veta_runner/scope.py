"""Scope checks, .git snapshot and host-side patch building.

Host git only ever reads a git folder the container never could write, with system and user config off.
"""
import contextlib
import hashlib
import os
import shutil
import stat
import subprocess
import tempfile
from pathlib import Path
from typing import List

GIT_SAFE_OPTIONS = ("-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null")
MAX_SNAPSHOT_BYTES = 2 * 1024 * 1024 * 1024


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


class Snapshot:
    """Digest of a tree plus its per-path entries, so a changed tree can name its entries."""

    def __init__(self, digest: str, entries):
        self.digest = digest
        self.entries = {rel: (kind, payload) for rel, kind, payload in entries}

    def __eq__(self, other) -> bool:
        return isinstance(other, Snapshot) and self.digest == other.digest


def _changed_names(before: Snapshot, after: Snapshot) -> List[str]:
    names = set()
    for entries, other in ((before.entries, after.entries), (after.entries, before.entries)):
        for rel, entry in entries.items():
            if other.get(rel) != entry:
                names.add(rel)
    return sorted(names)


def snapshot_tree(root) -> Snapshot:
    """sha256 over the sorted relative paths and contents of a directory tree.

    Uses lstat only, reads regular files with O_NOFOLLOW|O_NONBLOCK and bounds the total read.
    """
    root = str(root)
    entries = []
    total = 0

    def walk(directory: str, rel_dir: str) -> None:
        nonlocal total
        try:
            with os.scandir(directory) as it:
                names = sorted(entry.name for entry in it)
        except OSError as exc:
            raise ScopeViolation(f"cannot list snapshot folder: {exc.strerror or exc}") from exc
        for name in names:
            path = os.path.join(directory, name)
            rel = f"{rel_dir}/{name}" if rel_dir else name
            try:
                info = os.lstat(path)
            except OSError as exc:
                raise ScopeViolation(f"cannot lstat {rel}: {exc.strerror or exc}") from exc
            mode = info.st_mode
            # git status refreshes this index after the work tree is made writable; host git reads git-host only.
            if not rel_dir and name == "index" and stat.S_ISREG(mode):
                continue
            if stat.S_ISLNK(mode):
                try:
                    target = os.readlink(path)
                except OSError as exc:
                    raise ScopeViolation(f"cannot read link {rel}: {exc.strerror or exc}") from exc
                entries.append((rel, "l", target.encode("utf-8", "surrogateescape")))
            elif stat.S_ISDIR(mode):
                entries.append((rel, "d", b""))
                walk(path, rel)
            elif stat.S_ISREG(mode):
                try:
                    fd = os.open(
                        path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC
                    )
                except OSError as exc:
                    raise ScopeViolation(f"cannot open {rel}: {exc.strerror or exc}") from exc
                try:
                    if not stat.S_ISREG(os.fstat(fd).st_mode):
                        raise ScopeViolation(f"not a regular file: {rel}")
                    digest = hashlib.sha256()
                    while True:
                        chunk = os.read(fd, 65536)
                        if not chunk:
                            break
                        total += len(chunk)
                        if total > MAX_SNAPSHOT_BYTES:
                            raise ScopeViolation("snapshot exceeds its size limit")
                        digest.update(chunk)
                    entries.append((rel, "f", digest.digest()))
                finally:
                    os.close(fd)
            else:
                continue  # check_scope refuses special files by lstat before hashing

    try:
        info = os.lstat(root)
    except OSError as exc:
        raise ScopeViolation(f"cannot stat snapshot root: {exc.strerror or exc}") from exc
    if not stat.S_ISDIR(info.st_mode):
        raise ScopeViolation("snapshot root is not a folder")
    walk(root, "")
    return Snapshot(_hash_entries(entries), entries)


def precheck_tree(work_dir) -> None:
    """Refuse special files and .git entries below the top-level .git folder, by lstat only."""
    root = os.path.abspath(str(work_dir))
    top_git = os.path.join(root, ".git")
    stack = [root]
    while stack:
        directory = stack.pop()
        try:
            with os.scandir(directory) as it:
                names = sorted(entry.name for entry in it)
        except OSError as exc:
            raise ScopeViolation(f"cannot list work tree: {exc.strerror or exc}") from exc
        for name in names:
            path = os.path.join(directory, name)
            rel = os.path.relpath(path, root).replace(os.sep, "/")
            # The same rule as in the Rust runner: paths are compared as text from here on.
            text = os.fsencode(rel).decode("utf-8", "replace")
            if text != rel:
                raise ScopeViolation(f"file name is not UTF-8: {text}")
            try:
                info = os.lstat(path)
            except OSError as exc:
                raise ScopeViolation(f"cannot lstat {rel}: {exc.strerror or exc}") from exc
            mode = info.st_mode
            if name == ".git" and (path != top_git or not stat.S_ISDIR(mode)):
                raise ScopeViolation(f".git entry below the top level: {rel}")
            if stat.S_ISDIR(mode):
                stack.append(path)
            elif not (stat.S_ISREG(mode) or stat.S_ISLNK(mode)):
                raise ScopeViolation(f"special file in work tree: {rel}")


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


@contextlib.contextmanager
def git_environment(extra=None):
    """Isolated git env: no system or user config, an empty HOME, no optional locks."""
    empty = tempfile.mkdtemp(prefix="veta-git-empty-")
    try:
        env = dict(os.environ)
        env.update(
            {
                "GIT_CONFIG_NOSYSTEM": "1",
                "GIT_CONFIG_GLOBAL": "/dev/null",
                "HOME": empty,
                "XDG_CONFIG_HOME": empty,
                "GIT_OPTIONAL_LOCKS": "0",
                "GIT_TERMINAL_PROMPT": "0",
            }
        )
        for key in ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_CONFIG_SYSTEM"):
            env.pop(key, None)
        if extra:
            env.update(extra)
        yield env
    finally:
        shutil.rmtree(empty, ignore_errors=True)


def git_safe_command(args=(), work_dir=None, git_dir=None):
    command = ["git", *GIT_SAFE_OPTIONS]
    if work_dir is not None:
        tree = Path(git_dir) if git_dir is not None else Path(work_dir) / ".git"
        command += [f"--git-dir={tree}", f"--work-tree={work_dir}"]
    command += list(args)
    return command


def git_status_paths(work_dir, git_dir=None) -> List[str]:
    command = git_safe_command(
        ("status", "--porcelain", "-z", "--untracked-files=all"),
        work_dir=work_dir,
        git_dir=git_dir,
    )
    with git_environment() as env:
        proc = subprocess.run(command, capture_output=True, env=env, timeout=60)
    if proc.returncode != 0:
        detail = proc.stderr.decode("utf-8", "replace").strip()[:400]
        raise ScopeError(f"git status failed: {detail}")
    return parse_porcelain_z(proc.stdout)


def check_scope(work_dir, paths: List[str], snapshot_before: Snapshot, git_dir=None) -> None:
    work = Path(work_dir)
    precheck_tree(work)
    after = snapshot_tree(work / ".git")
    if after != snapshot_before:
        names = _changed_names(snapshot_before, after)
        shown = ", ".join(names[:20])
        more = f" (+{len(names) - 20} more)" if len(names) > 20 else ""
        raise ScopeViolation(f"git tree changed: {shown}{more}" if names else "git tree changed")
    escaping = find_escaping_symlinks(work)
    if escaping:
        raise ScopeViolation(f"symlink escapes the work dir: {escaping[0]}")
    git_tree = Path(git_dir) if git_dir is not None else work / ".git"
    for changed in git_status_paths(work, git_dir=git_tree):
        if not path_in_scope(changed, paths):
            raise ScopeViolation(f"path outside scope: {changed}")


def changed_file_over(work_dir, limit_bytes: int, git_dir=None):
    """Return the first changed regular file in the work tree larger than `limit_bytes`."""
    work = Path(work_dir)
    for changed in git_status_paths(work, git_dir=git_dir):
        path = work / changed
        try:
            info = os.lstat(path)
        except OSError:
            continue
        if stat.S_ISREG(info.st_mode) and info.st_size > limit_bytes:
            return changed
    return None


def _git_with_index(command, work_dir, index_path, git_dir) -> bytes:
    with git_environment({"GIT_INDEX_FILE": str(index_path)}) as env:
        try:
            proc = subprocess.run(
                git_safe_command(command, work_dir=work_dir, git_dir=git_dir),
                capture_output=True,
                env=env,
                timeout=120,
            )
        except subprocess.TimeoutExpired as exc:
            raise ScopeError(f"git {' '.join(command)} timed out") from exc
    if proc.returncode != 0:
        detail = proc.stderr.decode("utf-8", "replace").strip()[:400]
        raise ScopeError(f"git {' '.join(command)} failed: {detail}")
    return proc.stdout


def build_patch(work_dir, index_path, git_dir=None) -> bytes:
    work = Path(work_dir)
    index = Path(index_path)
    precheck_tree(work)
    index.unlink(missing_ok=True)
    commands = (
        ("read-tree", "HEAD"),
        ("add", "-A"),
        ("diff", "--cached", "--binary", "--full-index", "HEAD"),
    )
    result = b""
    for command in commands:
        result = _git_with_index(command, work, index, git_dir)
    return result


def change_holds_value(work_dir, index_path, patch: bytes, values, git_dir=None) -> bool:
    """Whether a value is in the patch that build_patch just made at `index_path`, or in a file it changes.

    A binary patch packs the bytes, so git also prints the old and the new side of each file, whole and as they are.
    """
    wanted = [value.encode("utf-8", "surrogatepass") for value in values if value]
    if not patch or not wanted:
        return False
    sides = _git_with_index(
        ("diff", "--cached", "--text", "--no-renames", "--unified=1000000000", "HEAD"), work_dir, index_path, git_dir
    )
    return any(value in patch or value in sides for value in wanted)
