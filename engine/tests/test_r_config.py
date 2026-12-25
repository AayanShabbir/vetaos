"""P2 (phase 06 R): fail-closed startup config, fixture flag, mock gate, health, compose, docs.

Contract: ENGINE-R-AND-IPC-CONTRACT.md 2.4 and 2.5, RULINGS P2-a..g, addendum A6.
Config rules are proven with a new engine process, because they must fail at start.
Dispatch and health rules are proven through HTTP and SQL on both backends.
"""
import importlib
import os
import sqlite3
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from approval_support import AUTH_HEADERS, approve_submit
from live_engine import executed_count, last_line, refused_start, running_engine, watched_engine

REPO = Path(__file__).resolve().parents[1]
TASK = "context_repo_inventory"
SECRET = "s3cr3tpw-must-never-appear"
ENV_KEYS = (
    "VETA_ENGINE_DSN",
    "VETA_ENGINE_DB",
    "VETA_ENGINE_LEDGER_DB",
    "VETA_ENGINE_FIXTURE",
)
MOCK = [{"name": "mock", "version": "1", "ready": True}]
DISABLED = [{"name": "none", "version": "0", "ready": False, "reason": "executor_disabled"}]


# --------------------------------------------------------------------------- helpers
@pytest.fixture
def bare_env(monkeypatch):
    """The engine gets only the VETA_* variables a test passes (and its address)."""
    for key in list(os.environ):
        if key.startswith("VETA_") and key != "VETA_ENGINE_TEST_CMD":
            monkeypatch.delenv(key)


def _adapters(**settings):
    """The adapters of an engine that must come up with these settings."""
    with running_engine(settings) as engine:
        return engine.client.get("/health/ready").json()["adapters"]


def _assert_refused(settings, *must_name):
    files_before = sorted(os.listdir(REPO))
    refusal = refused_start(settings)
    assert refusal is not None, "the start must fail closed; the engine came up"
    code, output = refusal
    assert code != 0, f"the start must fail closed; output={output!r}"
    last = last_line(output)
    assert last.startswith("RuntimeError"), f"expected RuntimeError, got: {last!r}"
    for name in must_name:
        assert name in last, f"message must name {name}: {last!r}"
    assert SECRET not in output
    assert sorted(os.listdir(REPO)) == files_before, "a refused start left files in its folder"


def _good_paths(tmp_path):
    return {
        "VETA_ENGINE_DB": str(tmp_path / "engine.db"),
        "VETA_ENGINE_LEDGER_DB": str(tmp_path / "ledger.db"),
    }


@pytest.fixture
def reload_api(monkeypatch):
    """Reload veta_engine.api for a backend and fixture flag; restore the suite default after."""
    import veta_engine.api as api

    def load(backend=None, fixture=True):
        for key in ENV_KEYS:
            monkeypatch.delenv(key, raising=False)
        if backend is not None:
            backend.configure_env(monkeypatch)
        if fixture:
            monkeypatch.setenv("VETA_ENGINE_FIXTURE", "1")
        importlib.reload(api)
        return api

    yield load
    for key in ENV_KEYS:
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("VETA_ENGINE_FIXTURE", "1")
    importlib.reload(api)


def _protocol(client, prefix):
    intake = client.post(
        "/engine/v1/projects/intake",
        json={
            "project_id": f"{prefix}-{uuid.uuid4().hex[:8]}",
            "title": "R config project",
            "project_type": "software",
            "declared_intent": "Prove the fixture gate",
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


def _payload(info, command_id=None, command="echo"):
    payload = {
        "task_key": TASK,
        "protocol_id": info["protocol_id"],
        "protocol_digest": info["protocol_digest"],
        "command": command,
    }
    if command_id is not None:
        payload["command_id"] = command_id
    return payload


def _submit(client, payload):
    return client.post("/engine/v1/tasks/submit", json=payload, headers=AUTH_HEADERS)


def _approval_consumed(backend, command_id):
    if backend.name == "postgres":
        import psycopg

        with psycopg.connect(backend.dsn) as conn:
            rows = conn.execute(
                "SELECT consumed_at FROM engine.command_approvals WHERE command_id = %s",
                (command_id,),
            ).fetchall()
    else:
        conn = sqlite3.connect(backend.ledger_db)
        try:
            rows = conn.execute(
                "SELECT consumed_at FROM command_approvals WHERE command_id = ?;", (command_id,)
            ).fetchall()
        finally:
            conn.close()
    assert len(rows) == 1
    return rows[0][0] is not None


def _stored_owner_epoch(backend):
    if backend.name == "postgres":
        import psycopg

        with psycopg.connect(backend.dsn) as conn:
            return conn.execute("SELECT epoch FROM engine.dispatcher_owner WHERE id = 1").fetchone()[0]
    conn = sqlite3.connect(backend.ledger_db)
    try:
        return conn.execute("SELECT epoch FROM dispatcher_owner WHERE id = 1;").fetchone()[0]
    finally:
        conn.close()


def _detail(response):
    return response.json()["detail"]


# --------------------------------------------------------------------------- 2.4 config
def test_import_without_environment_or_flag_fails_closed(tmp_path, bare_env):
    _assert_refused({}, "VETA_ENGINE_FIXTURE")


@pytest.mark.parametrize("value", ["true", "0", "yes", "2", "on"])
def test_only_exactly_one_turns_the_fixture_on(tmp_path, bare_env, value):
    _assert_refused({"VETA_ENGINE_FIXTURE": value}, "VETA_ENGINE_FIXTURE")


def test_fixture_on_with_nothing_else_keeps_memory_and_mock(tmp_path, bare_env):
    assert _adapters(VETA_ENGINE_FIXTURE="1") == MOCK


def test_fixture_on_treats_blank_db_variables_as_unset(tmp_path, bare_env):
    adapters = _adapters(
        VETA_ENGINE_FIXTURE="1",
        VETA_ENGINE_DB="   ",
        VETA_ENGINE_LEDGER_DB="",
        VETA_ENGINE_DSN="  ",
    )
    assert adapters == MOCK


@pytest.mark.parametrize("fixture", ["1", None])
def test_dsn_with_a_db_variable_fails_before_any_connection(tmp_path, bare_env, fixture):
    dsn = f"postgresql://veta:{SECRET}@127.0.0.1:1/veta"
    overrides = {"VETA_ENGINE_DSN": dsn, "VETA_ENGINE_DB": str(tmp_path / "engine.db")}
    if fixture:
        overrides["VETA_ENGINE_FIXTURE"] = fixture
    _assert_refused(overrides, "VETA_ENGINE_DSN", "VETA_ENGINE_DB")
    overrides.pop("VETA_ENGINE_DB")
    overrides["VETA_ENGINE_LEDGER_DB"] = str(tmp_path / "ledger.db")
    _assert_refused(overrides, "VETA_ENGINE_DSN", "VETA_ENGINE_LEDGER_DB")


@pytest.mark.parametrize("missing", ["VETA_ENGINE_DB", "VETA_ENGINE_LEDGER_DB"])
def test_without_fixture_both_db_variables_are_required(tmp_path, bare_env, missing):
    paths = _good_paths(tmp_path)
    paths.pop(missing)
    _assert_refused(paths, missing)
    blank = dict(_good_paths(tmp_path), **{missing: "   "})
    _assert_refused(blank, missing)
    assert list(tmp_path.iterdir()) == []


@pytest.mark.parametrize(
    "var,value",
    [
        ("VETA_ENGINE_DB", "relative/engine.db"),
        ("VETA_ENGINE_LEDGER_DB", "relative/ledger.db"),
        ("VETA_ENGINE_DB", ":memory:"),
        ("VETA_ENGINE_LEDGER_DB", ":memory:"),
        ("VETA_ENGINE_DB", "{tmp}/engine.db?mode=memory"),
        ("VETA_ENGINE_LEDGER_DB", "{tmp}/ledger.db?mode=memory"),
        ("VETA_ENGINE_DB", "{tmp}/no-such-dir/engine.db"),
        ("VETA_ENGINE_LEDGER_DB", "{tmp}/no-such-dir/ledger.db"),
    ],
)
def test_without_fixture_db_paths_must_be_absolute_file_paths_in_existing_dirs(
    tmp_path, bare_env, var, value
):
    paths = _good_paths(tmp_path)
    paths[var] = value.format(tmp=tmp_path)
    _assert_refused(paths, var)
    assert list(tmp_path.iterdir()) == [], "no file or directory may be created before the rules pass"


def test_without_fixture_same_file_is_still_refused(tmp_path, bare_env):
    same = str(tmp_path / "same.db")
    settings = {"VETA_ENGINE_DB": same, "VETA_ENGINE_LEDGER_DB": same}
    _assert_refused(settings, "VETA_ENGINE_DB", "VETA_ENGINE_LEDGER_DB")


def test_without_fixture_valid_files_disable_the_executor(tmp_path, bare_env):
    assert _adapters(**_good_paths(tmp_path)) == DISABLED


def test_blank_dsn_counts_as_unset(tmp_path, bare_env):
    assert _adapters(VETA_ENGINE_DSN="   ", **_good_paths(tmp_path)) == DISABLED


# --------------------------------------------------------------------------- adapter pieces
def test_mock_executor_reports_identity_and_readiness():
    from veta_engine.executor import AdapterIdentity, MockExecutor

    mock = MockExecutor()
    assert mock.identity == AdapterIdentity(name="mock", version="1")
    assert mock.check_ready() is True
    with pytest.raises(Exception):
        mock.identity.name = "other"  # frozen


def test_executor_disabled_is_a_pre_execution_error():
    from veta_engine.executor import ExecutorDisabled
    from veta_engine.protocol import PreExecutionValidationError

    assert issubclass(ExecutorDisabled, PreExecutionValidationError)


# --------------------------------------------------------------------------- R13 mock gate
def test_r13_fixture_off_refuses_new_dispatch_and_replays_finished_run(backend, start_engine):
    engine = start_engine(backend, fixture=True)
    client = engine.client
    info_a = _protocol(client, "r13-a")
    c0 = f"cmd-r13-c0-{uuid.uuid4().hex[:8]}"
    p0 = _payload(info_a, c0, "echo c0")
    approve_submit(client, c0, p0)
    first = _submit(client, p0)
    assert first.status_code == 200, first.text
    receipt = first.json()["receipt"]

    engine = start_engine(backend, fixture=False)
    client = engine.client
    assert client.get("/health/ready").json()["adapters"] == DISABLED
    info_b = _protocol(client, "r13-b")  # read and approve keep working
    c1 = f"cmd-r13-c1-{uuid.uuid4().hex[:8]}"
    p1 = _payload(info_b, c1, "echo c1")
    approve_submit(client, c1, p1)

    for _ in range(2):  # the second refusal proves the approval came back
        refused = _submit(client, p1)
        assert refused.status_code == 503, refused.text
        assert _detail(refused).startswith("executor_disabled:"), refused.text
        assert backend.run_rows(c1, ["run_id"]) == []
        assert _approval_consumed(backend, c1) is False

    replay = _submit(client, p0)
    assert replay.status_code == 200, replay.text
    assert replay.json()["receipt"] == receipt
    assert len(backend.run_rows(c0, ["run_id"])) == 1

    task = next(
        t
        for t in client.get(
            f"/engine/v1/protocols/{info_b['protocol_id']}", headers=AUTH_HEADERS
        ).json()["tasks"]
        if t["task_key"] == TASK
    )
    assert task["status"] == "pending"

    engine = start_engine(backend, fixture=True)  # same approval still works once the fixture is on
    client = engine.client
    before = executed_count(client, AUTH_HEADERS, info_b["protocol_id"])
    done = _submit(client, p1)
    assert done.status_code == 200, done.text
    assert executed_count(client, AUTH_HEADERS, info_b["protocol_id"]) - before == 1


def test_fixture_off_refuses_execute_and_commandless_submit_without_consuming_approval(
    backend, start_engine
):
    # P4 retires both routes: R05 answers 410 legacy_route_removed and 400 command_id_required,
    # whatever the fixture flag says. No run row, approval not consumed. The 503 executor_disabled
    # rule stays tested through a submit with a command_id (R13 above and the last lines here).
    engine = start_engine(backend, fixture=False)
    client = engine.client
    info = _protocol(client, "r13-legacy")

    c1 = f"cmd-r13-legacy-{uuid.uuid4().hex[:8]}"
    payload = _payload(info, c1, "echo legacy")
    approve_submit(client, c1, payload)
    for _ in range(2):
        r = client.post(
            f"/engine/v1/protocols/{info['protocol_id']}/tasks/{TASK}/execute",
            headers=AUTH_HEADERS,
        )
        assert r.status_code == 410, r.text
        assert _detail(r).startswith("legacy_route_removed:"), r.text
        assert backend.run_rows(c1, ["run_id"]) == []
        assert _approval_consumed(backend, c1) is False

    commandless = {k: v for k, v in payload.items() if k != "command_id"}
    for _ in range(2):
        r = _submit(client, commandless)
        assert r.status_code == 400, r.text
        assert _detail(r).startswith("command_id_required:"), r.text
        assert backend.run_rows(c1, ["run_id"]) == []
        assert _approval_consumed(backend, c1) is False

    for _ in range(2):  # with a command_id the executor gate still answers, and gives the approval back
        r = _submit(client, payload)
        assert r.status_code == 503, r.text
        assert _detail(r).startswith("executor_disabled:"), r.text
        assert backend.run_rows(c1, ["run_id"]) == []
        assert _approval_consumed(backend, c1) is False


# --------------------------------------------------------------------------- 2.5 health
def test_health_fixture_on_reports_mock_store_schema_and_owner(start_engine):
    engine = start_engine(fixture=True)
    r = engine.client.get("/health/ready")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "ready"
    assert body["service"] == "veta-engine"
    assert body["version"] == "1.0.0"
    assert "engine_url" in body and "router_url" in body
    assert body["fixture"] is True
    assert set(body["checks"]) == {"store", "schema", "owner"}
    epoch = body["checks"]["owner"]["epoch"]
    assert isinstance(epoch, int) and epoch == 1  # the first owner of a new in-memory ledger
    assert body["checks"] == {
        "store": {"ok": True, "backend": "sqlite"},
        "schema": {"ok": True, "expected": 2, "found": 2},
        "owner": {"ok": True, "epoch": epoch},
    }
    assert body["adapters"] == [{"name": "mock", "version": "1", "ready": True}]


def test_health_fixture_off_reports_disabled_adapter(backend, start_engine):
    engine = start_engine(backend, fixture=False)
    r = engine.client.get("/health/ready")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "ready"
    assert body["fixture"] is False
    assert set(body["checks"]) == {"store", "schema", "owner"}
    epoch = _stored_owner_epoch(backend)
    assert isinstance(epoch, int) and epoch >= 1
    assert body["checks"] == {
        "store": {"ok": True, "backend": backend.name},
        "schema": {"ok": True, "expected": 2, "found": 2},
        "owner": {"ok": True, "epoch": epoch},
    }
    assert body["adapters"] == [
        {"name": "none", "version": "0", "ready": False, "reason": "executor_disabled"}
    ]


@pytest.mark.parametrize("how", ["false", "raises"])
def test_health_adapter_not_ready_never_changes_status(reload_api, monkeypatch, how):
    api = reload_api(None, fixture=True)
    executor = api.engine_protocol.executor

    def check_ready():
        if how == "raises":
            raise OSError("boom /secret/path")
        return False

    monkeypatch.setattr(executor, "check_ready", check_ready)
    r = TestClient(api.app).get("/health/ready")
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "ready"
    assert r.json()["adapters"] == [
        {"name": "mock", "version": "1", "ready": False, "reason": "adapter_not_ready"}
    ]
    assert "boom" not in r.text and "/secret/path" not in r.text


def _break_store(backend, which="ledger"):
    if backend.name == "postgres":
        import psycopg

        admin = backend.dsn.rsplit("/", 1)[0] + "/postgres"
        dbname = backend.dsn.rsplit("/", 1)[1]
        with psycopg.connect(admin, autocommit=True) as conn:
            conn.execute(f'DROP DATABASE "{dbname}" WITH (FORCE)')
        return
    target = backend.ledger_db if which == "ledger" else backend.engine_db
    for suffix in ("", "-wal", "-shm"):
        if os.path.exists(target + suffix):
            os.remove(target + suffix)


def test_health_not_ready_when_the_ledger_store_is_lost(backend, start_engine):
    engine = start_engine(backend, fixture=False)
    client = engine.client
    assert client.get("/health/ready").status_code == 200
    _break_store(backend, "ledger")
    r = client.get("/health/ready")
    assert r.status_code == 503, r.text
    body = r.json()
    assert body["status"] == "not_ready"
    assert body["checks"]["store"] == {
        "ok": False,
        "backend": backend.name,
        "reason": "store_unavailable",
    }
    assert body["service"] == "veta-engine" and "engine_url" in body and "router_url" in body
    assert "adapters" in body and body["fixture"] is False
    for leak in (str(backend.ledger_db), str(backend.engine_db), "postgres@", "127.0.0.1:"):
        assert leak not in r.text.replace(engine.base_url, "")  # its own address is no leak
    if backend.name == "sqlite":
        assert not os.path.exists(backend.ledger_db), "health must never recreate a lost file"


def test_health_not_ready_when_the_protocol_store_file_is_lost(tmp_path, start_engine):
    from conftest import _Backend

    backend = _Backend("sqlite", tmp_path, None)
    engine = start_engine(backend, fixture=False)
    client = engine.client
    assert client.get("/health/ready").status_code == 200
    _break_store(backend, "protocol")
    r = client.get("/health/ready")
    assert r.status_code == 503, r.text
    assert r.json()["status"] == "not_ready"
    assert r.json()["checks"]["store"] == {
        "ok": False,
        "backend": "sqlite",
        "reason": "store_unavailable",
    }
    assert not os.path.exists(backend.engine_db)


def test_health_live_is_unchanged(start_engine):
    engine = start_engine(fixture=True)
    r = engine.client.get("/health/live")
    assert r.status_code == 200
    assert r.json()["status"] == "live"


# --------------------------------------------------------------------------- compose + docs
def _compose():
    import yaml

    return yaml.safe_load((REPO / "docker-compose.yml").read_text(encoding="utf-8"))


def test_compose_binds_loopback_persists_ledger_and_has_no_fixture_flag():
    services = _compose()["services"]
    engine, router = services["veta-engine"], services["veta-router"]
    assert engine["ports"] == ["127.0.0.1:8000:8000"]
    assert router["ports"] == ["127.0.0.1:8001:8001"]
    env = engine["environment"]
    env = dict(e.split("=", 1) for e in env) if isinstance(env, list) else env
    assert env["VETA_ENGINE_DB"] == "/app/data/veta_engine.db"
    assert env["VETA_ENGINE_LEDGER_DB"] == "/app/data/veta_ledger.db"
    text = (REPO / "docker-compose.yml").read_text(encoding="utf-8")
    assert "VETA_ENGINE_FIXTURE" not in text
    assert "VETA_ENGINE_DSN" not in text


def test_readmes_describe_the_fail_closed_config():
    readme = (REPO / "README.md").read_text(encoding="utf-8")
    rig = (REPO / "deploy/rig/README.md").read_text(encoding="utf-8")
    for text in (readme, rig):
        assert "VETA_ENGINE_FIXTURE" in text
        assert "executor_disabled" in text
    assert "defaults to SQLite `:memory:`" not in readme
    assert "are ignored" not in readme
    assert "contains only `MockExecutor`" not in rig
    assert "mock" in rig.lower()  # still says where the mock lives, now behind the flag
    assert "VETA_ENGINE_LEDGER_DB" in readme and "127.0.0.1" in readme


def test_health_ready_has_zero_side_effects_on_sqlite_files(tmp_path, start_engine):
    """Contract 2.5: no file is created or touched by a probe (WAL sidecars included)."""
    from conftest import _Backend

    backend = _Backend("sqlite", tmp_path, None)
    engine = start_engine(backend, fixture=False, run=watched_engine)  # not probed before the snapshot
    assert engine.returncode is None, "the engine did not start"
    client = engine.client

    def snapshot():
        return {
            p.name: (p.stat().st_size, p.stat().st_mtime_ns) for p in sorted(tmp_path.iterdir())
        }

    before = snapshot()
    for _ in range(2):
        assert client.get("/health/ready").status_code == 200
        assert snapshot() == before


@pytest.mark.parametrize("present", ["-shm", "-wal"])
def test_health_ready_leaves_a_partial_sidecar_pair_alone(tmp_path, start_engine, present):
    """Contract 2.5: with only one WAL sidecar left over, a probe must not create the other."""
    from conftest import _Backend

    backend = _Backend("sqlite", tmp_path, None)
    engine = start_engine(backend, fixture=False, run=watched_engine)  # not probed before the snapshot
    assert engine.returncode is None, "the engine did not start"
    client = engine.client
    for target in (backend.engine_db, backend.ledger_db):
        open(target + present, "ab").close()  # a leftover half of the pair

    def snapshot():
        return {
            p.name: (p.stat().st_size, p.stat().st_mtime_ns) for p in sorted(tmp_path.iterdir())
        }

    before = snapshot()
    for _ in range(2):
        assert client.get("/health/ready").status_code == 200
        assert snapshot() == before
