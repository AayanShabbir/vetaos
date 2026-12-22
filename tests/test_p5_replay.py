"""P5 (phase 06 R): replay of a command whose run is still running or stopping (contract 2, Retry).

Same command_id is a replay. It never dispatches. While the run is `running` or `stopping` the replay
waits up to 5 s for the outcome, then answers `409 run_in_progress`.
"""
import time

from fastapi.testclient import TestClient

from approval_support import AUTH_HEADERS
from test_r_matrix import (  # noqa: F401  (fixtures and helpers of the R matrix)
    SUBMIT,
    _Step,
    _approved,
    _cancel,
    _detail,
    _effects,
    _runs,
    _start_submit,
    _submit,
    _use,
    env,
)


def test_replay_of_a_running_command_answers_run_in_progress_after_the_wait(env):
    c1, p1 = _approved(env, "rip")
    step = _Step(hold_after=True)
    _use(env, steps=[step])
    thread, out = _start_submit(env.api, p1)
    assert step.effect.wait(30)
    started = time.monotonic()
    replay = _submit(env.client, p1)
    waited = time.monotonic() - started
    assert replay.status_code == 409, replay.text
    assert _detail(replay).startswith("run_in_progress"), replay.text
    assert waited >= 4.5, waited
    step.go_after.set()
    thread.join(60)
    assert out["response"].status_code == 200, out["response"].text
    assert _effects(env.effects) == 1


def test_replay_of_a_stopping_command_waits_for_the_outcome_like_a_running_one(env):
    c1, p1 = _approved(env, "rips")
    step = _Step(hold_after=True)
    _use(env, steps=[step], cancel_answer="not_confirmed")
    thread, out = _start_submit(env.api, p1)
    assert step.effect.wait(30)
    assert _cancel(env.client, c1).status_code == 202
    assert [r[0] for r in _runs(env.backend, c1)] == ["stopping"]

    replayed = {}

    def replay():
        replayed["response"] = TestClient(env.api.app).post(SUBMIT, json=p1, headers=AUTH_HEADERS)

    import threading

    waiter = threading.Thread(target=replay)
    waiter.start()
    time.sleep(0.5)
    assert "response" not in replayed, "a stopping run must be waited for, not answered at once"
    step.go_after.set()
    thread.join(60)
    waiter.join(60)
    assert out["response"].status_code == 200, out["response"].text
    assert replayed["response"].status_code == 200, replayed["response"].text
    assert replayed["response"].json()["receipt"] == out["response"].json()["receipt"]
    assert _effects(env.effects) == 1
