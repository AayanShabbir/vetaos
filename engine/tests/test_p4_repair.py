"""P4 repair: three defects the independent review reproduced on commit 976df20.

1. A changed command replayed against an `unknown` run must answer 400 approval_content_mismatch
   (contract 2.1: only the cancelled tombstone keeps its own answer).
2. Re-approval must not race a claim: a claim that commits while the approval write waits must still
   refuse the approval with 409 command_already_claimed and leave the consumed approval untouched.
3. A protocol-store OperationalError after the claim but before the adapter runs is a pre-execution
   failure: 503 store_unavailable, no run row, approval live, zero effects.
"""
import sqlite3
import threading
import time

import psycopg
import pytest
from fastapi.testclient import TestClient

from approval_support import AUTH_HEADERS, approve_submit, content_digest
from test_r_matrix import (  # noqa: F401  (env is a fixture)
    SUBMIT,
    WS,
    _approval,
    _approval_live,
    _cid,
    _detail,
    _effects,
    _payload,
    _runs,
    _sql,
    _submit,
    env,
)


def test_p4r_unknown_run_replay_with_changed_command_is_a_digest_mismatch(env):
    c1 = _cid("p4r-unk")
    payload = _payload(env.info, c1, "echo original")
    approve_submit(env.client, c1, payload)
    assert _submit(env.client, payload).status_code == 200
    _sql(
        env.backend,
        "UPDATE {runs} SET state = 'unknown', receipt_json = NULL, receipt_ref = NULL WHERE command_id = ?",
        (c1,),
    )

    same = _submit(env.client, payload)  # R07: the same content keeps the unknown answer
    assert same.status_code == 409, same.text
    assert _detail(same).startswith("outcome_unknown:"), same.text

    changed = _submit(env.client, _payload(env.info, c1, "echo CHANGED"))
    assert changed.status_code == 400, changed.text
    assert _detail(changed).startswith("approval_content_mismatch:"), changed.text
    assert "receipt" not in changed.json()
    assert [r[0] for r in _runs(env.backend, c1)] == ["unknown"]
    assert _effects(env.effects) == 1


def _hold_a_claim(backend, command_id, protocol_id):
    """Open a claim transaction by hand and leave it uncommitted. Returns (commit, rollback)."""
    now = time.time()
    stamp = "2026-01-01T00:00:00.000Z"
    if backend.name == "postgres":
        conn = psycopg.connect(backend.dsn)
        conn.execute(
            "INSERT INTO engine.engine_runs (run_id, command_id, workspace_id, protocol_id, task_key, state, "
            "started_at, updated_at, content_sha256) VALUES (%s,%s,%s,%s,%s,'running',%s,%s,%s)",
            ("run-held-1", command_id, WS, protocol_id, "context_repo_inventory", stamp, stamp, "d" * 64),
        )
        conn.execute(
            "UPDATE engine.command_approvals SET consumed_at = %s WHERE command_id = %s", (now, command_id)
        )
    else:
        conn = sqlite3.connect(backend.ledger_db, timeout=30, isolation_level=None)
        conn.execute("BEGIN IMMEDIATE")
        conn.execute(
            "INSERT INTO engine_runs (run_id, command_id, workspace_id, protocol_id, task_key, state, "
            "started_at, updated_at, content_sha256) VALUES (?,?,?,?,?,'running',?,?,?)",
            ("run-held-1", command_id, WS, protocol_id, "context_repo_inventory", stamp, stamp, "d" * 64),
        )
        conn.execute("UPDATE command_approvals SET consumed_at = ? WHERE command_id = ?", (now, command_id))

    def commit():
        conn.commit() if backend.name == "postgres" else conn.execute("COMMIT")
        conn.close()

    return commit


def test_p4r_reapprove_racing_a_claim_is_refused_and_leaves_the_consumed_approval(env):
    c1 = _cid("p4r-race")
    payload = _payload(env.info, c1, "echo original")
    approve_submit(env.client, c1, payload)
    before = _approval(env.backend, c1)
    assert before[0] is None

    commit = _hold_a_claim(env.backend, c1, env.info["protocol_id"])
    out = {}

    def reapprove():
        out["response"] = TestClient(env.api.app).post(
            f"/engine/v1/commands/{c1}/approval",
            json={"approved_digest": content_digest(_payload(env.info, c1, "echo CHANGED"))},
            headers=AUTH_HEADERS,
        )

    thread = threading.Thread(target=reapprove)
    thread.start()
    thread.join(1.0)
    commit()  # the claim commits while the approval write is waiting (or has just been refused)
    thread.join(60)
    assert not thread.is_alive()

    response = out["response"]
    assert response.status_code == 409, response.text
    assert _detail(response).startswith("command_already_claimed:"), response.text
    after = _approval(env.backend, c1)
    assert after[0] is not None, "the consumed approval was reset by a re-approval that lost the race"
    assert after[1] == before[1], "the approval digest was overwritten by a refused re-approval"


def test_p4r_protocol_store_error_before_the_adapter_is_store_unavailable(env, monkeypatch):
    c1 = _cid("p4r-store")
    payload = _payload(env.info, c1)
    approve_submit(env.client, c1, payload)

    store = env.api.store
    real_get = store.get
    calls = {"n": 0}

    def flaky(protocol_id):
        calls["n"] += 1
        if calls["n"] >= 2:  # call 1 is the route's own lookup; call 2 is execute_task, after the claim
            raise sqlite3.OperationalError("unable to open database file")
        return real_get(protocol_id)

    monkeypatch.setattr(store, "get", flaky)
    response = _submit(env.client, payload)
    monkeypatch.undo()

    assert response.status_code == 503, response.text
    assert _detail(response).startswith("store_unavailable:"), response.text
    assert "unable to open" not in response.text
    assert calls["n"] == 2
    assert _runs(env.backend, c1) == []
    assert _approval_live(env.backend, c1)
    assert _effects(env.effects) == 0

    again = _submit(env.client, payload)  # the approval came back, so the retry runs once
    assert again.status_code == 200, again.text
    assert _effects(env.effects) == 1
