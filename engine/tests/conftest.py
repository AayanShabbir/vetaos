import json
import os
import socket
import subprocess
import time
import uuid

import pytest


def _register_test_sessions():
    """Register the sessions the suite needs through VETA_ENGINE_SESSIONS.

    D1 removed the built-in demo sessions from the product. Tokens are joined at run time
    so no key-shaped literal is committed.
    """
    now = time.time()
    far_future = now + 86400 * 365
    past = now - 3600
    both = ["ws-vetaos-2026", "ws-bridge-veta", "ws-vetaos-canonical", "default"]
    rows = [
        (("sess", "aayan", "01"), "aayan", "lead_engineer", both, far_future),
        (("sess", "aayan", "lead"), "aayan", "lead_engineer", both, far_future),
        (("sess", "docker", "test"), "aayan", "engineer", ["ws-bridge-veta", "ws-vetaos-2026"], far_future),
        (("veta", "sk", "valid", "token", "12345"), "aayan", "architect",
         ["ws-vetaos-2026", "ws-restricted-alpha"], far_future),
        (("sess", "expired", "token", "999"), "aayan-expired", "engineer", ["*"], past),
        (("sess", "restricted", "worker"), "worker-restricted", "contributor",
         ["ws-restricted-alpha"], far_future),
    ]
    os.environ["VETA_ENGINE_SESSIONS"] = json.dumps(
        [
            {
                "token": "-".join(parts),
                "principal_id": principal,
                "role": role,
                "allowed_workspaces": workspaces,
                "expires_at": expires,
            }
            for parts, principal, role, workspaces, expires in rows
        ]
    )


_register_test_sessions()
# Fail-closed config (contract 2.4): the suite opts in to the fixture path (:memory:, mock).
# Tests that prove the closed path unset it per test, never here.
os.environ.setdefault("VETA_ENGINE_FIXTURE", "1")

PG_BIN = os.environ.get("PG_BIN", "/opt/homebrew/bin")


def _free_loopback_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def pg_cluster(tmp_path_factory):
    """Ephemeral loopback Postgres cluster (initdb + pg_ctl), torn down at module end."""
    initdb = os.path.join(PG_BIN, "initdb")
    pg_ctl = os.path.join(PG_BIN, "pg_ctl")
    if not (os.path.exists(initdb) and os.path.exists(pg_ctl)):
        pytest.fail(f"Postgres binaries not found in {PG_BIN}; Postgres tests must run, not skip")
    base = tmp_path_factory.mktemp("pg_cluster")
    data = base / "data"
    log = base / "postgres.log"
    # LC_ALL=C avoids macOS postmaster aborting ("became multithreaded") on locale init.
    pg_env = {**os.environ, "LC_ALL": "C", "LANG": "C"}
    subprocess.run(
        [initdb, "-D", str(data), "-U", "postgres", "-A", "trust", "--no-sync", "-E", "UTF8"],
        check=True,
        capture_output=True,
        text=True,
        env=pg_env,
    )
    port = _free_loopback_port()
    try:
        subprocess.run(
            [
                pg_ctl,
                "-D",
                str(data),
                "-l",
                str(log),
                "-o",
                f"-p {port} -h 127.0.0.1 -c unix_socket_directories=",
                "-w",
                "-t",
                "30",
                "start",
            ],
            check=True,
            capture_output=True,
            text=True,
            env=pg_env,
        )
    except subprocess.CalledProcessError as exc:
        details = log.read_text() if log.exists() else ""
        raise RuntimeError(f"ephemeral pg start failed: {exc.stderr}\n{details}") from exc
    try:
        yield {"host": "127.0.0.1", "port": port}
    finally:
        # "immediate" leaves shared memory blocks behind on macOS
        stop = [pg_ctl, "-D", str(data), "-w", "stop", "-m"]
        if subprocess.run(stop + ["fast"], capture_output=True).returncode != 0:
            subprocess.run(stop + ["immediate"], capture_output=True)


@pytest.fixture
def pg_dsn(pg_cluster):
    """Fresh database per test on the ephemeral cluster; loopback only."""
    import psycopg

    dbname = f"veta_{uuid.uuid4().hex[:12]}"
    admin_dsn = f"postgresql://postgres@127.0.0.1:{pg_cluster['port']}/postgres"
    with psycopg.connect(admin_dsn, autocommit=True) as conn:
        conn.execute(f'CREATE DATABASE "{dbname}"')
    yield f"postgresql://postgres@127.0.0.1:{pg_cluster['port']}/{dbname}"
    with psycopg.connect(admin_dsn, autocommit=True) as conn:
        conn.execute(f'DROP DATABASE IF EXISTS "{dbname}" WITH (FORCE)')


class _Backend:
    """One test body, two backends: SQLite file store or ephemeral Postgres."""

    def __init__(self, name, tmp_path, dsn):
        self.name = name
        self.dsn = dsn
        self.engine_db = str(tmp_path / "engine.db")
        self.ledger_db = str(tmp_path / "ledger.db")

    def configure_env(self, env):
        if self.name == "postgres":
            env.setenv("VETA_ENGINE_DSN", self.dsn)
            env.delenv("VETA_ENGINE_DB", raising=False)
            env.delenv("VETA_ENGINE_LEDGER_DB", raising=False)
        else:
            env.delenv("VETA_ENGINE_DSN", raising=False)
            env.setenv("VETA_ENGINE_DB", self.engine_db)
            env.setenv("VETA_ENGINE_LEDGER_DB", self.ledger_db)

    def make_store(self):
        if self.name == "postgres":
            from veta_engine.pg import PgProtocolStore

            return PgProtocolStore(self.dsn)
        from veta_engine.storage import SQLiteProtocolStore

        return SQLiteProtocolStore(db_path=self.engine_db)

    def make_ledger(self):
        if self.name == "postgres":
            from veta_engine.pg import PgCommandLedger

            return PgCommandLedger(self.dsn)
        from veta_engine.ledger import SQLiteCommandLedger

        return SQLiteCommandLedger(db_path=self.ledger_db)

    def run_rows(self, command_id, columns):
        cols = ", ".join(columns)
        if self.name == "postgres":
            import psycopg

            with psycopg.connect(self.dsn) as conn:
                return conn.execute(
                    f"SELECT {cols} FROM engine.engine_runs WHERE command_id = %s", (command_id,)
                ).fetchall()
        import sqlite3

        conn = sqlite3.connect(self.ledger_db)
        try:
            return conn.execute(
                f"SELECT {cols} FROM engine_runs WHERE command_id = ?;", (command_id,)
            ).fetchall()
        finally:
            conn.close()


@pytest.fixture(params=["sqlite", "postgres"])
def backend(request, tmp_path):
    dsn = request.getfixturevalue("pg_dsn") if request.param == "postgres" else None
    return _Backend(request.param, tmp_path, dsn)


@pytest.fixture
def api_env(backend, monkeypatch):
    """Reload veta_engine.api against the parametrized backend, then restore SQLite defaults."""
    import importlib

    import veta_engine.api as api

    backend.configure_env(monkeypatch)
    importlib.reload(api)
    try:
        yield api
    finally:
        for key in ("VETA_ENGINE_DSN", "VETA_ENGINE_DB", "VETA_ENGINE_LEDGER_DB"):
            monkeypatch.delenv(key, raising=False)
        importlib.reload(api)


@pytest.fixture
def live_engine(backend, monkeypatch):
    """The engine as a separate process on the parametrized backend, reached over HTTP."""
    from live_engine import STORE_SETTINGS, running_engine

    backend.configure_env(monkeypatch)
    settings = {key: os.environ[key] for key in STORE_SETTINGS if key in os.environ}
    with running_engine(settings) as engine:
        yield engine


@pytest.fixture
def start_engine(monkeypatch):
    """Start an engine process on a backend (None: no store settings). A second call is a restart.

    `run` is running_engine or watched_engine. The last engine stops when the test ends.
    """
    import contextlib

    from live_engine import running_engine, store_settings

    with contextlib.ExitStack() as current:

        def start(backend=None, fixture=True, run=running_engine):
            current.close()
            if fixture:
                monkeypatch.setenv("VETA_ENGINE_FIXTURE", "1")
            else:
                monkeypatch.delenv("VETA_ENGINE_FIXTURE", raising=False)
            return current.enter_context(run(store_settings(backend) if backend else None))

        yield start
