"""P3: schema v2, dispatcher owner lock and epoch, scoped recovery, lock scope, mode=rw.

Contract 2.2, 2.3, 2.4 (last paragraph), defects D5, D9, D12, addendum A2, matrix R12.
Tests assert through HTTP, SQL and an effect file. Fault injection stays in Python.
"""
import fcntl
import importlib
import json
import os
import socket
import sqlite3
import subprocess
import sys
import threading
import time
import urllib.request
import uuid

import psycopg
import pytest
from fastapi.testclient import TestClient

from approval_support import AUTH_HEADERS, approve_submit
from veta_engine.executor import MockExecutor
from veta_engine.ledger import LedgerConflict, SQLiteCommandLedger
from veta_engine.storage import SQLiteProtocolStore

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WS = "ws-vetaos-2026"
TS = "2026-01-01T00:00:00.000Z"


# --------------------------------------------------------------------------- helpers
def _sql(backend, sql, params=(), fetch=False):
    """Run SQL on the ledger store. `{runs}` `{owner}` `{meta}` `{approvals}` `{events}` are tables."""
    if backend.name == "postgres":
        names = dict(
            runs="engine.engine_runs",
            owner="engine.dispatcher_owner",
            meta="engine.ledger_meta",
            approvals="engine.command_approvals",
            events="engine.audit_events",
        )
        with psycopg.connect(backend.dsn) as conn:
            cur = conn.execute(sql.format(**names).replace("?", "%s"), params)
            return cur.fetchall() if fetch else None
    names = dict(
        runs="engine_runs",
        owner="dispatcher_owner",
        meta="ledger_meta",
        approvals="command_approvals",
        events="audit_events",
    )
    conn = sqlite3.connect(backend.ledger_db, timeout=30)
    try:
        cur = conn.execute(sql.format(**names), params)
        rows = cur.fetchall() if fetch else None
        conn.commit()
        return rows
    finally:
        conn.close()


def _columns(backend):
    if backend.name == "postgres":
        rows = _sql(
            backend,
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema='engine' AND table_name='engine_runs'",
            fetch=True,
        )
    else:
        conn = sqlite3.connect(backend.ledger_db)
        try:
            rows = [(r[1],) for r in conn.execute("PRAGMA table_info(engine_runs)").fetchall()]
        finally:
            conn.close()
    return {r[0] for r in rows}


def _insert_run(backend, run_id, state, owner_epoch=None, lease_epoch=0):
    _sql(
        backend,
        "INSERT INTO {runs} (run_id, command_id, workspace_id, state, started_at, updated_at, "
        "lease_epoch, owner_epoch) VALUES (?,?,?,?,?,?,?,?)",
        (run_id, "cmd-" + run_id, WS, state, TS, TS, lease_epoch, owner_epoch),
    )


def _run_state(backend, run_id):
    rows = _sql(
        backend, "SELECT state, lease_epoch FROM {runs} WHERE run_id = ?", (run_id,), fetch=True
    )
    return rows[0]


def _approved_protocol(client):
    intake = client.post(
        "/engine/v1/projects/intake",
        json={
            "project_id": f"proj-owner-{uuid.uuid4().hex[:8]}",
            "title": "Owner lock project",
            "project_type": "software",
            "declared_intent": "Verify the dispatcher owner lock",
        },
        headers=AUTH_HEADERS,
    )
    assert intake.status_code == 201, intake.text
    info = intake.json()
    approval = client.post(
        f"/engine/v1/protocols/{info['protocol_id']}/approval",
        json={"approved_digest": info["protocol_digest"]},
        headers=AUTH_HEADERS,
    )
    assert approval.status_code == 200, approval.text
    return info


def _payload(info, command_id):
    return {
        "task_key": "context_repo_inventory",
        "protocol_id": info["protocol_id"],
        "protocol_digest": info["protocol_digest"],
        "command_id": command_id,
    }


class _GateExecutor(MockExecutor):
    """Counts effects in a file outside the ledger; can block inside the effect."""

    def __init__(self, effects_file, block=False):
        super().__init__()
        self.effects_file = str(effects_file)
        self.block = block
        self.entered = threading.Event()
        self.release = threading.Event()

    def run_task(self, protocol_record, task, attempt):
        with open(self.effects_file, "a") as handle:
            handle.write(task.task_key + "\n")
        self.entered.set()
        if self.block:
            assert self.release.wait(60), "test never released the executor"
        return super().run_task(protocol_record, task, attempt)


def _effects(path):
    return len(open(path).read().split()) if os.path.exists(path) else 0


def _child_env():
    env = dict(os.environ)
    env["PYTHONPATH"] = ROOT
    return env


def _free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture
def pg_api(pg_dsn, monkeypatch):
    import veta_engine.api as api

    monkeypatch.setenv("VETA_ENGINE_DSN", pg_dsn)
    monkeypatch.delenv("VETA_ENGINE_DB", raising=False)
    monkeypatch.delenv("VETA_ENGINE_LEDGER_DB", raising=False)
    importlib.reload(api)
    try:
        yield api
    finally:
        monkeypatch.delenv("VETA_ENGINE_DSN", raising=False)
        importlib.reload(api)


# --------------------------------------------------------------------------- R12 (first failing test)
def test_r12_second_process_cannot_take_over_a_running_row(backend, api_env, tmp_path):
    """A runs a command. A second real process starts. A's row must stay running (D5)."""
    effects = tmp_path / "effects.txt"
    gate = _GateExecutor(effects, block=True)
    api_env.engine_protocol.executor = gate
    client = TestClient(api_env.app)
    info = _approved_protocol(client)
    command_id = f"cmd-r12-{uuid.uuid4().hex[:8]}"
    payload = _payload(info, command_id)
    approve_submit(client, command_id, payload)

    result = {}

    def submit():
        result["response"] = TestClient(api_env.app).post(
            "/engine/v1/tasks/submit", json=payload, headers=AUTH_HEADERS
        )

    worker = threading.Thread(target=submit)
    worker.start()
    try:
        assert gate.entered.wait(30), "executor never started"
        assert backend.run_rows(command_id, ["state", "lease_epoch"]) == [("running", 0)]

        second = subprocess.run(
            [sys.executable, "-c", "import veta_engine.api"],
            cwd=ROOT,
            env=_child_env(),
            capture_output=True,
            text=True,
            timeout=120,
        )
        # D5: today the second process flips A's live row to unknown.
        assert backend.run_rows(command_id, ["state", "lease_epoch"]) == [("running", 0)]
        assert second.returncode != 0, "second process started while A holds the owner lock"
        assert "owner" in second.stderr.lower(), second.stderr[-500:]
    finally:
        gate.release.set()
        worker.join(60)

    assert result["response"].status_code == 200, result["response"].text
    assert backend.run_rows(command_id, ["state"]) == [("succeeded",)]
    assert _effects(effects) == 1


def test_r12_pg_lost_lock_connection_gives_503_owner_lost(pg_api, pg_dsn, tmp_path):
    """A2: the lock connection is killed on the server. Submit is refused, health says not ready."""
    effects = tmp_path / "effects.txt"
    pg_api.engine_protocol.executor = _GateExecutor(effects)
    client = TestClient(pg_api.app)
    info = _approved_protocol(client)
    command_id = f"cmd-r12k-{uuid.uuid4().hex[:8]}"
    payload = _payload(info, command_id)
    approve_submit(client, command_id, payload)
    assert client.get("/health/ready").status_code == 200

    with psycopg.connect(pg_dsn, autocommit=True) as admin:
        killed = admin.execute(
            "SELECT pg_terminate_backend(pid) FROM pg_locks "
            "WHERE locktype = 'advisory' AND granted AND pid <> pg_backend_pid()"
        ).fetchall()
    assert killed, "no advisory lock connection found for the dispatcher owner"
    time.sleep(0.5)

    response = client.post("/engine/v1/tasks/submit", json=payload, headers=AUTH_HEADERS)
    assert response.status_code == 503, response.text
    assert response.json()["detail"].startswith("owner_lost"), response.text
    with psycopg.connect(pg_dsn) as conn:
        rows = conn.execute(
            "SELECT 1 FROM engine.engine_runs WHERE command_id = %s", (command_id,)
        ).fetchall()
    assert rows == []
    assert _effects(effects) == 0

    health = client.get("/health/ready")
    assert health.status_code == 503, health.text
    body = health.json()
    assert body["status"] == "not_ready"
    assert body["checks"]["owner"]["ok"] is False
    assert body["checks"]["owner"]["reason"] == "owner_lost"


# --------------------------------------------------------------------------- 2.3 owner lock and epoch
def test_second_owner_is_refused_and_epoch_increases(backend):
    first = backend.make_ledger()
    epoch_a = first.acquire_owner("owner-a")
    assert isinstance(epoch_a, int) and epoch_a >= 1
    assert first.owner_ok() is True

    second = backend.make_ledger()
    with pytest.raises(RuntimeError):
        second.acquire_owner("owner-b")
    assert second.owner_ok() is False

    first.release_owner()
    assert first.owner_ok() is False
    epoch_b = second.acquire_owner("owner-b")
    assert epoch_b == epoch_a + 1
    assert second.owner_ok() is True
    rows = _sql(backend, "SELECT owner_id, epoch FROM {owner} WHERE id = 1", fetch=True)
    assert rows == [("owner-b", epoch_b)]
    second.release_owner()


def test_sqlite_owner_lock_file_is_separate_from_the_database(tmp_path):
    db = tmp_path / "ledger.db"
    ledger = SQLiteCommandLedger(db_path=str(db))
    ledger.acquire_owner("owner-a")
    lock_path = os.path.realpath(str(db)) + ".owner.lock"
    assert os.path.exists(lock_path)
    # The database file itself is never flocked, so SQLite's own locks cannot collide.
    fd = os.open(str(db), os.O_RDWR)
    try:
        fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
    finally:
        os.close(fd)
    ledger.release_owner()


def test_memory_ledger_takes_no_lock():
    first = SQLiteCommandLedger(db_path=":memory:")
    second = SQLiteCommandLedger(db_path=":memory:")
    assert first.acquire_owner("a") >= 1
    assert second.acquire_owner("b") >= 1
    assert first.owner_ok() and second.owner_ok()


def test_api_reload_releases_the_old_owner_and_bumps_the_epoch(backend, api_env):
    client = TestClient(api_env.app)
    before = client.get("/health/ready")
    assert before.status_code == 200, before.text
    first = before.json()["checks"]["owner"]
    assert first["ok"] is True and first["epoch"] >= 1

    importlib.reload(api_env)  # must release its own lock before it builds the next ledger
    after = TestClient(api_env.app).get("/health/ready")
    assert after.status_code == 200, after.text
    assert after.json()["checks"]["owner"] == {"ok": True, "epoch": first["epoch"] + 1}


def test_live_uvicorn_starts_after_the_parent_releases_the_owner_lock(backend, api_env):
    """Decision: a test that starts a live uvicorn releases the parent's owner lock first."""
    parent = TestClient(api_env.app).get("/health/ready").json()["checks"]["owner"]["epoch"]
    api_env.command_ledger.release_owner()
    port = _free_port()
    proc = subprocess.Popen(
        [sys.executable, "-m", "uvicorn", "veta_engine.api:app", "--host", "127.0.0.1",
         "--port", str(port)],
        cwd=ROOT,
        env=_child_env(),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )
    body = None
    try:
        deadline = time.time() + 40
        while time.time() < deadline and proc.poll() is None:
            try:
                with urllib.request.urlopen(f"http://127.0.0.1:{port}/health/ready", timeout=1) as r:
                    body = json.loads(r.read())
                    break
            except Exception:
                time.sleep(0.2)
    finally:
        proc.terminate()
        output = proc.communicate(timeout=15)[0]
    assert body is not None, output[-800:]
    assert body["checks"]["owner"] == {"ok": True, "epoch": parent + 1}


# --------------------------------------------------------------------------- 2.2 schema v2
def test_fresh_database_is_created_in_v2_shape(backend):
    backend.make_ledger()
    assert {"content_sha256", "owner_epoch"} <= _columns(backend)
    assert _sql(backend, "SELECT COUNT(*) FROM {owner}", fetch=True) == [(0,)]
    version = _sql(backend, "SELECT value FROM {meta} WHERE key='schema_version'", fetch=True)
    assert version == [("2",)]
    _insert_run(backend, "run-stopping", "stopping")  # CHECK now allows 'stopping'
    assert _run_state(backend, "run-stopping") == ("stopping", 0)


def test_health_reports_schema_and_owner(backend, api_env):
    client = TestClient(api_env.app)
    r = client.get("/health/ready")
    assert r.status_code == 200, r.text
    checks = r.json()["checks"]
    assert checks["store"] == {"ok": True, "backend": backend.name}
    assert checks["schema"] == {"ok": True, "expected": 2, "found": 2}
    assert checks["owner"]["ok"] is True
    assert isinstance(checks["owner"]["epoch"], int) and checks["owner"]["epoch"] >= 1


def test_health_not_ready_when_stored_schema_version_is_wrong(backend, api_env):
    _sql(backend, "UPDATE {meta} SET value = '3' WHERE key = 'schema_version'")
    r = TestClient(api_env.app).get("/health/ready")
    assert r.status_code == 503, r.text
    body = r.json()
    assert body["status"] == "not_ready"
    assert body["checks"]["schema"] == {
        "ok": False, "expected": 2, "found": 3, "reason": "schema_mismatch"
    }


V1_SQLITE = """
CREATE TABLE engine_runs (
    run_id TEXT PRIMARY KEY,
    command_id TEXT NOT NULL UNIQUE,
    workspace_id TEXT NOT NULL,
    protocol_id TEXT,
    task_key TEXT,
    state TEXT NOT NULL CHECK (state IN ('queued','running','succeeded','failed','cancelled','unknown')),
    started_at TEXT NOT NULL,
    ended_at TEXT,
    receipt_ref TEXT,
    receipt_json TEXT,
    error_text TEXT,
    lease_epoch INTEGER NOT NULL DEFAULT 0,
    lease_owner TEXT,
    lease_expires_at TEXT,
    updated_at TEXT NOT NULL
);
CREATE TABLE audit_events (
    run_id TEXT NOT NULL,
    sequence_no INTEGER NOT NULL,
    epoch INTEGER NOT NULL,
    event_type TEXT NOT NULL,
    state TEXT,
    recorded_at TEXT NOT NULL,
    payload_json TEXT,
    PRIMARY KEY (run_id, sequence_no),
    FOREIGN KEY (run_id) REFERENCES engine_runs(run_id) ON DELETE CASCADE
);
CREATE TABLE ledger_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE command_approvals (
    command_id TEXT PRIMARY KEY,
    workspace_id TEXT NOT NULL,
    content_sha256 TEXT NOT NULL,
    approved_by TEXT NOT NULL,
    approved_at REAL NOT NULL,
    expires_at REAL NOT NULL,
    consumed_at REAL
);
CREATE INDEX idx_engine_runs_workspace_started ON engine_runs(workspace_id, started_at);
CREATE INDEX idx_audit_events_run_seq ON audit_events(run_id, sequence_no);
"""


def test_sqlite_v1_migrates_to_v2_and_keeps_every_audit_event(tmp_path):
    db = tmp_path / "ledger.db"
    conn = sqlite3.connect(str(db))
    conn.executescript(V1_SQLITE)
    conn.execute("INSERT INTO ledger_meta VALUES ('schema_version', '1'), ('updated_at', ?)", (TS,))
    runs = [
        ("run-a", "cmd-a", "running", 0),
        ("run-b", "cmd-b", "succeeded", 0),
        ("run-c", "cmd-c", "unknown", 2),
    ]
    for run_id, command_id, state, lease in runs:
        conn.execute(
            "INSERT INTO engine_runs (run_id, command_id, workspace_id, protocol_id, task_key, state, "
            "started_at, receipt_json, lease_epoch, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
            (run_id, command_id, WS, "proto-1", "task-1", state, TS, '{"k": 1}', lease, TS),
        )
    for run_id, _c, _s, _l in runs:
        for seq in (1, 2):
            conn.execute(
                "INSERT INTO audit_events VALUES (?,?,?,?,?,?,?)",
                (run_id, seq, 0, "ev", "running", TS, '{"n": %d}' % seq),
            )
    conn.execute("INSERT INTO command_approvals VALUES ('cmd-a', ?, 'sha-a', 'aayan', 1.0, 9e9, 2.0)", (WS,))
    conn.commit()
    old_runs = conn.execute("SELECT * FROM engine_runs ORDER BY run_id").fetchall()
    old_events = conn.execute("SELECT * FROM audit_events ORDER BY run_id, sequence_no").fetchall()
    old_approvals = conn.execute("SELECT * FROM command_approvals").fetchall()
    conn.close()

    SQLiteCommandLedger(db_path=str(db))

    conn = sqlite3.connect(str(db))
    try:
        conn.execute("PRAGMA foreign_keys = ON")
        columns = [r[1] for r in conn.execute("PRAGMA table_info(engine_runs)")]
        assert {"content_sha256", "owner_epoch"} <= set(columns)
        migrated = conn.execute(
            "SELECT run_id, command_id, workspace_id, protocol_id, task_key, state, started_at, "
            "ended_at, receipt_ref, receipt_json, error_text, lease_epoch, lease_owner, "
            "lease_expires_at, updated_at FROM engine_runs ORDER BY run_id"
        ).fetchall()
        assert migrated == old_runs
        assert conn.execute("SELECT content_sha256, owner_epoch FROM engine_runs").fetchall() == [
            (None, None)
        ] * 3
        assert conn.execute(
            "SELECT * FROM audit_events ORDER BY run_id, sequence_no"
        ).fetchall() == old_events
        assert conn.execute("SELECT * FROM command_approvals").fetchall() == old_approvals
        assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
        assert conn.execute("SELECT value FROM ledger_meta WHERE key='schema_version'").fetchone() == ("2",)
        assert conn.execute("SELECT COUNT(*) FROM dispatcher_owner").fetchone() == (0,)
        indexes = {r[1] for r in conn.execute("PRAGMA index_list(engine_runs)")}
        assert "idx_engine_runs_workspace_started" in indexes
        conn.execute(
            "INSERT INTO engine_runs (run_id, command_id, workspace_id, state, started_at, updated_at) "
            "VALUES ('run-s', 'cmd-s', 'ws', 'stopping', ?, ?)", (TS, TS)
        )
        # The foreign key still points at the new table: deleting a run cascades its events.
        conn.execute("DELETE FROM engine_runs WHERE run_id = 'run-a'")
        assert conn.execute("SELECT COUNT(*) FROM audit_events WHERE run_id='run-a'").fetchone() == (0,)
        assert conn.execute("SELECT COUNT(*) FROM audit_events").fetchone() == (4,)
        conn.commit()
    finally:
        conn.close()

    SQLiteCommandLedger(db_path=str(db))  # second start changes nothing
    conn = sqlite3.connect(str(db))
    try:
        assert conn.execute("SELECT COUNT(*) FROM audit_events").fetchone() == (4,)
    finally:
        conn.close()


def test_pg_v1_migrates_to_v2_and_keeps_rows(pg_dsn):
    from veta_engine.pg import PgCommandLedger

    with psycopg.connect(pg_dsn) as conn:
        conn.execute("CREATE SCHEMA engine")
        conn.execute(
            "CREATE TABLE engine.engine_runs (run_id TEXT PRIMARY KEY, command_id TEXT NOT NULL UNIQUE, "
            "workspace_id TEXT NOT NULL, protocol_id TEXT, task_key TEXT, "
            "state TEXT NOT NULL CHECK (state IN ('queued','running','succeeded','failed','cancelled','unknown')), "
            "started_at TEXT NOT NULL, ended_at TEXT, receipt_ref TEXT, receipt_json TEXT, error_text TEXT, "
            "lease_epoch INTEGER NOT NULL DEFAULT 0, lease_owner TEXT, lease_expires_at TEXT, "
            "updated_at TEXT NOT NULL)"
        )
        conn.execute(
            "CREATE TABLE engine.audit_events (run_id TEXT NOT NULL, sequence_no INTEGER NOT NULL, "
            "epoch INTEGER NOT NULL, event_type TEXT NOT NULL, state TEXT, recorded_at TEXT NOT NULL, "
            "payload_json TEXT, PRIMARY KEY (run_id, sequence_no), "
            "FOREIGN KEY (run_id) REFERENCES engine.engine_runs(run_id) ON DELETE CASCADE)"
        )
        conn.execute("CREATE TABLE engine.ledger_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)")
        conn.execute("INSERT INTO engine.ledger_meta VALUES ('schema_version', '1')")
        for run_id, state in (("run-a", "running"), ("run-b", "succeeded")):
            conn.execute(
                "INSERT INTO engine.engine_runs (run_id, command_id, workspace_id, state, started_at, updated_at) "
                "VALUES (%s, %s, %s, %s, %s, %s)", (run_id, "cmd-" + run_id, WS, state, TS, TS)
            )
            conn.execute(
                "INSERT INTO engine.audit_events VALUES (%s, 1, 0, 'ev', %s, %s, NULL)", (run_id, state, TS)
            )

    PgCommandLedger(pg_dsn)
    PgCommandLedger(pg_dsn)  # idempotent

    with psycopg.connect(pg_dsn) as conn:
        cols = {r[0] for r in conn.execute(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema='engine' AND table_name='engine_runs'")}
        assert {"content_sha256", "owner_epoch"} <= cols
        assert conn.execute("SELECT run_id, state FROM engine.engine_runs ORDER BY run_id").fetchall() == [
            ("run-a", "running"), ("run-b", "succeeded")]
        assert conn.execute("SELECT COUNT(*) FROM engine.audit_events").fetchone() == (2,)
        assert conn.execute(
            "SELECT value FROM engine.ledger_meta WHERE key='schema_version'").fetchone() == ("2",)
        assert conn.execute(
            "SELECT value FROM engine.schema_meta WHERE key='schema_version'").fetchone() == ("1",)
        conn.execute(
            "INSERT INTO engine.engine_runs (run_id, command_id, workspace_id, state, started_at, updated_at) "
            "VALUES ('run-s', 'cmd-s', 'ws', 'stopping', %s, %s)", (TS, TS)
        )


def test_newer_schema_version_refuses_to_start(backend):
    backend.make_ledger()
    _sql(backend, "UPDATE {meta} SET value = '3' WHERE key = 'schema_version'")
    with pytest.raises(RuntimeError):
        backend.make_ledger()


def test_importing_the_api_on_a_newer_schema_raises(backend, api_env, monkeypatch):
    api_env.command_ledger.release_owner()
    _sql(backend, "UPDATE {meta} SET value = '3' WHERE key = 'schema_version'")
    with pytest.raises(RuntimeError):
        importlib.reload(api_env)


# --------------------------------------------------------------------------- claim row (2.1, 2.2)
def test_claim_records_digest_and_owner_epoch(backend):
    ledger = backend.make_ledger()
    epoch = ledger.acquire_owner("owner-a")
    ledger.approve_command("cmd-own", "sha-own", "aayan", WS)
    ledger.run_command(
        "cmd-own", WS, lambda run_id: {"run_id": run_id, "status": "succeeded"}, content_sha256="sha-own"
    )
    assert backend.run_rows("cmd-own", ["content_sha256", "owner_epoch", "state"]) == [
        ("sha-own", epoch, "succeeded")
    ]
    ledger.release_owner()

    plain = backend.make_ledger()  # never acquired an owner: no epoch is recorded
    plain.approve_command("cmd-plain", "sha-plain", "aayan", WS)
    plain.run_command(
        "cmd-plain", WS, lambda run_id: {"run_id": run_id, "status": "succeeded"}, content_sha256="sha-plain"
    )
    assert backend.run_rows("cmd-plain", ["content_sha256", "owner_epoch"]) == [("sha-plain", None)]


def test_claim_is_refused_when_another_owner_took_the_epoch(backend):
    ledger = backend.make_ledger()
    ledger.acquire_owner("owner-a")
    ledger.approve_command("cmd-lost", "sha-lost", "aayan", WS)
    _sql(backend, "UPDATE {owner} SET epoch = epoch + 1")
    calls = []

    def execute(run_id):
        calls.append(run_id)
        return {"run_id": run_id, "status": "succeeded"}

    with pytest.raises(LedgerConflict) as caught:
        ledger.run_command("cmd-lost", WS, execute, content_sha256="sha-lost")
    assert caught.value.code == "owner_lost"
    assert caught.value.status_code == 503
    assert calls == []
    assert backend.run_rows("cmd-lost", ["state"]) == []
    consumed = _sql(
        backend, "SELECT consumed_at FROM {approvals} WHERE command_id = 'cmd-lost'", fetch=True
    )
    assert consumed == [(None,)]


# --------------------------------------------------------------------------- scoped recovery (D5)
def test_rehydrate_only_touches_rows_it_may_recover(backend):
    ledger = backend.make_ledger()
    _insert_run(backend, "r-null-run", "running", owner_epoch=None)
    _insert_run(backend, "r-null-stop", "stopping", owner_epoch=None)
    _insert_run(backend, "r-old-run", "running", owner_epoch=1)
    _insert_run(backend, "r-old-stop", "stopping", owner_epoch=1)
    _insert_run(backend, "r-mine-run", "running", owner_epoch=2)
    _insert_run(backend, "r-new-run", "running", owner_epoch=3)
    _insert_run(backend, "r-done", "succeeded", owner_epoch=1)

    ledger.rehydrate()  # no argument: rows that have an owner are not touched
    assert _run_state(backend, "r-null-run") == ("unknown", 1)
    assert _run_state(backend, "r-null-stop") == ("unknown", 1)
    for run_id, state in (("r-old-run", "running"), ("r-old-stop", "stopping"),
                          ("r-mine-run", "running"), ("r-new-run", "running"), ("r-done", "succeeded")):
        assert _run_state(backend, run_id) == (state, 0), run_id

    counts = ledger.rehydrate(owner_epoch=2)  # older owners only
    assert _run_state(backend, "r-old-run") == ("unknown", 1)
    assert _run_state(backend, "r-old-stop") == ("unknown", 1)
    assert _run_state(backend, "r-mine-run") == ("running", 0)
    assert _run_state(backend, "r-new-run") == ("running", 0)
    assert _run_state(backend, "r-done") == ("succeeded", 0)
    assert counts == {"pending": 0, "unknown": 4, "terminal": 1}


# --------------------------------------------------------------------------- lock scope (D9)
def test_memory_ledger_lock_is_not_held_across_the_executor():
    ledger = SQLiteCommandLedger(db_path=":memory:")
    ledger.approve_command("c1", "sha-1", "aayan", WS)
    entered, release = threading.Event(), threading.Event()
    outcome = []

    def slow(run_id):
        entered.set()
        assert release.wait(30)
        return {"run_id": run_id, "status": "succeeded"}

    runner = threading.Thread(
        target=lambda: outcome.append(ledger.run_command("c1", WS, slow, content_sha256="sha-1"))
    )
    runner.start()
    try:
        assert entered.wait(10)
        done, seen = threading.Event(), {}

        def others():
            ledger.approve_command("c2", "sha-2", "aayan", WS)
            seen["cancel"] = ledger.cancel_command("c3", WS)
            seen["runs"] = ledger.list_runs(WS)[0]
            done.set()

        threading.Thread(target=others, daemon=True).start()
        assert done.wait(3), "approve, cancel and list are blocked while the executor runs (D9)"
        assert seen["cancel"]["state"] == "cancelled"
        assert {r["command_id"]: r["state"] for r in seen["runs"]}["c1"] == "running"
    finally:
        release.set()
        runner.join(15)
    assert outcome and outcome[0][0]["state"] == "succeeded"


def test_memory_ledger_duplicate_waiter_gets_the_winners_receipt():
    ledger = SQLiteCommandLedger(db_path=":memory:")
    ledger.approve_command("c1", "sha-1", "aayan", WS)
    entered, release = threading.Event(), threading.Event()
    results = {}

    def slow(run_id):
        entered.set()
        assert release.wait(30)
        return {"run_id": run_id, "status": "succeeded"}

    def winner():
        results["winner"] = ledger.run_command("c1", WS, slow, content_sha256="sha-1")

    def waiter():
        started = time.monotonic()
        results["waiter"] = ledger.run_command("c1", WS, slow, content_sha256="sha-1")
        results["waited"] = time.monotonic() - started

    first = threading.Thread(target=winner)
    first.start()
    assert entered.wait(10)
    second = threading.Thread(target=waiter)
    second.start()
    time.sleep(0.3)
    release.set()
    first.join(15)
    second.join(15)
    assert results["waiter"][1] == results["winner"][1] is not None
    assert results["waiter"][2] is False
    assert results["waited"] < 4.0


# --------------------------------------------------------------------------- mode=rw (2.4)
def test_ledger_runtime_connections_never_recreate_a_lost_file(tmp_path):
    db = tmp_path / "ledger.db"
    ledger = SQLiteCommandLedger(db_path=str(db))
    assert db.exists()  # init may create it
    operations = {
        "approve": lambda: ledger.approve_command("c1", "sha", "aayan", WS),
        "cancel": lambda: ledger.cancel_command("c2", WS),
        "run": lambda: ledger.run_command(
            "c3", WS, lambda run_id: {"run_id": run_id, "status": "succeeded"}, content_sha256="sha"
        ),
        "rehydrate": lambda: ledger.rehydrate(),
        "owner": lambda: ledger.acquire_owner("owner-a"),
    }
    for name, operation in operations.items():
        for suffix in ("", "-wal", "-shm"):
            if os.path.exists(str(db) + suffix):
                os.remove(str(db) + suffix)
        with pytest.raises(sqlite3.OperationalError):
            operation()
        assert not db.exists(), f"{name} created the ledger file again"
        assert not os.path.exists(str(db) + "-wal"), name


def test_protocol_store_runtime_connections_never_recreate_a_lost_file(tmp_path):
    db = tmp_path / "engine.db"
    store = SQLiteProtocolStore(db_path=str(db))
    assert db.exists()  # init may create it
    for suffix in ("", "-wal", "-shm"):
        if os.path.exists(str(db) + suffix):
            os.remove(str(db) + suffix)
    with pytest.raises(sqlite3.OperationalError):
        store.get("proto-1")
    assert not db.exists()
    with pytest.raises(sqlite3.OperationalError):
        store.get_by_project_id("proj-1")
    assert not db.exists()


def test_paths_with_uri_characters_still_work(tmp_path):
    folder = tmp_path / "a b#c?d%e"
    folder.mkdir()
    ledger = SQLiteCommandLedger(db_path=str(folder / "ledger.db"))
    store = SQLiteProtocolStore(db_path=str(folder / "engine.db"))
    ledger.approve_command("c1", "sha", "aayan", WS)
    ledger.run_command(
        "c1", WS, lambda run_id: {"run_id": run_id, "status": "succeeded"}, content_sha256="sha"
    )
    assert ledger.list_runs(WS)[0][0]["state"] == "succeeded"
    assert store.get("none") is None


# --------------------------------------------------------------------------- review 1 repairs
def test_file_prefixed_paths_never_recreate_a_lost_file(tmp_path, monkeypatch):
    """Review 1: a path that starts with `file:` skipped mode=rw and came back after deletion."""
    monkeypatch.chdir(tmp_path)
    cases = [
        (SQLiteCommandLedger, "file:led.db", lambda obj: obj.rehydrate()),
        (SQLiteProtocolStore, "file:eng.db", lambda obj: obj.get("proto-1")),
    ]
    for cls, name, operation in cases:
        target = tmp_path / name
        obj = cls(db_path=name)
        assert target.exists(), f"{cls.__name__} init did not create {name}"  # init may create
        for suffix in ("", "-wal", "-shm"):
            if os.path.exists(str(target) + suffix):
                os.remove(str(target) + suffix)
        with pytest.raises(sqlite3.OperationalError):
            operation(obj)
        assert not target.exists(), f"{cls.__name__} created {name} again"


def test_newer_schema_refusal_leaves_the_database_file_untouched(tmp_path):
    """Review 1: start-up set WAL mode on a version-3 file before it refused to start."""
    import hashlib

    db = tmp_path / "ledger.db"
    SQLiteCommandLedger(db_path=str(db))
    raw = sqlite3.connect(str(db))
    raw.execute("UPDATE ledger_meta SET value = '3' WHERE key = 'schema_version'")
    raw.commit()
    assert raw.execute("PRAGMA journal_mode = DELETE").fetchone() == ("delete",)
    raw.close()
    for suffix in ("-wal", "-shm"):
        assert not os.path.exists(str(db) + suffix)
    before = hashlib.sha256(db.read_bytes()).hexdigest()

    with pytest.raises(RuntimeError):
        SQLiteCommandLedger(db_path=str(db))

    assert hashlib.sha256(db.read_bytes()).hexdigest() == before
    for suffix in ("-wal", "-shm"):
        assert not os.path.exists(str(db) + suffix)
