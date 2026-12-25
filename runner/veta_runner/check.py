"""Check-run helpers: base config, path matching, tests restore, JUnit results, report and outcome mapping."""
import hashlib
import io
import json
import os
import re
import shutil
import stat
import subprocess
import tarfile
import tempfile
import tomllib
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from pathlib import Path, PurePosixPath
from typing import Dict, List, Optional, Set

from veta_runner.config import has_digest, log
from veta_runner.safefs import UnsafeFileError, read_regular_file
from veta_runner.scope import git_environment, git_safe_command

MAX_JUNIT_BYTES = 1024 * 1024
MAX_BASE_NAMES_BYTES = 1024 * 1024
MAX_COMMAND_TIMES_BYTES = 4096
MAX_COMMAND_TIMES = 1024
BASE_NAMES_DIR = "check-base"
COMMAND_TIMES_NAME = "veta-command-times"
MAX_REPORT_BYTES = 262144
REPORT_NAME = "report.json"
USAGE_NAME = "usage.json"
MAX_USAGE_BYTES = 4096
MAX_RESULT_LINE_BYTES = 65536
USAGE_MODEL = re.compile(r"[A-Za-z0-9._:\[\]-]{1,64}")
MAX_REPORT_NAMES = 200
MAX_REPORT_NAME_CHARS = 300
COMPARE_CHUNK = 65536


class CheckError(Exception):
    pass


@dataclass
class CheckConfig:
    image: str
    commands: List[str]
    results: List[str]
    tests: List[str]
    untested: List[str] = field(default_factory=list)  # code that no command runs


@dataclass
class JUnitSummary:
    passing: Set[str] = field(default_factory=set)
    failing: List[str] = field(default_factory=list)
    total: int = 0
    missing: List[str] = field(default_factory=list)  # result files that were absent or not usable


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
    if "*" in value or "?" in value or "[" in value:
        if not value.startswith("**/"):
            return False
        name = value[3:]
        if (
            not name
            or "/" in name
            or "*" in name
            or "?" in name
            or "[" in name
            or name in (".", "..")
        ):
            return False
        return True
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
    untested = check.get("untested", [])
    if not isinstance(untested, list) or not all(_valid_tests_entry(t) for t in untested):
        raise CheckError("check config untested must be a list of relative paths")
    return CheckConfig(
        image=image, commands=list(commands), results=list(results), tests=list(tests), untested=list(untested)
    )


def join_commands(commands: List[str]) -> str:
    """One `sh -c` text: every command runs, each from /work, one failure fails the check, and each duration
    is appended to /results/veta-command-times for the runner log.

    With `&&` a failing first suite would hide the names of all later suites, also in the first run,
    and then the old tests of those suites would guard nothing.
    """
    blocks = ["rc=0"]
    for index, command in enumerate(commands, 1):
        blocks.append(
            "start=$(date +%s)\n"
            f"(\n{command}\n) || rc=1\n"
            "end=$(date +%s)\n"
            f"{{ printf '%s %s\\n' {index} $((end-start)) >> /results/{COMMAND_TIMES_NAME}; }} 2>/dev/null || :"
        )
    blocks.append("exit $rc")
    return "\n".join(blocks)


def base_names_key(repo: str, base_sha: str, config_sha: str) -> str:
    return hashlib.sha256(f"{repo}\0{base_sha}\0{config_sha}".encode("utf-8")).hexdigest()


def base_names_path(state_dir, repo: str, base_sha: str, config_sha: str) -> Path:
    return Path(state_dir) / BASE_NAMES_DIR / f"{base_names_key(repo, base_sha, config_sha)}.json"


def read_base_names(state_dir, repo: str, base_sha: str, config_sha: str) -> Optional[List[str]]:
    """Saved base pass names for this repo, base and config, or None when absent, unreadable or wrong."""
    relative = Path(BASE_NAMES_DIR) / f"{base_names_key(repo, base_sha, config_sha)}.json"
    if not os.path.lexists(Path(state_dir) / relative):
        return None
    try:
        data = read_regular_file(state_dir, relative, MAX_BASE_NAMES_BYTES)
        parsed = json.loads(data)
    except (UnsafeFileError, ValueError, RecursionError) as exc:
        log(f"base names not used: {exc}")
        return None
    if not isinstance(parsed, dict):
        return None
    if (
        parsed.get("repo") != repo
        or parsed.get("base_sha") != base_sha
        or parsed.get("config_sha") != config_sha
    ):
        return None
    names = parsed.get("names")
    if not isinstance(names, list) or not names or not all(isinstance(name, str) and name for name in names):
        return None
    return sorted(names)


def save_base_names(state_dir, repo: str, base_sha: str, config_sha: str, names: List[str]) -> None:
    """Save base pass names atomically. A failed save only logs; the run goes on."""
    folder = Path(state_dir) / BASE_NAMES_DIR
    temp_name = None
    try:
        folder.mkdir(parents=True, exist_ok=True)
        os.chmod(folder, 0o700)
        payload = json.dumps(
            {"repo": repo, "base_sha": base_sha, "config_sha": config_sha, "names": sorted(names)}
        ).encode("utf-8")
        fd, temp_path = tempfile.mkstemp(prefix=".base-names.", dir=str(folder))
        try:
            os.fchmod(fd, 0o600)
            with os.fdopen(fd, "wb") as handle:
                handle.write(payload)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(temp_path, base_names_path(state_dir, repo, base_sha, config_sha))
            temp_path = None
        finally:
            if temp_path is not None:
                try:
                    os.unlink(temp_path)
                except OSError:
                    pass
    except OSError as exc:
        log(f"base names not saved: {exc}")


def read_command_times(results_dir) -> List[tuple]:
    """(index, seconds) pairs from /results/veta-command-times. Missing or bad gives none; never fails a run."""
    if not os.path.lexists(os.path.join(results_dir, COMMAND_TIMES_NAME)):
        return []
    try:
        data = read_regular_file(results_dir, COMMAND_TIMES_NAME, MAX_COMMAND_TIMES_BYTES)
        text = data.decode("utf-8")
    except (UnsafeFileError, UnicodeDecodeError) as exc:
        log(f"command times not read: {exc}")
        return []
    times = []
    for line in text.removesuffix("\n").split("\n") if text else []:
        # One bad line makes the whole file untrusted, as in the Rust runner.
        index, _, seconds = line.partition(" ")
        if not re.fullmatch(r"[0-9]{1,4} [0-9]{1,18}", line) or not 1 <= int(index) <= MAX_COMMAND_TIMES:
            log("command times not read: malformed line")
            return []
        times.append((int(index), int(seconds)))
    return times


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


# ------------------------------------------------------------------ tests matching and restore

def matches_tests(rel: str, tests: List[str]) -> bool:
    for entry in tests:
        if entry.endswith("/"):
            if rel.startswith(entry):
                return True
        elif entry.startswith("**/"):
            name = entry[3:]
            if rel == name or rel.endswith("/" + name):
                return True
        elif rel == entry:
            return True
    return False


def installed_package_paths(changed: List[str]) -> List[str]:
    """Changed paths in a node_modules folder at any depth. Node takes those before the packages of the image,
    so they would run inside the test tools and could forge every result."""
    return [rel for rel in changed if "node_modules" in rel.split("/")]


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


def _ls_tree_paths(work, git_host, base_sha: str) -> List[str]:
    with git_environment() as env:
        proc = subprocess.run(
            git_safe_command(
                ("--literal-pathspecs", "ls-tree", "-r", "-z", "--name-only", base_sha),
                work_dir=work, git_dir=git_host,
            ),
            capture_output=True,
            timeout=60,
            env=env,
        )
    if proc.returncode != 0:
        detail = proc.stderr.decode("utf-8", "replace").strip()[:400]
        raise CheckError(f"git ls-tree failed: {detail}")
    paths = []
    for raw in proc.stdout.split(b"\0"):
        if raw:
            paths.append(os.fsdecode(raw))
    return paths


def _archive_base(work, git_host, base_sha: str, paths: List[str]) -> bytes:
    if not paths:
        return b""
    with git_environment() as env:
        proc = subprocess.run(
            git_safe_command(
                ("--literal-pathspecs", "archive", "--format=tar", base_sha, "--", *paths),
                work_dir=work, git_dir=git_host,
            ),
            capture_output=True,
            timeout=120,
            env=env,
        )
    if proc.returncode != 0:
        detail = proc.stderr.decode("utf-8", "replace").strip()[:400]
        raise CheckError(f"git archive failed: {detail}")
    return proc.stdout


def _walk_tree(root) -> Dict[str, str]:
    """Every non-folder entry below root as rel -> path. lstat only, never follows a link."""
    root = Path(root)
    files: Dict[str, str] = {}

    def visit(directory: Path, prefix: str) -> None:
        try:
            entries = sorted(os.scandir(directory), key=lambda entry: entry.name)
        except OSError as exc:
            raise CheckError(f"cannot list {prefix or '.'}: {exc}") from exc
        for entry in entries:
            rel = f"{prefix}/{entry.name}" if prefix else entry.name
            try:
                info = os.lstat(entry.path)
            except OSError as exc:
                raise CheckError(f"cannot lstat {rel}: {exc}") from exc
            if stat.S_ISDIR(info.st_mode) and not stat.S_ISLNK(info.st_mode):
                visit(Path(entry.path), rel)
            else:
                files[rel] = entry.path

    if root.exists():
        visit(root, "")
    return files


def _entry_signature(path: str):
    info = os.lstat(path)
    if stat.S_ISLNK(info.st_mode):
        try:
            return ("l", os.readlink(path))
        except OSError as exc:
            raise CheckError(f"cannot read link {path}: {exc}") from exc
    if stat.S_ISREG(info.st_mode):
        digest = hashlib.sha256()
        try:
            with open(path, "rb") as handle:
                while True:
                    chunk = handle.read(COMPARE_CHUNK)
                    if not chunk:
                        break
                    digest.update(chunk)
        except OSError as exc:
            raise CheckError(f"cannot read {path}: {exc}") from exc
        return ("f", info.st_size, digest.hexdigest(), bool(info.st_mode & 0o111))
    return ("o", stat.S_IFMT(info.st_mode))


def changed_files(base_dir, patched_dir) -> List[str]:
    """Every file path that differs between two trees, compared tree against tree without links."""
    base = _walk_tree(base_dir)
    patched = _walk_tree(patched_dir)
    changed = set()
    for rel in set(base) | set(patched):
        if rel not in base or rel not in patched:
            changed.add(rel)
            continue
        if _entry_signature(base[rel]) != _entry_signature(patched[rel]):
            changed.add(rel)
    return sorted(changed)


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
                os.chmod(target, member.mode & 0o777)
            elif member.issym():
                if os.path.islink(target) or target.exists():
                    target.unlink()
                os.symlink(member.linkname, target)
            else:
                raise CheckError(f"unsupported archive entry: {member.name}")


def restore_tests(work, git_host, base_sha: str, tests: List[str]) -> Dict[str, List[str]]:
    """Remove every `tests` match in work, then put the base version of all matches back."""
    work = Path(work)
    base_paths = sorted(
        rel for rel in _ls_tree_paths(work, git_host, base_sha) if matches_tests(rel, tests)
    )
    archive_bytes = _archive_base(work, git_host, base_sha, base_paths)
    with tempfile.TemporaryDirectory(prefix="veta-base-", dir=str(work.parent)) as temp_name:
        base_dir = Path(temp_name)
        if archive_bytes:
            _extract_tar(archive_bytes, base_dir)
        base_files = _walk_tree(base_dir)
        work_files = _walk_tree(work)
        matched_work = {
            rel: path for rel, path in work_files.items() if matches_tests(rel, tests)
        }
        barriers = set()
        folder_roots = {entry.rstrip("/") for entry in tests if entry.endswith("/")}
        for rel, path in work_files.items():
            if rel in matched_work:
                continue
            is_ancestor = any(
                base_rel.startswith(rel + "/") for base_rel in base_paths
            ) or any(root == rel or root.startswith(rel + "/") for root in folder_roots)
            if is_ancestor:
                barriers.add(rel)
        for rel in barriers:
            try:
                info = os.lstat(work_files[rel])
            except FileNotFoundError:
                continue
            if not stat.S_ISDIR(info.st_mode) or stat.S_ISLNK(info.st_mode):
                os.unlink(work_files[rel])
        added, modified, deleted = [], [], []
        for rel in sorted(set(base_files) | set(matched_work)):
            in_base = rel in base_files
            in_work = rel in matched_work
            if in_work and not in_base:
                added.append(rel)
            elif in_base and not in_work:
                deleted.append(rel)
            elif _entry_signature(base_files[rel]) != _entry_signature(matched_work[rel]):
                modified.append(rel)
        for rel, path in matched_work.items():
            try:
                os.unlink(path)
            except FileNotFoundError:
                pass
    if archive_bytes:
        _extract_tar(archive_bytes, work)
    return {"added": sorted(added), "modified": sorted(modified), "deleted": sorted(deleted)}


# ------------------------------------------------------------------ results

def parse_junit_document(data: bytes) -> Optional[JUnitSummary]:
    if not data or b"\x00" in data:
        return None
    if data.startswith((b"\xff\xfe", b"\xfe\xff", b"\x00\x00\xfe\xff")):
        return None
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        return None
    upper = text.upper()
    if "<!DOCTYPE" in upper or "<!ENTITY" in upper:
        return None
    try:
        root = ET.fromstring(text)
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
            summary.missing.append(result_path)
            continue
        parsed = parse_junit_document(data)
        if parsed is None:
            log(f"result {result_path} is empty or not usable")
            summary.missing.append(result_path)
            continue
        summary.passing |= parsed.passing
        summary.failing.extend(parsed.failing)
        summary.total += parsed.total
    # a name that failed once is not passing, however often a second test of that name passes
    summary.passing -= set(summary.failing)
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


def _valid_count(value) -> bool:
    return type(value) is int and 0 <= value <= 10**12


def _clean_usage(data) -> dict:
    """Keep only the usage fields that are known and make sense. A wrong value is left out, never 0."""
    usage = {}
    for name in ("tokens_in", "tokens_out", "tokens_cached"):
        value = data.get(name)
        if _valid_count(value):
            usage[name] = value
    cost, source = data.get("cost_usd"), data.get("cost_source")
    if (
        type(cost) in (int, float)
        and 0 <= cost <= 10**6
        and isinstance(source, str)
        and re.fullmatch(r"[a-z_]{1,32}", source)
    ):
        usage["cost_usd"], usage["cost_source"] = cost, source
    model = data.get("model")
    if isinstance(model, str) and USAGE_MODEL.fullmatch(model):
        usage["model"] = model
    return usage


def read_usage(root) -> Optional[dict]:
    """What the run used, from usage.json below root. A wrong file means unknown: it never fails the run."""
    try:
        data = json.loads(read_regular_file(root, USAGE_NAME, MAX_USAGE_BYTES))
    except (UnsafeFileError, ValueError, RecursionError) as exc:
        log(f"usage file not used: {type(exc).__name__}")
        return None
    return (_clean_usage(data) or None) if isinstance(data, dict) else None


def has_usage_file(root) -> bool:
    """Whether the run left anything named usage.json; a present file wins, even when it is wrong."""
    return os.path.lexists(os.path.join(root, USAGE_NAME))


def as_result_line(raw: bytes) -> Optional[str]:
    """The text when raw is one bounded Claude stream-json result message, else None."""
    if len(raw) > MAX_RESULT_LINE_BYTES or b'"result"' not in raw:
        return None
    try:
        text = raw.decode("utf-8")
        data = json.loads(text)
    except (UnicodeDecodeError, ValueError, RecursionError):
        return None
    if not isinstance(data, dict) or data.get("type") != "result":
        return None
    return text


def read_result_usage(text) -> Optional[dict]:
    """What a claude run used, from its last stream-json {"type":"result"} line.

    Claude Code documents this shape (code.claude.com/docs, cost tracking); the real stream has not
    been seen on this machine yet, so this stays unproven until a real run.
    shortcut: one model per run, the modelUsage key with the highest costUSD; upgrade to per-model rows if needed.
    """
    if not isinstance(text, str) or len(text) > MAX_RESULT_LINE_BYTES:
        return None
    try:
        data = json.loads(text)
    except (ValueError, RecursionError):
        return None
    if not isinstance(data, dict) or data.get("type") != "result":
        return None
    usage = {}
    counts = data.get("usage")
    if isinstance(counts, dict):
        fresh, created = counts.get("input_tokens"), counts.get("cache_creation_input_tokens")
        if _valid_count(fresh) and _valid_count(created) and fresh + created <= 10**12:
            usage["tokens_in"] = fresh + created
        out, cached = counts.get("output_tokens"), counts.get("cache_read_input_tokens")
        if _valid_count(out):
            usage["tokens_out"] = out
        if _valid_count(cached):
            usage["tokens_cached"] = cached
    cost = data.get("total_cost_usd")
    if type(cost) in (int, float) and 0 <= cost <= 10**6:
        usage["cost_usd"], usage["cost_source"] = cost, "claude_result"
    models = data.get("modelUsage")
    if isinstance(models, dict):
        best = None
        for name, entry in models.items():
            if not isinstance(name, str) or not USAGE_MODEL.fullmatch(name) or not isinstance(entry, dict):
                continue
            price = entry.get("costUSD")
            if type(price) not in (int, float) or not (0 <= price <= 10**6):
                continue
            if best is None or price > best[1]:
                best = (name, price)
        if best is not None:
            usage["model"] = best[0]
    return usage or None


# ------------------------------------------------------------------ outcome

def fingerprint(stage: str, failed: List[str]) -> str:
    canonical = json.dumps({"stage": stage, "failed": sorted(failed)}, sort_keys=True)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _capped_list(items) -> tuple:
    full = sorted(items)
    capped = [str(item)[:MAX_REPORT_NAME_CHARS] for item in full[:MAX_REPORT_NAMES]]
    return capped, len(full)


def build_report(stage: str, failed: List[str], changed_files=(), changed_test_files=()) -> str:
    failed_sorted = sorted(failed)
    failed_capped = [str(item)[:MAX_REPORT_NAME_CHARS] for item in failed_sorted[:MAX_REPORT_NAMES]]
    changed_capped, changed_total = _capped_list(changed_files)
    test_capped, test_total = _capped_list(changed_test_files)
    return json.dumps(
        {
            "stage": stage,
            "failed": failed_capped,
            "failed_total": len(failed_sorted),
            "fingerprint": fingerprint(stage, failed_sorted),
            "changed_files": changed_capped,
            "changed_files_total": changed_total,
            "changed_test_files": test_capped,
            "changed_test_files_total": test_total,
        }
    )


def outcome_for(
    base_names: List[str],
    pass2: Set[str],
    exit3: int,
    fail3: List[str],
    total3: int,
    tests_changed: bool,
    changed_files=(),
    changed_test_files=(),
):
    """Map the three run results to (outcome, code, report)."""
    missing = sorted(set(base_names) - set(pass2))
    run3_failed = exit3 != 0 or total3 == 0 or bool(fail3)
    if missing:
        stage = "old_tests"
        code = "tests_changed" if (not run3_failed and tests_changed) else "check_failed"
        return "failed", code, build_report(stage, missing, changed_files, changed_test_files)
    if run3_failed:
        return "failed", "check_failed", build_report(
            "delivered", sorted(fail3), changed_files, changed_test_files
        )
    return "succeeded", None, build_report("delivered", [], changed_files, changed_test_files)
