"""GET /engine/v1/usage/daily?days=: what the runs of the workspace used, by UTC day and harness.

The desktop app and the gateway (rust/veta-core) both read it. `vectors/usage_daily.json` is one real answer:
this file checks that the engine still gives that shape, and the gateway's own tests count with it.
"""
import json
import os
import subprocess
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path

import httpx
import pytest

from veta_engine import dispatch as dispatch_module

from d2_support import OTHER_WORKSPACE, SESSION, make_d2_env, restore_api
from d3_support import live_server
from dispatch_support import iso, seed_run, set_run

USAGE = "/engine/v1/usage/daily"
ANSWER = Path(__file__).parent / "vectors" / "usage_daily.json"
GATEWAY = os.getenv("VETA_CORE_BIN")
TOP_KEYS = {"days", "from", "to", "longest_run_seconds", "totals"}
NUMBERS = ("tokens_in", "tokens_out", "tokens_cached", "cost_usd")
TOTAL_KEYS = {"day", "harness", "model", "runs", "cost_sources", *NUMBERS}


@pytest.fixture
def env(pg_dsn, monkeypatch, tmp_path):
    d2 = make_d2_env(pg_dsn, monkeypatch, tmp_path)
    try:
        yield d2
    finally:
        dispatch_module.LATEST_ACCOUNTS.clear()
        restore_api(monkeypatch)


def noon(days_ago):
    today = datetime.now(timezone.utc).replace(hour=12, minute=0, second=0, microsecond=0)
    return today - timedelta(days=days_ago)


def used(env, run_id, days_ago, tokens=(60, 40, 10), cost=None, seconds=90, at=None, **seed):
    """One run of a runner, with what it reported. `seconds=None`: it has not ended."""
    start = at or noon(days_ago)
    seed_run(env.dsn, run_id, **{"runner_id": "runner-t", "state": "succeeded", "harness": "claude", **seed})
    set_run(
        env.dsn, run_id, started_at=iso(start),
        ended_at=None if seconds is None else iso(start + timedelta(seconds=seconds)),
        **dict(zip(NUMBERS, (*(tokens or (None,) * 3), cost))), cost_source=None if cost is None else "tool",
    )


def usage(env, days=None):
    answer = env.client.get(USAGE, params={} if days is None else {"days": days}, headers=SESSION)
    assert answer.status_code == 200, answer.text
    return answer.json()


def day(days_ago):
    return noon(days_ago).date().isoformat()


def test_use_is_summed_by_day_and_harness_and_what_is_not_known_is_counted(env):
    used(env, "run-1", 2, cost=0.1)
    used(env, "run-2", 2, cost=0.2, seconds=600)
    used(env, "run-3", 2, tokens=None)
    used(env, "run-4", 2, harness="codex", tokens=(0, 0, 0))
    used(env, "run-5", 0, tokens=None, seconds=None, state="running")
    answer = usage(env)
    assert set(answer) == TOP_KEYS
    assert (answer["days"], answer["from"], answer["to"]) == (30, day(29), day(0))
    assert answer["longest_run_seconds"] == 600.0
    assert all(set(row) == TOTAL_KEYS and row["model"] is None for row in answer["totals"])
    rows = {(row["day"], row["harness"]): row for row in answer["totals"]}
    assert set(rows) == {(day(2), "claude"), (day(2), "codex"), (day(0), "claude")}
    claude = rows[day(2), "claude"]
    assert (claude["runs"], claude["cost_sources"]) == (3, ["tool"])
    assert claude["tokens_in"] == {"known": 120, "unknown_runs": 1}
    assert claude["tokens_out"] == {"known": 80, "unknown_runs": 1}
    assert claude["tokens_cached"] == {"known": 20, "unknown_runs": 1}
    assert claude["cost_usd"] == {"known": pytest.approx(0.3), "unknown_runs": 1}
    # A 0 that was reported is a 0. A run at work and a cost that nobody told are not.
    assert rows[day(2), "codex"]["tokens_in"] == {"known": 0, "unknown_runs": 0}
    assert rows[day(2), "codex"]["cost_usd"] == {"known": None, "unknown_runs": 1}
    assert rows[day(0), "claude"]["runs"] == 1
    assert rows[day(0), "claude"]["tokens_in"] == {"known": None, "unknown_runs": 1}


def test_only_runs_that_used_a_model_in_the_asked_days_of_this_workspace_count(env):
    used(env, "run-queued", 0, runner_id=None, tokens=None, seconds=None, state="queued")
    used(env, "run-check", 0, tokens=None)
    set_run(env.dsn, "run-check", kind="check")
    used(env, "run-other", 0)
    set_run(env.dsn, "run-other", workspace_id=OTHER_WORKSPACE["X-Workspace-Id"])
    first = noon(2).replace(hour=0)
    used(env, "run-before", 0, at=first - timedelta(milliseconds=1))
    assert usage(env, 3)["totals"] == []
    assert usage(env, 3)["longest_run_seconds"] is None
    used(env, "run-first", 0, at=first)
    assert [(row["day"], row["runs"]) for row in usage(env, 3)["totals"]] == [(day(2), 1)]
    assert [row["day"] for row in usage(env, 4)["totals"]] == [day(3), day(2)]


def test_a_run_without_a_harness_is_left_out_and_a_clock_that_went_back_is_not_a_negative_run(env):
    used(env, "run-back", 0, seconds=-5)
    used(env, "run-nobody", 0, seconds=900)
    set_run(env.dsn, "run-nobody", harness=None)
    answer = usage(env)
    assert [(row["harness"], row["runs"]) for row in answer["totals"]] == [("claude", 1)]
    assert answer["longest_run_seconds"] == 0.0


def test_a_bad_number_of_days_and_a_stranger_are_refused(env):
    for days in (0, 401, -1, "x"):
        answer = env.client.get(USAGE, params={"days": days}, headers=SESSION)
        assert (answer.status_code, answer.json()["detail"].split(":")[0]) == (400, "bad_days")
    for days in (1, 400):
        answer = usage(env, days)
        assert (answer["days"], answer["from"]) == (days, day(days - 1))
    assert env.client.get(USAGE).status_code == 401


def test_without_postgres_the_route_says_so(monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    app = FastAPI()
    app.include_router(dispatch_module.build_router(None, None, lambda: {"workspace_id": "default"}))
    answer = TestClient(app).get(USAGE)
    assert (answer.status_code, answer.json()["detail"].split(":")[0]) == (503, "dispatch_requires_postgres")


def saved_case(env):
    """Seven full days for `claude`, and `codex` with one run that did not say what it used."""
    for ago in range(7):
        used(env, f"run-claude-{ago}", ago, cost=0.25)
        used(env, f"run-codex-{ago}", ago, harness="codex", tokens=None if ago == 1 else (60, 40, 0))
    return usage(env, 8)


def shape(value):
    if isinstance(value, dict):
        return {key: shape(item) for key, item in value.items()}
    return [shape(item) for item in value] if isinstance(value, list) else type(value).__name__


def test_the_saved_answer_that_the_gateway_is_tested_with_is_the_one_the_engine_gives(env):
    """After a wanted change of the answer: VETA_SAVE_VECTORS=1."""
    answer = saved_case(env)
    if os.getenv("VETA_SAVE_VECTORS"):
        ANSWER.write_text(json.dumps(answer, indent=1) + "\n")
    saved = json.loads(ANSWER.read_text())
    assert shape(answer) == shape(saved)
    moved = (datetime.fromisoformat(answer["to"]) - datetime.fromisoformat(saved["to"])).days
    for row in saved["totals"]:
        row["day"] = (datetime.fromisoformat(row["day"]) + timedelta(days=moved)).date().isoformat()
    assert answer["totals"] == saved["totals"]


# Any skip fails the CI job of the engine, and that job has no Rust yet. So this one exists only with a gateway.
if GATEWAY:

    def test_the_real_gateway_makes_a_forecast_from_the_real_engine(env, tmp_path):
        """VETA_CORE_BIN is the path of a built `veta-core`."""
        import veta_engine.api as api

        saved_case(env)
        reset = f"{day(6)}T00:00:00Z"
        folder = tmp_path / "gateway"
        folder.mkdir(mode=0o700)
        token = folder / "engine.token"
        token.touch(mode=0o600)
        token.write_text(SESSION["X-Session-Token"] + "\n")
        with live_server(api.app) as engine:
            limits = "".join(
                f'[[usage_limits]]\ntool = "{tool}"\nlimit = 1000\nreset = "{reset}"\nevery_days = 30\n'
                for tool in ("claude", "codex")
            )
            config = folder / "config.toml"
            config.write_text(
                f'listen = "127.0.0.1:0"\nengine_url = "{engine}"\nengine_token_file = "{token}"\n'
                f'workspace_id = "default"\naudit_file = "{folder}/actions.jsonl"\npoll_ms = 250\n'
                f'[handover]\nfile = "{folder}/token"\n{limits}'
            )
            gateway = subprocess.Popen([GATEWAY, str(config)], stdout=subprocess.PIPE, text=True)
            try:
                address = gateway.stdout.readline().split()[-1]
                bearer = {"Authorization": f"Bearer {(folder / 'token').read_text().strip()}"}

                def forecast(tool):
                    url = f"http://{address}/v1/tools/{tool}/forecast"
                    answer = httpx.get(url, headers=bearer, timeout=20)
                    assert answer.status_code == 200, answer.text
                    return answer.json()

                claude = forecast("claude")
                assert (claude["problem"], claude["unknown_runs"]) == (None, 0)
                assert claude["forecast"]["used"] == claude["used_at_least"] == 700.0
                codex = forecast("codex")
                assert (codex["forecast"], codex["problem"]["code"]) == (None, "usage_unknown")
                assert (codex["used_at_least"], codex["unknown_runs"]) == (600.0, 1)
                # The runs that the engine lists reach the gateway too.
                end = time.time() + 10
                while time.time() < end:
                    runs = httpx.get(f"http://{address}/v1/snapshot/runs", headers=bearer).json()
                    if runs["items"]:
                        break
                    time.sleep(0.1)
                assert len(runs["items"]) == 14, runs["state"]
            finally:
                gateway.terminate()
                gateway.wait(20)
