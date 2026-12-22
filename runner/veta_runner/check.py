"""Check-run helpers: base config, patch paths, JUnit results, report file and outcome mapping."""
import hashlib
import io
import json
import os
import re
import shutil
import stat
import subprocess
import tarfile
import tomllib
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath
from typing import List, Optional, Set

from veta_runner.config import has_digest, log
from veta_runner.safefs import UnsafeFileError, read_regular_file
from veta_runner.scope import git_environment, git_safe_command

MAX_JUNIT_BYTES = 1024 * 1024
MAX_REPORT_BYTES = 262144
REPORT_NAME = "report.json"


class CheckError(Exception):
    pass


@dataclass
class CheckConfig:
    image: str
    commands: List[str]
    results: List[str]
    tests: List[str]


@dataclass
class JUnitSummary:
    passing: Set[str] = field(default_factory=set)
    failing: List[str] = field(default_factory=list)
    total: int = 0


# ------------------------------------------------------------------ config

def _valid_result_path(value) -> bool:
    if not isinstance(value, str) or not value.startswith("/results/") or "\0" in value:
        return False
    if "//" in value:
        return False
    raw = value.split("/")[1:]
    if len(raw) < 2 or raw[0] != "results":
        return False
    return not any(part in ("", ".", "..") for part in raw)


def _valid_tests_entry(value) -> bool:
    if not isinstance(value, str) or not value or value.startswith("/") or "\0" in value:
        return False
    raw = value.rstrip("/").split("/")
    return bool(raw) and not any(part in ("", ".", "..") for part in raw)


def parse_check_config(raw: bytes) -> CheckConfig:
    try:
        data = tomllib.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, tomllib.TOMLDecodeError) as exc:
        raise CheckError(f"invalid check config: {exc}") from exc
    check = data.get("check")
    if not isinstance(check, dict):
        raise CheckError("check config has no [check] table")
    image = check.get("image")
    if not isinstance(image, str) or not has_digest(image):
        raise CheckError("check config image must be a digest (sha256:<64 hex>)")
    commands = check.get("commands")
    if (
        not isinstance(commands, list)
        or not commands
        or not all(isinstance(cmd, str) and cmd.strip() for cmd in commands)
    ):
        raise CheckError("check config commands must be a non-empty list of strings")
    results = check.get("results")
    if not isinstance(results, list) or not results or not all(_valid_result_path(r) for r in results):
        raise CheckError("check config results must be a non-empty list of paths under /results")
    tests = check.get("tests")
    if not isinstance(tests, list) or not all(_valid_tests_entry(t) for t in tests):
        raise CheckError("check config tests must be a list of relative paths")
    return CheckConfig(image=image, commands=list(commands), results=list(results), tests=list(tests))


def read_base_config(repo: str, base_sha: str, git_host, work_dir):
    """Read modules/repos/<repo>.toml as it reads at the base SHA. Return (config, sha256 of bytes)."""
    if not isinstance(repo, str) or not repo or "/" in repo or "\\" in repo or repo in (".", ".."):
        raise CheckError(f"invalid repo name {repo!r}")
    spec = f"{base_sha}:modules/repos/{repo}.toml"
    with git_environment() as env:
        proc = subprocess.run(
            git_safe_command(("show", spec), work_dir=work_dir, git_dir=git_host),
            capture_output=True,
            timeout=60,
            env=env,
        )
    if proc.returncode != 0:
        detail = proc.stderr.decode("utf-8", "replace").strip()[:400]
        raise CheckError(f"cannot read modules/repos/{repo}.toml at {base_sha}: {detail}")
    return parse_check_config(proc.stdout), hashlib.sha256(proc.stdout).hexdigest()


# ------------------------------------------------------------------ patch

def _unquote_token(token: str) -> str:
    if token.startswith('"') and token.endswith('"') and len(token) >= 2:
        try:
            return json.loads(token)
        except ValueError:
            return token[1:-1]
    return token


def _strip_ab(left: str, right: str) -> List[str]:
    out = []
    if left.startswith("a/"):
        out.append(left[2:])
    if right.startswith("b/"):
        out.append(right[2:])
    return out


def _header_paths(rest: str) -> List[str]:
    if rest.startswith('"'):
        match = re.match(r'^("(?:\\.|[^"\\])*")\s+(.+)$', rest, re.S)
        if not match:
            return []
        return _strip_ab(_unquote_token(match.group(1)), _unquote_token(match.group(2)))
    index = rest.find(" b/")
    if index < 0:
        return []
    return _strip_ab(rest[:index], rest[index + 1:])


def changed_paths(patch: str) -> List[str]:
    """Every path named in a `diff --git` header, a side and b side, in order."""
    paths: List[str] = []
    for line in (patch or "").splitlines():
        if not line.startswith("diff --git "):
            continue
        for rel in _header_paths(line[len("diff --git "):].strip()):
            if rel and rel not in paths:
                paths.append(rel)
    return paths


def _matches_tests(rel: str, tests: List[str]) -> bool:
    for entry in tests:
        if entry.endswith("/"):
            if rel.startswith(entry):
                return True
        elif rel == entry or rel.startswith(entry + "/"):
            return True
    return False


def tests_touched(patch: str, tests: List[str]) -> bool:
    return any(_matches_tests(rel, tests) for rel in changed_paths(patch))


def _safe_parts(rel: str) -> List[str]:
    if not isinstance(rel, str) or not rel or "\0" in rel or rel.startswith("/"):
        raise CheckError(f"unsafe path in patch: {rel!r}")
    raw = rel.split("/")
    if any(part in ("", ".", "..") for part in raw):
        raise CheckError(f"unsafe path in patch: {rel!r}")
    return raw


def apply_patch(work, patch_text: str) -> None:
    if not patch_text:
        return
    work_path = Path(work)
    with git_environment({"GIT_CEILING_DIRECTORIES": str(work_path.resolve().parent)}) as env:
        proc = subprocess.run(
            git_safe_command(("--literal-pathspecs", "apply",)),
            input=patch_text.encode("utf-8"),
            cwd=str(work_path),
            capture_output=True,
            timeout=120,
            env=env,
        )
    if proc.returncode != 0:
        detail = proc.stderr.decode("utf-8", "replace").strip()[:400]
        raise CheckError(f"git apply failed: {detail}")


def _remove_path(work, rel: str) -> None:
    parts = _safe_parts(rel)
    current = Path(work)
    for part in parts[:-1]:
        current = current / part
        try:
            info = os.lstat(current)
        except FileNotFoundError:
            return
        if stat.S_ISLNK(info.st_mode) or not stat.S_ISDIR(info.st_mode):
            raise CheckError(f"path goes through a non-folder: {rel}")
    target = current / parts[-1]
    try:
        info = os.lstat(target)
    except FileNotFoundError:
        return
    if stat.S_ISDIR(info.st_mode) and not stat.S_ISLNK(info.st_mode):
        shutil.rmtree(target)
    else:
        os.unlink(target)


def _base_has_path(work, git_host, base_sha: str, rel: str) -> bool:
    with git_environment() as env:
        proc = subprocess.run(
            git_safe_command(
                ("--literal-pathspecs", "ls-tree", "--name-only", base_sha, "--", rel),
                work_dir=work, git_dir=git_host,
            ),
            capture_output=True,
            timeout=60,
            env=env,
        )
    if proc.returncode != 0:
        detail = proc.stderr.decode("utf-8", "replace").strip()[:400]
        raise CheckError(f"git ls-tree failed: {detail}")
    return bool(proc.stdout.strip())


def _extract_tar(data: bytes, work) -> None:
    root = Path(work)
    with tarfile.open(fileobj=io.BytesIO(data)) as archive:
        for member in archive.getmembers():
            if member.name in ("", "."):
                continue
            parts = _safe_parts(member.name)
            current = root
            for part in parts[:-1]:
                current = current / part
                if os.path.islink(current):
                    raise CheckError(f"archive path goes through a link: {member.name}")
                if not current.exists():
                    current.mkdir()
                elif not current.is_dir():
                    raise CheckError(f"archive path goes through a non-folder: {member.name}")
            target = current / parts[-1]
            if member.isdir():
                if os.path.islink(target):
                    raise CheckError(f"archive path replaces a link: {member.name}")
                target.mkdir(parents=True, exist_ok=True)
            elif member.isfile():
                if os.path.islink(target) or target.is_file():
                    target.unlink()
                elif target.is_dir():
                    shutil.rmtree(target)
                source = archive.extractfile(member)
                with open(target, "wb") as handle:
                    shutil.copyfileobj(source, handle)
            elif member.issym():
                if os.path.islink(target) or target.exists():
                    target.unlink()
                os.symlink(member.linkname, target)
            else:
                raise CheckError(f"unsupported archive entry: {member.name}")


def restore_tests(work, git_host, base_sha: str, patch_text: str, tests: List[str]) -> None:
    """Delete what the patch touched under tests and put the base version back from git archive."""
    matched = [rel for rel in changed_paths(patch_text) if _matches_tests(rel, tests)]
    restore: List[str] = []
    for rel in matched:
        _remove_path(work, rel)
        if _base_has_path(work, git_host, base_sha, rel):
            restore.append(rel)
    if not restore:
        return
    with git_environment() as env:
        proc = subprocess.run(
            git_safe_command(
                ("--literal-pathspecs", "archive", "--format=tar", base_sha, "--", *restore),
                work_dir=work, git_dir=git_host,
            ),
            capture_output=True,
            timeout=120,
            env=env,
        )
    if proc.returncode != 0:
        detail = proc.stderr.decode("utf-8", "replace").strip()[:400]
        raise CheckError(f"git archive failed: {detail}")
    _extract_tar(proc.stdout, work)


# ------------------------------------------------------------------ results

def parse_junit_document(data: bytes) -> Optional[JUnitSummary]:
    if not data:
        return None
    upper = data.upper()
    if b"<!DOCTYPE" in upper or b"<!ENTITY" in upper:
        return None
    try:
        root = ET.fromstring(data)
    except ET.ParseError:
        return None
    summary = JUnitSummary()
    for case in root.iter("testcase"):
        summary.total += 1
        name = f"{case.get('classname') or ''}::{case.get('name') or ''}"
        tags = {child.tag for child in case}
        if tags & {"failure", "error", "skipped"}:
            summary.failing.append(name)
        else:
            summary.passing.add(name)
    return summary


def read_junit_results(results_dir, result_paths: List[str]) -> JUnitSummary:
    summary = JUnitSummary()
    for result_path in result_paths:
        if not _valid_result_path(result_path):
            continue
        relative = PurePosixPath(result_path).relative_to("/results")
        try:
            data = read_regular_file(results_dir, relative, MAX_JUNIT_BYTES)
        except UnsafeFileError as exc:
            log(f"result {result_path} not read: {exc}")
            continue
        parsed = parse_junit_document(data)
        if parsed is None:
            log(f"result {result_path} is empty or not usable")
            continue
        summary.passing |= parsed.passing
        summary.failing.extend(parsed.failing)
        summary.total += parsed.total
    return summary


# ------------------------------------------------------------------ report

def read_report_text(root) -> Optional[str]:
    """Text of report.json below root: regular file, no link on the way, at most 256 KiB."""
    try:
        data = read_regular_file(root, REPORT_NAME, MAX_REPORT_BYTES)
    except UnsafeFileError as exc:
        log(f"report file not used: {exc}")
        return None
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        log("report file not used: not UTF-8")
        return None


# ------------------------------------------------------------------ outcome

def fingerprint(stage: str, failed: List[str]) -> str:
    canonical = json.dumps({"stage": stage, "failed": sorted(failed)}, sort_keys=True)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def build_report(stage: str, failed: List[str]) -> str:
    failed = sorted(failed)
    return json.dumps({"stage": stage, "failed": failed, "fingerprint": fingerprint(stage, failed)})


def outcome_for(
    base_names: List[str],
    pass2: Set[str],
    exit3: int,
    fail3: List[str],
    total3: int,
    tests_changed: bool,
):
    """Map the three run results to (outcome, code, report or None)."""
    missing = sorted(set(base_names) - set(pass2))
    run3_failed = exit3 != 0 or total3 == 0 or bool(fail3)
    if missing:
        stage = "old_tests"
        code = "tests_changed" if (not run3_failed and tests_changed) else "check_failed"
        return "failed", code, build_report(stage, missing)
    if run3_failed:
        return "failed", "check_failed", build_report("delivered", sorted(fail3))
    return "succeeded", None, None
