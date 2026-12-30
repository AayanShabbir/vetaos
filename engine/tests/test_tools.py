"""GET /engine/v1/tools lists every harness of the roles file with its state and last ended run."""
from datetime import datetime, timedelta, timezone

import pytest

from veta_engine import dispatch as dispatch_module

from d2_support import SESSION, make_d2_env, restore_api
from dispatch_support import connect, iso, seed_run

TOOLS = "/engine/v1/tools"


@pytest.fixture
def env(pg_dsn, monkeypatch, tmp_path):
    d2 = make_d2_env(pg_dsn, monkeypatch, tmp_path)
    try:
        yield d2
    finally:
        dispatch_module.LATEST_ACCOUNTS.clear()
        restore_api(monkeypatch)


def seed(env, run_id, *, harness, state, kind="core", workspace="default",
         started_at=None, ended_at=None, error_text=None):
    request_id = "req-" + run_id
    seed_run(env.dsn, run_id, request_id=request_id, harness=harness)
    with connect(env.dsn) as conn:
        conn.execute("UPDATE engine.requests SET workspace_id = %s WHERE request_id = %s",
                     (workspace, request_id))
        conn.execute(
            "UPDATE engine.engine_runs SET workspace_id = %s, harness = %s, kind = %s, "
            "state = %s, started_at = %s, ended_at = %s, error_text = %s WHERE run_id = %s",
            (workspace, harness, kind, state, iso(started_at),
             None if ended_at is None else iso(ended_at), error_text, run_id),
        )


def test_tools_lists_each_harness_with_version_queue_and_last_ended_run(env):
    env.write_module("claude", 'version = "2.1.357"\nenabled = true\n')
    env.write_module("codex", 'version = "0.180.0"\nenabled = false\n')
    (env.modules / "harnesses" / "gemini" / "module.toml").unlink()
    now = datetime.now(timezone.utc)
    started = now - timedelta(hours=2)
    ok_end = now - timedelta(hours=1)
    fail_end = now - timedelta(minutes=30)
    seed(env, "r-claude-ok", harness="claude", state="succeeded", started_at=started, ended_at=ok_end)
    seed(env, "r-claude-failed-older", harness="claude", state="failed", started_at=started,
         ended_at=ok_end - timedelta(minutes=10), error_text="deadline_exceeded")
    seed(env, "r-claude-queued", harness="claude", state="queued", started_at=now)
    seed(env, "r-claude-queued-check", harness="claude", state="queued", kind="check", started_at=now)
    seed(env, "r-claude-failed-check", harness="claude", state="failed", kind="check",
         started_at=started, ended_at=fail_end, error_text="check_failed")
    seed(env, "r-codex-failed", harness="codex", state="failed", started_at=started,
         ended_at=fail_end, error_text="no_memory " + "x" * 500)
    seed(env, "r-codex-other-ws", harness="codex", state="failed", workspace="ws-vetaos-2026",
         started_at=started, ended_at=fail_end + timedelta(minutes=5), error_text="other")
    seed(env, "r-opencode-queued", harness="opencode", state="queued", started_at=now)
    seed(env, "r-antigravity-running", harness="antigravity", state="running", started_at=started)

    assert env.client.get(TOOLS).status_code == 401
    response = env.client.get(TOOLS, headers=SESSION)
    assert response.status_code == 200, response.text
    rows = response.json()["tools"]
    assert [row["harness"] for row in rows] == [
        "claude", "codex", "antigravity", "deepseek", "opencode",
        "gemini", "grok", "perplexity", "hermes",
    ]
    tools = {row["harness"]: row for row in rows}
    assert tools["claude"] == {
        "harness": "claude", "enabled": True, "version": "2.1.357", "queued": 1,
        "last_run_at": iso(ok_end), "last_run_ok": True, "last_error": None,
    }
    assert tools["codex"] == {
        "harness": "codex", "enabled": False, "version": "0.180.0", "queued": 0,
        "last_run_at": iso(fail_end), "last_run_ok": False, "last_error": "no_memory " + "x" * 118,
    }
    assert tools["opencode"] == {
        "harness": "opencode", "enabled": True, "version": None, "queued": 1,
        "last_run_at": None, "last_run_ok": None, "last_error": None,
    }
    assert tools["gemini"] == {
        "harness": "gemini", "enabled": False, "version": None, "queued": 0,
        "last_run_at": None, "last_run_ok": None, "last_error": None,
    }
    assert tools["antigravity"] == {
        "harness": "antigravity", "enabled": True, "version": None, "queued": 0,
        "last_run_at": None, "last_run_ok": None, "last_error": None,
    }
