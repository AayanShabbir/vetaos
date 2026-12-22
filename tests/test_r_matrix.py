"""P4 (phase 06 R): R disturbance matrix rows R01-R06, R14, R15 and the P4 rules around them.

Contract: ENGINE-R-AND-IPC-CONTRACT.md sections 2.1 (replay, re-approve, revoke), 3 (limits,
saturation), 4 (matrix), 6 row P4; defects D2, D7, D8, D10, D11; addendum A2, A5.
Every row runs on the `backend` fixture (SQLite file and an isolated Postgres).
Rows assert through HTTP, SQL and an effect file outside the ledger. Fault injection stays in Python.
"""
import importlib
import json
import os
import sqlite3
import subprocess
import sys
import threading
import time
import uuid
from pathlib import Path

import psycopg
import pytest
from fastapi.testclient import TestClient

from approval_support import AUTH_HEADERS, approve_submit, content_digest
from veta_engine.executor import MockExecutor
from veta_engine.protocol import command_content_sha256

ROOT = str(Path(__file__).resolve().parents[1])
WS = "ws-vetaos-2026"
TASK = "context_repo_inventory"
WS_B_HEADERS = {"X-Session-Token": "veta-sk-valid-token-12345", "X-Workspace-Id": "ws-restricted-alpha"}
ENGINEER_HEADERS = {"X-Session-Token": "sess-docker-test", "X-Workspace-Id": WS}
SUBMIT = "/engine/v1/tasks/submit"


# --------------------------------------------------------------------------- helpers
def _sql(backend, sql, params=(), fetch=False):
    """Run SQL on the ledger store. `{runs}` `{approvals}` `{events}` are the table names."""
    if backend.name == "postgres":
        names = dict(runs="engine.engine_runs", approvals="engine.command_approvals", events="engine.audit_events")
        with psycopg.connect(backend.dsn) as conn:
            cur = conn.execute(sql.format(**names).replace("?", "%s"), params)
            return cur.fetchall() if fetch else None
    names = dict(runs="engine_runs", approvals="command_approvals", events="audit_events")
    conn = sqlite3.connect(backend.ledger_db, timeout=30)
    try:
        cur = conn.execute(sql.format(**names), params)
        rows = cur.fetchall() if fetch else None
        conn.commit()
        return rows
    finally:
        conn.close()


def _runs(backend, command_id):
    return _sql(backend, "SELECT state, content_sha256 FROM {runs} WHERE command_id = ?", (command_id,), fetch=True)


def _approval(backend, command_id):
    rows = _sql(
        backend,
        "SELECT consumed_at, content_sha256, expires_at FROM {approvals} WHERE command_id = ?",
        (command_id,),
        fetch=True,
    )
    return rows[0] if rows else None


def _approval_live(backend, command_id):
    row = _approval(backend, command_id)
    return row is not None and row[0] is None and row[2] > time.time()


def _effects(path):
    return len(open(path).read().split()) if os.path.exists(path) else 0


def _detail(response):
    return response.json()["detail"]


class _Counting(MockExecutor):
    """Counts effects in a file outside the ledger; can block inside the effect."""

    def __init__(self, effects_file, block=False):
        super().__init__()
        self.effects_file = str(effects_file)
        self.block = block
        self.max_blocked = None  # block only the first N calls; later calls run through
        self._blocked = 0
        self._mutex = threading.Lock()
        self.entered = threading.Event()
        self.release = threading.Event()

    def run_task(self, protocol_record, task, attempt=None):
        with open(self.effects_file, "a") as handle:
            handle.write(task.task_key + "\n")
        self.entered.set()
        with self._mutex:
            hold = self.block and (self.max_blocked is None or self._blocked < self.max_blocked)
            self._blocked += 1 if hold else 0
        if hold:
            assert self.release.wait(60), "test never released the executor"
        return super().run_task(protocol_record, task)


def _protocol(client):
    intake = client.post(
        "/engine/v1/projects/intake",
        json={
            "project_id": f"proj-matrix-{uuid.uuid4().hex[:8]}",
            "title": "R matrix project",
            "project_type": "software",
            "declared_intent": "Prove the P4 rules",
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


def _payload(info, command_id, command=None):
    return {
        "task_key": TASK,
        "command": command,
        "protocol_id": info["protocol_id"],
        "protocol_digest": info["protocol_digest"],
        "command_id": command_id,
    }


def _cid(prefix):
    return f"{prefix}-{uuid.uuid4().hex[:8]}"


def _submit(client, payload, headers=AUTH_HEADERS):
    return client.post(SUBMIT, json=payload, headers=headers)


@pytest.fixture
def env(backend, api_env, tmp_path):
    """Default setup: approved protocol, first DAG task, a counting executor, one client."""
    effects = tmp_path / "effects.txt"
    executor = _Counting(effects)
    api_env.engine_protocol.executor = executor
    client = TestClient(api_env.app)
    info = _protocol(client)
    return type(
        "Env",
        (),
        dict(backend=backend, api=api_env, client=client, info=info, executor=executor, effects=effects),
    )


def _start_submit(api, payload, headers=AUTH_HEADERS):
    out = {}

    def run():
        out["response"] = TestClient(api.app).post(SUBMIT, json=payload, headers=headers)

    thread = threading.Thread(target=run)
    thread.start()
    return thread, out


# --------------------------------------------------------------------------- R05 (first failing)
def test_r05_legacy_routes_are_retired_and_nothing_is_consumed(env):
    c1 = _cid("r05")
    payload = _payload(env.info, c1)
    approve_submit(env.client, c1, payload)
    digest = content_digest(payload)

    execute = env.client.post(
        f"/engine/v1/protocols/{env.info['protocol_id']}/tasks/{TASK}/execute", headers=AUTH_HEADERS
    )
    assert execute.status_code == 410, execute.text
    assert _detail(execute).startswith("legacy_route_removed:"), execute.text

    commandless = _submit(env.client, {k: v for k, v in payload.items() if k != "command_id"})
    assert commandless.status_code == 400, commandless.text
    assert _detail(commandless).startswith("command_id_required:"), commandless.text

    for body in ({"approved_digest": digest}, None):
        content = env.client.post("/engine/v1/approvals/content", json=body, headers=AUTH_HEADERS)
        assert content.status_code == 410, content.text
        assert _detail(content).startswith("legacy_route_removed:"), content.text

    assert _runs(env.backend, c1) == []
    assert _approval_live(env.backend, c1)
    stored = [r[0] for r in _sql(env.backend, "SELECT command_id FROM {approvals}", fetch=True)]
    assert stored == [c1], "the retired content route must not create approvals"
    assert _effects(env.effects) == 0


# --------------------------------------------------------------------------- R02 (first failing)
def test_r02_reapprove_refused_and_changed_command_never_gets_the_old_receipt(env):
    c1 = _cid("r02")
    payload = _payload(env.info, c1, "echo original")
    approve_submit(env.client, c1, payload)
    first = _submit(env.client, payload)
    assert first.status_code == 200, first.text
    run_before = _runs(env.backend, c1)
    assert [r[0] for r in run_before] == ["succeeded"]
    approval_before = _approval(env.backend, c1)

    other = _payload(env.info, c1, "echo CHANGED")
    for body in (payload, other):  # same digest and a new digest are both refused
        again = env.client.post(
            f"/engine/v1/commands/{c1}/approval",
            json={"approved_digest": content_digest(body)},
            headers=AUTH_HEADERS,
        )
        assert again.status_code == 409, again.text
        assert _detail(again).startswith("command_already_claimed:"), again.text
    assert _approval(env.backend, c1) == approval_before, "a refused re-approval must not touch the row"

    changed = _submit(env.client, other)
    assert changed.status_code == 400, changed.text
    assert _detail(changed).startswith("approval_content_mismatch:"), changed.text
    assert "receipt" not in changed.json()

    assert _runs(env.backend, c1) == run_before
    assert _effects(env.effects) == 1


def test_r02_run_digest_is_the_authority_not_the_approval_row(env):
    """D7: the approval row can differ from the run (old data, a race). The run digest decides."""
    c1 = _cid("r02d")
    payload = _payload(env.info, c1, "echo original")
    approve_submit(env.client, c1, payload)
    assert _submit(env.client, payload).status_code == 200
    other = _payload(env.info, c1, "echo CHANGED")
    _sql(
        env.backend,
        "UPDATE {approvals} SET content_sha256 = ? WHERE command_id = ?",
        (content_digest(other), c1),
    )

    changed = _submit(env.client, other)
    assert changed.status_code == 400, changed.text
    assert _detail(changed).startswith("approval_content_mismatch:"), changed.text
    assert "receipt" not in changed.json()

    replay = _submit(env.client, payload)
    assert replay.status_code == 200, replay.text
    assert _effects(env.effects) == 1


def test_r02_replay_falls_back_to_the_approval_row_when_the_run_has_no_digest(env):
    c1 = _cid("r02n")
    payload = _payload(env.info, c1, "echo original")
    approve_submit(env.client, c1, payload)
    assert _submit(env.client, payload).status_code == 200
    _sql(env.backend, "UPDATE {runs} SET content_sha256 = NULL WHERE command_id = ?", (c1,))

    changed = _submit(env.client, _payload(env.info, c1, "echo CHANGED"))
    assert changed.status_code == 400, changed.text
    assert _detail(changed).startswith("approval_content_mismatch:"), changed.text
    assert _submit(env.client, payload).status_code == 200
    assert _effects(env.effects) == 1


def test_p4_reapprove_is_refused_for_a_cancelled_tombstone_too(env):
    c1 = _cid("p4tomb")
    payload = _payload(env.info, c1)
    cancel = env.client.post(f"/engine/v1/commands/{c1}/cancel", headers=AUTH_HEADERS)
    assert cancel.status_code == 200, cancel.text
    again = env.client.post(
        f"/engine/v1/commands/{c1}/approval",
        json={"approved_digest": content_digest(payload)},
        headers=AUTH_HEADERS,
    )
    assert again.status_code == 409, again.text
    assert _detail(again).startswith("command_already_claimed:"), again.text
    assert _approval(env.backend, c1) is None


# --------------------------------------------------------------------------- R01
def test_r01_two_concurrent_identical_submits_run_once(env):
    c1 = _cid("r01")
    payload = _payload(env.info, c1)
    approve_submit(env.client, c1, payload)
    env.executor.block = True

    t1, out1 = _start_submit(env.api, payload)
    assert env.executor.entered.wait(30), "executor never started"
    t2, out2 = _start_submit(env.api, payload)
    time.sleep(0.3)
    env.executor.release.set()
    t1.join(60)
    t2.join(60)

    assert out1["response"].status_code == 200, out1["response"].text
    assert out2["response"].status_code == 200, out2["response"].text
    assert out1["response"].json()["receipt"] == out2["response"].json()["receipt"]
    assert [r[0] for r in _runs(env.backend, c1)] == ["succeeded"]
    assert _effects(env.effects) == 1


# --------------------------------------------------------------------------- R03
def test_r03_other_workspace_cannot_submit_cancel_or_read_a_running_command(env):
    c1 = _cid("r03")
    payload = _payload(env.info, c1)
    approve_submit(env.client, c1, payload)
    env.executor.block = True
    thread, out = _start_submit(env.api, payload)
    try:
        assert env.executor.entered.wait(30), "executor never started"
        before = _sql(env.backend, "SELECT state, workspace_id FROM {runs} WHERE command_id = ?", (c1,), fetch=True)
        assert before == [("running", WS)]

        submit = _submit(env.client, payload, WS_B_HEADERS)
        assert submit.status_code == 403, submit.text
        cancel = env.client.post(f"/engine/v1/commands/{c1}/cancel", headers=WS_B_HEADERS)
        assert cancel.status_code == 409, cancel.text
        assert _detail(cancel).startswith("CommandIdConflict:"), cancel.text
        # GET /engine/v1/commands/{id} is a P5 route; a foreign workspace never sees a run either way.
        read = env.client.get(f"/engine/v1/commands/{c1}", headers=WS_B_HEADERS)
        assert read.status_code == 404, read.text

        after = _sql(env.backend, "SELECT state, workspace_id FROM {runs} WHERE command_id = ?", (c1,), fetch=True)
        assert after == before
    finally:
        env.executor.release.set()
        thread.join(60)
    assert out["response"].status_code == 200, out["response"].text
    assert _effects(env.effects) == 1


# --------------------------------------------------------------------------- R04
def test_r04_expired_revoked_and_foreign_digest_approvals_never_dispatch(env, monkeypatch):
    # (a) expired
    ca = _cid("r04a")
    pa = _payload(env.info, ca)
    monkeypatch.setenv("VETA_APPROVAL_TTL_S", "0.2")
    approve_submit(env.client, ca, pa)
    monkeypatch.setenv("VETA_APPROVAL_TTL_S", "900")
    time.sleep(0.5)
    expired = _submit(env.client, pa)
    assert expired.status_code == 400, expired.text
    assert _detail(expired).startswith("approval_expired:"), expired.text
    assert _runs(env.backend, ca) == []

    # (b) revoked
    cb = _cid("r04b")
    pb = _payload(env.info, cb)
    approve_submit(env.client, cb, pb)
    revoke = env.client.post(f"/engine/v1/commands/{cb}/approval/revoke", headers=AUTH_HEADERS)
    assert revoke.status_code == 200, revoke.text
    revoked = _submit(env.client, pb)
    assert revoked.status_code == 400, revoked.text
    assert _detail(revoked).startswith("approval_expired:"), revoked.text
    assert _runs(env.backend, cb) == []

    # (c) c2 reuses c1's digest without an approval of its own
    c1, c2 = _cid("r04c1"), _cid("r04c2")
    p1 = _payload(env.info, c1)
    approve_submit(env.client, c1, p1)
    reuse = _submit(env.client, _payload(env.info, c2))
    assert reuse.status_code == 400, reuse.text
    assert _detail(reuse).startswith("approval_missing:"), reuse.text
    assert _runs(env.backend, c2) == []
    assert _approval_live(env.backend, c1)
    assert _effects(env.effects) == 0


def test_p4_revoke_rules(env):
    c1 = _cid("p4rev")
    payload = _payload(env.info, c1)
    url = f"/engine/v1/commands/{c1}/approval/revoke"

    unknown = env.client.post(url, headers=AUTH_HEADERS)
    assert unknown.status_code == 404, unknown.text
    assert _detail(unknown).startswith("approval_not_found:"), unknown.text

    approve_submit(env.client, c1, payload)
    assert env.client.post(url, headers=ENGINEER_HEADERS).status_code == 403
    assert _approval_live(env.backend, c1), "a refused revoke must change nothing"
    foreign = env.client.post(url, headers=WS_B_HEADERS)
    assert foreign.status_code == 404, foreign.text
    assert _approval_live(env.backend, c1)

    assert env.client.post(url, headers=AUTH_HEADERS).status_code == 200
    again = env.client.post(url, headers=AUTH_HEADERS)
    assert again.status_code == 404, again.text
    assert _detail(again).startswith("approval_not_found:"), again.text

    # a consumed approval cannot be revoked
    c2 = _cid("p4rev2")
    p2 = _payload(env.info, c2)
    approve_submit(env.client, c2, p2)
    assert _submit(env.client, p2).status_code == 200
    spent = env.client.post(f"/engine/v1/commands/{c2}/approval/revoke", headers=AUTH_HEADERS)
    assert spent.status_code == 404, spent.text
    assert _effects(env.effects) == 1


# --------------------------------------------------------------------------- R06
class _Crash(BaseException):
    """A process death: not an Exception, so no handler may turn it into a result."""


def test_r06_crash_before_the_claim_commits_leaves_nothing_and_a_restart_can_resubmit(env):
    api = env.api
    c1 = _cid("r06")
    payload = _payload(env.info, c1)
    approve_submit(env.client, c1, payload)

    def boom(*args, **kwargs):
        raise _Crash("process died before the claim committed")

    ledger_cls = type(api.command_ledger)
    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(ledger_cls, "_consume_approval", staticmethod(boom))
        with pytest.raises(_Crash):
            _submit(env.client, payload)
    assert _runs(env.backend, c1) == []
    assert _approval_live(env.backend, c1)
    assert _effects(env.effects) == 0

    api.command_ledger.release_owner()
    importlib.reload(api)
    api.engine_protocol.executor = _Counting(env.effects)
    restarted = TestClient(api.app)
    again = _submit(restarted, payload)
    assert again.status_code == 200, again.text
    assert [r[0] for r in _runs(env.backend, c1)] == ["succeeded"]
    assert _effects(env.effects) == 1


# --------------------------------------------------------------------------- R14
def test_r14_lost_ledger_or_database_fails_closed_without_recreating(env):
    backend = env.backend
    c1 = _cid("r14")
    payload = _payload(env.info, c1)
    approve_submit(env.client, c1, payload)
    assert env.client.get("/health/ready").status_code == 200

    if backend.name == "postgres":
        admin = backend.dsn.rsplit("/", 1)[0] + "/postgres"
        dbname = backend.dsn.rsplit("/", 1)[1]
        with psycopg.connect(admin, autocommit=True) as conn:
            conn.execute(f'DROP DATABASE "{dbname}" WITH (FORCE)')
    else:
        for suffix in ("", "-wal", "-shm"):
            if os.path.exists(backend.ledger_db + suffix):
                os.remove(backend.ledger_db + suffix)

    ready = env.client.get("/health/ready")
    assert ready.status_code == 503, ready.text
    assert ready.json()["status"] == "not_ready"
    assert ready.json()["checks"]["store"]["ok"] is False

    submit = _submit(env.client, payload)
    assert submit.status_code == 503, submit.text
    assert _detail(submit).startswith("store_unavailable:"), submit.text
    if backend.name == "sqlite":
        assert not os.path.exists(backend.ledger_db), "the ledger file must not be recreated"
    assert _effects(env.effects) == 0


def test_r14_newer_schema_version_refuses_to_start(env, tmp_path):
    backend = env.backend
    env.api.command_ledger.release_owner()  # a second process must reach the version check, not the lock
    meta = "engine.ledger_meta" if backend.name == "postgres" else "ledger_meta"
    _sql(backend, f"UPDATE {meta} SET value = '3' WHERE key = 'schema_version'")
    child = {k: v for k, v in os.environ.items() if not k.startswith("VETA_")}
    child.update(PYTHONPATH=ROOT, VETA_ENGINE_FIXTURE="1")
    if backend.name == "postgres":
        child["VETA_ENGINE_DSN"] = backend.dsn
    else:
        child.update(VETA_ENGINE_DB=backend.engine_db, VETA_ENGINE_LEDGER_DB=backend.ledger_db)
    proc = subprocess.run(
        [sys.executable, "-c", "import veta_engine.api"],
        cwd=str(tmp_path), env=child, capture_output=True, text=True, timeout=120,
    )
    assert proc.returncode != 0, "a newer schema must stop the process"
    last = proc.stderr.strip().splitlines()[-1]
    assert last.startswith("RuntimeError") and "schema" in last, last
    assert _sql(backend, f"SELECT value FROM {meta} WHERE key = 'schema_version'", fetch=True) == [("3",)]


# --------------------------------------------------------------------------- R15
def test_r15_saturation_oversize_and_body_limits(env):
    """Four dispatches may run at once (contract section 3: BoundedSemaphore(4)); a fifth is refused."""
    api = env.api
    infos = [env.info] + [_protocol(env.client) for _ in range(5)]
    cids = [_cid(f"r15-{i}") for i in range(6)]
    payloads = [_payload(info, cid) for info, cid in zip(infos, cids)]
    for cid, pay in zip(cids, payloads):
        approve_submit(env.client, cid, pay)
    assert _submit(env.client, payloads[0]).status_code == 200  # a finished command to replay later

    env.executor.block = True
    env.executor.max_blocked = 4  # a fifth dispatch that is wrongly admitted runs through, so the test fails fast
    running = [_start_submit(api, payloads[i]) for i in (1, 2, 3, 4)]
    try:
        deadline = time.monotonic() + 30
        while _effects(env.effects) < 5 and time.monotonic() < deadline:
            time.sleep(0.05)
        assert _effects(env.effects) == 5, "four dispatches should be running at once"

        refused = _submit(env.client, payloads[5])
        assert refused.status_code == 429, refused.text
        assert _detail(refused).startswith("saturated:"), refused.text
        assert _runs(env.backend, cids[5]) == []
        assert _approval_live(env.backend, cids[5]), "a saturated refusal must hand the approval back"

        replay = _submit(env.client, payloads[0])  # replays are never refused or counted
        assert replay.status_code == 200, replay.text

        too_long = _submit(env.client, _payload(infos[5], _cid("r15d"), "x" * 65537))
        assert too_long.status_code == 422, too_long.text
        big = _submit(env.client, _payload(infos[5], _cid("r15e"), "y" * 300_000))
        assert big.status_code == 413, big.text
        assert _effects(env.effects) == 5
    finally:
        env.executor.release.set()
        for thread, _out in running:
            thread.join(60)
    for _thread, out in running:
        assert out["response"].status_code == 200, out["response"].text

    env.executor.block = False
    retry = _submit(env.client, payloads[5])  # the slot came back and so did the approval
    assert retry.status_code == 200, retry.text
    assert _effects(env.effects) == 6


def test_r15_chunked_body_gets_411(env):
    response = env.client.post(
        SUBMIT,
        content=iter([b'{"task_key":', b'"x"}']),
        headers={**AUTH_HEADERS, "Content-Type": "application/json"},
    )
    assert response.status_code == 411, response.text


def test_p4_field_limits_and_digest_shape(env):
    info = env.info
    base = _payload(info, _cid("p4lim"), "echo ok")

    def submit_with(**changes):
        return _submit(env.client, {**base, **changes})

    assert submit_with(task_key="t" * 129).status_code == 422
    assert submit_with(command_id="c" * 129).status_code == 422
    assert submit_with(protocol_id="p" * 129).status_code == 422
    assert submit_with(protocol_digest="A" * 64).status_code == 422
    assert submit_with(protocol_digest="a" * 63).status_code == 422

    digest = content_digest(base)
    for url in (f"/engine/v1/commands/{_cid('p4lim')}/approval", f"/engine/v1/protocols/{info['protocol_id']}/approval"):
        for bad in ("abc", digest.upper(), digest[:-1], digest + "0", "g" * 64):
            response = env.client.post(url, json={"approved_digest": bad}, headers=AUTH_HEADERS)
            assert response.status_code == 422, (url, bad, response.text)

    edge = "c" * 128
    ok = env.client.post(f"/engine/v1/commands/{edge}/approval", json={"approved_digest": digest}, headers=AUTH_HEADERS)
    assert ok.status_code == 200, ok.text
    long_id = env.client.post(
        f"/engine/v1/commands/{'c' * 129}/approval", json={"approved_digest": digest}, headers=AUTH_HEADERS
    )
    assert long_id.status_code == 422, long_id.text
    assert _effects(env.effects) == 0


# --------------------------------------------------------------------------- D10 list order
def test_p4_list_returns_the_newest_runs_in_ascending_order(env):
    for i in range(5):
        stamp = f"2026-01-01T00:00:0{i}.000Z"
        _sql(
            env.backend,
            "INSERT INTO {runs} (run_id, command_id, workspace_id, state, started_at, updated_at) "
            "VALUES (?,?,?,?,?,?)",
            (f"run-order-{i}", f"cmd-order-{i}", WS, "unknown", stamp, stamp),
        )
    response = env.client.get("/api/ledger/runs?limit=3", headers=AUTH_HEADERS)
    assert response.status_code == 200, response.text
    assert [r["command_id"] for r in response.json()["runs"]] == ["cmd-order-2", "cmd-order-3", "cmd-order-4"]
    everything = env.client.get("/api/ledger/runs?limit=200", headers=AUTH_HEADERS).json()["runs"]
    assert [r["command_id"] for r in everything] == [f"cmd-order-{i}" for i in range(5)]


# --------------------------------------------------------------------------- D8 approve lock
def test_p4_protocol_approval_takes_the_claim_lock(env):
    api = env.api
    intake = env.client.post(
        "/engine/v1/projects/intake",
        json={
            "project_id": f"proj-lock-{uuid.uuid4().hex[:8]}",
            "title": "Lock project",
            "project_type": "software",
            "declared_intent": "Approve while the claim lock is held",
        },
        headers=AUTH_HEADERS,
    ).json()
    result = {}

    def approve():
        result["response"] = TestClient(api.app).post(
            f"/engine/v1/protocols/{intake['protocol_id']}/approval",
            json={"approved_digest": intake["protocol_digest"]},
            headers=AUTH_HEADERS,
        )

    api.engine_protocol._claim_lock.acquire()
    thread = threading.Thread(target=approve)
    try:
        thread.start()
        thread.join(1.0)
        assert thread.is_alive(), "approve_protocol saved a whole record without the claim lock"
    finally:
        api.engine_protocol._claim_lock.release()
    thread.join(30)
    assert result["response"].status_code == 200, result["response"].text


def test_p4_protocol_approval_needs_the_dispatcher_owner(env):
    api = env.api
    intake = env.client.post(
        "/engine/v1/projects/intake",
        json={
            "project_id": f"proj-owner-{uuid.uuid4().hex[:8]}",
            "title": "Owner project",
            "project_type": "software",
            "declared_intent": "Approve without the owner lock",
        },
        headers=AUTH_HEADERS,
    ).json()
    api.command_ledger.release_owner()
    response = env.client.post(
        f"/engine/v1/protocols/{intake['protocol_id']}/approval",
        json={"approved_digest": intake["protocol_digest"]},
        headers=AUTH_HEADERS,
    )
    assert response.status_code == 503, response.text
    assert _detail(response).startswith("owner_lost:"), response.text
    state = env.client.get(f"/engine/v1/protocols/{intake['protocol_id']}", headers=AUTH_HEADERS).json()["state"]
    assert state == "awaiting_approval"


# --------------------------------------------------------------------------- A5 digest vectors
_VECTORS = json.loads((Path(__file__).parent / "vectors" / "command_digest.json").read_text())["vectors"]


@pytest.mark.parametrize("vector", _VECTORS, ids=[f"v{i}" for i in range(len(_VECTORS))])
def test_p4_command_digest_matches_the_shared_vectors(vector):
    assert len(_VECTORS) == 8
    digest = command_content_sha256(
        vector["task_key"], vector["command"], vector["protocol_id"], vector["protocol_digest"]
    )
    assert digest == vector["sha256"]
