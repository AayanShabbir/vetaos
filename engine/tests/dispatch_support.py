"""Test helpers for slice D1 (dispatch queue, runner routes). Postgres only.

Rows are seeded straight into the schema v3 tables, because requests and approval arrive in D2.
"""
import hashlib
import json
import secrets
from datetime import datetime, timedelta, timezone

import psycopg

RUNNER_TOKEN = secrets.token_hex(16)
AUTH = {"Authorization": f"Bearer {RUNNER_TOKEN}"}
BASE_SHA = "a" * 40
ACCOUNT = "tester@example.invalid"  # the account approved for harness `fake` in every seeded request
DIGEST = "b" * 64


def now():
    return datetime.now(timezone.utc)


def iso(moment):
    return moment.isoformat(timespec="milliseconds").replace("+00:00", "Z")


def connect(dsn):
    return psycopg.connect(dsn, autocommit=True)


def seed_request(
    dsn, request_id="req-1", state="active", workspace="default", deadline_minutes=60,
    repo="fixture", base_sha=BASE_SHA, accounts=None,
):
    with connect(dsn) as conn:
        conn.execute(
            """
            INSERT INTO engine.requests (request_id, workspace_id, goal, kind, repo, base_sha,
                lead_harness, harnesses, accounts, paths, max_runs, max_minutes, digest, state,
                approved_by, approved_at, deadline_at)
            VALUES (%s, %s, 'goal', 'change', %s, %s, 'fake', %s, %s, %s, 20, 60, %s, %s,
                'tester', now(), now() + make_interval(mins => %s))
            ON CONFLICT (request_id) DO NOTHING
            """,
            (
                request_id, workspace, repo, base_sha, json.dumps(["fake"]),
                json.dumps({"fake": ACCOUNT} if accounts is None else accounts),
                json.dumps(["src/"]), DIGEST, state, deadline_minutes,
            ),
        )


def seed_run(
    dsn,
    run_id,
    request_id="req-1",
    state="queued",
    parent=None,
    task="succeed",
    harness="fake",
    paths=("src/",),
    queued_ago=0,
    waiting=None,
    runner_id=None,
    heartbeat_age=None,
    owner_epoch=None,
    deadline_minutes=30,
    deadline_seconds=None,
    repo="fixture",
    base_sha=BASE_SHA,
    accounts=None,
):
    """Insert one run, its spec and (if missing) an active request.

    waiting: None (not waiting), True (waiting for another 60 s), False (waiting lapsed 60 s ago).
    queued_ago: seconds; a larger value is an older queue time (the claim order is oldest first).
    """
    seed_request(dsn, request_id, repo=repo, base_sha=base_sha, accounts=accounts)
    queued_at = iso(now() - timedelta(seconds=queued_ago))
    waiting_at = None
    if waiting is True:
        waiting_at = now() + timedelta(seconds=60)
    elif waiting is False:
        waiting_at = now() - timedelta(seconds=60)
    heartbeat_at = None if heartbeat_age is None else now() - timedelta(seconds=heartbeat_age)
    with connect(dsn) as conn:
        conn.execute(
            """
            INSERT INTO engine.engine_runs (run_id, command_id, workspace_id, protocol_id, task_key,
                state, started_at, updated_at, request_id, parent_run_id, harness, kind, paths,
                dispatch_key, deadline_at, runner_id, heartbeat_at, waiting_at, owner_epoch)
            VALUES (%s, %s, 'default', %s, %s, %s, %s, %s, %s, %s, %s, 'core', %s, %s,
                now() + make_interval(secs => %s), %s, %s, %s, %s)
            """,
            (
                run_id, run_id, request_id, run_id, state, queued_at, queued_at, request_id, parent,
                harness, json.dumps(list(paths)), run_id,
                deadline_seconds if deadline_seconds is not None else deadline_minutes * 60, runner_id, heartbeat_at,
                waiting_at, owner_epoch,
            ),
        )
        conn.execute(
            "INSERT INTO engine.run_specs (run_id, task) VALUES (%s, %s)", (run_id, task)
        )


def run_row(dsn, run_id, columns="state"):
    with connect(dsn) as conn:
        row = conn.execute(
            f"SELECT {columns} FROM engine.engine_runs WHERE run_id = %s", (run_id,)
        ).fetchone()
    return row


def set_run(dsn, run_id, **columns):
    sets = ", ".join(f"{name} = %s" for name in columns)
    with connect(dsn) as conn:
        conn.execute(
            f"UPDATE engine.engine_runs SET {sets} WHERE run_id = %s",
            (*columns.values(), run_id),
        )


def sha256_hex(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def claim(client, runner_id, allow_child=True, allow_lead=True):
    return client.post(
        "/runner/v1/claim",
        json={"runner_id": runner_id, "allow_child": allow_child, "allow_lead": allow_lead},
        headers=AUTH,
    )


def heartbeat(client, runner_id, runs=(), accounts=None):
    body = {"runner_id": runner_id, "runs": [{"run_id": r, "container": "running"} for r in runs]}
    if accounts is not None:
        body["accounts"] = accounts
    return client.post("/runner/v1/heartbeat", json=body, headers=AUTH)


def finish(client, run_id, runner_id, outcome="succeeded", code=None, exit_code=0, patch=None):
    return client.post(
        f"/runner/v1/runs/{run_id}/finish",
        json={
            "runner_id": runner_id,
            "outcome": outcome,
            "code": code,
            "exit_code": exit_code,
            "patch": patch,
            "patch_sha256": None if patch is None else sha256_hex(patch),
        },
        headers=AUTH,
    )
