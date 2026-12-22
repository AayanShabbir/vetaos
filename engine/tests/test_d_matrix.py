"""Slice D1, engine side: rows D01, D02, D03 and the runner routes they rest on.

Contract: DISPATCH-CONTRACT-V3.md sections 2, 5 (lock-up argument), 7 and 14 (rulings).
Postgres only. Rows are seeded by SQL because requests and approval arrive in D2.

Runner route shapes (decided in the D1 brief, binding for the builder):
  auth        Authorization: Bearer $VETA_RUNNER_TOKEN, read at each request. Unset: 503 runner_disabled.
              Wrong or missing token: 401. A user session token is not a runner token.
  claim       POST /runner/v1/claim {runner_id, allow_child, allow_lead}
              -> 200 {"run": null} or {"run": {run_id, request_id, parent_run_id, harness, kind, paths,
                 task, repo, base_sha, deadline_at, pass}}
  heartbeat   POST /runner/v1/heartbeat {runner_id, runs: [{run_id, container}]} -> {stop: [...], gone: [...]}
  events      POST /runner/v1/runs/{id}/events {runner_id, events: [{type, data}]} -> {accepted: n}
  finish      POST /runner/v1/runs/{id}/finish {runner_id, outcome, code, exit_code, patch, patch_sha256}
              -> {state}; 409 stale_run when the T2 guard matches no row.
SQLite: every route answers 503 dispatch_requires_postgres.
"""
import importlib
import random
import threading
import time
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from veta_engine import dispatch as dispatch_module

from dispatch_support import (
    ACCOUNT,
    AUTH,
    RUNNER_TOKEN,
    claim,
    connect,
    finish,
    heartbeat,
    iso,
    now,
    run_row,
    seed_request,
    seed_run,
    set_run,
    sha256_hex,
)


class Env:
    def __init__(self, api, dsn):
        self.api = api
        self.dsn = dsn
        self.client = TestClient(api.app)


@pytest.fixture
def dispatch_env(pg_dsn, monkeypatch):
    import veta_engine.api as api

    monkeypatch.setenv("VETA_ENGINE_DSN", pg_dsn)
    monkeypatch.delenv("VETA_ENGINE_DB", raising=False)
    monkeypatch.delenv("VETA_ENGINE_LEDGER_DB", raising=False)
    monkeypatch.setenv("VETA_RUNNER_TOKEN", RUNNER_TOKEN)
    importlib.reload(api)
    try:
        yield Env(api, pg_dsn)
    finally:
        for key in ("VETA_ENGINE_DSN", "VETA_RUNNER_TOKEN"):
            monkeypatch.delenv(key, raising=False)
        importlib.reload(api)


def _claimed(response):
    assert response.status_code == 200, response.text
    return response.json()["run"]


def _table_exists(dsn, name):
    with connect(dsn) as conn:
        return conn.execute("SELECT to_regclass(%s)", (name,)).fetchone()[0] is not None


# ---------------------------------------------------------------- schema v3

def test_d01_schema_v3_tables_and_columns_exist(dispatch_env):
    for table in ("engine.requests", "engine.run_specs"):
        assert _table_exists(dispatch_env.dsn, table), f"{table} missing"
    with connect(dispatch_env.dsn) as conn:
        columns = {
            row[0]
            for row in conn.execute(
                "SELECT column_name FROM information_schema.columns "
                "WHERE table_schema = 'engine' AND table_name = 'engine_runs'"
            )
        }
        index = conn.execute(
            "SELECT indexdef FROM pg_indexes WHERE schemaname = 'engine' "
            "AND tablename = 'engine_runs' AND indexdef ILIKE '%UNIQUE%dispatch_key%'"
        ).fetchone()
    wanted = {
        "request_id", "parent_run_id", "retry_of", "harness", "kind", "paths", "dispatch_key",
        "deadline_at", "runner_id", "heartbeat_at", "waiting_at", "pass_sha256", "artifact_sha256",
    }
    assert wanted <= columns, sorted(wanted - columns)
    assert index is not None and "request_id IS NOT NULL" in index[0]


# ---------------------------------------------------------------- D01

def test_d01_two_runners_claim_at_once_one_gets_the_run(dispatch_env):
    for round_no in range(15):
        run_id = f"d01-{round_no}"
        seed_run(dispatch_env.dsn, run_id, request_id=f"req-d01-{round_no}", task="succeed")
        barrier = threading.Barrier(2)
        results = {}

        def go(name, _barrier=barrier, _results=results):
            client = TestClient(dispatch_env.api.app)
            _barrier.wait()
            _results[name] = claim(client, name)

        threads = [threading.Thread(target=go, args=(n,)) for n in ("runner-a", "runner-b")]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        runs = {name: _claimed(resp) for name, resp in results.items()}
        winners = [name for name, run in runs.items() if run is not None]
        assert len(winners) == 1, (round_no, runs)
        run = runs[winners[0]]
        assert run["run_id"] == run_id
        assert run["task"] == "succeed"
        assert run["harness"] == "fake" and run["paths"] == ["src/"]
        assert run["repo"] == "fixture" and len(run["base_sha"]) == 40
        assert isinstance(run["pass"], str) and len(run["pass"]) >= 32
        state, runner_id, pass_hash, epoch, heartbeat_at, deadline_at = run_row(
            dispatch_env.dsn, run_id,
            "state, runner_id, pass_sha256, owner_epoch, heartbeat_at, deadline_at",
        )
        assert state == "running"
        assert runner_id == winners[0]
        assert pass_hash == sha256_hex(run["pass"])
        assert epoch is not None and heartbeat_at is not None and deadline_at is not None
        # finish it, so the next round starts with a free place (the host limit is 4 working runs)
        assert finish(dispatch_env.client, run_id, winners[0]).status_code == 200


def test_d01_two_runners_two_runs_each_gets_a_different_run(dispatch_env):
    seed_run(dispatch_env.dsn, "d01-x", queued_ago=10)
    seed_run(dispatch_env.dsn, "d01-y", queued_ago=5, request_id="req-2")
    barrier = threading.Barrier(2)
    results = {}

    def go(name):
        client = TestClient(dispatch_env.api.app)
        barrier.wait()
        results[name] = _claimed(claim(client, name))

    threads = [threading.Thread(target=go, args=(n,)) for n in ("runner-a", "runner-b")]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(r["run_id"] for r in results.values()) == ["d01-x", "d01-y"]


def test_d01_claim_takes_children_before_new_requests_then_oldest(dispatch_env):
    dsn = dispatch_env.dsn
    seed_run(dsn, "lead-old", request_id="req-old", queued_ago=100)
    seed_run(dsn, "lead-new", request_id="req-new", queued_ago=50)
    seed_run(dsn, "parent", request_id="req-p", state="running", runner_id="r0",
             heartbeat_age=0, waiting=True, owner_epoch=0)
    seed_run(dsn, "child", request_id="req-p", parent="parent", queued_ago=1)
    order = [_claimed(claim(dispatch_env.client, f"r{i}"))["run_id"] for i in range(3)]
    assert order == ["child", "lead-old", "lead-new"]
    assert _claimed(claim(dispatch_env.client, "r9")) is None


def test_d01_claim_skips_runs_of_a_request_that_is_not_active(dispatch_env):
    dsn = dispatch_env.dsn
    seed_request(dsn, "req-stopped", state="stopped")
    seed_run(dsn, "never", request_id="req-stopped")
    assert _claimed(claim(dispatch_env.client, "r1")) is None
    assert run_row(dsn, "never")[0] == "queued"


def test_d01_allow_flags_limit_what_a_runner_may_claim(dispatch_env):
    dsn = dispatch_env.dsn
    seed_run(dsn, "parent", request_id="req-p", state="running", runner_id="r0",
             heartbeat_age=0, waiting=True, owner_epoch=0)
    seed_run(dsn, "child", request_id="req-p", parent="parent")
    seed_run(dsn, "lead", request_id="req-l", queued_ago=-5)
    assert _claimed(claim(dispatch_env.client, "r1", allow_child=False))["run_id"] == "lead"
    assert _claimed(claim(dispatch_env.client, "r2", allow_lead=False))["run_id"] == "child"


# ---------------------------------------------------------------- D02

def _seed_working(dsn, count, prefix="w", state="running", request_id="req-w"):
    for i in range(count):
        seed_run(dsn, f"{prefix}{i}", request_id=request_id, state=state, runner_id="r0",
                 heartbeat_age=0, owner_epoch=0)


def test_d02_fifth_working_run_stays_queued_and_a_waiting_parent_frees_a_place(dispatch_env):
    dsn = dispatch_env.dsn
    _seed_working(dsn, 4)
    seed_run(dsn, "fifth", request_id="req-5")
    assert _claimed(claim(dispatch_env.client, "r1")) is None
    assert run_row(dsn, "fifth")[0] == "queued"
    # a wait that lapsed frees nothing
    set_run(dsn, "w0", waiting_at=now() - timedelta(seconds=5))
    assert _claimed(claim(dispatch_env.client, "r1")) is None
    # a parent that waits for its children frees one place
    set_run(dsn, "w0", waiting_at=now() + timedelta(seconds=60))
    run = _claimed(claim(dispatch_env.client, "r1"))
    assert run is not None and run["run_id"] == "fifth"
    # the place is taken again: w1, w2, w3 and fifth work, a sixth stays queued
    seed_run(dsn, "sixth", request_id="req-6")
    assert _claimed(claim(dispatch_env.client, "r2")) is None
    set_run(dsn, "w1", waiting_at=now() + timedelta(seconds=60))
    assert _claimed(claim(dispatch_env.client, "r2"))["run_id"] == "sixth"
    seed_run(dsn, "seventh", request_id="req-7")
    assert _claimed(claim(dispatch_env.client, "r3")) is None


def test_d02_stopping_run_keeps_its_place_among_the_four(dispatch_env):
    """Ruling 'D1 and D5, a stopping run and the limit of 4': stopping counts until proven dead."""
    dsn = dispatch_env.dsn
    _seed_working(dsn, 3)
    seed_run(dsn, "stopper", request_id="req-s", state="stopping", runner_id="r0",
             heartbeat_age=0, owner_epoch=0)
    seed_run(dsn, "next", request_id="req-n")
    assert _claimed(claim(dispatch_env.client, "r1")) is None
    set_run(dsn, "stopper", state="cancelled", ended_at=iso(now()))
    assert _claimed(claim(dispatch_env.client, "r1"))["run_id"] == "next"


def test_d02_stopping_run_counts_even_while_its_wait_is_still_set(dispatch_env):
    """Review finding (D1 review 1): a waiting parent that is told to stop still holds its container.

    Stop does not clear waiting_at (D2). Ruling: a stopping run keeps its place until proven dead.
    """
    dsn = dispatch_env.dsn
    _seed_working(dsn, 3)
    seed_run(dsn, "stopper", request_id="req-s", state="stopping", runner_id="r0",
             heartbeat_age=0, owner_epoch=0, waiting=True)
    seed_run(dsn, "next", request_id="req-n")
    assert _claimed(claim(dispatch_env.client, "r1")) is None
    assert run_row(dsn, "next")[0] == "queued"
    set_run(dsn, "stopper", state="cancelled", ended_at=iso(now()))
    assert _claimed(claim(dispatch_env.client, "r1"))["run_id"] == "next"


def test_d02_unknown_and_finished_runs_do_not_hold_a_place(dispatch_env):
    dsn = dispatch_env.dsn
    _seed_working(dsn, 2)
    for i, state in enumerate(("unknown", "succeeded", "failed", "cancelled")):
        seed_run(dsn, f"done{i}", request_id="req-done", state=state, runner_id="r0",
                 heartbeat_age=0, owner_epoch=0)
    seed_run(dsn, "next", request_id="req-n")
    assert _claimed(claim(dispatch_env.client, "r1"))["run_id"] == "next"


# ---------------------------------------------------------------- D03

def _working(dsn):
    with connect(dsn) as conn:
        return conn.execute(
            "SELECT count(*) FROM engine.engine_runs WHERE state IN ('running','stopping') "
            "AND (waiting_at IS NULL OR waiting_at < now())"
        ).fetchone()[0]


def _drive_random_tree(env, seed):
    """One random tree of at most 8 runs. Parents wait for their children, as in section 5.

    At every step the next action is random: claim, dispatch the children and wait, or finish.
    The engine must never be the reason nothing can move.
    """
    rng = random.Random(seed)
    dsn = env.dsn
    size = rng.randint(3, 8)
    request_id = f"req-d03-{seed}"
    parent_of = {0: None}
    for i in range(1, size):
        parent_of[i] = i - 1 if rng.random() < 0.6 else rng.randrange(i)
    children = {i: [j for j in range(size) if parent_of[j] == i] for i in range(size)}
    name = lambda i: f"d03-{seed}-n{i}"  # noqa: E731

    seed_run(dsn, name(0), request_id=request_id)
    claimed_by = {}
    phase = {}  # node -> "working" | "waiting"
    finished = set()
    for step in range(400):
        if len(finished) == size:
            break
        actions = ["claim"]
        for node, how in phase.items():
            if node in finished:
                continue
            if how == "working":
                actions.append(("dispatch", node))
            elif all(c in finished for c in children[node]):
                actions.append(("finish", node))
        finishable = [a for a in actions[1:] if a[0] == "finish" or (a[0] == "dispatch" and not children[a[1]])]
        with connect(dsn) as conn:
            queued = conn.execute(
                "SELECT count(*) FROM engine.engine_runs WHERE state = 'queued' AND request_id = %s",
                (request_id,),
            ).fetchone()[0]
        action = rng.choice(actions)
        if queued and not finishable and not any(a[0] == "dispatch" for a in actions[1:]):
            action = "claim"  # nothing else can move: the engine alone must make progress
        if action == "claim":
            run = _claimed(claim(env.client, f"r{rng.randrange(3)}"))
            if queued and not finishable and not any(a[0] == "dispatch" for a in actions[1:]):
                assert run is not None, f"LOCK-UP seed={seed} step={step}: queued run refused, nothing can move"
            if run is not None:
                node = int(run["run_id"].rsplit("n", 1)[1])
                assert node not in claimed_by, f"run {run['run_id']} claimed twice"
                claimed_by[node] = run["run_id"]
                phase[node] = "working"
                assert _working(dsn) <= 4, f"seed={seed}: more than 4 working"
        elif action[0] == "dispatch":
            node = action[1]
            if children[node]:
                for child in children[node]:
                    seed_run(dsn, name(child), request_id=request_id, parent=name(node))
                set_run(dsn, name(node), waiting_at=now() + timedelta(seconds=60))
                phase[node] = "waiting"
            else:
                phase[node] = "waiting"  # a leaf has nothing to wait for
        else:
            node = action[1]
            set_run(dsn, name(node), waiting_at=None)
            resp = finish(env.client, name(node), run_row(dsn, name(node), "runner_id")[0])
            assert resp.status_code == 200, resp.text
            finished.add(node)
    assert len(finished) == size, f"seed={seed}: not all runs finished ({len(finished)}/{size})"


@pytest.mark.parametrize("batch", range(4))
def test_d03_eight_unfinished_runs_all_parents_waiting_everything_finishes(dispatch_env, batch):
    for offset in range(10):
        _drive_random_tree(dispatch_env, batch * 100 + offset)


def test_d03_chain_of_eight_with_every_parent_waiting_still_finishes(dispatch_env):
    """The worst case from the contract: 7 waiting parents and 1 queued leaf."""
    dsn = dispatch_env.dsn
    for i in range(7):
        seed_run(dsn, f"c{i}", request_id="req-chain", state="running", runner_id="r0",
                 heartbeat_age=0, owner_epoch=0, waiting=True,
                 parent=None if i == 0 else f"c{i - 1}")
    seed_run(dsn, "leaf", request_id="req-chain", parent="c6")
    run = _claimed(claim(dispatch_env.client, "r1"))
    assert run is not None and run["run_id"] == "leaf"


# ---------------------------------------------------------------- runner liveness (D04, D05 on the engine side)

def test_d04_silent_runner_turns_run_unknown_after_sixty_seconds(dispatch_env):
    dsn = dispatch_env.dsn
    seed_run(dsn, "silent", state="running", runner_id="r0", heartbeat_age=120, owner_epoch=0)
    seed_run(dsn, "alive", request_id="req-a", state="running", runner_id="r0",
             heartbeat_age=5, owner_epoch=0)
    _claimed(claim(dispatch_env.client, "r1"))  # any runner call may sweep
    state, lease = run_row(dsn, "silent", "state, lease_epoch")
    assert state == "unknown" and lease == 1
    assert run_row(dsn, "alive")[0] == "running"


def test_d04_restarted_runner_asks_about_its_old_run_and_gets_gone(dispatch_env):
    dsn = dispatch_env.dsn
    seed_run(dsn, "old", state="running", runner_id="runner-before", heartbeat_age=1, owner_epoch=0)
    body = heartbeat(dispatch_env.client, "runner-after", runs=["old", "no-such-run"])
    assert body.status_code == 200, body.text
    assert sorted(body.json()["gone"]) == ["no-such-run", "old"]
    assert body.json()["stop"] == []
    assert run_row(dsn, "old")[0] == "unknown"
    # nothing starts it a second time
    assert _claimed(claim(dispatch_env.client, "runner-after")) is None
    assert run_row(dsn, "old")[0] == "unknown"


def test_d04_heartbeat_keeps_own_run_alive_and_returns_stop_for_stopping(dispatch_env):
    dsn = dispatch_env.dsn
    seed_run(dsn, "mine", state="running", runner_id="r1", heartbeat_age=30, owner_epoch=0)
    seed_run(dsn, "halting", request_id="req-h", state="stopping", runner_id="r1",
             heartbeat_age=30, owner_epoch=0)
    body = heartbeat(dispatch_env.client, "r1", runs=["mine", "halting"]).json()
    assert body == {"stop": ["halting"], "gone": []}
    age = connect(dsn).execute(
        "SELECT extract(epoch FROM now() - heartbeat_at) FROM engine.engine_runs WHERE run_id = 'mine'"
    ).fetchone()[0]
    assert age < 5


def test_d05_engine_restart_turns_claimed_run_unknown_and_finish_is_refused(dispatch_env):
    dsn = dispatch_env.dsn
    seed_run(dsn, "d05", task="hang")
    run = _claimed(claim(dispatch_env.client, "r1"))
    assert run["run_id"] == "d05" and run_row(dsn, "d05")[0] == "running"
    importlib.reload(dispatch_env.api)  # a new process: new owner epoch, startup recovery
    client = TestClient(dispatch_env.api.app)
    state, lease = run_row(dsn, "d05", "state, lease_epoch")
    assert state == "unknown" and lease >= 1
    resp = finish(client, "d05", "r1", outcome="succeeded", patch="diff\n")
    assert resp.status_code == 409, resp.text
    assert "stale_run" in resp.text
    state, receipt, artifact = run_row(dsn, "d05", "state, receipt_json, artifact_sha256")
    assert state == "unknown" and receipt is None and artifact is None
    assert heartbeat(client, "r1", runs=["d05"]).json()["gone"] == ["d05"]


# ---------------------------------------------------------------- finish and events

def test_d1x_finish_stores_outcome_patch_hash_and_error_code(dispatch_env):
    dsn = dispatch_env.dsn
    seed_run(dsn, "ok", request_id="req-ok")
    seed_run(dsn, "bad", request_id="req-bad")
    for rid in ("ok", "bad"):
        assert _claimed(claim(dispatch_env.client, "r1")) is not None
    patch = "diff --git a/src/x b/src/x\n+x\n"
    assert finish(dispatch_env.client, "ok", "r1", patch=patch).json() == {"state": "succeeded"}
    assert finish(dispatch_env.client, "bad", "r1", outcome="failed", code="out_of_scope",
                  exit_code=None).json() == {"state": "failed"}
    state, artifact, receipt, ended = run_row(dsn, "ok", "state, artifact_sha256, receipt_json, ended_at")
    assert state == "succeeded" and artifact == sha256_hex(patch) and ended is not None
    import json as _json
    assert _json.loads(receipt)["patch"] == patch
    state, error = run_row(dsn, "bad", "state, error_text")
    assert (state, error) == ("failed", "out_of_scope")
    # the same finish twice is refused: the guard sees a finished run
    assert finish(dispatch_env.client, "ok", "r1", patch=patch).status_code == 409
    # another runner cannot finish it
    seed_run(dsn, "theirs", request_id="req-t", state="running", runner_id="r2",
             heartbeat_age=0, owner_epoch=run_row(dsn, "ok", "owner_epoch")[0])
    assert finish(dispatch_env.client, "theirs", "r1").status_code == 403


def test_d1x_cancelled_is_only_accepted_from_a_stopping_run(dispatch_env):
    dsn = dispatch_env.dsn
    seed_run(dsn, "run-a")
    seed_run(dsn, "run-b", request_id="req-b")
    _claimed(claim(dispatch_env.client, "r1"))
    _claimed(claim(dispatch_env.client, "r1"))
    assert finish(dispatch_env.client, "run-a", "r1", outcome="cancelled", exit_code=None).status_code == 409
    assert run_row(dsn, "run-a")[0] == "running"
    set_run(dsn, "run-b", state="stopping")
    assert finish(dispatch_env.client, "run-b", "r1", outcome="cancelled", exit_code=None).json() == {
        "state": "cancelled"
    }


def test_d1x_events_are_stored_in_order_and_bounded(dispatch_env):
    dsn = dispatch_env.dsn
    seed_run(dsn, "ev")
    _claimed(claim(dispatch_env.client, "r1"))
    url = "/runner/v1/runs/ev/events"
    batch = {"runner_id": "r1", "events": [{"type": "stdout", "data": f"line {i}"} for i in range(5)]}
    resp = dispatch_env.client.post(url, json=batch, headers=AUTH)
    assert resp.status_code == 200 and resp.json() == {"accepted": 5}
    with connect(dsn) as conn:
        rows = conn.execute(
            "SELECT event_type, payload_json FROM engine.audit_events "
            "WHERE run_id = 'ev' AND event_type = 'stdout' ORDER BY sequence_no"
        ).fetchall()
    import json as _json
    assert [(t, _json.loads(p)["data"]) for t, p in rows] == [("stdout", f"line {i}") for i in range(5)]
    # one event over 8 KiB: the whole batch is refused
    big = {"runner_id": "r1", "events": [{"type": "stdout", "data": "ok"}, {"type": "stdout", "data": "x" * 8193}]}
    resp = dispatch_env.client.post(url, json=big, headers=AUTH)
    assert resp.status_code == 413 and "event_too_large" in resp.text
    # 20 MB per run: stop accepting after that
    chunk = {"runner_id": "r1", "events": [{"type": "stdout", "data": "y" * 8192} for _ in range(28)]}
    refused = None
    for _ in range(100):
        resp = dispatch_env.client.post(url, json=chunk, headers=AUTH)
        if resp.status_code != 200:
            refused = resp
            break
    assert refused is not None and refused.status_code == 413 and "run_events_full" in refused.text
    with connect(dsn) as conn:
        total = conn.execute(
            "SELECT coalesce(sum(length(payload_json)), 0) FROM engine.audit_events "
            "WHERE run_id = 'ev' AND event_type = 'stdout'"
        ).fetchone()[0]
    assert total < 21 * 1024 * 1024


def test_d1x_events_from_a_run_the_engine_no_longer_owns_are_refused(dispatch_env):
    dsn = dispatch_env.dsn
    seed_run(dsn, "lost", state="unknown", runner_id="r1", heartbeat_age=0, owner_epoch=0)
    resp = dispatch_env.client.post(
        "/runner/v1/runs/lost/events",
        json={"runner_id": "r1", "events": [{"type": "stdout", "data": "late"}]},
        headers=AUTH,
    )
    assert resp.status_code == 409 and "stale_run" in resp.text


# ---------------------------------------------------------------- access

def test_d1x_runner_routes_need_the_runner_token(dispatch_env, monkeypatch):
    client = dispatch_env.client
    seed_run(dispatch_env.dsn, "guarded")
    body = {"runner_id": "r1", "allow_child": True, "allow_lead": True}
    assert client.post("/runner/v1/claim", json=body).status_code == 401
    assert client.post("/runner/v1/claim", json=body,
                       headers={"Authorization": "Bearer not-the-token"}).status_code == 401
    session = "-".join(("sess", "aayan", "01"))
    assert client.post("/runner/v1/claim", json=body,
                       headers={"X-Session-Token": session, "X-Workspace-Id": "default"}).status_code == 401
    assert client.post("/runner/v1/claim", json=body,
                       headers={"Authorization": f"Bearer {session}"}).status_code == 401
    assert run_row(dispatch_env.dsn, "guarded")[0] == "queued"
    # the runner token is not a user session
    assert client.get("/api/ledger/runs",
                      headers={"Authorization": f"Bearer {RUNNER_TOKEN}", "X-Workspace-Id": "default"}
                      ).status_code == 401
    monkeypatch.delenv("VETA_RUNNER_TOKEN")
    resp = client.post("/runner/v1/claim", json=body, headers=AUTH)
    assert resp.status_code == 503 and "runner_disabled" in resp.text


def test_d1x_sqlite_answers_503_dispatch_requires_postgres(tmp_path, monkeypatch):
    import veta_engine.api as api

    monkeypatch.delenv("VETA_ENGINE_DSN", raising=False)
    monkeypatch.setenv("VETA_ENGINE_DB", str(tmp_path / "engine.db"))
    monkeypatch.setenv("VETA_ENGINE_LEDGER_DB", str(tmp_path / "ledger.db"))
    monkeypatch.setenv("VETA_RUNNER_TOKEN", RUNNER_TOKEN)
    importlib.reload(api)
    try:
        client = TestClient(api.app)
        calls = [
            ("/runner/v1/claim", {"runner_id": "r1", "allow_child": True, "allow_lead": True}),
            ("/runner/v1/heartbeat", {"runner_id": "r1", "runs": []}),
            ("/runner/v1/runs/x/events", {"runner_id": "r1", "events": []}),
            ("/runner/v1/runs/x/finish", {"runner_id": "r1", "outcome": "failed", "code": None,
                                          "exit_code": 1, "patch": None, "patch_sha256": None}),
        ]
        for path, body in calls:
            resp = client.post(path, json=body, headers=AUTH)
            assert resp.status_code == 503, (path, resp.status_code, resp.text)
            assert "dispatch_requires_postgres" in resp.text
    finally:
        for key in ("VETA_ENGINE_DB", "VETA_ENGINE_LEDGER_DB", "VETA_RUNNER_TOKEN"):
            monkeypatch.delenv(key, raising=False)
        importlib.reload(api)


# ---------------------------------------------------------------- D21 (ruling "D1, D21")
# The runner calls claim also when both flags are false. The engine keeps, in memory under the dispatch
# lock and per router (not per module), the first refusal time of the next queued child. It drops the time
# when allow_child is true, when a run is working, or when another child is next. After
# dispatch_module.NO_MEMORY_SECONDS (60 in production, patched here) the child is failed, code no_memory.

def _refuse(env, runner="r1"):
    return _claimed(claim(env.client, runner, allow_child=False, allow_lead=False))


def _waiting_parent_with_child(dsn, tag):
    seed_run(dsn, f"parent-{tag}", request_id=f"req-{tag}", state="running", runner_id="r0",
             heartbeat_age=0, waiting=True, owner_epoch=0)
    seed_run(dsn, f"child-{tag}", request_id=f"req-{tag}", parent=f"parent-{tag}")


def test_d21_all_parents_wait_and_memory_refuses_the_next_child_it_fails_no_memory(dispatch_env, monkeypatch):
    monkeypatch.setattr(dispatch_module, "NO_MEMORY_SECONDS", 1.0)
    dsn = dispatch_env.dsn
    _waiting_parent_with_child(dsn, "a")
    assert _refuse(dispatch_env) is None
    time.sleep(0.5)
    assert _refuse(dispatch_env) is None
    assert run_row(dsn, "child-a")[0] == "queued"
    time.sleep(0.8)
    assert _refuse(dispatch_env) is None
    state, error, ended = run_row(dsn, "child-a", "state, error_text, ended_at")
    assert (state, error) == ("failed", "no_memory") and ended is not None
    assert run_row(dsn, "parent-a")[0] == "running", "the parent is not touched; its wait now returns"


def test_d21_the_timer_restarts_when_a_run_is_working(dispatch_env, monkeypatch):
    monkeypatch.setattr(dispatch_module, "NO_MEMORY_SECONDS", 1.0)
    dsn = dispatch_env.dsn
    _waiting_parent_with_child(dsn, "b")
    assert _refuse(dispatch_env) is None                       # timer starts
    seed_run(dsn, "busy-b", request_id="req-busy-b", state="running", runner_id="r0",
             heartbeat_age=0, owner_epoch=0)
    time.sleep(1.2)
    assert _refuse(dispatch_env) is None                       # a run works: timer dropped, nothing fails
    assert run_row(dsn, "child-b")[0] == "queued"
    set_run(dsn, "busy-b", state="succeeded", ended_at=iso(now()))
    assert _refuse(dispatch_env) is None                       # nothing works: timer starts again
    time.sleep(0.5)
    assert _refuse(dispatch_env) is None
    assert run_row(dsn, "child-b")[0] == "queued"
    time.sleep(0.8)
    assert _refuse(dispatch_env) is None
    assert run_row(dsn, "child-b", "state, error_text") == ("failed", "no_memory")


def test_d21_the_timer_belongs_to_one_child_another_child_starts_it_again(dispatch_env, monkeypatch):
    monkeypatch.setattr(dispatch_module, "NO_MEMORY_SECONDS", 1.0)
    dsn = dispatch_env.dsn
    _waiting_parent_with_child(dsn, "c")
    seed_run(dsn, "child-c2", request_id="req-c", parent="parent-c", queued_ago=-5)
    assert _refuse(dispatch_env) is None                       # head is child-c
    time.sleep(1.2)
    set_run(dsn, "child-c", state="cancelled", ended_at=iso(now()))
    assert _refuse(dispatch_env) is None                       # head is now child-c2: new timer, no failure
    assert run_row(dsn, "child-c2")[0] == "queued"
    time.sleep(1.2)
    assert _refuse(dispatch_env) is None
    assert run_row(dsn, "child-c2", "state, error_text") == ("failed", "no_memory")


def test_d21_a_new_request_lead_run_is_never_failed_for_memory(dispatch_env, monkeypatch):
    monkeypatch.setattr(dispatch_module, "NO_MEMORY_SECONDS", 0.5)
    dsn = dispatch_env.dsn
    seed_run(dsn, "lead-d", request_id="req-d")
    for _ in range(3):
        assert _refuse(dispatch_env) is None
        time.sleep(0.7)
    assert run_row(dsn, "lead-d")[0] == "queued"


def test_d21_with_memory_the_child_is_claimed_and_nothing_fails(dispatch_env, monkeypatch):
    monkeypatch.setattr(dispatch_module, "NO_MEMORY_SECONDS", 0.5)
    dsn = dispatch_env.dsn
    _waiting_parent_with_child(dsn, "e")
    assert _refuse(dispatch_env) is None
    time.sleep(0.7)
    run = _claimed(claim(dispatch_env.client, "r1", allow_child=True, allow_lead=False))
    assert run is not None and run["run_id"] == "child-e"


# ---------------------------------------------------------------- D25, engine side (ruling "D1, D25")

def test_d25_claim_carries_the_approved_account_of_the_harness(dispatch_env):
    dsn = dispatch_env.dsn
    seed_run(dsn, "acc-1", request_id="req-acc-1")
    seed_run(dsn, "acc-2", request_id="req-acc-2", accounts={"other": "x@example.invalid"})
    seed_run(dsn, "acc-3", request_id="req-acc-3", accounts={"fake": "not verified"})
    got = {}
    for _ in range(3):
        run = _claimed(claim(dispatch_env.client, "r1"))
        got[run["run_id"]] = run["account"]
        set_run(dsn, run["run_id"], state="succeeded", ended_at=iso(now()))
    assert got == {"acc-1": ACCOUNT, "acc-2": None, "acc-3": "not verified"}


def test_d25_heartbeat_accounts_are_kept_in_memory_by_harness(dispatch_env):
    heartbeat(dispatch_env.client, "r1", accounts={"fake": "first@example.invalid", "agy": "not verified"})
    assert dispatch_module.LATEST_ACCOUNTS["fake"] == "first@example.invalid"
    heartbeat(dispatch_env.client, "r1", accounts={"fake": "second@example.invalid"})
    assert dispatch_module.LATEST_ACCOUNTS["fake"] == "second@example.invalid"
    assert dispatch_module.LATEST_ACCOUNTS["agy"] == "not verified"
    assert heartbeat(dispatch_env.client, "r1").status_code == 200  # accounts stay optional
