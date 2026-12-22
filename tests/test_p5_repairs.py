"""P5 repairs after review 2 (Root ruling, DISPATCH-CONTRACT-V3 section 14, last bullet).

1. A plain ProtocolValidationError raised by an adapter after dispatch is an unknown outcome (409, no raw text).
2. Startup projection looks only at tasks whose stored status is RUNNING (addendum A1).
3. A pre-execution refusal while the run is `stopping` ends the run `cancelled`, approval stays consumed (contract 2).
4. GET /engine/v1/commands/{id} readback is null or exactly {"status": <string>} (contract 3).
"""
import pytest

from approval_support import AUTH_HEADERS
from test_r_matrix import (  # noqa: F401  (fixtures and helpers of the R matrix)
    DEPENDENT,
    _Fault,
    _Step,
    _approval,
    _approval_live,
    _approved,
    _detail,
    _effects,
    _make_unknown,
    _restart,
    _runs,
    _sql,
    _submit,
    _task,
    _use,
    env,
)

SECRET = "secret-adapter-detail"


def _whole_run_row_text(backend, command_id):
    rows = _sql(backend, "SELECT * FROM {runs} WHERE command_id = ?", (command_id,), fetch=True)
    events = _sql(
        backend,
        "SELECT payload_json FROM {events} WHERE run_id IN (SELECT run_id FROM {runs} WHERE command_id = ?)",
        (command_id,),
        fetch=True,
    )
    return repr(rows) + repr(events)


# --------------------------------------------------------------------------- repair 1
def test_repair1_plain_protocol_validation_error_after_the_effect_is_unknown_without_raw_text(env):
    from veta_engine.protocol import ProtocolValidationError

    c1, p1 = _approved(env, "rep1")
    _use(env, steps=[_Step(raise_after=ProtocolValidationError(SECRET))])
    response = _submit(env.client, p1)
    assert response.status_code == 409, response.text
    assert _detail(response).startswith("outcome_unknown"), response.text
    assert SECRET not in response.text
    assert [r[0] for r in _runs(env.backend, c1)] == ["unknown"]
    assert SECRET not in _whole_run_row_text(env.backend, c1)
    assert _task(env.client, env.info)["status"] == "running"
    assert _effects(env.effects) == 1


def test_repair1_guard_refusal_before_the_adapter_still_answers_400_and_releases_the_claim(env):
    c2, p2 = _approved(env, "rep1dep", task_key=DEPENDENT)  # predecessor not succeeded
    _use(env)
    response = _submit(env.client, p2)
    assert response.status_code == 400, response.text
    assert "Unmet dependencies" in response.text
    assert _runs(env.backend, c2) == [] and _approval_live(env.backend, c2)
    assert _effects(env.effects) == 0


# --------------------------------------------------------------------------- repair 2
def test_repair2_startup_does_not_turn_a_pending_task_with_a_legacy_failed_run_into_failed(env):
    # before P5 any executor error stored `failed` with raw text and reset the task to pending
    from veta_engine.executor import AdapterRejected

    c1, p1 = _approved(env, "rep2")
    _use(env, steps=[_Step(raise_before=AdapterRejected("x"))])
    assert _submit(env.client, p1).status_code == 502
    _sql(env.backend, "UPDATE {runs} SET error_text = ? WHERE command_id = ?", ("executor crashed", c1))
    assert _task(env.client, env.info)["status"] == "pending"

    client = _restart(env, _Fault(env.effects))
    assert _task(client, env.info)["status"] == "pending"
    c2, p2 = _approved(env, "rep2b")
    assert _submit(client, p2).status_code == 200, "the free task must still be retryable"
    assert _effects(env.effects) == 1


def test_repair2_startup_still_heals_a_running_task_whose_run_succeeded(env):
    c1, p1 = _approved(env, "rep2heal")
    _use(env)

    class _Died(BaseException):
        pass

    def die(*args, **kwargs):
        raise _Died()

    env.api.engine_protocol.project_task = die
    with pytest.raises(_Died):
        _submit(env.client, p1)
    assert _task(env.client, env.info)["status"] == "running"
    client = _restart(env, _Fault(env.effects))
    assert _task(client, env.info)["status"] == "succeeded"


# --------------------------------------------------------------------------- repair 3
@pytest.mark.parametrize("refusal", ["saturated", "pre_execution"])
def test_repair3_pre_execution_refusal_while_stopping_ends_cancelled(env, refusal):
    from veta_engine.executor import Saturated
    from veta_engine.protocol import PreExecutionValidationError

    c1, p1 = _approved(env, "rep3")
    c2, p2 = _approved(env, "rep3b")
    _use(env)

    def refuse(protocol_id, task_key, attempt=None):
        env.api.command_ledger.cancel_command(c1, "ws-vetaos-2026")  # running -> stopping
        raise (Saturated("full") if refusal == "saturated" else PreExecutionValidationError("not now"))

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(env.api, "_execute_with_executor", refuse)
        response = _submit(env.client, p1)
    assert response.status_code == 409, response.text
    assert _detail(response).startswith("command_cancelled"), response.text
    assert [r[0] for r in _runs(env.backend, c1)] == ["cancelled"]
    assert _approval(env.backend, c1)[0] is not None  # consumed, never restored
    assert _task(env.client, env.info)["status"] == "pending"
    assert _effects(env.effects) == 0

    second = _submit(env.client, p2)
    assert second.status_code == 200, second.text
    assert [r[0] for r in _runs(env.backend, c2)] == ["succeeded"]
    assert _effects(env.effects) == 1


# --------------------------------------------------------------------------- repair 4
@pytest.mark.parametrize(
    "stored, expected",
    [
        ({"status": "succeeded", "raw_log": "SECRET-LOG", "token": "t"}, {"status": "succeeded"}),
        ({"status": "failed"}, {"status": "failed"}),
        ({"raw_log": "SECRET-LOG"}, None),
        ({"status": 5, "raw_log": "SECRET-LOG"}, None),
        ({"status": None}, None),
        ("SECRET-LOG", None),
        (None, None),
    ],
    ids=["extra-keys", "plain", "no-status", "int-status", "null-status", "not-a-dict", "none"],
)
def test_repair4_readback_is_null_or_exactly_a_status_string(env, stored, expected):
    c1, p1, run_id = _make_unknown(env, "rep4")
    env.api.engine_protocol.executor.readback_value = stored
    response = env.client.get(f"/engine/v1/commands/{c1}", headers=AUTH_HEADERS)
    assert response.status_code == 200, response.text
    assert response.json()["readback"] == expected
    assert "SECRET-LOG" not in response.text


# --------------------------------------------------------------------------- repair 5 (Root ruling 2026-12-22)
# A `failed` run counts as FAILED for the task only when it has a stored receipt or error_text 'reconciled_failed'.
# Before P5 an executor error stored `failed` with raw text and no receipt, and reset the task to PENDING.
def _legacy_failed_run(env, prefix):
    from veta_engine.executor import AdapterRejected

    c1, p1 = _approved(env, prefix)
    _use(env, steps=[_Step(raise_before=AdapterRejected("x"))])
    assert _submit(env.client, p1).status_code == 502
    # the row as the Engine before P5 stored it: failed, raw text, no receipt, no digest
    _sql(
        env.backend,
        "UPDATE {runs} SET error_text = ?, content_sha256 = NULL WHERE command_id = ?",
        ("executor crashed", c1),
    )
    assert _task(env.client, env.info)["status"] == "pending"
    return c1


@pytest.mark.parametrize("route", ["rejected", "confirmed_stop"])
def test_repair5_old_failed_run_plus_a_harmless_command_leaves_the_task_pending(env, route):
    from veta_engine.executor import AdapterRejected
    from test_r_matrix import _cancel, _start_submit

    _legacy_failed_run(env, "old")
    c2, p2 = _approved(env, "new")
    c3, p3 = _approved(env, "newer")
    if route == "rejected":
        _use(env, steps=[_Step(raise_before=AdapterRejected("x"))])
        assert _submit(env.client, p2).status_code == 502
    else:
        step = _Step(hold_before=True)
        _use(env, steps=[step], cancel_answer="stopped_no_effect")
        thread, out = _start_submit(env.api, p2)
        assert step.entered.wait(30)
        assert _cancel(env.client, c2).status_code == 200
        step.go_before.set()
        thread.join(60)
        assert out["response"].status_code == 409, out["response"].text
    assert _task(env.client, env.info)["status"] == "pending"

    _use(env)
    third = _submit(env.client, p3)
    assert third.status_code == 200, third.text
    assert _task(env.client, env.info)["status"] == "succeeded"
    assert _effects(env.effects) == 1


def test_repair5_guard_a_failed_run_with_a_stored_receipt_still_fails_the_task(env):
    c1, p1 = _approved(env, "gfail")
    _use(env).edit_receipt = lambda r: {**r, "status": "failed", "exit_code": 1}

    class _Died(BaseException):
        pass

    def die(*args, **kwargs):
        raise _Died()

    env.api.engine_protocol.project_task = die
    with pytest.raises(_Died):
        _submit(env.client, p1)
    receipt_json = _sql(env.backend, "SELECT receipt_json FROM {runs} WHERE command_id = ?", (c1,), fetch=True)[0][0]
    assert receipt_json is not None
    assert _task(env.client, env.info)["status"] == "running"
    client = _restart(env, _Fault(env.effects))
    assert _task(client, env.info)["status"] == "failed"


def test_repair5_guard_a_reconciled_failed_run_still_fails_the_task(env):
    from test_r_matrix import _reconcile
    from test_r_matrix import _run_id

    c1, p1, run_id = _make_unknown(env, "grec")

    class _Died(BaseException):
        pass

    def die(*args, **kwargs):
        raise _Died()

    env.api.engine_protocol.project_task = die
    with pytest.raises(_Died):
        _reconcile(env.client, c1, run_id, "failed")
    assert _sql(env.backend, "SELECT error_text FROM {runs} WHERE command_id = ?", (c1,), fetch=True)[0][0] == "reconciled_failed"
    assert _task(env.client, env.info)["status"] == "running"
    client = _restart(env, _Fault(env.effects))
    assert _task(client, env.info)["status"] == "failed"


# --------------------------------------------------------------------------- changed owner (review 3 claim, ruled not a defect)
def test_a_pre_execution_refusal_while_stopping_after_the_owner_changed_leaves_the_row_stopping(env):
    from veta_engine.executor import Saturated

    c1, p1 = _approved(env, "steal")
    _use(env)
    table = "engine.dispatcher_owner" if env.backend.name == "postgres" else "dispatcher_owner"

    def refuse(protocol_id, task_key, attempt=None):
        env.api.command_ledger.cancel_command(c1, "ws-vetaos-2026")  # running -> stopping
        _sql(env.backend, f"UPDATE {table} SET epoch = epoch + 5 WHERE id = 1")  # another owner took over
        raise Saturated("full")

    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(env.api, "_execute_with_executor", refuse)
        response = _submit(env.client, p1)
    assert response.status_code == 429, response.text
    row = _sql(env.backend, "SELECT state, lease_epoch FROM {runs} WHERE command_id = ?", (c1,), fetch=True)
    assert row == [("stopping", 0)]
    assert _approval(env.backend, c1)[0] is not None  # consumed
    assert _effects(env.effects) == 0


# --------------------------------------------------------------------------- repair 6 (Root ruling "P5, readback status")
# readback.status is a string that fully matches [A-Za-z0-9_.-]{1,64}; anything else gives null and the run is still returned.
@pytest.mark.parametrize(
    "status, expected",
    [
        ("succeeded", "succeeded"),
        ("a" * 64, "a" * 64),
        ("in-progress_1.2", "in-progress_1.2"),
        ("", None),
        ("   ", None),
        ("succeeded\n", None),
        ("a" * 65, None),
        ("not applied", None),
        ("succ\u00e9eded", None),
    ],
    ids=["plain", "exactly-64", "allowed-punctuation", "empty", "spaces-only", "trailing-newline",
         "65-chars", "inner-space", "non-ascii"],
)
def test_repair6_readback_status_must_fully_match_the_app_pattern(env, status, expected):
    c1, p1, run_id = _make_unknown(env, "rep6")
    env.api.engine_protocol.executor.readback_value = {"status": status, "raw_log": "SECRET-LOG"}
    response = env.client.get(f"/engine/v1/commands/{c1}", headers=AUTH_HEADERS)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["run"]["run_id"] == run_id and body["run"]["state"] == "unknown"
    assert body["readback"] == (None if expected is None else {"status": expected})
    assert "SECRET-LOG" not in response.text
