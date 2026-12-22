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

    def run_task(self, protocol_record, task, attempt):
        with open(self.effects_file, "a") as handle:
            handle.write(task.task_key + "\n")
        self.entered.set()
        with self._mutex:
            hold = self.block and (self.max_blocked is None or self._blocked < self.max_blocked)
            self._blocked += 1 if hold else 0
        if hold:
            assert self.release.wait(60), "test never released the executor"
        return super().run_task(protocol_record, task, attempt)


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


# =========================================================================== P5
# Phase 06 R slice P5: adapter contract, state machine, project_task, confirmed cancel, get and
# reconcile routes. Contract sections 2, 3, 4 (R07-R11, R16-R18) and addendum A1, A3.
# R12 and R13 live in their own files and are called from here under their own names.
from test_r_config import reload_api, test_r13_fixture_off_refuses_new_dispatch_and_replays_finished_run  # noqa: E402,F401
from test_r_owner import (  # noqa: E402,F401
    pg_api,
    test_r12_pg_lost_lock_connection_gives_503_owner_lost,
    test_r12_second_process_cannot_take_over_a_running_row,
)

DEPENDENT = "architecture_spec_plan"  # successor of TASK in the default workflow
RUN_KEYS = {
    "run_id", "command_id", "state", "protocol_id", "task_key",
    "content_sha256", "started_at", "ended_at", "receipt_ref", "error_code",
}


def _exc(name):
    from veta_engine import executor

    return getattr(executor, name)


class _Step:
    """Script for one adapter call, in call order."""

    def __init__(self, hold_before=False, hold_after=False, raise_before=None, raise_after=None):
        self.hold_before, self.hold_after = hold_before, hold_after
        self.raise_before, self.raise_after = raise_before, raise_after
        self.entered = threading.Event()
        self.go_before = threading.Event()
        self.effect = threading.Event()
        self.go_after = threading.Event()


class _Fault(MockExecutor):
    """Counting adapter with scripted faults, a cancel hook and a read-back."""

    def __init__(self, effects_file, steps=None, cancel_answer="not_confirmed"):
        super().__init__()
        self.effects_file = str(effects_file)
        self.steps = list(steps or [])
        self.cancel_answer = cancel_answer
        self.cancel_calls = []
        self.latched = set()
        self.attempts = []
        self.edit_receipt = None
        self.readback_value = None
        self._calls = 0
        self._mutex = threading.Lock()

    def run_task(self, protocol_record, task, attempt):
        with self._mutex:
            index, self._calls = self._calls, self._calls + 1
            self.attempts.append(attempt)
        step = self.steps[index] if index < len(self.steps) else _Step()
        step.entered.set()
        if step.hold_before:
            assert step.go_before.wait(60), "test never released the adapter before the effect"
        if attempt.attempt_id in self.latched:
            raise _exc("AdapterRejected")("cancel latched before the effect")
        if step.raise_before is not None:
            raise step.raise_before
        with open(self.effects_file, "a") as handle:
            handle.write(task.task_key + "\n")
        step.effect.set()
        if step.hold_after:
            assert step.go_after.wait(60), "test never released the adapter after the effect"
        if step.raise_after is not None:
            raise step.raise_after
        receipt = super().run_task(protocol_record, task, attempt)
        return self.edit_receipt(receipt) if self.edit_receipt else receipt

    def cancel(self, attempt_id):
        self.cancel_calls.append(attempt_id)
        if self.cancel_answer == "stopped_no_effect":
            self.latched.add(attempt_id)
        return self.cancel_answer

    def readback(self, attempt_id):
        return self.readback_value


def _use(env, **kwargs):
    steps = kwargs.pop("steps", None)
    fault = _Fault(env.effects, steps=steps, **kwargs)
    env.api.engine_protocol.executor = fault
    return fault


def _restart(env, executor=None):
    api = env.api
    api.command_ledger.release_owner()
    importlib.reload(api)
    if executor is not None:
        api.engine_protocol.executor = executor
    return TestClient(api.app)


def _approved(env, prefix, task_key=TASK, info=None):
    command_id = _cid(prefix)
    payload = {**_payload(info or env.info, command_id), "task_key": task_key}
    approve_submit(env.client, command_id, payload)
    return command_id, payload


def _run_id(backend, command_id):
    return _sql(backend, "SELECT run_id FROM {runs} WHERE command_id = ?", (command_id,), fetch=True)[0][0]


def _error(backend, command_id):
    return _sql(backend, "SELECT error_text FROM {runs} WHERE command_id = ?", (command_id,), fetch=True)[0][0]


def _count_events(backend, command_id, event_type):
    return _sql(
        backend,
        "SELECT COUNT(*) FROM {events} WHERE event_type = ? AND run_id IN "
        "(SELECT run_id FROM {runs} WHERE command_id = ?)",
        (event_type, command_id),
        fetch=True,
    )[0][0]


def _task(client, info, task_key=TASK):
    response = client.get(f"/engine/v1/protocols/{info['protocol_id']}", headers=AUTH_HEADERS)
    assert response.status_code == 200, response.text
    return next(t for t in response.json()["tasks"] if t["task_key"] == task_key)


def _reconcile(client, command_id, run_id, verdict, evidence="checked the effect file", headers=AUTH_HEADERS):
    return client.post(
        f"/engine/v1/commands/{command_id}/reconcile",
        json={"verdict": verdict, "evidence": evidence, "expected_run_id": run_id},
        headers=headers,
    )


def _cancel(client, command_id, headers=AUTH_HEADERS):
    return client.post(f"/engine/v1/commands/{command_id}/cancel", headers=headers)


def _make_unknown(env, prefix="unk", info=None):
    """A run that finished with an unknown outcome on a fresh task state."""
    command_id, payload = _approved(env, prefix, info=info)
    _use(env, steps=[_Step(raise_after=RuntimeError("lost the connection"))])
    response = _submit(env.client, payload)
    assert response.status_code == 409, response.text
    return command_id, payload, _run_id(env.backend, command_id)


# --------------------------------------------------------------------------- R16 (first failing)
@pytest.mark.parametrize(
    "fault, expected_error",
    [
        (lambda: RuntimeError("secret-internal-detail"), "RuntimeError"),
        (lambda: _exc("AdapterTimeout")("deadline passed"), "adapter_timeout"),
        (lambda: _exc("AdapterUnknown")("adapter lost track"), "adapter_unknown"),
    ],
    ids=["untyped", "timeout", "unknown"],
)
def test_r16a_error_after_the_effect_is_unknown_and_the_task_stays_running(env, fault, expected_error):
    c1, p1 = _approved(env, "r16a")
    c2, p2 = _approved(env, "r16a2")
    _use(env, steps=[_Step(raise_after=fault())])

    response = _submit(env.client, p1)
    assert response.status_code == 409, response.text
    assert _detail(response).startswith("outcome_unknown"), response.text
    assert "secret-internal-detail" not in response.text
    assert [r[0] for r in _runs(env.backend, c1)] == ["unknown"]
    assert _error(env.backend, c1) == expected_error
    assert _task(env.client, env.info)["status"] == "running"
    assert _effects(env.effects) == 1

    again = _submit(env.client, p1)
    assert again.status_code == 409 and _detail(again).startswith("outcome_unknown"), again.text
    other = _submit(env.client, p2)
    assert other.status_code == 409 and _detail(other).startswith("unresolved_attempt"), other.text
    assert _runs(env.backend, c2) == [] and _approval_live(env.backend, c2)
    assert _effects(env.effects) == 1


def test_r16b_adapter_rejected_fails_the_run_resets_the_task_and_a_new_command_runs(env):
    c1, p1 = _approved(env, "r16b")
    c2, p2 = _approved(env, "r16b2")
    _use(env, steps=[_Step(raise_before=_exc("AdapterRejected")("refused before any effect"))])

    response = _submit(env.client, p1)
    assert response.status_code == 502, response.text
    assert _detail(response).startswith("adapter_rejected"), response.text
    assert [r[0] for r in _runs(env.backend, c1)] == ["failed"]
    assert _error(env.backend, c1) == "adapter_rejected"
    assert _task(env.client, env.info)["status"] == "pending"
    assert _effects(env.effects) == 0

    second = _submit(env.client, p2)
    assert second.status_code == 200, second.text
    assert [r[0] for r in _runs(env.backend, c2)] == ["succeeded"]
    assert _effects(env.effects) == 1


# --------------------------------------------------------------------------- R07
def test_r07_crash_after_the_claim_before_the_effect_leaves_unknown_and_blocks_the_task(env):
    c1, p1 = _approved(env, "r07a")
    c2, p2 = _approved(env, "r07b")
    _use(env, steps=[_Step(raise_before=_Crash("process died before the effect"))])
    with pytest.raises(_Crash):
        _submit(env.client, p1)
    assert [r[0] for r in _runs(env.backend, c1)] == ["running"]

    client = _restart(env, _Fault(env.effects))
    assert [r[0] for r in _runs(env.backend, c1)] == ["unknown"]
    assert _approval(env.backend, c1)[0] is not None  # consumed, never restored
    first = _submit(client, p1)
    assert first.status_code == 409 and _detail(first).startswith("outcome_unknown"), first.text
    second = _submit(client, p2)
    assert second.status_code == 409 and _detail(second).startswith("unresolved_attempt"), second.text
    assert _runs(env.backend, c2) == [] and _approval_live(env.backend, c2)
    assert _effects(env.effects) == 0


# --------------------------------------------------------------------------- R08
def test_r08_crash_after_the_effect_reconciles_once_and_moves_the_task(env):
    c1, p1 = _approved(env, "r08")
    _use(env, steps=[_Step(raise_after=_Crash("process died after the effect"))])
    with pytest.raises(_Crash):
        _submit(env.client, p1)
    run_id = _run_id(env.backend, c1)

    client = _restart(env, _Fault(env.effects))
    assert [r[0] for r in _runs(env.backend, c1)] == ["unknown"]
    before = _sql(env.backend, "SELECT lease_epoch FROM {runs} WHERE command_id = ?", (c1,), fetch=True)[0][0]
    blocked = _submit(client, p1)
    assert blocked.status_code == 409 and _detail(blocked).startswith("outcome_unknown"), blocked.text
    assert _task(client, env.info)["status"] == "running"

    first = _reconcile(client, c1, run_id, "succeeded")
    second = _reconcile(client, c1, run_id, "succeeded")
    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text
    assert first.json()["run"]["state"] == "succeeded"
    row = _sql(
        env.backend,
        "SELECT state, lease_epoch, ended_at, receipt_ref, receipt_json FROM {runs} WHERE command_id = ?",
        (c1,),
        fetch=True,
    )[0]
    assert row[0] == "succeeded" and row[1] == before + 1 and row[2] is not None
    assert row[3] is None and row[4] is None
    assert _count_events(env.backend, c1, "reconciled") == 1
    task = _task(client, env.info)
    assert task["status"] == "succeeded" and task["result"] is None
    assert _effects(env.effects) == 1


# --------------------------------------------------------------------------- R09
def test_r09_cancel_before_any_claim_is_a_tombstone_and_the_approval_survives(env):
    c1, p1 = _approved(env, "r09")
    _use(env)
    cancel = _cancel(env.client, c1)
    assert cancel.status_code == 200, cancel.text
    assert cancel.json()["status"] == "cancelled"
    response = _submit(env.client, p1)
    assert response.status_code == 409 and _detail(response).startswith("command_cancelled"), response.text
    assert [r[0] for r in _runs(env.backend, c1)] == ["cancelled"]
    assert _approval_live(env.backend, c1)
    assert _effects(env.effects) == 0


# --------------------------------------------------------------------------- R10
def test_r10a_cancel_not_confirmed_keeps_stopping_and_a_valid_receipt_wins(env):
    c1, p1 = _approved(env, "r10a")
    step = _Step(hold_before=True)
    fault = _use(env, steps=[step], cancel_answer="not_confirmed")
    thread, out = _start_submit(env.api, p1)
    assert step.entered.wait(30)

    cancel = _cancel(env.client, c1)
    assert cancel.status_code == 202, cancel.text
    assert cancel.json()["status"] == "stopping"
    assert _sql(env.backend, "SELECT state, lease_epoch FROM {runs} WHERE command_id = ?", (c1,), fetch=True) == [
        ("stopping", 0)
    ]
    assert _cancel(env.client, c1).status_code == 202  # repeat is idempotent
    assert fault.cancel_calls and set(fault.cancel_calls) == {_run_id(env.backend, c1)}

    step.go_before.set()
    thread.join(60)
    assert out["response"].status_code == 200, out["response"].text
    assert [r[0] for r in _runs(env.backend, c1)] == ["succeeded"]
    assert _task(env.client, env.info)["status"] == "succeeded"
    assert _effects(env.effects) == 1
    late = _cancel(env.client, c1)
    assert late.status_code == 409 and _detail(late).startswith("CommandNotCancellable"), late.text


def test_r10b_confirmed_cancel_ends_cancelled_and_resets_the_task(env):
    c1, p1 = _approved(env, "r10b")
    step = _Step(hold_before=True)
    fault = _use(env, steps=[step], cancel_answer="stopped_no_effect")
    thread, out = _start_submit(env.api, p1)
    assert step.entered.wait(30)

    cancel = _cancel(env.client, c1)
    assert cancel.status_code == 200, cancel.text
    assert cancel.json()["status"] == "cancelled"
    assert _sql(env.backend, "SELECT state, lease_epoch FROM {runs} WHERE command_id = ?", (c1,), fetch=True) == [
        ("cancelled", 1)
    ]
    assert fault.cancel_calls == [_run_id(env.backend, c1)]
    assert _task(env.client, env.info)["status"] == "pending"

    step.go_before.set()
    thread.join(60)
    assert out["response"].status_code == 409, out["response"].text
    assert _detail(out["response"]).startswith("command_cancelled"), out["response"].text
    assert [r[0] for r in _runs(env.backend, c1)] == ["cancelled"]
    assert _task(env.client, env.info)["status"] == "pending"
    assert _effects(env.effects) == 0


# --------------------------------------------------------------------------- R11 (A1 defect)
def test_r11_a_stale_owner_finishing_late_cannot_make_the_task_succeed(env):
    c1, p1 = _approved(env, "r11")
    c2, p2 = _approved(env, "r11dep", task_key=DEPENDENT)
    step = _Step(hold_after=True)
    _use(env, steps=[step])
    thread, out = _start_submit(env.api, p1)
    assert step.effect.wait(30)

    env.api.command_ledger.release_owner()
    ledger_b = env.backend.make_ledger()
    try:
        epoch = ledger_b.acquire_owner("owner-b")
        ledger_b.rehydrate(owner_epoch=epoch)
        assert [r[0] for r in _runs(env.backend, c1)] == ["unknown"]
        step.go_after.set()
        thread.join(60)
    finally:
        ledger_b.release_owner()

    assert out["response"].status_code == 409, out["response"].text
    assert _detail(out["response"]).startswith("outcome_unknown"), out["response"].text
    row = _sql(env.backend, "SELECT state, receipt_json FROM {runs} WHERE command_id = ?", (c1,), fetch=True)
    assert row == [("unknown", None)]
    assert _task(env.client, env.info)["status"] == "running"
    assert _effects(env.effects) == 1

    dependent = _submit(env.client, p2)
    assert dependent.status_code >= 400, dependent.text
    assert _runs(env.backend, c2) == []
    assert _effects(env.effects) == 1


# --------------------------------------------------------------------------- R17 (A1)
def test_r17_crash_after_the_outcome_before_the_task_update_heals_at_startup(env):
    c1, p1 = _approved(env, "r17")
    c2, p2 = _approved(env, "r17dep", task_key=DEPENDENT)
    _use(env)

    def die(*args, **kwargs):
        raise _Crash("process died before the task projection")

    env.api.engine_protocol.project_task = die
    with pytest.raises(_Crash):
        _submit(env.client, p1)
    assert [r[0] for r in _runs(env.backend, c1)] == ["succeeded"]
    assert _task(env.client, env.info)["status"] == "running"

    client = _restart(env, _Fault(env.effects))
    assert _task(client, env.info)["status"] == "succeeded"
    dependent = _submit(client, p2)
    assert dependent.status_code == 200, dependent.text
    assert open(env.effects).read().split().count(TASK) == 1


# --------------------------------------------------------------------------- R18 (A1)
def test_r18_a_cancelled_attempt_returning_late_cannot_disturb_the_next_command(env):
    c1, p1 = _approved(env, "r18a")
    c2, p2 = _approved(env, "r18b")
    c3, p3 = _approved(env, "r18c")
    late, running = _Step(hold_before=True), _Step(hold_after=True)
    _use(env, steps=[late, running], cancel_answer="stopped_no_effect")

    t1, out1 = _start_submit(env.api, p1)
    assert late.entered.wait(30)
    assert _cancel(env.client, c1).status_code == 200
    assert _task(env.client, env.info)["status"] == "pending"

    t2, out2 = _start_submit(env.api, p2)
    assert running.effect.wait(30)
    late.go_before.set()  # c1's adapter thread returns late
    t1.join(60)
    assert out1["response"].status_code == 409, out1["response"].text
    assert _task(env.client, env.info)["status"] == "running"

    third = _submit(env.client, p3)
    assert third.status_code == 409 and _detail(third).startswith("unresolved_attempt"), third.text
    assert _runs(env.backend, c3) == [] and _approval_live(env.backend, c3)

    running.go_after.set()
    t2.join(60)
    assert out2["response"].status_code == 200, out2["response"].text
    assert [r[0] for r in _runs(env.backend, c1)] == ["cancelled"]
    assert [r[0] for r in _runs(env.backend, c2)] == ["succeeded"]
    assert _task(env.client, env.info)["status"] == "succeeded"
    assert _effects(env.effects) == 1


# --------------------------------------------------------------------------- race (Root, section 14)
def test_p5_two_different_approved_commands_race_on_one_task_and_the_effect_happens_once(env):
    c1, p1 = _approved(env, "race-a")
    c2, p2 = _approved(env, "race-b")
    step = _Step(hold_after=True)
    _use(env, steps=[step])
    barrier = threading.Barrier(2)
    results = {}

    def hit(name, payload):
        barrier.wait()
        results[name] = TestClient(env.api.app).post(SUBMIT, json=payload, headers=AUTH_HEADERS)

    threads = [threading.Thread(target=hit, args=(c, p)) for c, p in ((c1, p1), (c2, p2))]
    for thread in threads:
        thread.start()
    deadline = time.monotonic() + 30
    while len(results) < 1 and time.monotonic() < deadline:
        time.sleep(0.02)
    step.go_after.set()  # the loser answered while the winner still held the task
    for thread in threads:
        thread.join(60)

    codes = sorted(r.status_code for r in results.values())
    assert codes == [200, 409], {k: v.text for k, v in results.items()}
    loser = next(r for r in results.values() if r.status_code == 409)
    assert _detail(loser).startswith("unresolved_attempt"), loser.text
    assert _effects(env.effects) == 1
    states = [r[0] for c in (c1, c2) for r in _runs(env.backend, c)]
    assert states == ["succeeded"]


# --------------------------------------------------------------------------- get route
def test_p5_get_command_returns_the_run_and_a_readback_only_for_stopping_or_unknown(env):
    c1, p1 = _approved(env, "get")
    fault = _use(env)
    fault.readback_value = {"status": "succeeded"}
    assert _submit(env.client, p1).status_code == 200
    got = env.client.get(f"/engine/v1/commands/{c1}", headers=AUTH_HEADERS)
    assert got.status_code == 200, got.text
    body = got.json()
    assert set(body) == {"run", "readback"} and body["readback"] is None
    run = body["run"]
    assert set(run) == RUN_KEYS
    assert run["state"] == "succeeded" and run["command_id"] == c1
    assert run["protocol_id"] == env.info["protocol_id"] and run["task_key"] == TASK
    assert run["content_sha256"] == content_digest(_payload(env.info, c1))
    assert run["receipt_ref"] == run["run_id"] and run["error_code"] is None
    assert run["started_at"] and run["ended_at"]

    other = _protocol(env.client)
    c2, p2 = _approved(env, "get2", info=other)
    _use(env, steps=[_Step(raise_after=RuntimeError("lost"))]).readback_value = {"status": "succeeded"}
    assert _submit(env.client, p2).status_code == 409
    unknown = env.client.get(f"/engine/v1/commands/{c2}", headers=AUTH_HEADERS).json()
    assert unknown["run"]["state"] == "unknown" and unknown["run"]["error_code"] == "RuntimeError"
    assert unknown["readback"] == {"status": "succeeded"}

    assert env.client.get("/engine/v1/commands/no-such-command", headers=AUTH_HEADERS).status_code == 404
    assert env.client.get(f"/engine/v1/commands/{c1}", headers=WS_B_HEADERS).status_code == 404


# --------------------------------------------------------------------------- reconcile route
def test_p5_reconcile_rules(env):
    c1, p1, run_id = _make_unknown(env, "rec")
    before = _sql(env.backend, "SELECT lease_epoch FROM {runs} WHERE command_id = ?", (c1,), fetch=True)[0][0]

    assert _reconcile(env.client, c1, run_id, "failed", headers=ENGINEER_HEADERS).status_code == 403
    for bad in (
        {"verdict": "succeeded", "evidence": "   ", "expected_run_id": run_id},
        {"verdict": "succeeded", "evidence": "x" * 4097, "expected_run_id": run_id},
        {"verdict": "maybe", "evidence": "looked", "expected_run_id": run_id},
        {"verdict": "succeeded", "evidence": "looked"},
    ):
        response = env.client.post(f"/engine/v1/commands/{c1}/reconcile", json=bad, headers=AUTH_HEADERS)
        assert response.status_code == 422, (bad, response.text)
    assert _reconcile(env.client, c1, "run-stale", "failed").status_code == 409
    assert _reconcile(env.client, c1, run_id, "failed", headers=WS_B_HEADERS).status_code == 404
    assert [r[0] for r in _runs(env.backend, c1)] == ["unknown"]

    evidence = "é" * 2048  # 4096 bytes: the limit is in bytes and this is exactly on it
    first = _reconcile(env.client, c1, run_id, "failed", evidence)
    assert first.status_code == 200, first.text
    assert first.json()["run"]["state"] == "failed"
    assert _reconcile(env.client, c1, run_id, "failed", evidence).status_code == 200
    assert _reconcile(env.client, c1, run_id, "succeeded").status_code == 409
    assert _reconcile(env.client, c1, run_id, "not_applied").status_code == 409

    row = _sql(env.backend, "SELECT state, lease_epoch, ended_at, receipt_ref FROM {runs} WHERE command_id = ?", (c1,), fetch=True)[0]
    assert row[0] == "failed" and row[1] == before + 1 and row[2] is not None and row[3] is None
    events = _sql(
        env.backend,
        "SELECT sequence_no, payload_json FROM {events} WHERE run_id = ? ORDER BY sequence_no",
        (run_id,),
        fetch=True,
    )
    assert [e[0] for e in events] == list(range(1, len(events) + 1))
    assert sum(1 for e in events if json.loads(e[1] or "{}").get("verdict") == "failed") == 1
    last = json.loads(events[-1][1])
    assert last["verdict"] == "failed" and last["evidence"] == evidence and last["actor"]
    assert _task(env.client, env.info)["status"] == "failed"

    c0, p0 = _approved(env, "rec-done", info=_protocol(env.client))
    _use(env)
    assert _submit(env.client, p0).status_code == 200
    done = _reconcile(env.client, c0, _run_id(env.backend, c0), "succeeded")
    assert done.status_code == 409, done.text


def test_p5_reconcile_not_applied_stores_failed_resets_the_task_and_allows_a_retry(env):
    c1, p1, run_id = _make_unknown(env, "recna")
    c2, p2 = _approved(env, "recna2")
    assert _submit(env.client, p2).status_code == 409  # blocked while unresolved
    response = _reconcile(env.client, c1, run_id, "not_applied")
    assert response.status_code == 200, response.text
    assert _error(env.backend, c1) == "reconciled_not_applied"
    assert [r[0] for r in _runs(env.backend, c1)] == ["failed"]
    assert _task(env.client, env.info)["status"] == "pending"
    _use(env)
    retry = _submit(env.client, p2)
    assert retry.status_code == 200, retry.text
    assert _task(env.client, env.info)["status"] == "succeeded"


def test_p5_repeating_a_reconcile_verdict_reapplies_the_task_step(env):
    c1, p1, run_id = _make_unknown(env, "recheal")
    real = env.api.engine_protocol.project_task

    def die(*args, **kwargs):
        raise _Crash("process died between the ledger and the task store")

    env.api.engine_protocol.project_task = die
    with pytest.raises(_Crash):
        _reconcile(env.client, c1, run_id, "succeeded")
    assert [r[0] for r in _runs(env.backend, c1)] == ["succeeded"]
    assert _task(env.client, env.info)["status"] == "running"
    env.api.engine_protocol.project_task = real
    again = _reconcile(env.client, c1, run_id, "succeeded")
    assert again.status_code == 200, again.text
    assert _task(env.client, env.info)["status"] == "succeeded"
    assert _count_events(env.backend, c1, "reconciled") == 1


# --------------------------------------------------------------------------- project_task table
def test_p5_a_failed_receipt_marks_the_run_and_the_task_failed(env):
    c1, p1 = _approved(env, "failrec")
    c2, p2 = _approved(env, "failrec2")
    fault = _use(env)
    fault.edit_receipt = lambda r: {**r, "status": "failed", "exit_code": 1}
    response = _submit(env.client, p1)
    assert response.status_code == 200, response.text
    assert response.json()["receipt"]["status"] == "failed"
    assert [r[0] for r in _runs(env.backend, c1)] == ["failed"]
    assert _task(env.client, env.info)["status"] == "failed"
    retry = _submit(env.client, p2)
    assert retry.status_code == 400, retry.text
    assert _effects(env.effects) == 1


# --------------------------------------------------------------------------- A3 receipts
_BAD_RECEIPTS = {
    "missing_output": lambda r: {k: v for k, v in r.items() if k != "output"},
    "missing_cost": lambda r: {k: v for k, v in r.items() if k != "cost_usd"},
    "wrong_run_id": lambda r: {**r, "run_id": "someone-else"},
    "bad_status": lambda r: {**r, "status": "done"},
    "negative_cost": lambda r: {**r, "cost_usd": -1.0},
    "infinite_cost": lambda r: {**r, "cost_usd": float("inf")},
    "string_cost": lambda r: {**r, "cost_usd": "0.1"},
    "bool_cost": lambda r: {**r, "cost_usd": True},
    "non_string_output": lambda r: {**r, "output": 5},
    "not_a_dict": lambda r: ["succeeded"],
}


@pytest.mark.parametrize("name", sorted(_BAD_RECEIPTS))
def test_p5_a_malformed_receipt_is_unknown_and_stores_no_receipt(env, name):
    c1, p1 = _approved(env, "bad")
    fault = _use(env)
    fault.edit_receipt = _BAD_RECEIPTS[name]
    response = _submit(env.client, p1)
    assert response.status_code == 409, response.text
    assert _detail(response).startswith("outcome_unknown"), response.text
    row = _sql(env.backend, "SELECT state, receipt_json, receipt_ref, error_text FROM {runs} WHERE command_id = ?", (c1,), fetch=True)
    assert row == [("unknown", None, None, "malformed_receipt")]
    assert _task(env.client, env.info)["status"] == "running"
    assert _effects(env.effects) == 1


def test_p5_an_extra_receipt_key_is_stored_and_changes_nothing(env):
    c1, p1 = _approved(env, "extra")
    _use(env).edit_receipt = lambda r: {**r, "vendor_trace": {"id": 7}, "cost_usd": None}
    response = _submit(env.client, p1)
    assert response.status_code == 200, response.text
    receipt = response.json()["receipt"]
    assert receipt["vendor_trace"] == {"id": 7} and receipt["cost_usd"] is None
    assert [r[0] for r in _runs(env.backend, c1)] == ["succeeded"]
    assert _task(env.client, env.info)["result"]["vendor_trace"] == {"id": 7}


def test_p5_output_and_receipt_size_limits_and_the_cost_flag(env):
    c1, p1 = _approved(env, "limits")
    original = "€" * 30000  # 3 bytes each: the cut must land on a character boundary
    _use(env).edit_receipt = lambda r: {**r, "output": original, "cost_usd": 0.5, "blob": "x" * 300000}
    response = _submit(env.client, p1)
    assert response.status_code == 200, response.text
    receipt = response.json()["receipt"]
    assert receipt["output_truncated"] is True and receipt["output"] == "€" * 21845
    assert receipt["cost_cap_exceeded"] is True and receipt["cost_usd"] == 0.5
    assert receipt["receipt_truncated"] is True and "blob" not in receipt
    assert receipt["status"] == "succeeded" and receipt["run_id"] == _run_id(env.backend, c1)
    stored = _sql(env.backend, "SELECT receipt_json FROM {runs} WHERE command_id = ?", (c1,), fetch=True)[0][0]
    assert len(stored.encode("utf-8")) <= 262144
    assert [r[0] for r in _runs(env.backend, c1)] == ["succeeded"]


# --------------------------------------------------------------------------- attempt and dispatched event
def test_p5_the_adapter_gets_an_attempt_and_the_claim_records_a_dispatched_event(env):
    import socket

    c1, p1 = _approved(env, "attempt")
    fault = _use(env)
    response = _submit(env.client, p1)
    assert response.status_code == 200, response.text
    run_id = _run_id(env.backend, c1)
    (attempt,) = fault.attempts
    assert attempt.attempt_id == run_id
    assert attempt.host == socket.gethostname()
    assert (attempt.adapter.name, attempt.adapter.version) == ("mock", "1")
    assert (attempt.timeout_s, attempt.output_max_bytes, attempt.cost_max_usd) == (600.0, 65536, 0.0)
    assert response.json()["receipt"]["run_id"] == run_id
    events = _sql(
        env.backend,
        "SELECT sequence_no, payload_json FROM {events} WHERE run_id = ? AND event_type = 'dispatched'",
        (run_id,),
        fetch=True,
    )
    assert len(events) == 1 and events[0][0] == 1
    assert json.loads(events[0][1]) == {"adapter": "mock", "version": "1", "host": socket.gethostname()}


def test_p5_mock_cancel_latches_a_not_started_attempt_and_readback_is_empty():
    from types import SimpleNamespace

    mock = MockExecutor()
    record = SimpleNamespace(protocol_id="p", protocol_digest="d", project_id="j")
    task = SimpleNamespace(task_key="t", accountable_role="r")
    attempt = _exc("Attempt")(attempt_id="a1", host="h", adapter=mock.identity)
    assert mock.cancel("a1") == "stopped_no_effect"
    with pytest.raises(_exc("AdapterRejected")):
        mock.run_task(record, task, attempt)
    assert mock.executed_runs == []
    assert mock.readback("a1") is None
    other = _exc("Attempt")(attempt_id="a2", host="h", adapter=mock.identity)
    assert mock.run_task(record, task, other)["run_id"] == "a2"
    assert issubclass(_exc("AdapterTimeout"), _exc("AdapterUnknown"))
    assert not issubclass(_exc("AdapterError"), _exc("PreExecutionValidationError"))
    assert issubclass(_exc("AdapterRejected"), _exc("AdapterError"))
    assert issubclass(_exc("AdapterError"), Exception)


# --------------------------------------------------------------------------- D15
def test_p5_append_event_never_rewrites_a_terminal_state(backend):
    ledger = backend.make_ledger()
    ledger.approve_command("c-d15", "sha-d15", "aayan", WS)
    run, receipt, _ = ledger.run_command(
        "c-d15",
        WS,
        lambda run_id: {"run_id": run_id, "status": "succeeded"},
        content_sha256="sha-d15",
        protocol_id="proto-d15",
        task_key=TASK,
    )
    assert run["state"] == "succeeded"
    ledger.append_event(run["run_id"], 1, run["lease_epoch"], "late_note", state="running")
    assert backend.run_rows("c-d15", ["state"]) == [("succeeded",)]
