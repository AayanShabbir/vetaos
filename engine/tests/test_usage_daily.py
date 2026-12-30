"""Engine stores the model of a run, and GET /engine/v1/usage/daily totals the last 30 UTC days."""
from datetime import datetime, timedelta, timezone
from decimal import Decimal

import pytest

from veta_engine import dispatch as dispatch_module

from d2_support import (
    AUTH, OTHER_WORKSPACE, PATCH, PATCH_SHA, RUNNER, SESSION, make_d2_env, restore_api,
)
from dispatch_support import connect, iso, seed_run

DAILY = "/engine/v1/usage/daily"
USAGE = {
    "tokens_in": 1000, "tokens_out": 50, "tokens_cached": 800, "cost_usd": 0.1,
    "cost_source": "claude_result", "model": "claude-sonnet-4-5-20250929",
}


@pytest.fixture
def env(pg_dsn, monkeypatch, tmp_path):
    d2 = make_d2_env(pg_dsn, monkeypatch, tmp_path)
    try:
        yield d2
    finally:
        dispatch_module.LATEST_ACCOUNTS.clear()
        restore_api(monkeypatch)


def finish_with(env, run_id, usage, **over):
    body = {"runner_id": RUNNER, "outcome": "succeeded", "exit_code": 0, "usage": usage, **over}
    return env.client.post(f"/runner/v1/runs/{run_id}/finish", json=body, headers=AUTH)


def seed(env, run_id, *, harness="claude", started_at, workspace="default", model=None,
         tokens_in=None, tokens_out=None, tokens_cached=None, cost_usd=None, cost_source=None,
         runner_id=RUNNER, kind="core", state="succeeded"):
    request_id = "req-" + run_id
    seed_run(env.dsn, run_id, request_id=request_id, harness=harness, runner_id=runner_id)
    with connect(env.dsn) as conn:
        conn.execute("UPDATE engine.requests SET workspace_id = %s WHERE request_id = %s",
                     (workspace, request_id))
        conn.execute(
            "UPDATE engine.engine_runs SET workspace_id = %s, started_at = %s, ended_at = %s, "
            "state = %s, kind = %s, model = %s, tokens_in = %s, tokens_out = %s, "
            "tokens_cached = %s, cost_usd = %s, cost_source = %s WHERE run_id = %s",
            (workspace, iso(started_at), iso(started_at), state, kind, model, tokens_in,
             tokens_out, tokens_cached, cost_usd, cost_source, run_id),
        )


def test_usage_accepts_a_model_name_only_in_the_runner_pattern():
    assert dispatch_module.Usage(model="claude-sonnet-4-5-20250929").model == "claude-sonnet-4-5-20250929"
    assert dispatch_module.Usage(model="a.b:c[1]-X").model == "a.b:c[1]-X"
    assert dispatch_module.Usage().model is None
    for bad in ("bad model", "x" * 65, "a\nb", "m" + "a" * 64, 7, ["m"]):
        with pytest.raises(Exception):
            dispatch_module.Usage(model=bad)


def test_finish_stores_the_model_of_a_run_and_daily_totals_name_it(env):
    lead = env.start()
    assert finish_with(env, lead.run_id, USAGE, patch=PATCH, patch_sha256=PATCH_SHA).status_code == 200
    with connect(env.dsn) as conn:
        assert conn.execute("SELECT model FROM engine.engine_runs WHERE run_id = %s",
                           (lead.run_id,)).fetchone()[0] == "claude-sonnet-4-5-20250929"
    totals = _daily(env)["totals"]
    assert [(row["harness"], row["model"], row["runs"]) for row in totals] == [
        ("claude", "claude-sonnet-4-5-20250929", 1)
    ]
    assert totals[0]["tokens_in"] == {"known": 1000, "unknown_runs": 0}
    assert totals[0]["cost_usd"] == {"known": 0.1, "unknown_runs": 0}
    assert totals[0]["cost_sources"] == ["claude_result"]


@pytest.mark.parametrize("bad", ["bad model", "x" * 65, "a\nb", "m" + "a" * 64, 7, ["m"]])
def test_a_model_name_that_is_not_a_name_is_refused(env, bad):
    lead = env.start(kind="report")
    assert finish_with(env, lead.run_id, {**USAGE, "model": bad}).status_code == 422
    assert env.runs(lead.request_id, "state") == [("running",)]


def _daily(env, headers=SESSION):
    response = env.client.get(DAILY, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def test_daily_totals_group_the_last_30_utc_days_by_day_harness_and_model(env):
    now = datetime.now(timezone.utc)
    today = datetime.combine(now.date(), datetime.min.time(), tzinfo=timezone.utc)
    seed(env, "r-today-son", started_at=today + timedelta(hours=1), model="claude-sonnet",
         tokens_in=100, tokens_out=20, tokens_cached=50, cost_usd=Decimal("0.1"),
         cost_source="claude_result")
    seed(env, "r-today-son-unknown", started_at=today + timedelta(hours=2), model="claude-sonnet",
         tokens_in=None, tokens_out=30)
    seed(env, "r-today-nomodel", started_at=today + timedelta(hours=3), tokens_in=10)
    seed(env, "r-today-codex", harness="codex", started_at=today + timedelta(hours=4),
         model="gpt-6", tokens_in=7, cost_usd=Decimal("0.5"), cost_source="tool")
    seed(env, "r-29-days", started_at=today - timedelta(days=29) + timedelta(hours=5),
         model="claude-old", tokens_in=1)
    seed(env, "r-30-days", started_at=today - timedelta(days=30) + timedelta(hours=5),
         model="claude-old", tokens_in=1)
    seed(env, "r-check", kind="check", started_at=today + timedelta(hours=1), model="claude-sonnet",
         tokens_in=999)
    seed(env, "r-unclaimed", runner_id=None, started_at=today + timedelta(hours=1),
         model="claude-sonnet", tokens_in=999)
    seed(env, "r-other-ws", workspace="ws-vetaos-2026", started_at=today + timedelta(hours=1),
         model="claude-sonnet", tokens_in=999)

    body = _daily(env)
    assert (body["days"], body["from"], body["to"]) == (
        30, (today.date() - timedelta(days=29)).isoformat(), today.date().isoformat()
    )
    groups = {(row["day"], row["harness"], row["model"]): row for row in body["totals"]}
    assert set(groups) == {
        (today.date().isoformat(), "claude", "claude-sonnet"),
        (today.date().isoformat(), "claude", None),
        (today.date().isoformat(), "codex", "gpt-6"),
        ((today - timedelta(days=29)).date().isoformat(), "claude", "claude-old"),
    }
    assert groups[(today.date().isoformat(), "claude", "claude-sonnet")] == {
        "day": today.date().isoformat(), "harness": "claude", "model": "claude-sonnet",
        "runs": 2,
        "tokens_in": {"known": 100, "unknown_runs": 1},
        "tokens_out": {"known": 50, "unknown_runs": 0},
        "tokens_cached": {"known": 50, "unknown_runs": 1},
        "cost_usd": {"known": 0.1, "unknown_runs": 1},
        "cost_sources": ["claude_result"],
    }
    assert groups[(today.date().isoformat(), "claude", None)]["tokens_in"] == {
        "known": 10, "unknown_runs": 0
    }
    assert groups[(today.date().isoformat(), "codex", "gpt-6")]["cost_usd"] == {
        "known": 0.5, "unknown_runs": 0
    }


def test_daily_totals_need_session_auth_and_show_another_workspace_only_its_own_runs(env):
    now = datetime.now(timezone.utc)
    seed(env, "r-mine", started_at=now, model="claude-sonnet", tokens_in=1)
    seed(env, "r-theirs", workspace="ws-vetaos-2026", started_at=now, model="claude-sonnet", tokens_in=2)
    assert env.client.get(DAILY).status_code == 401
    assert sum(row["tokens_in"]["known"] for row in _daily(env)["totals"]) == 1
    other = _daily(env, headers=OTHER_WORKSPACE)
    assert sum(row["tokens_in"]["known"] for row in other["totals"]) == 2


def test_daily_days_window_and_longest_finished_non_check_run(env):
    now = datetime.now(timezone.utc)
    today = datetime.combine(now.date(), datetime.min.time(), tzinfo=timezone.utc)
    assert _daily(env)["longest_run_seconds"] is None
    for bad in ("0", "401", "-1", "1.5", "abc", "", " 5"):
        response = env.client.get(DAILY, params={"days": bad}, headers=SESSION)
        assert response.status_code == 400
        assert response.json()["detail"] == "bad_days: days must be 1..400"
    today_1h = today + timedelta(hours=1)
    old_40d = today - timedelta(days=40) + timedelta(hours=1)
    seed(env, "r-long", started_at=today_1h, model="claude-sonnet", tokens_in=1)
    seed(env, "r-check-long", kind="check", started_at=today_1h, model="claude-sonnet", tokens_in=1)
    seed(env, "r-old", started_at=old_40d, model="claude-sonnet", tokens_in=1)
    seed(env, "r-other", workspace="ws-vetaos-2026", started_at=today_1h, model="claude-sonnet", tokens_in=1)
    seed(env, "r-running", state="running", started_at=today_1h, model="claude-sonnet", tokens_in=1)
    with connect(env.dsn) as conn:
        for run_id, started, seconds in (
            ("r-long", today_1h, 120), ("r-check-long", today_1h, 999),
            ("r-old", old_40d, 500), ("r-other", today_1h, 800), ("r-running", today_1h, 700),
        ):
            ended = None if run_id == "r-running" else iso(started + timedelta(seconds=seconds))
            conn.execute(
                "UPDATE engine.engine_runs SET started_at = %s, ended_at = %s WHERE run_id = %s",
                (iso(started), ended, run_id),
            )
    body = _daily(env)
    assert (body["days"], body["longest_run_seconds"]) == (30, 120)
    body = env.client.get(DAILY, params={"days": 60}, headers=SESSION).json()
    assert (body["days"], body["longest_run_seconds"]) == (60, 500)
    assert (body["from"], body["to"]) == (
        (today.date() - timedelta(days=59)).isoformat(), today.date().isoformat()
    )
    body = env.client.get(DAILY, params={"days": 1}, headers=SESSION).json()
    assert (body["days"], body["longest_run_seconds"]) == (1, 120)
    assert env.client.get(DAILY, params={"days": 400}, headers=SESSION).status_code == 200
    assert _daily(env, headers=OTHER_WORKSPACE)["longest_run_seconds"] == 800
