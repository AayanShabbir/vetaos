"""Claim loop, per-run container lifecycle, heartbeat, recovery and reporting."""
import fcntl
import hashlib
import json
import math
import os
import queue
import re
import secrets
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import uuid
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, List, Optional

from veta_runner import check
from veta_runner import hostproof
from veta_runner.config import (
    DEFAULT_LIMIT_BYTES,
    Config,
    ConfigError,
    Module,
    load_module,
    log,
)
from veta_runner.docker_cli import DockerError, docker, docker_ok, inspect_field
from veta_runner.engine import (
    MAX_BODY_BYTES,
    EngineClient,
    NetworkError,
    encode_body,
    split_event_data,
)
from veta_runner.memory import claim_allowance, read_mem_available_bytes, young_limit_bytes
from veta_runner.safefs import UnsafeFileError, read_regular_file
from veta_runner.scope import (
    ScopeError,
    ScopeViolation,
    Snapshot,
    build_patch,
    change_holds_value,
    changed_file_over,
    check_scope,
    git_environment,
    git_safe_command,
    snapshot_tree,
)

# The Rust proxy image built from runner/proxy/Dockerfile on the host (CI or the Rig):
#   docker build -f runner/proxy/Dockerfile -t veta-proxy:local .
PROXY_IMAGE = "veta-proxy:local"
PROXY_PORT = 3128
MAX_PATCH_BYTES = 200 * 1024
MAX_EVIDENCE_PATCH_BYTES = 1024 * 1024
MAX_EVIDENCE_LOG_BYTES = 1024 * 1024
MAX_CREDENTIAL_BYTES = 1024 * 1024
MAX_CHANGED_FILE_BYTES = 16 * 1024 * 1024
MAX_QUEUED_EVENT_CHUNKS = 2048
LOG_CUT = "[log cut here: the rest is not saved]\n"
OUTPUT_WITHHELD = "[output withheld: a login file could not be read]"
LOGIN_RETRY_S = 5.0
NOT_VERIFIED = "not verified"
# left in the state folder by rust/veta-stop; a person removes it to let runs start again
STOP_MARKER = "STOP"


def _sanitize_name(text: str) -> str:
    cleaned = "".join(ch if ch.isalnum() or ch in "-_." else "_" for ch in text)
    return cleaned[:40] or "run"


def _parse_deadline(value) -> float:
    text = str(value)
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    parsed = datetime.fromisoformat(text)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.timestamp()


def _file_sha256(path: Optional[Path]) -> Optional[str]:
    if path is None:
        return None
    path = Path(path)
    try:
        data = read_regular_file(path.parent, path.name, MAX_CREDENTIAL_BYTES)
    except UnsafeFileError:
        return None
    return hashlib.sha256(data).hexdigest()


def _read_account_from(root: Path, relative: Path, account_field) -> str:
    try:
        raw = read_regular_file(root, relative, MAX_CREDENTIAL_BYTES)
        data = json.loads(raw.decode("utf-8"))
    except (UnsafeFileError, ValueError):
        return NOT_VERIFIED
    if not isinstance(account_field, str) or not account_field or not isinstance(data, dict):
        return NOT_VERIFIED
    value = data
    for part in account_field.split("."):
        if not isinstance(value, dict) or part not in value:
            return NOT_VERIFIED
        value = value[part]
    return value if isinstance(value, str) else NOT_VERIFIED


def _docker_logs_capped(container_id: str, limit: int) -> str:
    try:
        proc = subprocess.Popen(
            ["docker", "logs", container_id], stdout=subprocess.PIPE, stderr=subprocess.PIPE
        )
    except OSError as exc:
        log(f"docker logs failed to start: {exc}")
        return ""
    lines: "queue.Queue" = queue.Queue()

    def read_lines(stream) -> None:
        try:
            while True:
                line = stream.readline(limit + 1)
                if not line:
                    break
                lines.put(line)
        except (OSError, ValueError) as exc:
            log(f"docker logs read failed: {exc}")
        finally:
            try:
                stream.close()
            except OSError:
                pass
            lines.put(None)

    readers = [
        threading.Thread(target=read_lines, args=(stream,), daemon=True)
        for stream in (proc.stdout, proc.stderr)
    ]
    for reader in readers:
        reader.start()
    chunks: List[bytes] = []
    total = 0
    ended = False
    done = 0
    deadline = time.monotonic() + 60
    try:
        while done < len(readers):
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                break
            try:
                line = lines.get(timeout=min(0.5, remaining))
            except queue.Empty:
                continue
            if line is None:
                done += 1
                continue
            if total + len(line) > limit:
                break
            chunks.append(line)
            total += len(line)
        else:
            ended = True
    finally:
        if proc.poll() is None:
            proc.kill()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            pass
        for reader in readers:
            reader.join(timeout=1)
    data = b"".join(chunks)
    if ended and total <= limit:
        return data.decode("utf-8", "replace")
    # A cut can lie inside a login value, and half a value is not recognised: keep whole lines only.
    return data.decode("utf-8", "replace") + LOG_CUT


def _note_event_popped(run: "Run", item) -> None:
    if isinstance(item, tuple) and item and item[0] in ("stdout", "stderr"):
        chunks = len(split_event_data(item[1]))
        with run.events_lock:
            run.queued_event_chunks = max(0, run.queued_event_chunks - chunks)


def _event_payloads(items) -> List[list]:
    payloads = []
    current = []
    size = 0
    for kind, data in items:
        parts = split_event_data(data) if kind in ("stdout", "stderr") else [data]
        for part in parts:
            part_size = len(part.encode("utf-8")) + 64
            if current and (len(current) >= 100 or size + part_size > 180 * 1024):
                payloads.append(current)
                current = []
                size = 0
            current.append((kind, part))
            size += part_size
    if current:
        payloads.append(current)
    return payloads


def _chmod_writable_tree(root: Path) -> None:
    for dirpath, _dirnames, filenames in os.walk(root):
        os.chmod(dirpath, 0o777)
        for name in filenames:
            path = os.path.join(dirpath, name)
            if os.path.islink(path):
                continue
            mode = os.lstat(path).st_mode
            os.chmod(path, 0o777 if mode & 0o111 else 0o666)


NON_SECRET_KEYS = {"token_type", "type", "scope", "scopes", "account", "account_field", "email", "username", "name",
                  "subscriptiontype", "ratelimittier"}


AUTH_PREFIXES = ("bearer", "basic", "token", "api-key", "api_key", "apikey", "digest",
                 "oauth", "oauth2", "jwt", "negotiate", "bot", "mutual", "hoba")
SPACE_SECRET_KEYS = {"passwd", "pass", "secret", "token", "access_token", "refresh_token",
                     "oauth_token", "api_key", "apikey", "api-key", "login"}


def _secret_key(name: str) -> bool:
    lower = name.lower()
    if lower in NON_SECRET_KEYS:
        return False
    return (lower in SPACE_SECRET_KEYS or lower.startswith("auth")
            or lower.endswith(("token", "key", "secret", "password", "passwd", "credential", "auth", "login")))


def _secret_parts(text: str) -> list:
    """Every credential inside a string: key/value pairs, auth prefixes and the login of an address."""
    found = []
    length = len(text)
    for index, char in enumerate(text):
        if char not in ("=", ":") or (char == ":" and text[index + 1:index + 3] == "//"):
            continue
        left = index - 1
        while left >= 0 and text[left].isspace():
            left -= 1
        end = left + 1
        while left >= 0 and (text[left].isalnum() or text[left] in "_.-"):
            left -= 1
        name = text[left + 1:end]
        if not name or (char == "=" and name.lower() in NON_SECRET_KEYS) or (char == ":" and not _secret_key(name)):
            continue
        right = index + 1
        while right < length and text[right].isspace():
            right += 1
        if right >= length:
            continue
        if text[right] in ('"', "'"):
            close = text.find(text[right], right + 1)
            value = text[right + 1:close] if close != -1 else ""
        else:
            stop = right
            while stop < length and not text[stop].isspace() and text[stop] not in ",;":
                stop += 1
            value = text[right:stop]
        if value:
            found.append(value)
    words = text.split()
    for before, word in zip(words, words[1:]):
        previous = before.strip("\"',:;").lower()
        if any(previous.endswith(prefix) for prefix in AUTH_PREFIXES) or _secret_key(previous):
            found.append(word)
    for rest in text.split("://")[1:]:
        login = re.split(r"[/?#\s]", rest, maxsplit=1)[0].rpartition("@")[0]
        user, sep, password = login.partition(":")
        found.append(user)
        if sep:
            found.append(password)
    return [part for part in (part.strip("\"',;") for part in found) if len(part) >= 16]


def _login_strings(value) -> list:
    """Every credential string in a login file. Names, mail addresses, token types and scopes are not."""
    if isinstance(value, dict):
        found = []
        for key, item in value.items():
            if str(key).lower() in NON_SECRET_KEYS:
                # an "account" that is an object can hold a token; a plain name or a list of scopes cannot
                item = [part for part in (item if isinstance(item, list) else [item]) if isinstance(part, dict)]
            found += _login_strings(item)
        return found
    if isinstance(value, list):
        return [found for item in value for found in _login_strings(item)]
    if isinstance(value, str):
        plain = len(value) >= 16 and "@" not in value and not any(map(str.isspace, value))
        return ([value] if plain else []) + _secret_parts(value)
    return []


def _login_tokens(data: bytes) -> list:
    text = data.decode("utf-8", "replace")
    try:
        return _login_strings(json.loads(text))
    except (ValueError, RecursionError):
        lines = text.splitlines()
        return [line.strip() for line in lines if len(line.strip()) >= 16] + [
            part for line in lines for part in _secret_parts(line)
        ]


def _read_login_tokens(root: Path, relative: Path, label: str, run_id: str, open_login=None):
    """Return (tokens, note); `note` is set when a login file exists and could not be read."""
    relative = Path(relative)
    for attempt in (0, 1):
        try:
            data = read_regular_file(root, relative, MAX_CREDENTIAL_BYTES)
            return _login_tokens(data), None
        except (UnsafeFileError, OSError, ValueError) as exc:
            if isinstance(exc.__cause__, FileNotFoundError):
                return [], None  # only this means that there is no login file
            if attempt == 0 and open_login is not None:
                try:
                    open_login(root, str(relative))
                except DockerError as open_exc:
                    log(f"run {run_id}: sign-in helper failed: {open_exc}")
                continue
            log(f"run {run_id}: {label} login file not read for redaction: {type(exc).__name__}")
            return [], f"{label} login file not read: {type(exc).__name__}"


def _credential_locations(run) -> list:
    found = []
    path = getattr(run, "home_cred_path", None)
    if path is not None:
        path = Path(path)
        root = Path(getattr(run, "home", None) or path.parent)
        try:
            found.append(("home", root, path.relative_to(root)))
        except ValueError:
            pass
    path = getattr(run, "stored_cred_path", None)
    if path is not None:
        path = Path(path)
        found.append(("stored", path.parent, Path(path.name)))
    return found


def _run_secrets(run: "Run") -> list:
    """The pass and every login token seen in a run. First read before the harness can change the file."""
    if getattr(run, "secrets", None) is None:
        # a real pass has 43 characters; a very short string would tear ordinary words apart
        pass_text = getattr(run, "pass_text", "")
        found = [pass_text] if len(pass_text) >= 16 else []
        webgate_pass = getattr(run, "webgate_pass", None)
        if webgate_pass and len(webgate_pass) >= 16:
            found.append(webgate_pass)
        for label, root, relative in _credential_locations(run):
            tokens, _note = _read_login_tokens(root, relative, label, run.run_id)
            found += tokens
        run.secrets = set(found)
    return sorted(run.secrets, key=len, reverse=True)


def _is_missing(path) -> bool:
    try:
        os.lstat(path)
    except FileNotFoundError:
        return True
    except OSError:
        pass
    return False


def _scratch_login_locations(scratch: Path, state_dir):
    """(The home login copy and every stored login that matches it or the recorded path, note as above)."""
    home = scratch / "home"
    if not home.is_dir():
        return [], None
    rels = set()
    note = None
    try:
        rel = Path((scratch / "credential_path").read_text(encoding="utf-8").strip())
        if rel.parts and not rel.is_absolute() and ".." not in rel.parts:
            rels.add(rel)
    except FileNotFoundError:
        pass
    except (OSError, UnicodeDecodeError) as exc:
        log(f"evidence: credential_path not read: {type(exc).__name__}")
        note = "login file not read: its recorded path is unreadable"
    stored_roots = []
    creds = Path(state_dir) / "creds" if state_dir is not None else None
    if creds is not None and creds.is_dir():
        for harness_dir in sorted(creds.iterdir()):
            if not harness_dir.is_dir() or harness_dir.is_symlink():
                continue
            stored_roots.append(harness_dir)
            for dirpath, _dirnames, filenames in os.walk(harness_dir, followlinks=False):
                for name in filenames:
                    try:
                        rel = (Path(dirpath) / name).relative_to(harness_dir)
                    except ValueError:
                        continue
                    if not _is_missing(home / rel):
                        rels.add(rel)
    locations = []
    for rel in sorted(rels):
        locations.append(("home", home, rel))
        locations += [("stored", harness_dir, rel) for harness_dir in stored_roots]
    return locations, note


def _fresh_run_secrets(run, open_login=None):
    """(Run secrets plus the login tokens the home and stored files hold now, note as in _read_login_tokens)."""
    _run_secrets(run)
    unread = None
    for label, root, relative in _credential_locations(run):
        tokens, note = _read_login_tokens(
            root, relative, label, run.run_id, open_login if label == "home" else None
        )
        run.secrets.update(tokens)  # a value seen once stays: the log pumps and the sender share this set
        unread = unread or note
    return _run_secrets(run), unread


def _redact(text: str, secrets: list) -> str:
    for secret in secrets:
        text = text.replace(secret, "[secret]")
    return text


def _webgate_line(run_id: str, pass_text: str) -> str:
    return f"{run_id} {hashlib.sha256(pass_text.encode('utf-8')).hexdigest()}\n"


def _webgate_line_matches(line: str, run_id: str) -> bool:
    parts = line.split()
    return bool(parts) and parts[0] == run_id


def _write_webgate_passes(path: Path, lines: List[str], stat) -> None:
    fd, temp_name = tempfile.mkstemp(prefix="." + path.name + ".", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as handle:
            handle.write("".join(lines))
            handle.flush()
            os.fsync(handle.fileno())
        if stat is not None:
            os.chmod(temp_name, stat.st_mode & 0o777)
            try:
                os.chown(temp_name, stat.st_uid, stat.st_gid)
            except OSError:
                pass
        else:
            os.chmod(temp_name, 0o600)
        os.replace(temp_name, path)
    except BaseException:
        try:
            os.unlink(temp_name)
        except OSError:
            pass
        raise


def _change_webgate_passes(path: Path, run_id: str, line: Optional[str]) -> bool:
    """Add (line) or remove (None) one run's line in the gate's passes file, under a sidecar lock."""
    path = Path(path)
    lock_path = path.with_name(path.name + ".lock")
    with open(lock_path, "a+", encoding="utf-8") as lock:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        try:
            try:
                stat = path.stat()
                lines = path.read_text(encoding="utf-8").splitlines(keepends=True)
            except FileNotFoundError:
                stat, lines = None, []
            kept = [item for item in lines if not _webgate_line_matches(item, run_id)]
            if line is not None:
                if kept and not kept[-1].endswith("\n"):
                    kept[-1] += "\n"
                kept.append(line)
            if kept == lines:
                return False
            _write_webgate_passes(path, kept, stat)
            return True
        finally:
            fcntl.flock(lock.fileno(), fcntl.LOCK_UN)


class Run:
    def __init__(self, meta: dict):
        self.meta = meta
        self.run_id = meta["run_id"]
        self.harness = meta["harness"]
        self.request_kind = meta.get("request_kind")
        self.paths = list(meta.get("paths") or [])
        self.task = meta.get("task") or ""
        self.repo = meta["repo"]
        self.base_sha = meta["base_sha"]
        self.deadline = _parse_deadline(meta["deadline_at"])
        self.pass_text = meta.get("pass") or ""
        self.webgate_pass: Optional[str] = None
        self.webgate_active = False
        self.limit_bytes = DEFAULT_LIMIT_BYTES
        self.module: Optional[Module] = None
        self.scratch: Optional[Path] = None
        self.work: Optional[Path] = None
        self.home: Optional[Path] = None
        self.veta: Optional[Path] = None
        self.snapshot_before: Optional[Snapshot] = None
        self.home_cred_path: Optional[Path] = None
        self.stored_cred_path: Optional[Path] = None
        self.cred_before: Optional[str] = None
        self.secrets: Optional[set] = None
        self.login_retry_at = 0.0
        self.network_name: Optional[str] = None
        self.proxy_id: Optional[str] = None
        self.container_id: Optional[str] = None
        self.container_state = "missing"
        self.container_started_at: Optional[float] = None
        self.lock = threading.RLock()
        self.terminal_handled = False
        self.forgotten = False
        self.teardown_done = False
        self.events_stale = False
        self.events_q: "queue.Queue" = queue.Queue()
        self.events_done = threading.Event()
        self.events_lock = threading.Lock()
        self.queued_event_chunks = 0
        self.events_dropped = False
        self.account = meta.get("account")
        raw_patch = meta.get("patch")
        self.patch = raw_patch if isinstance(raw_patch, str) else None
        self.out: Optional[Path] = None
        self.check_containers: List[str] = []
        self.logs_proc = None
        self.logs_threads: List[threading.Thread] = []
        self.claude_result_line: Optional[str] = None


def owner_label(state_dir) -> str:
    """The label on everything one runner creates: the same after a restart, new for a new state folder."""
    digest = hashlib.sha256(str(Path(state_dir).resolve()).encode("utf-8")).hexdigest()
    return f"vetaos.runner={digest[:16]}"


class Runner:
    def __init__(self, config: Config):
        self.cfg = config
        self.client = EngineClient(config.engine_url, config.token)
        self.runner_id = f"{socket.gethostname()}-{uuid.uuid4().hex[:8]}"
        self.runs: Dict[str, Run] = {}
        self.runs_lock = threading.RLock()
        self.check_cache: Dict[tuple, List[str]] = {}
        self.stop_event = threading.Event()
        self.state_dir = Path(config.state_dir)
        self.owner_label = owner_label(self.state_dir)
        self.runs_dir = self.state_dir / "runs"
        self.evidence_dir = self.state_dir / "evidence"
        for directory in (self.state_dir, self.runs_dir, self.evidence_dir):
            directory.mkdir(parents=True, exist_ok=True)
        try:
            os.chmod(self.runs_dir, 0o777)
        except OSError as exc:
            log(f"cannot make {self.runs_dir} world-writable for cleanup helper: {exc}")

    # ------------------------------------------------------------ web gate
    def _uses_webgate(self, run: Run) -> bool:
        return (
            bool(self.cfg.webgate_url and self.cfg.webgate_passes)
            and run.request_kind == "report"
            and run.harness != "check"
        )

    def _add_webgate_line(self, run: Run) -> None:
        try:
            _change_webgate_passes(
                Path(self.cfg.webgate_passes), run.run_id, _webgate_line(run.run_id, run.webgate_pass)
            )
        except OSError as exc:
            raise DockerError(f"cannot add the web gate pass for run {run.run_id}: {exc}") from exc

    def _remove_webgate_line(self, run_id: str) -> None:
        if not self.cfg.webgate_passes:
            return
        try:
            _change_webgate_passes(Path(self.cfg.webgate_passes), run_id, None)
        except (OSError, UnicodeDecodeError) as exc:
            log(f"run {run_id}: could not remove the web gate pass: {exc}")

    # ------------------------------------------------------------ startup
    def run(self) -> None:
        self._recover_startup()
        threading.Thread(
            target=self._heartbeat_loop, daemon=True, name="veta-heartbeat"
        ).start()
        self._claim_loop()

    def _recover_startup(self) -> None:
        proc = docker(
            [
                "ps",
                "-a",
                "--filter",
                f"label={self.owner_label}",
                "--format",
                '{{.ID}}|{{.Label "vetaos.run_id"}}|{{.Label "vetaos.role"}}|'
                '{{.Label "vetaos.deadline"}}|{{.State}}',
            ],
            timeout=60,
        )
        entries: Dict[str, dict] = {}
        if proc.returncode != 0:
            log("startup recovery: could not list labelled containers")
            return
        now = time.time()
        for line in proc.stdout.splitlines():
            parts = line.split("|", 4)
            if len(parts) != 5:
                continue
            cid, run_id, role, deadline_text, state = parts
            if not run_id:
                # a sign-in or scratch helper that outlived the runner that started it
                docker(["rm", "-f", cid], timeout=60, quiet=True)
                continue
            entry = entries.setdefault(
                run_id, {"harness": [], "proxy": [], "check": [], "state": state or "missing"}
            )
            if role == "harness":
                entry["harness"].append((cid, deadline_text))
                entry["state"] = state or "missing"
            elif role == "proxy":
                entry["proxy"].append(cid)
            elif role == "check":
                entry["check"].append(cid)
        for run_id, entry in entries.items():
            for cid, deadline_text in entry["harness"]:
                try:
                    deadline = int(deadline_text)
                except (TypeError, ValueError):
                    continue
                if deadline <= now:
                    log(f"startup recovery: killing expired harness container for {run_id}")
                    docker(["kill", cid], timeout=30)
            if entry["harness"]:
                first_cid = entry["harness"][0][0]
                probe = inspect_field(
                    first_cid, "{{.State.Running}} {{.State.Status}}", quiet=True
                ).split()
                if len(probe) >= 2:
                    entry["state"] = "running" if probe[0] == "true" else probe[1]
        if not entries:
            self._remove_leftover_runs(set())
            self._remove_labelled_networks()
            return
        runs_payload = [(run_id, entry["state"]) for run_id, entry in entries.items()]
        while True:
            try:
                status, body = self.client.heartbeat(self.runner_id, runs_payload)
            except NetworkError as exc:
                log(f"startup recovery: engine unreachable: {exc}")
                self.stop_event.wait(self.cfg.heartbeat_s)
                continue
            if status != 200 or not isinstance(body, dict):
                log(f"startup recovery: heartbeat answered {status}")
                self.stop_event.wait(self.cfg.heartbeat_s)
                continue
            break
        gone = set(body.get("gone") or [])
        for run_id, entry in entries.items():
            reason = "gone" if run_id in gone else "runner_restarted"
            log(f"startup recovery: cleaning up {run_id} ({reason})")
            harness_cid = entry["harness"][0][0] if entry["harness"] else (
                entry["check"][0] if entry["check"] else None
            )
            for cid, _deadline in entry["harness"]:
                docker(["kill", cid], timeout=30, quiet=True)
            for cid in entry["proxy"]:
                docker(["kill", cid], timeout=30, quiet=True)
            for cid in entry["check"]:
                docker(["kill", cid], timeout=30, quiet=True)
            scratch = self.runs_dir / run_id
            self._save_evidence(run_id, harness_cid, scratch)
            for cid, _deadline in entry["harness"]:
                docker(["rm", "-f", cid], timeout=60, quiet=True)
            for cid in entry["proxy"]:
                docker(["rm", "-f", cid], timeout=60, quiet=True)
            for cid in entry["check"]:
                docker(["rm", "-f", cid], timeout=60, quiet=True)
            self._remove_labelled_networks(run_id)
            self._remove_webgate_line(run_id)
            self._remove_scratch(scratch)
        self._remove_leftover_runs(set(entries))
        # A crash between "network create" and the first container leaves a network with no run to find.
        # No run is live yet, so every network with our label is left over.
        self._remove_labelled_networks()

    def _remove_leftover_runs(self, active_ids: set) -> None:
        """Remove run folders and web gate lines of this runner's runs that have no container."""
        try:
            children = sorted(self.runs_dir.iterdir())
        except OSError as exc:
            log(f"startup recovery: cannot list runs folder: {exc}")
            return
        for child in children:
            if child.name in active_ids or child.is_symlink() or not child.is_dir():
                continue
            log(f"startup recovery: removing leftover run folder {child.name}")
            self._remove_webgate_line(child.name)
            self._remove_scratch(child)

    def _remove_labelled_networks(self, run_id: Optional[str] = None) -> None:
        proc = docker(
            # One filter, the owner; the run id is matched here.
            ["network", "ls", "--filter", f"label={self.owner_label}",
             "--format", '{{.ID}}|{{.Label "vetaos.run_id"}}'],
            timeout=60,
            quiet=True,
        )
        if proc.returncode != 0:
            log(f"network lookup failed for run {run_id or 'recovery'}")
            return
        for line in proc.stdout.splitlines():
            network_id, _, network_run = line.strip().partition("|")
            if run_id is not None and network_run != run_id:
                continue
            result = docker(["network", "rm", network_id], timeout=60)
            if result.returncode != 0:
                log(f"could not remove network {network_id} for run {network_run}")

    # ------------------------------------------------------------ heartbeat
    def _heartbeat_loop(self) -> None:
        while not self.stop_event.is_set():
            self.stop_event.wait(self.cfg.heartbeat_s)
            if self.stop_event.is_set():
                return
            self._heartbeat_once()

    def _accounts_snapshot(self) -> dict:
        accounts: Dict[str, str] = {}
        modules_dir = Path(self.cfg.modules_dir)
        try:
            folders = sorted(p for p in modules_dir.iterdir() if p.is_dir())
        except OSError:
            return accounts
        for folder in folders:
            try:
                module = load_module(self.cfg.modules_dir, folder.name)
            except (ConfigError, OSError):
                continue
            if not module.credential_file:
                continue
            relative = Path(module.credential_file)
            if relative.is_absolute() or ".." in relative.parts:
                accounts[folder.name] = NOT_VERIFIED
                continue
            stored_root = self.state_dir / "creds" / folder.name
            accounts[folder.name] = _read_account_from(stored_root, relative, module.account_field)
        return accounts

    def _heartbeat_once(self) -> None:
        with self.runs_lock:
            runs = list(self.runs.values())
        payload = []
        for run in runs:
            with run.lock:
                payload.append((run.run_id, run.container_state))
        try:
            status, body = self.client.heartbeat(
                self.runner_id, payload, accounts=self._accounts_snapshot()
            )
        except NetworkError as exc:
            log(f"heartbeat unreachable: {exc}")
            return
        if status != 200 or not isinstance(body, dict):
            log(f"heartbeat answered {status}: {str(body)[:200]}")
            return
        for run_id in body.get("stop") or []:
            self._handle_stop(run_id)
        for run_id in body.get("gone") or []:
            self._handle_gone(run_id)

    def _handle_stop(self, run_id: str) -> None:
        with self.runs_lock:
            run = self.runs.get(run_id)
        if run is None:
            return
        with run.lock:
            if run.terminal_handled:
                return
            run.terminal_handled = True
            cid = run.container_id
        log(f"stop run {run_id}: killing harness container")
        proven = True
        if cid:
            docker(["kill", cid], timeout=30)
            proven = False
            limit = time.time() + 30
            while time.time() < limit:
                state = inspect_field(cid, "{{.State.Running}}", quiet=True)
                if state in ("false", ""):
                    proven = True
                    break
                time.sleep(0.2)
        if not proven:
            log(f"stop run {run_id}: could not prove the container dead within 30s")
            self._pop_run(run_id)
            run.forgotten = True
            self._kill_proxy(run)
            self._teardown(run)
            return
        exit_code = None
        if cid:
            text = inspect_field(cid, "{{.State.ExitCode}}", quiet=True)
            try:
                exit_code = int(text)
            except ValueError:
                exit_code = None
        self._copy_back_credential_safe(run)
        self._kill_proxy(run)
        self._teardown(run)
        self._finish_until_done(
            run, "cancelled", None, exit_code, None, None, ignore_terminal=True
        )
        self._pop_run(run_id)
        run.forgotten = True

    def _handle_gone(self, run_id: str) -> None:
        with self.runs_lock:
            run = self.runs.get(run_id)
        if run is None:
            return
        with run.lock:
            if run.terminal_handled:
                return
            run.terminal_handled = True
            run.forgotten = True
        self._pop_run(run_id)
        log(f"gone run {run_id}: killing containers and saving evidence")
        cid = run.container_id
        if cid:
            docker(["kill", cid], timeout=30)
        self._kill_proxy(run)
        self._save_evidence(run_id, cid, run.scratch, secrets=_run_secrets(run))
        self._teardown(run)

    def _kill_proxy(self, run: Run) -> None:
        if run.proxy_id:
            docker(["kill", run.proxy_id], timeout=30)

    # ------------------------------------------------------------ teardown/evidence
    def _teardown(self, run: Run) -> None:
        with run.lock:
            if run.teardown_done:
                return
            run.teardown_done = True
            cid, proxy_id = run.container_id, run.proxy_id
            check_ids = list(run.check_containers)
            network_name, scratch = run.network_name, run.scratch
            webgate_active = run.webgate_active
            run.webgate_active = False
        if webgate_active:
            self._remove_webgate_line(run.run_id)
        for item in dict.fromkeys(([cid] if cid else []) + check_ids):
            docker(["rm", "-f", item], timeout=60)
        if proxy_id:
            docker(["rm", "-f", proxy_id], timeout=60)
        if network_name:
            docker(["network", "rm", network_name], timeout=60)
        if scratch:
            self._remove_scratch(scratch)

    def _remove_scratch(self, scratch: Path) -> None:
        if scratch is None or not Path(scratch).exists():
            return
        scratch = Path(scratch)
        try:
            shutil.rmtree(scratch)
            return
        except OSError as exc:
            log(f"scratch {scratch}: host removal failed ({exc}); trying helper container")
        proc = docker(
            [
                "run",
                "--rm",
                "--label",
                self.owner_label,
                "--network",
                "none",
                "--user",
                "10001:10001",
                "--entrypoint",
                "/usr/bin/rm",
                "-v",
                f"{scratch.parent}:/runs",
                PROXY_IMAGE,
                "-rf",
                f"/runs/{scratch.name}",
            ],
            timeout=120,
        )
        if proc.returncode != 0 and scratch.exists():
            log(f"scratch {scratch}: helper container could not remove it")
            try:
                shutil.rmtree(scratch)
                log(f"scratch {scratch}: removed by the host's second try")
            except OSError as exc:
                log(f"scratch {scratch}: still present: {exc}")

    def _save_evidence(
        self, run_id: str, harness_id: Optional[str], scratch: Optional[Path],
        reason: str = "gone", secrets=(),
    ) -> None:
        evidence = self.evidence_dir / run_id
        try:
            evidence.mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            log(f"evidence {run_id}: cannot write reason: {exc}")
            return
        container_log = ""
        if harness_id:
            container_log = _docker_logs_capped(harness_id, MAX_EVIDENCE_LOG_BYTES)
        redact_words = list(secrets or [])
        notes = []
        if scratch:
            scratch = Path(scratch)
            for name in ("pass", "webgate_pass"):
                if name == "webgate_pass" and not os.path.lexists(scratch / "veta" / name):
                    continue
                try:
                    saved = read_regular_file(scratch, Path("veta") / name, 4096)
                except UnsafeFileError as exc:
                    saved = None
                    log(f"evidence {run_id}: {name} file not read: {type(exc).__name__}")
                if saved and len(saved) >= 16:
                    redact_words.append(saved.decode("utf-8", "replace"))
            state_dir = getattr(self, "state_dir", None)
            locations, path_note = _scratch_login_locations(scratch, state_dir)
            if path_note:
                notes.append(path_note)
            for label, root, relative in locations:
                tokens, note = _read_login_tokens(
                    root, relative, label, run_id,
                    self._open_login_to_runner if label == "home" else None,
                )
                redact_words += tokens
                if note and note not in notes:
                    notes.append(note)
        secrets_found = sorted(set(redact_words), key=len, reverse=True)
        if notes:
            container_log = "container.log not saved: a login file could not be read\n"
        elif secrets_found:
            container_log = _redact(container_log, secrets_found)
        reason_text = f"{reason}\n" + "".join(f"{note}\n" for note in notes)
        if secrets_found:
            reason_text = _redact(reason_text, secrets_found)
        try:
            (evidence / "reason.txt").write_text(reason_text, encoding="utf-8")
        except OSError as exc:
            log(f"evidence {run_id}: cannot write reason: {exc}")
        try:
            (evidence / "container.log").write_text(container_log, encoding="utf-8")
        except OSError as exc:
            log(f"evidence {run_id}: cannot write container.log: {exc}")
        if scratch:
            work = scratch / "work"
            git_host = scratch / "git-host"
            if notes:
                try:
                    (evidence / "work.patch").write_bytes(
                        b"work.patch not saved: a login file could not be read\n"
                    )
                except OSError as exc:
                    log(f"evidence {run_id}: work.patch failed: {exc}")
            elif git_host.is_dir() and not git_host.is_symlink():
                try:
                    index = scratch / "evidence.index"
                    patch = build_patch(work, index, git_dir=git_host)
                    if patch:
                        if change_holds_value(work, index, patch, secrets_found, git_dir=git_host):
                            (evidence / "work.patch").write_bytes(
                                b"work.patch not saved: it contained a secret value\n"
                            )
                            log(f"evidence {run_id}: work.patch not saved: secret value found")
                        else:
                            (evidence / "work.patch").write_bytes(
                                patch[:MAX_EVIDENCE_PATCH_BYTES]
                            )
                except (ScopeError, OSError) as exc:
                    log(f"evidence {run_id}: work.patch failed: {exc}")

    # ------------------------------------------------------------ claim loop
    def _claim_loop(self) -> None:
        while not self.stop_event.is_set():
            try:
                self._maybe_claim()
            except Exception as exc:
                log(f"claim loop error: {type(exc).__name__}: {exc}")
            self.stop_event.wait(self.cfg.claim_s)

    def _stop_marked(self) -> bool:
        try:
            os.lstat(self.state_dir / STOP_MARKER)
        except FileNotFoundError:
            return False
        except OSError as exc:
            log(f"stop marker cannot be read, so nothing starts: {exc}")
        return True

    def _refuse_when_stopped(self, started: str = "") -> None:
        """Ends the run when the stop marker is set: nothing starts and nothing is judged.

        `started` is a container whose `docker run` was on its way while veta-stop looked. It is removed
        here, because the teardown waits for the engine, which may be down.
        """
        # shortcut: a `docker run` that gives no id within its timeout is not removed, upgrade when seen
        if self._stop_marked():
            if started:
                docker(["rm", "-f", started], timeout=60)
            raise DockerError("stop marker is set; the run ends here")

    def _maybe_claim(self) -> None:
        if self._stop_marked():
            log(f"claim skipped: remove {self.state_dir / STOP_MARKER} to start runs again")
            return
        with self.runs_lock:
            active = list(self.runs.values())
        try:
            available = read_mem_available_bytes("/proc/meminfo")
        except (OSError, ValueError) as exc:
            log(f"claim skipped: cannot read /proc/meminfo: {exc}")
            return
        young = young_limit_bytes(active, time.time())
        allow_child, allow_lead = claim_allowance(
            available, DEFAULT_LIMIT_BYTES, young
        )
        try:
            status, body = self.client.claim(self.runner_id, allow_child, allow_lead)
        except NetworkError as exc:
            log(f"claim unreachable: {exc}")
            return
        if status != 200 or not isinstance(body, dict):
            log(f"claim answered {status}: {str(body)[:200]}")
            return
        meta = body.get("run")
        if not meta:
            return
        run_id = meta["run_id"]
        with self.runs_lock:
            if run_id in self.runs:
                return
            run = Run(meta)
            self.runs[run_id] = run
        threading.Thread(
            target=self._run_worker, args=(run,), daemon=True, name=f"run-{run_id}"
        ).start()

    def _pop_run(self, run_id: str) -> None:
        with self.runs_lock:
            self.runs.pop(run_id, None)

    # ------------------------------------------------------------ worker
    def _run_worker(self, run: Run) -> None:
        try:
            self._execute(run)
        except Exception as exc:
            if run.terminal_handled or run.forgotten:
                log(f"run {run.run_id}: worker ended after terminal handling: {exc}")
                return
            log(f"run {run.run_id}: runner error: {type(exc).__name__}: {exc}")
            self._copy_back_credential_safe(run)
            patch_sha = None
            if run.harness == "check" and run.patch is not None:
                patch_sha = hashlib.sha256(run.patch.encode("utf-8")).hexdigest()
            try:
                self._report(run, "failed", "runner_error", None, None, patch_sha)
            except Exception as report_exc:
                log(f"run {run.run_id}: failed to report runner error: {report_exc}")
                self._pop_run(run.run_id)
                self._teardown(run)

    def _execute(self, run: Run) -> None:
        if run.harness == "check":
            self._execute_check(run)
            return
        module = load_module(self.cfg.modules_dir, run.harness)
        run.module = module
        run.limit_bytes = module.memory_bytes
        self._prepare_scratch(run, module)
        if run.terminal_handled:
            return
        if not self._account_matches(run, module):
            self._report(run, "failed", "account_changed", None, None, None)
            return
        cid = self._start_containers(run, module)
        if not cid or run.terminal_handled:
            return
        exit_code = self._wait_for_exit(run, cid)
        if run.terminal_handled or exit_code is None:
            return
        self._refuse_when_stopped()
        if not self._wait_events(run):
            if run.events_stale and not run.terminal_handled:
                self._drop_stale(run)
            return
        self._copy_back_credential_safe(run)
        if run.terminal_handled:
            return
        outcome, code, reported_exit, patch, patch_sha = self._evaluate(run, exit_code)
        if run.terminal_handled:
            return
        if run.patch is not None and patch_sha is None:
            patch_sha = hashlib.sha256(run.patch.encode("utf-8")).hexdigest()
        report = None
        if outcome == "succeeded":
            report = check.read_report_text(run.out)
        usage = check.read_usage(run.out)  # a failed run cost something too
        if usage is None and run.harness == "claude" and not check.has_usage_file(run.out):
            # unproven until a real Claude run: stream-json result line when no usage.json was written
            usage = check.read_result_usage(run.claude_result_line)
        self._report(run, outcome, code, reported_exit, patch, patch_sha, report, usage)

    def _clone_checkout(self, repo: str, base_sha: str, dest: Path) -> Path:
        dest = Path(dest)
        with git_environment() as git_env:
            clone = subprocess.run(
                git_safe_command(
                    ("clone", "--no-hardlinks", "--quiet", self._repo_source(repo), str(dest))
                ),
                capture_output=True,
                text=True,
                timeout=300,
                env=git_env,
            )
            if clone.returncode != 0:
                detail = (clone.stderr or clone.stdout or "").strip()[:400]
                raise check.CheckError(f"git clone failed: {detail}")
            checkout = subprocess.run(
                git_safe_command(
                    ("checkout", "--detach", "--quiet", base_sha),
                    work_dir=dest,
                    git_dir=dest / ".git",
                ),
                capture_output=True,
                text=True,
                timeout=120,
                env=git_env,
            )
            if checkout.returncode != 0:
                detail = (checkout.stderr or checkout.stdout or "").strip()[:400]
                raise check.CheckError(f"git checkout failed: {detail}")
            hooks = dest / ".git" / "hooks"
            if hooks.is_dir():
                for child in hooks.iterdir():
                    if child.is_dir() and not child.is_symlink():
                        shutil.rmtree(child)
                    else:
                        child.unlink()
        return dest

    def _prepare_check_scratch(self, run: Run) -> None:
        self.runs_dir.mkdir(parents=True, exist_ok=True)
        scratch = self.runs_dir / run.run_id
        if scratch.exists():
            self._remove_scratch(scratch)
        scratch.mkdir(parents=True)
        os.chmod(scratch, 0o777)
        run.scratch = scratch
        work1 = scratch / "check-1" / "work"
        work1.parent.mkdir(parents=True)
        self._clone_checkout(run.repo, run.base_sha, work1)
        git_host = scratch / "git-host"
        shutil.copytree(work1 / ".git", git_host, symlinks=True)
        os.chmod(git_host, 0o700)
        shutil.rmtree(work1 / ".git")

    def _prepare_check_workspace(self, run: Run, index: int, patch_text: Optional[str]):
        base = Path(run.scratch) / f"check-{index}"
        base.mkdir(parents=True, exist_ok=True)
        work = base / "work"
        if index != 1:
            self._clone_checkout(run.repo, run.base_sha, work)
            shutil.rmtree(work / ".git")
        if patch_text:
            check.apply_patch(work, patch_text)
        results = base / "results"
        home = base / "home"
        results.mkdir()
        home.mkdir()
        os.chmod(base, 0o777)
        return work, results, home

    @staticmethod
    def _open_check_workspace(work: Path, results: Path, home: Path) -> None:
        for directory in (work, results, home):
            _chmod_writable_tree(directory)

    def _run_check_container(self, run: Run, config: check.CheckConfig, work: Path,
                             results: Path, home: Path):
        self._refuse_when_stopped()
        seconds = max(1, math.ceil(run.deadline - time.time()))
        name = f"veta-check-{uuid.uuid4().hex[:10]}"
        args = [
            "run",
            "-d",
            "--name",
            name,
            "--label",
            f"vetaos.run_id={run.run_id}",
            "--label",
            self.owner_label,
            "--label",
            "vetaos.role=check",
            "--label",
            f"vetaos.deadline={int(run.deadline)}",
            "--network",
            "none",
            "--cap-drop",
            "ALL",
            "--security-opt",
            "no-new-privileges",
            "--pids-limit",
            "512",
            "--memory",
            "1536m",
            "--memory-swap",
            "1536m",
            "--cpus",
            "2",
            "--user",
            "10001:10001",
            "--entrypoint",
            "timeout",
            "-v",
            f"{work}:/work",
            "-v",
            f"{results}:/results",
            "-v",
            f"{home}:/home/agent",
            "--workdir",
            "/work",
            "-e",
            "HOME=/home/agent",
            config.image,
            "-s",
            "KILL",
            str(seconds),
            "sh",
            "-c",
            check.join_commands(config.commands),
        ]
        cid = docker_ok(args, timeout=120).strip().splitlines()[-1].strip()
        with run.lock:
            run.container_id = cid
            run.container_state = "running"
            run.container_started_at = time.time()
            run.check_containers.append(cid)
        if run.terminal_handled:
            docker(["rm", "-f", cid], timeout=60, quiet=True)
            return None, None
        self._refuse_when_stopped(cid)
        run.events_q.put(("container_started", cid))
        self._start_logs(run, cid)
        exit_code = self._wait_check_container(run, cid)
        if exit_code is None or run.terminal_handled:
            return None, None
        self._refuse_when_stopped()
        return exit_code, check.read_junit_results(results, config.results)

    def _wait_check_container(self, run: Run, cid: str) -> Optional[int]:
        wait_timeout = max(60.0, run.deadline - time.time() + 120.0)
        proc = docker(["wait", cid], timeout=wait_timeout)
        if proc.returncode != 0:
            if run.terminal_handled:
                return None
            raise DockerError(f"docker wait failed for run {run.run_id}")
        try:
            exit_code = int(proc.stdout.strip().splitlines()[-1])
        except (ValueError, IndexError) as exc:
            raise DockerError(f"docker wait answered no exit code for run {run.run_id}") from exc
        with run.lock:
            run.container_state = "exited"
        self._finish_logs(run)
        if run.terminal_handled:
            return None
        run.events_q.put(("container_exited", str(exit_code)))
        return exit_code

    def _check_pass(self, run: Run, config: check.CheckConfig, work: Path, results: Path,
                    home: Path, label: str):
        log(f"run {run.run_id}: check pass {label} start")
        started = time.time()
        exit_code, junit = self._run_check_container(run, config, work, results, home)
        if exit_code is not None:
            log(f"run {run.run_id}: check pass {label} end exit {exit_code} seconds {time.time() - started:.1f}")
            for index, seconds in check.read_command_times(results):
                log(f"run {run.run_id}: check pass {label} command {index} seconds {seconds}")
        return exit_code, junit

    def _run_check_stages(self, run: Run, config: check.CheckConfig, config_sha: str,
                          git_host: Path, patch_text: str):
        key = (run.repo, run.base_sha, config_sha)
        base_names = self.check_cache.get(key)
        if base_names is None:
            base_names = check.read_base_names(self.state_dir, run.repo, run.base_sha, config_sha)
            if base_names is not None:
                self.check_cache[key] = base_names
        pristine = Path(run.scratch) / "pristine"

        def deadline_killed(exit_code):
            return exit_code == 137 and time.time() >= run.deadline - 2

        if base_names is None:
            work1, results1, home1 = self._prepare_check_workspace(run, 1, None)
            shutil.copytree(work1, pristine, symlinks=True)
            self._open_check_workspace(work1, results1, home1)
            exit1, junit1 = self._check_pass(run, config, work1, results1, home1, "1")
            if exit1 is None or run.terminal_handled:
                return None
            if deadline_killed(exit1):
                return "failed", "deadline_exceeded", exit1, None
            if not junit1.passing:
                log(f"run {run.run_id}: base SHA gives no passing test name")
                return "failed", "runner_error", None, None
            # A red base is allowed, a patch may repair it. A suite that died is not: its tests would guard nothing.
            if junit1.missing or (exit1 != 0 and not junit1.failing):
                log(f"run {run.run_id}: base run incomplete, exit {exit1}, no results from {junit1.missing}")
                return "failed", "runner_error", None, None
            base_names = sorted(junit1.passing)
            self.check_cache[key] = base_names
            check.save_base_names(self.state_dir, run.repo, run.base_sha, config_sha, base_names)
        else:
            self._clone_checkout(run.repo, run.base_sha, pristine)
            shutil.rmtree(pristine / ".git")
        if run.terminal_handled:
            return None
        work2, results2, home2 = self._prepare_check_workspace(run, 2, patch_text)
        changed = check.changed_files(pristine, work2)
        changed_tests = [rel for rel in changed if check.matches_tests(rel, config.tests)]
        refused = check.installed_package_paths(changed)
        if refused:
            return "failed", "check_failed", None, check.build_report("old_tests", refused, changed, changed_tests)
        untested = [rel for rel in changed if check.matches_tests(rel, config.untested)]
        if untested:
            log(f"run {run.run_id}: no command of the check covers {untested[:5]}")
            return "failed", "untested_code", None, check.build_report("untested", untested, changed, changed_tests)
        restored = check.restore_tests(work2, git_host, run.base_sha, config.tests)
        tests_changed = bool(restored["modified"] or restored["deleted"])
        work3, results3, home3 = self._prepare_check_workspace(run, 3, patch_text)
        # Passes 2 and 3 share one run only when the two trees are proven equal, before either has run.
        same_tree = not changed_tests and not any(restored.values()) and not check.changed_files(work2, work3)
        self._open_check_workspace(work2, results2, home2)
        if same_tree:
            exit2, junit2 = self._check_pass(run, config, work2, results2, home2, "2+3")
            if exit2 is None or run.terminal_handled:
                return None
            if deadline_killed(exit2):
                return "failed", "deadline_exceeded", exit2, None
            exit3, junit3 = exit2, junit2
        else:
            exit2, junit2 = self._check_pass(run, config, work2, results2, home2, "2")
            if exit2 is None or run.terminal_handled:
                return None
            if deadline_killed(exit2):
                return "failed", "deadline_exceeded", exit2, None
            self._open_check_workspace(work3, results3, home3)
            exit3, junit3 = self._check_pass(run, config, work3, results3, home3, "3")
            if exit3 is None or run.terminal_handled:
                return None
            if deadline_killed(exit3):
                return "failed", "deadline_exceeded", exit3, None
        # A result file that is missing or not usable counts like a lost old test (pass 2) or a failed test (pass 3).
        missing2 = [name for name in base_names if name not in junit2.passing]
        outcome, code, report = check.outcome_for(
            missing2 or junit2.missing,
            junit2.passing,
            exit3,
            junit3.failing or junit3.missing,
            junit3.total,
            tests_changed,
            changed_files=changed,
            changed_test_files=changed_tests,
        )
        return outcome, code, exit3, report

    def _execute_check(self, run: Run) -> None:
        self._prepare_check_scratch(run)
        if run.terminal_handled:
            return
        git_host = Path(run.scratch) / "git-host"
        config, config_sha = check.read_base_config(
            run.repo, run.base_sha, git_host, run.scratch
        )
        patch_text = run.patch or ""
        patch_sha = hashlib.sha256(patch_text.encode("utf-8")).hexdigest()
        run.events_thread = threading.Thread(
            target=self._event_sender, args=(run,), daemon=True, name=f"events-{run.run_id}"
        )
        run.events_thread.start()
        closed = False
        try:
            result = self._run_check_stages(run, config, config_sha, git_host, patch_text)
            if run.terminal_handled:
                return
            if result is None:
                return
            outcome, code, exit_code, report = result
            run.events_q.put(None)
            closed = True
            if not self._wait_events(run):
                if run.events_stale and not run.terminal_handled:
                    self._drop_stale(run)
                return
            if run.terminal_handled:
                return
            self._report(run, outcome, code, exit_code, None, patch_sha, report)
        finally:
            if not closed:
                run.events_q.put(None)

    def _account_matches(self, run: Run, module: Module) -> bool:
        relative = Path(module.credential_file) if module.credential_file else None
        if relative is None or run.home is None:
            read = NOT_VERIFIED
        else:
            read = _read_account_from(Path(run.home), relative, module.account_field)
        approved = run.account
        if isinstance(approved, str) and approved == read:
            return True
        log(f"run {run.run_id}: account_changed; not starting the container")
        return False

    def _repo_source(self, repo: str) -> str:
        base = self.cfg.repo_base
        if "://" in base:
            return base.rstrip("/") + "/" + repo
        return os.path.join(base, repo)

    def _prepare_scratch(self, run: Run, module: Module) -> None:
        self.runs_dir.mkdir(parents=True, exist_ok=True)
        scratch = self.runs_dir / run.run_id
        if scratch.exists():
            self._remove_scratch(scratch)
        scratch.mkdir(parents=True)
        os.chmod(scratch, 0o777)
        run.scratch = scratch
        work = scratch / "work"
        home = scratch / "home"
        veta = scratch / "veta"
        empty_hooks = scratch / "empty-hooks"
        out = scratch / "out"
        for directory in (home, veta, empty_hooks, out):
            directory.mkdir()
        run.work, run.home, run.veta, run.out = work, home, veta, out

        with git_environment() as git_env:
            clone = subprocess.run(
                git_safe_command(
                    ("clone", "--no-hardlinks", "--quiet", self._repo_source(run.repo), str(work))
                ),
                capture_output=True,
                text=True,
                timeout=300,
                env=git_env,
            )
            if clone.returncode != 0:
                detail = (clone.stderr or clone.stdout or "").strip()[:400]
                log(f"run {run.run_id}: git clone failed: {detail}")
                raise ScopeError(f"git clone failed: {detail}")
            checkout = subprocess.run(
                git_safe_command(
                    ("checkout", "--detach", "--quiet", run.base_sha),
                    work_dir=work,
                    git_dir=work / ".git",
                ),
                capture_output=True,
                text=True,
                timeout=120,
                env=git_env,
            )
            if checkout.returncode != 0:
                detail = (checkout.stderr or checkout.stdout or "").strip()[:400]
                log(f"run {run.run_id}: git checkout failed: {detail}")
                raise ScopeError(f"git checkout failed: {detail}")
            hooks = work / ".git" / "hooks"
            if hooks.is_dir():
                for child in hooks.iterdir():
                    if child.is_dir() and not child.is_symlink():
                        shutil.rmtree(child)
                    else:
                        child.unlink()
            git_host = scratch / "git-host"
            shutil.copytree(work / ".git", git_host, symlinks=True)
            os.chmod(git_host, 0o700)
            hooks_config = subprocess.run(
                git_safe_command(
                    ("config", "core.hooksPath", str(empty_hooks)),
                    work_dir=work,
                    git_dir=work / ".git",
                ),
                capture_output=True,
                text=True,
                timeout=60,
                env=git_env,
            )
            if hooks_config.returncode != 0:
                detail = (hooks_config.stderr or "").strip()[:400]
                log(f"run {run.run_id}: setting core.hooksPath failed: {detail}")
                raise ScopeError(f"setting core.hooksPath failed: {detail}")

        if module.credential_file:
            relative = Path(module.credential_file)
            if relative.is_absolute() or ".." in relative.parts:
                raise ConfigError(f"invalid credential_file {module.credential_file!r}")
            stored = self.state_dir / "creds" / run.harness / relative
            home_cred = home / relative
            run.stored_cred_path = stored
            run.home_cred_path = home_cred
            (scratch / "credential_path").write_text(str(relative), encoding="utf-8")
            cred_bytes = None
            try:
                cred_bytes = read_regular_file(
                    self.state_dir, Path("creds") / run.harness / relative, MAX_CREDENTIAL_BYTES
                )
            except UnsafeFileError as exc:
                log(f"run {run.run_id}: stored credential not copied: {exc}")
            if cred_bytes is not None:
                home_cred.parent.mkdir(parents=True, exist_ok=True)
                home_cred.write_bytes(cred_bytes)
                run.cred_before = hashlib.sha256(cred_bytes).hexdigest()
        if self._uses_webgate(run):
            run.webgate_pass = secrets.token_urlsafe(32)
        _run_secrets(run)

        task_path = veta / "task"
        pass_path = veta / "pass"
        task_path.write_text(run.task, encoding="utf-8")
        pass_path.write_text(run.pass_text, encoding="utf-8")
        protected = [task_path, pass_path]
        if run.webgate_pass is not None:
            webgate_url_path = veta / "webgate_url"
            webgate_pass_path = veta / "webgate_pass"
            webgate_url_path.write_text(self.cfg.webgate_url, encoding="utf-8")
            webgate_pass_path.write_text(run.webgate_pass, encoding="utf-8")
            protected += [webgate_url_path, webgate_pass_path]
        for secret_path in protected:
            try:
                os.chown(secret_path, 10001, 10001)
                os.chmod(secret_path, 0o400)
            except OSError:
                os.chmod(secret_path, 0o444)
        if run.patch is not None:
            patch_path = veta / "patch"
            patch_path.write_text(run.patch, encoding="utf-8")
            try:
                os.chown(patch_path, 10001, 10001)
            except OSError:
                pass
            os.chmod(patch_path, 0o444)
        os.chmod(veta, 0o777)
        try:
            os.chown(out, 10001, 10001)
        except OSError:
            pass
        _chmod_writable_tree(work)
        _chmod_writable_tree(home)
        _chmod_writable_tree(out)
        run.snapshot_before = snapshot_tree(work / ".git")

    def _start_containers(self, run: Run, module: Module) -> str:
        if run.terminal_handled:
            return ""
        self._refuse_when_stopped()
        if run.webgate_pass is not None:
            with run.lock:
                if run.terminal_handled or run.teardown_done:
                    return ""
                self._add_webgate_line(run)
                run.webgate_active = True
        net_name = f"veta-{_sanitize_name(run.run_id)}-{uuid.uuid4().hex[:6]}"
        docker_ok(
            [
                "network",
                "create",
                "--internal",
                "-o",
                "com.docker.network.bridge.inhibit_ipv4=true",
                "--label",
                f"vetaos.run_id={run.run_id}",
                "--label",
                self.owner_label,
                net_name,
            ],
            timeout=60,
        )
        run.network_name = net_name
        inspect = docker(["network", "inspect", net_name], timeout=60)
        host_net_ok = False
        if inspect.returncode == 0:
            try:
                info = json.loads(inspect.stdout)[0]
                options = info.get("Options") or {}
                host_net_ok = (
                    info.get("Internal") is True
                    and options.get("com.docker.network.bridge.inhibit_ipv4") == "true"
                )
            except (ValueError, IndexError, KeyError, TypeError):
                host_net_ok = False
        if not host_net_ok:
            docker(["network", "rm", net_name], timeout=60)
            run.network_name = None
            raise DockerError("network without a host address is not supported by this Docker")
        proxy_name = f"veta-proxy-{uuid.uuid4().hex[:10]}"
        webgate_env = []
        if run.webgate_pass is not None:
            webgate_env = ["-e", f"PROXY_WEBGATE_URL={self.cfg.webgate_url}"]
        proxy_id = docker_ok(
            [
                "run",
                "-d",
                "--name",
                proxy_name,
                "--label",
                f"vetaos.run_id={run.run_id}",
                "--label",
                self.owner_label,
                "--label",
                "vetaos.role=proxy",
                "--cap-drop",
                "ALL",
                "--security-opt",
                "no-new-privileges",
                "--pids-limit",
                "128",
                "--memory",
                "128m",
                "--memory-swap",
                "128m",
                "--cpus",
                "1",
                "--user",
                "10001:10001",
                "--network",
                "bridge",
                "-e",
                f"PROXY_ALLOWED_HOSTS={','.join(module.hosts)}",
                "-e",
                f"PROXY_PORT={PROXY_PORT}",
                "-e",
                f"PROXY_ENGINE_URL={self.cfg.proxy_engine_url or self.cfg.engine_url}",
                *webgate_env,
                PROXY_IMAGE,
            ],
            timeout=120,
        ).strip().splitlines()[-1].strip()
        run.proxy_id = proxy_id
        self._refuse_when_stopped(proxy_id)
        docker_ok(
            ["network", "connect", "--alias", "proxy", net_name, proxy_id],
            timeout=60,
        )
        ready = False
        for _attempt in range(100):
            probe = docker(
                [
                    "exec",
                    proxy_id,
                    "python",
                    "-c",
                    "import socket;socket.create_connection(('127.0.0.1',3128),1).close()",
                ],
                timeout=10,
                quiet=True,
            )
            if probe.returncode == 0:
                ready = True
                break
            time.sleep(0.1)
        if not ready:
            log(f"run {run.run_id}: proxy container did not become ready")
            raise DockerError("proxy did not become ready")
        hostproof.check_network(net_name, proxy_id)
        if run.terminal_handled:
            docker(["rm", "-f", proxy_id], timeout=60, quiet=True)
            docker(["network", "rm", net_name], timeout=60, quiet=True)
            return ""
        self._refuse_when_stopped()
        seconds = max(1, math.ceil(run.deadline - time.time()))
        harness_name = f"veta-harness-{uuid.uuid4().hex[:10]}"
        args = [
            "run",
            "-d",
            "--name",
            harness_name,
            "--label",
            f"vetaos.run_id={run.run_id}",
            "--label",
            self.owner_label,
            "--label",
            "vetaos.role=harness",
            "--label",
            f"vetaos.deadline={int(run.deadline)}",
            "--cap-drop",
            "ALL",
            "--security-opt",
            "no-new-privileges",
            "--pids-limit",
            "512",
            "--memory",
            module.memory,
            "--memory-swap",
            module.memory,
            "--cpus",
            "2",
            "--user",
            "10001:10001",
            "--network",
            net_name,
            "--entrypoint",
            "timeout",
            "-v",
            f"{run.work}:/work",
            "-v",
            f"{run.home}:/home/agent",
            "-v",
            f"{run.veta}:/run/veta:ro",
            "-v",
            f"{run.out}:/out",
            "--workdir",
            "/work",
            "-e",
            "HOME=/home/agent",
            "-e",
            "GIT_OPTIONAL_LOCKS=0",
            "-e",
            f"HTTPS_PROXY=http://proxy:{PROXY_PORT}",
            "-e",
            f"https_proxy=http://proxy:{PROXY_PORT}",
            "-e",
            f"HTTP_PROXY=http://proxy:{PROXY_PORT}",
            "-e",
            f"http_proxy=http://proxy:{PROXY_PORT}",
            module.image,
            "-s",
            "KILL",
            str(seconds),
            *module.command,
        ]
        cid = docker_ok(args, timeout=120).strip().splitlines()[-1].strip()
        with run.lock:
            run.container_id = cid
            run.container_state = "running"
            run.container_started_at = time.time()
        if run.terminal_handled:
            log(f"run {run.run_id}: stop arrived while starting container")
            docker(["rm", "-f", cid], timeout=60, quiet=True)
            return ""
        self._refuse_when_stopped(cid)
        run.events_thread = threading.Thread(
            target=self._event_sender, args=(run,), daemon=True, name=f"events-{run.run_id}"
        )
        run.events_thread.start()
        run.events_q.put(("container_started", cid))
        self._start_logs(run, cid)
        return cid

    def _start_logs(self, run: Run, cid: str) -> None:
        proc = subprocess.Popen(
            ["docker", "logs", "--follow", cid],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
        )
        run.logs_proc = proc
        _run_secrets(run)

        def pump(stream, event_type: str) -> None:
            try:
                for raw in iter(stream.readline, b""):
                    if raw.endswith(b"\n"):
                        raw = raw[:-1]
                    if raw.endswith(b"\r"):
                        raw = raw[:-1]
                    if event_type == "stdout" and run.harness == "claude":
                        line = check.as_result_line(raw)
                        if line is not None:
                            run.claude_result_line = line
                    # the whole line stays together: the sender splits it after redaction
                    text = self._live_texts(run, [raw.decode("utf-8", "replace")])[0]
                    chunks = len(split_event_data(text))
                    with run.events_lock:
                        if run.queued_event_chunks + chunks > MAX_QUEUED_EVENT_CHUNKS:
                            if not run.events_dropped:
                                run.events_dropped = True
                                log(
                                    f"logs {event_type} for run {run.run_id}: "
                                    "event queue is full; dropping output"
                                )
                            continue
                        run.queued_event_chunks += chunks
                    run.events_q.put((event_type, text))
            except (OSError, ValueError) as exc:
                log(f"logs {event_type} for run {run.run_id} stopped: {exc}")
            finally:
                try:
                    stream.close()
                except OSError as close_exc:
                    log(f"logs {event_type} close failed for run {run.run_id}: {close_exc}")

        for stream, event_type in ((proc.stdout, "stdout"), (proc.stderr, "stderr")):
            thread = threading.Thread(
                target=pump, args=(stream, event_type), daemon=True
            )
            thread.start()
            run.logs_threads.append(thread)

    def _live_texts(self, run: Run, texts: List[str]) -> List[str]:
        """The texts without any login value the files hold now; nothing of them while a file cannot be read."""
        if time.monotonic() >= run.login_retry_at:
            found, unread = _fresh_run_secrets(run, self._open_login_to_runner)
            if unread is None:
                return [_redact(text, found) for text in texts]
            run.login_retry_at = time.monotonic() + LOGIN_RETRY_S  # not one helper container per line
        return [OUTPUT_WITHHELD] * len(texts)

    def _finish_logs(self, run: Run) -> None:
        proc = run.logs_proc
        if proc is not None:
            try:
                proc.wait(timeout=15)
            except subprocess.TimeoutExpired:
                proc.kill()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    log(f"run {run.run_id}: docker logs process did not exit")
        for thread in run.logs_threads:
            thread.join(timeout=5)
        run.logs_threads = []

    def _wait_for_exit(self, run: Run, cid: str) -> Optional[int]:
        wait_timeout = max(60.0, run.deadline - time.time() + 120.0)
        proc = docker(["wait", cid], timeout=wait_timeout)
        if proc.returncode != 0:
            if run.terminal_handled:
                return None
            raise DockerError(f"docker wait failed for run {run.run_id}")
        exit_code = int(proc.stdout.strip().splitlines()[-1])
        with run.lock:
            run.container_state = "exited"
        self._finish_logs(run)
        if run.terminal_handled:
            return None
        run.events_q.put(("container_exited", str(exit_code)))
        run.events_q.put(None)
        return exit_code

    def _event_sender(self, run: Run) -> None:
        buffer: deque = deque()
        seen_end = False
        while True:
            if buffer:
                item = buffer.popleft()
            elif seen_end:
                run.events_done.set()
                return
            else:
                item = run.events_q.get()
                _note_event_popped(run, item)
            if item is None:
                seen_end = True
                continue
            batch = [item]
            size = len(item[1].encode("utf-8")) + 64
            while len(batch) < 100:
                if buffer:
                    nxt = buffer.popleft()
                else:
                    try:
                        nxt = run.events_q.get_nowait()
                    except queue.Empty:
                        break
                    _note_event_popped(run, nxt)
                if nxt is None:
                    seen_end = True
                    break
                nxt_size = len(nxt[1].encode("utf-8")) + 64
                if size + nxt_size > 180 * 1024:
                    buffer.appendleft(nxt)
                    break
                batch.append(nxt)
                size += nxt_size
            while True:
                if run.terminal_handled or run.forgotten:
                    run.events_done.set()
                    return
                # again, because the login can be renewed while an event waits in the queue
                texts = self._live_texts(run, [data for _kind, data in batch])
                cleaned = [
                    (kind, text if kind in ("stdout", "stderr") else data)
                    for (kind, data), text in zip(batch, texts)
                ]
                # split after redaction, so that no login value lies across two events
                payloads = _event_payloads(cleaned)
                retry = False
                for payload in payloads:
                    try:
                        status, _body = self.client.events(run.run_id, self.runner_id, payload)
                    except NetworkError as exc:
                        log(f"events {run.run_id} unreachable: {exc}; retrying")
                        self.stop_event.wait(self.cfg.heartbeat_s)
                        retry = True
                        break
                    if status == 200:
                        continue
                    if status in (403, 404, 409):
                        log(f"events {run.run_id} refused with {status}; stopping stream")
                        run.events_stale = True
                        run.events_done.set()
                        return
                    if status == 413:
                        log(f"events {run.run_id} answered 413; dropping batch")
                        break
                    log(f"events {run.run_id} answered {status}; retrying")
                    self.stop_event.wait(self.cfg.heartbeat_s)
                    retry = True
                    break
                if not retry:
                    break

    def _wait_events(self, run: Run) -> bool:
        while True:
            if run.terminal_handled or run.forgotten:
                return False
            if run.events_done.wait(timeout=0.2):
                return not run.events_stale

    # ------------------------------------------------------------ credential copy-back
    def _copy_back_credential_safe(self, run: Run) -> None:
        try:
            self._copy_back_credential(run)
        except Exception as exc:
            log(f"run {run.run_id}: credential copy-back failed: {exc}")

    def _open_login_to_runner(self, home: Path, relative: str) -> None:
        """The tool replaced the file and kept it private: only the container's user can open it to us."""
        parts = Path(relative).parts
        # a+rX on the file and each folder above it, for a tool that made its folder anew
        paths = ["/run-home/" + "/".join(parts[: end + 1]) for end in range(len(parts))]
        proc = docker(
            ["run", "--rm", "--label", self.owner_label, "--network", "none", "--user", "10001:10001",
             "--entrypoint", "/usr/bin/chmod", "-v", f"{home}:/run-home", PROXY_IMAGE, "a+rX", *paths],
            timeout=60,
        )
        if proc.returncode != 0:
            # chmod also fails on a folder the runner made itself; the read after this decides.
            log(f"sign-in helper exited {proc.returncode}: {proc.stderr.strip()[:200]}")

    def _copy_back_credential(self, run: Run) -> None:
        if run.home_cred_path is None or run.stored_cred_path is None:
            return
        home = Path(run.home) if run.home is not None else None
        if home is None:
            log(f"run {run.run_id}: credential copy-back skipped: no home folder")
            return
        try:
            relative = os.path.relpath(str(run.home_cred_path), str(home))
            try:
                data = read_regular_file(home, relative, MAX_CREDENTIAL_BYTES)
            except UnsafeFileError as exc:
                if not isinstance(exc.__cause__, PermissionError):
                    raise
                self._open_login_to_runner(home, relative)
                data = read_regular_file(home, relative, MAX_CREDENTIAL_BYTES)
        except (UnsafeFileError, ValueError) as exc:
            log(f"run {run.run_id}: credential copy-back skipped: {exc}")
            return
        if hashlib.sha256(data).hexdigest() == run.cred_before:
            return
        stored = Path(run.stored_cred_path)
        stored.parent.mkdir(parents=True, exist_ok=True)
        lock_path = stored.with_name(stored.name + ".lock")
        with open(lock_path, "a+", encoding="utf-8") as lock_handle:
            fcntl.flock(lock_handle.fileno(), fcntl.LOCK_EX)
            try:
                # Same rule as rust/veta-keeper: a login that another run renewed meanwhile is kept.
                current = hashlib.sha256(stored.read_bytes()).hexdigest() if stored.exists() else None
                if current != run.cred_before:
                    log(f"run {run.run_id}: credential copy-back skipped: the stored login changed meanwhile")
                    return
                fd, temp_name = tempfile.mkstemp(
                    prefix="." + stored.name + ".", dir=str(stored.parent)
                )
                try:
                    with os.fdopen(fd, "wb") as temp_handle:
                        temp_handle.write(data)
                        temp_handle.flush()
                        os.fsync(temp_handle.fileno())
                    os.replace(temp_name, stored)
                except OSError:
                    try:
                        os.unlink(temp_name)
                    except OSError as cleanup_exc:
                        log(f"run {run.run_id}: temp credential cleanup failed: {cleanup_exc}")
                    raise
            finally:
                fcntl.flock(lock_handle.fileno(), fcntl.LOCK_UN)

    # ------------------------------------------------------------ result
    def _evaluate(self, run: Run, exit_code: int):
        git_host = Path(run.scratch) / "git-host"
        try:
            check_scope(run.work, run.paths, run.snapshot_before, git_dir=git_host)
        except ScopeViolation as exc:
            log(f"run {run.run_id}: out_of_scope: {exc}")
            self._save_evidence(
                run.run_id, getattr(run, "container_id", None), run.scratch,
                reason="out_of_scope", secrets=_run_secrets(run),
            )
            return "failed", "out_of_scope", exit_code, None, None
        except ScopeError as exc:
            log(f"run {run.run_id}: scope check failed: {exc}")
            return "failed", "runner_error", exit_code, None, None
        if exit_code != 0:
            if exit_code == 137 and time.time() >= run.deadline - 2:
                code = "deadline_exceeded"
            else:
                code = "harness_exit"
            return "failed", code, exit_code, None, None
        try:
            oversized = changed_file_over(run.work, MAX_CHANGED_FILE_BYTES, git_dir=git_host)
        except ScopeError as exc:
            log(f"run {run.run_id}: changed file scan failed: {exc}")
            return "failed", "runner_error", exit_code, None, None
        if oversized is not None:
            log(f"run {run.run_id}: patch_too_large (changed file over 16 MiB)")
            return "failed", "patch_too_large", exit_code, None, None
        found, unread = _fresh_run_secrets(run, self._open_login_to_runner)
        if unread is not None:
            log(f"run {run.run_id}: login_unreadable: {unread}")
            return "failed", "login_unreadable", exit_code, None, None
        index = run.scratch / "patch.index"
        try:
            patch_bytes = build_patch(run.work, index, git_dir=git_host)
        except (ScopeError, OSError) as exc:
            log(f"run {run.run_id}: patch build failed: {exc}")
            return "failed", "runner_error", exit_code, None, None
        if not patch_bytes:
            return "succeeded", None, exit_code, None, None
        if len(patch_bytes) > MAX_PATCH_BYTES:
            log(f"run {run.run_id}: patch_too_large ({len(patch_bytes)} bytes)")
            return "failed", "patch_too_large", exit_code, None, None
        try:
            patch_text = patch_bytes.decode("utf-8")
        except UnicodeDecodeError:
            log(f"run {run.run_id}: patch_not_utf8")
            return "failed", "patch_not_utf8", exit_code, None, None
        try:
            holds_secret = change_holds_value(run.work, index, patch_bytes, found, git_dir=git_host)
        except (ScopeError, OSError) as exc:
            log(f"run {run.run_id}: changed files not searched for login values: {exc}")
            return "failed", "runner_error", exit_code, None, None
        if holds_secret:
            log(f"run {run.run_id}: secret_in_patch")
            return "failed", "secret_in_patch", exit_code, None, None
        patch_sha = hashlib.sha256(patch_bytes).hexdigest()
        return "succeeded", None, exit_code, patch_text, patch_sha

    def _finish_until_done(
        self,
        run: Run,
        outcome: str,
        code: Optional[str],
        exit_code: Optional[int],
        patch: Optional[str],
        patch_sha256: Optional[str],
        ignore_terminal: bool = False,
        report: Optional[str] = None,
        usage: Optional[dict] = None,
    ) -> Optional[bool]:
        if report is not None:
            found, unread = _fresh_run_secrets(run, self._open_login_to_runner)
            if unread is None:
                report = _redact(report, found)
            else:
                log(f"run {run.run_id}: login_unreadable: {unread}")
                outcome, code, patch, patch_sha256, report = "failed", "login_unreadable", None, None, None
        payload = {
            "runner_id": self.runner_id,
            "outcome": outcome,
            "code": code,
            "exit_code": exit_code,
            "patch": patch,
            "patch_sha256": patch_sha256,
        }
        if report is not None:
            payload["report"] = report
        if usage is not None:
            payload["usage"] = usage
        if len(encode_body(payload)) > MAX_BODY_BYTES:
            without_report = {key: value for key, value in payload.items() if key != "report"}
            too_big = (
                "patch_too_large"
                if len(encode_body(without_report)) > MAX_BODY_BYTES
                else "report_too_large"
            )
            log(f"finish {run.run_id}: body over {MAX_BODY_BYTES} bytes; sending {too_big}")
            payload = {
                "runner_id": self.runner_id,
                "outcome": "failed",
                "code": too_big,
                "exit_code": exit_code,
                "patch": None,
                "patch_sha256": None,
                **({"usage": usage} if usage is not None else {}),
            }
        while True:
            if run.forgotten:
                return None
            if not ignore_terminal and run.terminal_handled:
                return None
            try:
                status, body = self.client.finish(run.run_id, payload)
            except NetworkError as exc:
                log(f"finish {run.run_id} unreachable: {exc}; retrying")
                self.stop_event.wait(self.cfg.heartbeat_s)
                continue
            if status == 200:
                log(f"run {run.run_id}: {outcome} {code or ''}".rstrip())
                return True
            if status in (400, 413, 422):
                log(f"finish {run.run_id} refused with {status}; sending runner_error once")
                retry_payload = {
                    "runner_id": self.runner_id,
                    "outcome": "failed",
                    "code": "runner_error",
                    "exit_code": None,
                    "patch": None,
                    "patch_sha256": None,
                }
                try:
                    self.client.finish(run.run_id, retry_payload)
                except NetworkError as exc:
                    log(f"finish {run.run_id} retry unreachable: {exc}; dropping run")
                return False
            if status in (401, 403, 404, 409):
                log(f"finish {run.run_id} refused with {status}; dropping run")
                return False
            log(f"finish {run.run_id} answered {status}: {str(body)[:200]}; retrying")
            self.stop_event.wait(self.cfg.heartbeat_s)

    def _report(
        self,
        run: Run,
        outcome: str,
        code: Optional[str],
        exit_code: Optional[int],
        patch: Optional[str],
        patch_sha256: Optional[str],
        report: Optional[str] = None,
        usage: Optional[dict] = None,
    ) -> None:
        result = self._finish_until_done(
            run, outcome, code, exit_code, patch, patch_sha256, report=report, usage=usage
        )
        if result is None:
            return
        with run.lock:
            claimed = not run.terminal_handled
            run.terminal_handled = True
        self._pop_run(run.run_id)
        run.forgotten = True
        if result is False and claimed:
            self._save_evidence(run.run_id, run.container_id, run.scratch, secrets=_run_secrets(run))
        if run.teardown_done:
            return
        self._teardown(run)

    def _drop_stale(self, run: Run) -> None:
        with run.lock:
            if run.terminal_handled:
                return
            run.terminal_handled = True
            run.forgotten = True
        self._pop_run(run.run_id)
        log(f"run {run.run_id}: engine no longer owns the run; keeping evidence")
        self._save_evidence(run.run_id, run.container_id, run.scratch, secrets=_run_secrets(run))
        self._teardown(run)
