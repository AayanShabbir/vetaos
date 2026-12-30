"""Run the engine as its own process and reach it over HTTP only.

VETA_ENGINE_TEST_CMD replaces the Python engine with another command. It gets the same
environment and must listen on the host and port in VETA_ENGINE_URL. The command is split
like a shell line but runs without a shell, from the engine/ directory.
"""
import contextlib
import os
import shlex
import signal
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx

ENGINE_ROOT = Path(__file__).resolve().parents[1]
STORE_SETTINGS = ("VETA_ENGINE_DSN", "VETA_ENGINE_DB", "VETA_ENGINE_LEDGER_DB")
EXECUTED_STATES = ("running", "stopping", "succeeded", "failed")
START_TIMEOUT_S = 60
START_ATTEMPTS = 3
STOP_TIMEOUT_S = 10
_ACTIVE = set()
_SIGTERM_INSTALLED = False


class LiveEngine:
    def __init__(self, base_url):
        self.base_url = base_url
        self.client = self.new_client()

    def new_client(self):
        # trust_env=False: a proxy setting must never capture loopback traffic.
        return httpx.Client(base_url=self.base_url, timeout=60, trust_env=False)


def executed_count(client, headers, protocol_id):
    """How many executions the engine shows over HTTP for a fresh database.

    Only a run that left queued counts. An execution that skipped the ledger still moves its
    protocol task out of pending, so take the larger of the two counts.
    """
    ledger = client.get("/api/ledger/runs", params={"limit": 200}, headers=headers)
    assert ledger.status_code == 200, ledger.text
    protocol = client.get(f"/engine/v1/protocols/{protocol_id}", headers=headers)
    assert protocol.status_code == 200, protocol.text
    ran = [run for run in ledger.json()["runs"] if run["state"] in EXECUTED_STATES]
    started = [t for t in protocol.json()["tasks"] if t["status"] in ("running", "succeeded", "failed")]
    return max(len(ran), len(started))


def _free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def _output(log):
    log.seek(0)
    return log.read().decode("utf-8", errors="replace")


def _ready_body(response):
    """True only for the engine's own ready answer, not any 200 from a foreign server."""
    try:
        body = response.json()
    except ValueError:
        return False
    return (
        isinstance(body, dict)
        and body.get("status") == "ready"
        and body.get("service") == "veta-engine"
    )


def _wait_until_healthy(process, engine, log):
    deadline = time.monotonic() + START_TIMEOUT_S
    last = "no answer"
    while time.monotonic() < deadline:
        if process.poll() is not None:
            raise RuntimeError(
                f"engine exited with code {process.returncode} before it was healthy\n{_output(log)}"
            )
        try:
            response = engine.client.get("/health/ready", timeout=2)
            if response.status_code == 200:
                if _ready_body(response):
                    # Check again after the answer: a foreign server can answer before our
                    # process fails to bind and exits.
                    if process.poll() is None:
                        return
                    raise RuntimeError(
                        f"engine exited with code {process.returncode} after answering healthy\n"
                        f"{_output(log)}"
                    )
                last = f"foreign health body: {response.text[:200]!r}"
            else:
                last = f"{response.status_code} {response.text}"
        except httpx.HTTPError as exc:
            last = repr(exc)
        time.sleep(0.05)
    raise RuntimeError(f"engine not healthy after {START_TIMEOUT_S} s ({last})\n{_output(log)}")


def _group_alive(pgid):
    try:
        os.killpg(pgid, 0)
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    return True


def _signal_group(process, signum):
    # The engine leads its own process group, so a wrapper command cannot leave a child behind.
    with contextlib.suppress(ProcessLookupError, PermissionError):
        os.killpg(process.pid, signum)


def _stop(process):
    """SIGTERM the engine's process group, SIGKILL what is left, then reap it."""
    if process.returncode is not None:
        return  # already reaped: its pid may now belong to another process, so do not signal it
    _signal_group(process, signal.SIGTERM)
    try:
        process.wait(STOP_TIMEOUT_S)
    except subprocess.TimeoutExpired:
        pass
    else:
        # The leader is reaped; wait for any child a wrapper command left in its group.
        deadline = time.monotonic() + STOP_TIMEOUT_S
        while _group_alive(process.pid) and time.monotonic() < deadline:
            time.sleep(0.05)
        if not _group_alive(process.pid):
            return
    _signal_group(process, signal.SIGKILL)
    process.wait()
    deadline = time.monotonic() + STOP_TIMEOUT_S
    while _group_alive(process.pid) and time.monotonic() < deadline:
        time.sleep(0.05)


def _on_sigterm(signum, frame):
    # A terminated pytest must not leave its detached engine holding a port or lock.
    for process in list(_ACTIVE):
        _stop(process)
    signal.signal(signal.SIGTERM, signal.SIG_DFL)
    os.kill(os.getpid(), signal.SIGTERM)


def _track(process):
    global _SIGTERM_INSTALLED
    if not _SIGTERM_INSTALLED:
        with contextlib.suppress(ValueError, OSError):  # not the main thread
            signal.signal(signal.SIGTERM, _on_sigterm)
            _SIGTERM_INSTALLED = True
    _ACTIVE.add(process)


def _spawn(engine, port, settings, log):
    env = {key: value for key, value in os.environ.items() if key not in STORE_SETTINGS}
    env.update(settings or {})
    env["VETA_ENGINE_URL"] = engine.base_url
    override = os.environ.get("VETA_ENGINE_TEST_CMD")
    command = shlex.split(override) if override else [
        sys.executable, "-m", "uvicorn", "veta_engine.api:app",
        "--host", "127.0.0.1", "--port", str(port),
    ]
    return subprocess.Popen(
        command,
        cwd=ENGINE_ROOT,
        env=env,
        stdin=subprocess.DEVNULL,
        stdout=log,
        stderr=subprocess.STDOUT,
        start_new_session=True,
    )


def _port_taken(message):
    lowered = message.lower()
    return "address already in use" in lowered or "eaddrinuse" in lowered


@contextlib.contextmanager
def running_engine(settings=None):
    """Start one engine with `settings` as environment variables; always stop it.

    A new port is tried when another process took the previous one before the engine bound it.
    """
    for attempt in range(START_ATTEMPTS):
        port = _free_port()
        engine = LiveEngine(f"http://127.0.0.1:{port}")
        with engine.client, tempfile.TemporaryFile() as log:
            process = _spawn(engine, port, settings, log)
            _track(process)
            try:
                _wait_until_healthy(process, engine, log)
            except RuntimeError as exc:
                _ACTIVE.discard(process)
                _stop(process)
                if attempt < START_ATTEMPTS - 1 and _port_taken(str(exc)):
                    continue
                raise
            try:
                yield engine
            finally:
                _ACTIVE.discard(process)
                _stop(process)
        return


def store_settings(backend):
    """The settings that put an engine on the store of a conftest backend."""
    if backend.name == "postgres":
        return {"VETA_ENGINE_DSN": backend.dsn}
    return {"VETA_ENGINE_DB": backend.engine_db, "VETA_ENGINE_LEDGER_DB": backend.ledger_db}


class WatchedEngine(LiveEngine):
    returncode = None  # set if the engine ended before it answered
    output = ""  # what the engine printed; complete after the with block


@contextlib.contextmanager
def watched_engine(settings=None, probe="/health/live"):
    """Start one engine; yield it as soon as it answers `probe` with 200 or has exited.

    For tests about the start itself. Unlike running_engine, a refusal to start is a result and
    not an error, and nothing calls /health/ready before the test does.
    """
    port = _free_port()
    engine = WatchedEngine(f"http://127.0.0.1:{port}")
    with engine.client, tempfile.TemporaryFile() as log:
        process = _spawn(engine, port, settings, log)
        _track(process)
        try:
            deadline = time.monotonic() + START_TIMEOUT_S
            while True:
                engine.returncode = process.poll()
                if engine.returncode is not None:
                    break
                with contextlib.suppress(httpx.HTTPError):
                    if engine.client.get(probe, timeout=2).status_code == 200:
                        break
                if time.monotonic() > deadline:
                    raise RuntimeError(
                        f"engine neither answered {probe} nor exited in {START_TIMEOUT_S} s\n{_output(log)}"
                    )
                time.sleep(0.05)
            yield engine
        finally:
            _ACTIVE.discard(process)
            _stop(process)
            engine.output = _output(log)


def refused_start(settings=None):
    """(exit code, output) of an engine that refuses to start, or None if it stayed up or exited 0."""
    with watched_engine(settings) as engine:
        pass
    if engine.returncode in (None, 0):
        return None
    return engine.returncode, engine.output
