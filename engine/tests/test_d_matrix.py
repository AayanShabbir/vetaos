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


def test_d01_claim_tells_the_runner_the_request_kind(dispatch_env):
    seed_run(dispatch_env.dsn, "r-report", request_id="req-report", queued_ago=10)
    seed_run(dispatch_env.dsn, "r-change", request_id="req-change", queued_ago=5)
    with connect(dispatch_env.dsn) as conn:
        conn.execute(
            "UPDATE engine.requests SET kind = 'report' WHERE request_id = 'req-report'"
        )
    report = _claimed(claim(dispatch_env.client, "r1"))
    change = _claimed(claim(dispatch_env.client, "r2"))
    assert (report["run_id"], report["request_kind"]) == ("r-report", "report")
    assert (change["run_id"], change["request_kind"]) == ("r-change", "change")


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


# ================================================================ Slice D2
# Requests with one approval, fixed roles, parent and child rules, stop, check and review gate.
# Contract: DISPATCH-CONTRACT-V3.md sections 3, 4, 5, 9, 10, 12 and the rulings of section 14.
# Route shapes and helpers: tests/d2_support.py. The `/agent/v1/dispatch` route is the pass-carrying entry
# that D3 extends; D2 owns only its admission rules.
import hashlib  # noqa: E402
import json  # noqa: E402
import tomllib  # noqa: E402

from d2_support import (  # noqa: E402
    BASE,
    FINGERPRINTS,
    OTHER_PATCH_SHA,
    OTHER_WORKSPACE,
    PATCH,
    PATCH_SHA,
    REAL_MODULES,
    RUNNER,
    SESSION,
    check_failed_report,
    detail_code,
    make_d2_env,
    race,
    restore_api,
    review_report,
)

PATCH_WITH_TESTS = (
    "diff --git a/src/a.txt b/src/a.txt\n--- a/src/a.txt\n+++ b/src/a.txt\n@@ -1 +1 @@\n-a\n+b\n"
    "diff --git a/engine/tests/test_a.py b/engine/tests/test_a.py\n--- a/engine/tests/test_a.py\n"
    "+++ b/engine/tests/test_a.py\n@@ -1 +1 @@\n-x\n+y\n"
)


@pytest.fixture
def d2(pg_dsn, monkeypatch, tmp_path):
    env = make_d2_env(pg_dsn, monkeypatch, tmp_path)
    try:
        yield env
    finally:
        dispatch_module.LATEST_ACCOUNTS.clear()
        restore_api(monkeypatch)


def _sha(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def _canonical(terms):
    return json.dumps(terms, sort_keys=True, separators=(",", ":"), ensure_ascii=True)


# ---------------------------------------------------------------- section 4: roles

def test_d2x_roles_toml_is_the_text_of_contract_section_4():
    expected = {
        "claude": {"kinds": ["lead", "core", "review"], "may_dispatch": ["*"]},
        "codex": {"kinds": ["architecture", "review", "core"], "may_dispatch": ["codex"]},
        "antigravity": {"kinds": ["interface"], "may_dispatch": ["antigravity"]},
        "deepseek": {"kinds": ["research", "data"], "may_dispatch": ["deepseek"]},
        "opencode": {"kinds": ["bulk", "review"], "may_dispatch": ["opencode"]},
        "gemini": {"kinds": ["media", "long_read"], "may_dispatch": ["gemini"]},
        "grok": {"kinds": ["live_web", "counter"], "may_dispatch": ["grok"]},
        "perplexity": {"kinds": ["sourced_answer"], "may_dispatch": ["perplexity"]},
        "hermes": {"kinds": ["desk", "test_run"], "may_dispatch": ["hermes"]},
        "review": {"order": ["codex", "opencode", "claude"]},
    }
    assert tomllib.loads((REAL_MODULES / "harnesses" / "roles.toml").read_text()) == expected


@pytest.mark.parametrize("content", [
    None,
    "",
    "this is [ not toml",
    "[claude]\nkinds = []\nmay_dispatch = ['*']\n[review]\norder = ['claude']\n",
    "[claude]\nkinds = ['lead']\nmay_dispatch = ['nobody']\n[review]\norder = ['claude']\n",
    "[claude]\nkinds = ['lead']\nmay_dispatch = ['*']\n[review]\norder = ['ghost']\n",
    "[claude]\nkinds = ['lead']\nmay_dispatch = ['*']\n",
    "[claude]\nkinds = ['lead']\n[review]\norder = ['claude']\n",
])
def test_d2x_a_missing_or_invalid_roles_file_stops_the_engine_at_start(d2, content):
    path = d2.modules / "harnesses" / "roles.toml"
    if content is None:
        path.unlink()
    else:
        path.write_text(content)
    with pytest.raises(Exception):
        importlib.reload(d2.api)
    shutil_copy = REAL_MODULES / "harnesses" / "roles.toml"
    path.write_text(shutil_copy.read_text())
    d2.reload()
    assert d2.create().status_code == 201


# ---------------------------------------------------------------- section 3: request and approval

def test_d2x_a_request_is_a_draft_and_its_digest_covers_the_terms_it_shows(d2):
    dispatch_module.LATEST_ACCOUNTS.update({"claude": "lead@example.invalid"})
    response = d2.create(harnesses=["claude", "antigravity"])
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["state"] == "draft" and body["request_id"]
    terms = body["terms"]
    assert body["digest"] == _sha(_canonical(terms))
    for key in ("goal", "kind", "repo", "base_sha", "lead_harness", "harnesses", "paths", "max_runs",
                "max_minutes", "host", "accounts", "roles_sha256", "harnesses_dir_sha256", "repo_sha256"):
        assert key in terms, key
    assert terms["goal"] == "fix the thing" and terms["base_sha"] == BASE
    assert terms["roles_sha256"] == hashlib.sha256(
        (REAL_MODULES / "harnesses" / "roles.toml").read_bytes()).hexdigest()
    assert terms["repo_sha256"] == hashlib.sha256(
        (REAL_MODULES / "repos" / "vetaos.toml").read_bytes()).hexdigest()
    assert len(terms["harnesses_dir_sha256"]) == 64
    # the account of every allowed harness and of every harness in the review order
    assert set(terms["accounts"]) == {"claude", "antigravity", "codex", "opencode"}
    assert terms["accounts"]["claude"] == "lead@example.invalid"
    assert terms["accounts"]["codex"] == "not verified"
    assert d2.runs(body["request_id"]) == []
    row = d2.request_row(body["request_id"], "state, digest, runs_used")
    assert row == ("draft", body["digest"], 0)


def test_d2x_every_term_changes_the_digest(d2):
    digests = {"base": d2.create().json()["digest"]}
    variants = {
        "goal": {"goal": "another goal"},
        "kind": {"kind": "report"},
        "base_sha": {"base_sha": "c" * 40},
        "lead_harness": {"lead_harness": "codex"},
        "harnesses": {"harnesses": ["claude", "codex"]},
        "paths": {"paths": ["src/"]},
        "max_runs": {"max_runs": 9},
        "max_minutes": {"max_minutes": 61},
    }
    for name, over in variants.items():
        response = d2.create(**over)
        assert response.status_code == 201, (name, response.text)
        digests[name] = response.json()["digest"]
    dispatch_module.LATEST_ACCOUNTS["codex"] = "someone@example.invalid"
    digests["account"] = d2.create().json()["digest"]
    dispatch_module.LATEST_ACCOUNTS.pop("codex")
    roles = d2.modules / "harnesses" / "roles.toml"
    roles.write_text(roles.read_text() + "\n# changed\n")
    d2.reload()
    digests["roles"] = d2.create().json()["digest"]
    roles.write_text((REAL_MODULES / "harnesses" / "roles.toml").read_text())
    d2.write_module("codex", 'version = "1"\n')
    d2.reload()
    digests["modules_dir"] = d2.create().json()["digest"]
    shutil_repo = d2.modules / "repos" / "vetaos.toml"
    shutil_repo.write_text(shutil_repo.read_text() + "\n# changed\n")
    d2.reload()
    digests["repo_file"] = d2.create().json()["digest"]
    assert len(set(digests.values())) == len(digests), digests


def test_d2x_approval_needs_the_exact_digest_activates_once_and_queues_the_lead(d2):
    created = d2.create().json()
    rid = created["request_id"]
    url = f"/engine/v1/requests/{rid}/approve"
    wrong = d2.client.post(url, json={"digest": "0" * 64}, headers=SESSION)
    assert wrong.status_code == 409 and detail_code(wrong) == "digest_mismatch"
    assert d2.request_row(rid, "state")[0] == "draft" and d2.runs(rid) == []
    ok = d2.client.post(url, json={"digest": created["digest"]}, headers=SESSION)
    assert ok.status_code == 200, ok.text
    assert ok.json()["state"] == "active"
    lead_id = ok.json()["lead_run_id"]
    state, approved_by, deadline = d2.request_row(rid, "state, approved_by, deadline_at")
    assert state == "active" and approved_by == "aayan" and deadline is not None
    rows = d2.runs(rid, "run_id, state, parent_run_id, harness, kind, paths, protocol_id, task_key")
    assert rows == [(lead_id, "queued", None, "claude", "lead", ["src/", "docs/"], rid, lead_id)]
    assert d2.task_of(lead_id) == "fix the thing"
    assert d2.request_row(rid, "runs_used")[0] == 1
    again = d2.client.post(url, json={"digest": created["digest"]}, headers=SESSION)
    assert again.status_code == 409 and d2.run_count(rid) == 1


def test_d2x_a_change_after_the_dialog_needs_a_new_approval(d2):
    created = d2.create().json()
    d2.write_module("codex", 'version = "2"\n')
    response = d2.client.post(
        f"/engine/v1/requests/{created['request_id']}/approve",
        json={"digest": created["digest"]}, headers=SESSION)
    assert response.status_code == 409 and detail_code(response) == "digest_mismatch"
    assert d2.request_row(created["request_id"], "state")[0] == "draft"


@pytest.mark.parametrize("over", [
    {"goal": "x" * 5000},
    {"goal": ""},
    {"kind": "merge"},
    {"repo": "../etc"},
    {"repo": "nosuchrepo"},
    {"base_sha": "main"},
    {"lead_harness": "ghost", "harnesses": ["ghost"]},
    {"harnesses": ["claude", "ghost"]},
    {"lead_harness": "codex", "harnesses": ["claude"]},
    {"paths": []},
    {"paths": ["../x/"]},
    {"paths": ["/etc/"]},
    {"paths": ["src/../../x"]},
    {"paths": ["."]},
    {"max_runs": 0},
    {"max_runs": 21},
    {"max_minutes": 4},
    {"max_minutes": 481},
])
def test_d2x_a_bad_request_is_refused_and_leaves_no_row(d2, over):
    response = d2.create(**over)
    assert response.status_code in (400, 413, 422), response.text
    with connect(d2.dsn) as conn:
        assert conn.execute("SELECT count(*) FROM engine.requests").fetchone()[0] == 0


def test_d2x_a_request_belongs_to_its_workspace_and_needs_a_session(d2):
    created = d2.create().json()
    rid = created["request_id"]
    assert d2.client.get(f"/engine/v1/requests/{rid}", headers=SESSION).status_code == 200
    other = d2.client.get(f"/engine/v1/requests/{rid}", headers=OTHER_WORKSPACE)
    assert other.status_code == 404
    other_approve = d2.client.post(
        f"/engine/v1/requests/{rid}/approve", json={"digest": created["digest"]}, headers=OTHER_WORKSPACE)
    assert other_approve.status_code == 404
    assert d2.request_row(rid, "state")[0] == "draft"
    assert d2.client.post("/engine/v1/requests", json={}).status_code == 401
    assert d2.client.post(f"/engine/v1/requests/{rid}/approve", json={"digest": "0" * 64}).status_code == 401


def test_d2x_request_routes_answer_503_on_sqlite(tmp_path, monkeypatch):
    import veta_engine.api as api

    monkeypatch.delenv("VETA_ENGINE_DSN", raising=False)
    monkeypatch.setenv("VETA_ENGINE_DB", str(tmp_path / "engine.db"))
    monkeypatch.setenv("VETA_ENGINE_LEDGER_DB", str(tmp_path / "ledger.db"))
    importlib.reload(api)
    try:
        client = TestClient(api.app)
        calls = [
            ("post", "/engine/v1/requests", {"goal": "x"}),
            ("get", "/engine/v1/requests/x", None),
            ("post", "/engine/v1/requests/x/approve", {"digest": "0" * 64}),
            ("post", "/engine/v1/requests/x/stop", None),
            ("post", "/engine/v1/runs/x/stop-branch", None),
            ("post", "/engine/v1/dispatch/stop-all", None),
        ]
        for method, path, body in calls:
            kwargs = {"headers": SESSION}
            if body is not None:
                kwargs["json"] = body
            resp = getattr(client, method)(path, **kwargs)
            assert resp.status_code == 503, (path, resp.status_code, resp.text)
            assert "dispatch_requires_postgres" in resp.text
        resp = client.post("/agent/v1/dispatch", json={}, headers={"Authorization": "Bearer x"})
        assert resp.status_code == 503 and "dispatch_requires_postgres" in resp.text
    finally:
        for key in ("VETA_ENGINE_DB", "VETA_ENGINE_LEDGER_DB"):
            monkeypatch.delenv(key, raising=False)
        importlib.reload(api)


# ---------------------------------------------------------------- section 5: dispatch rules

def test_d2x_a_dispatch_needs_the_live_pass_of_a_running_run_in_an_active_request(d2):
    lead = d2.start()
    no_pass = d2.client.post("/agent/v1/dispatch", json={"harness": "codex", "files": ["src/a/"], "task": "t"})
    assert no_pass.status_code == 401
    assert d2.dispatch("not-a-pass").status_code == 401
    assert d2.dispatch("sess-aayan-01").status_code == 401  # a user session is not a pass
    with connect(d2.dsn) as conn:
        conn.execute("UPDATE engine.requests SET deadline_at = now() - interval '1 minute' "
                     "WHERE request_id = %s", (lead.request_id,))
    late = d2.dispatch(lead.pass_text)
    assert late.status_code == 403 and detail_code(late) == "request_not_active"
    assert d2.run_count(lead.request_id) == 1
    with connect(d2.dsn) as conn:
        conn.execute("UPDATE engine.requests SET deadline_at = now() + interval '1 hour' "
                     "WHERE request_id = %s", (lead.request_id,))
    assert d2.dispatch(lead.pass_text).status_code == 201
    d2.finish(lead.run_id, "failed", code="exit_1")
    assert d2.dispatch(lead.pass_text, task="again").status_code == 401  # the pass dies with the run


def test_d07_a_child_that_asks_for_more_than_its_parent_gets_403_and_no_row(d2):
    lead = d2.start(harnesses=["claude", "codex"], max_minutes=60)
    before = d2.run_count(lead.request_id)
    refused = [
        (d2.dispatch(lead.pass_text, harness="opencode"), "harness_not_allowed"),
        (d2.dispatch(lead.pass_text, files=["tests/"]), "paths_outside_parent"),
        (d2.dispatch(lead.pass_text, files=["src/", "tests/"]), "paths_outside_parent"),
        (d2.dispatch(lead.pass_text, files=["src"]), "paths_outside_parent"),  # a file is not the directory
        (d2.dispatch(lead.pass_text, minutes=61), "time_exceeds_parent"),
    ]
    for response, code in refused:
        assert response.status_code == 403, (code, response.text)
        assert detail_code(response) == code, response.text
    for bad in (["src/../tests/x"], ["/etc/passwd"], [""], ["."], ["src/./a"], ["a\\b"]):
        response = d2.dispatch(lead.pass_text, files=bad)
        assert response.status_code == 400 and detail_code(response) == "bad_path", (bad, response.text)
    assert d2.run_count(lead.request_id) == before
    ok = d2.dispatch(lead.pass_text, files=["src/a/"], minutes=10)
    assert ok.status_code == 201 and d2.run_count(lead.request_id) == before + 1


def test_d07_a_child_without_minutes_gets_the_deadline_of_its_parent_and_never_later(d2):
    lead = d2.start()
    child = d2.dispatch(lead.pass_text).json()["run_id"]
    short = d2.dispatch(lead.pass_text, files=["docs/"], minutes=5, task="short").json()["run_id"]
    lead_deadline = run_row(d2.dsn, lead.run_id, "deadline_at")[0]
    child_deadline = run_row(d2.dsn, child, "deadline_at")[0]
    short_deadline = run_row(d2.dsn, short, "deadline_at")[0]
    assert child_deadline <= lead_deadline
    assert (lead_deadline - child_deadline).total_seconds() < 5
    assert (short_deadline - lead_deadline).total_seconds() < 0 and (short_deadline - now()).total_seconds() < 310


def test_d07_nested_children_never_get_what_their_parent_lacked(d2):
    lead = d2.start(harnesses=["claude", "codex", "antigravity", "opencode"], max_minutes=60)
    a = d2.dispatch(lead.pass_text, harness="codex", files=["src/a/"], minutes=10, task="a").json()["run_id"]
    c = d2.dispatch(lead.pass_text, harness="codex", files=["src/c/"], minutes=30, task="c").json()["run_id"]
    k = d2.dispatch(lead.pass_text, harness="claude", kind="core", files=["docs/"], minutes=20,
                    task="k").json()["run_id"]
    passes = d2.claim_all()
    assert {a, c, k} <= set(passes)
    base = d2.run_count(lead.request_id)
    # child A (codex, src/a/, 10 minutes) asks for more than it has
    for kwargs, status, code in [
        ({"files": ["src/b/"]}, 403, "paths_outside_parent"),
        ({"files": ["docs/"]}, 403, "paths_outside_parent"),
        ({"files": ["src/"]}, 403, "paths_outside_parent"),
        ({"files": ["src/c/"]}, 403, "paths_outside_parent"),  # a sibling's path
        ({"files": ["src/a/"], "minutes": 11}, 403, "time_exceeds_parent"),
        ({"files": ["src/a/"], "minutes": 20}, 403, "time_exceeds_parent"),
        ({"files": ["src/a/"], "harness": "antigravity"}, 403, "role_forbidden"),
        ({"files": ["src/a/"], "harness": "claude"}, 403, "role_forbidden"),
        ({"files": ["src/a/"], "harness": "opencode"}, 403, "role_forbidden"),
        ({"files": ["src/a/"], "kind": "interface"}, 403, "role_mismatch"),
    ]:
        kwargs.setdefault("harness", "codex")
        response = d2.dispatch(passes[a], task="grandchild", **kwargs)
        assert (response.status_code, detail_code(response)) == (status, code), (kwargs, response.text)
    assert d2.run_count(lead.request_id) == base
    # claude child K (docs/, 20 minutes) may dispatch anything in the list, never outside the list
    outside = d2.dispatch(passes[k], harness="deepseek", files=["docs/"], task="x")
    assert (outside.status_code, detail_code(outside)) == (403, "harness_not_allowed")
    too_late = d2.dispatch(passes[k], harness="codex", files=["docs/"], minutes=21, task="x")
    assert (too_late.status_code, detail_code(too_late)) == (403, "time_exceeds_parent")
    # what a parent has, a grandchild may have: less, never more
    set_run(d2.dsn, c, state="succeeded")  # frees one of the four places
    g = d2.dispatch(passes[a], harness="codex", files=["src/a/x/"], minutes=5, task="g")
    assert g.status_code == 201, g.text
    g_id = g.json()["run_id"]
    g_pass = d2.claim_all()[g_id]
    for kwargs in ({"files": ["src/a/"]}, {"files": ["src/a/x/", "src/a/y/"]}, {"files": ["src/a/x/"], "minutes": 6},
                   {"files": ["docs/"]}):
        response = d2.dispatch(g_pass, harness="codex", task="great-grandchild", **kwargs)
        assert response.status_code == 403, (kwargs, response.text)
    assert d2.run_count(lead.request_id) == base + 1


def test_d08_codex_dispatching_antigravity_gets_role_forbidden_and_no_row(d2):
    lead = d2.start()
    a = d2.dispatch(lead.pass_text, harness="codex", files=["src/a/"]).json()["run_id"]
    a_pass = d2.claim_all()[a]
    count = d2.run_count(lead.request_id)
    refused = d2.dispatch(a_pass, harness="antigravity", files=["src/a/"], kind="interface")
    assert refused.status_code == 403 and detail_code(refused) == "role_forbidden"
    assert d2.run_count(lead.request_id) == count
    # claude may dispatch any harness of the request, and the default kind is the first kind
    ok = d2.dispatch(lead.pass_text, harness="antigravity", files=["docs/"])
    assert ok.status_code == 201
    assert run_row(d2.dsn, ok.json()["run_id"], "kind, harness") == ("interface", "antigravity")
    assert run_row(d2.dsn, a, "kind")[0] == "architecture"
    mismatch = d2.dispatch(lead.pass_text, harness="codex", kind="interface", files=["src/b/"])
    assert mismatch.status_code == 403 and detail_code(mismatch) == "role_mismatch"
    assert d2.run_count(lead.request_id) == count + 1


def test_d09_the_same_dispatch_twice_and_at_the_same_moment_is_one_run(d2):
    lead = d2.start()
    first = d2.dispatch(lead.pass_text, task="same")
    second = d2.dispatch(lead.pass_text, task="same")
    assert (first.status_code, second.status_code) == (201, 200)
    assert first.json()["run_id"] == second.json()["run_id"]
    assert first.json()["existing"] is False and second.json()["existing"] is True
    assert d2.run_count(lead.request_id) == 2
    results = race([lambda: d2.dispatch(lead.pass_text, files=["docs/"], task="burst",
                                        client=TestClient(d2.api.app)) for _ in range(6)])
    assert sorted(r.status_code for r in results) == [200] * 5 + [201]
    assert len({r.json()["run_id"] for r in results}) == 1
    assert d2.run_count(lead.request_id) == 3
    assert d2.request_row(lead.request_id, "runs_used")[0] == 3
    other = d2.dispatch(lead.pass_text, task="other task")  # a different task is a different dispatch
    assert other.status_code == 409 and detail_code(other) == "paths_overlap"


def test_d10_max_runs_reached_gets_429_and_no_row(d2):
    lead = d2.start(max_runs=3)
    a = d2.dispatch(lead.pass_text, files=["src/a/"], task="a")
    b = d2.dispatch(lead.pass_text, files=["src/b/"], task="b")
    assert (a.status_code, b.status_code) == (201, 201)
    over = d2.dispatch(lead.pass_text, files=["docs/"], task="c")
    assert over.status_code == 429 and detail_code(over) == "no_room"
    assert d2.run_count(lead.request_id) == 3 and d2.request_row(lead.request_id, "runs_used")[0] == 3
    again = d2.dispatch(lead.pass_text, files=["src/a/"], task="a")  # a repeat is not a new run
    assert again.status_code == 200 and again.json()["run_id"] == a.json()["run_id"]


def test_d10_eight_unfinished_runs_on_the_host_get_429_and_no_row(d2):
    lead = d2.start(max_runs=20)
    for index in range(7):
        seed_run(d2.dsn, f"pad-{index}", request_id="req-pad", state="queued")
    over = d2.dispatch(lead.pass_text, files=["src/a/"])
    assert over.status_code == 429 and detail_code(over) == "no_room"
    assert d2.run_count(lead.request_id) == 1
    set_run(d2.dsn, "pad-0", state="succeeded")
    assert d2.dispatch(lead.pass_text, files=["src/a/"]).status_code == 201


def test_d20_two_siblings_that_overlap_at_the_same_moment_one_is_accepted_one_refused(d2):
    lead = d2.start(paths=["src/", "docs/"])
    for round_no in range(5):
        base = f"src/r{round_no}/"
        results = race([
            lambda b=base: d2.dispatch(lead.pass_text, files=[b], task=f"left {b}", client=TestClient(d2.api.app)),
            lambda b=base: d2.dispatch(lead.pass_text, files=[b + "y.py"], task=f"right {b}",
                                       client=TestClient(d2.api.app)),
        ])
        assert sorted(r.status_code for r in results) == [201, 409], [r.text for r in results]
        loser = next(r for r in results if r.status_code == 409)
        assert detail_code(loser) == "paths_overlap"
        assert d2.run_count(lead.request_id) == 2 + round_no
    # a finished run no longer blocks, and an ancestor never blocks its own child
    winner = d2.runs(lead.request_id, "run_id, paths")[-1]
    set_run(d2.dsn, winner[0], state="failed")
    assert d2.dispatch(lead.pass_text, files=["src/r4/"], task="after").status_code == 201
    inside = d2.dispatch(lead.pass_text, files=["docs/"], task="docs")
    assert inside.status_code == 201  # the lead holds docs/ itself and is the ancestor


def test_d20_two_requests_race_for_the_last_place_one_is_accepted_one_refused(d2):
    first = d2.start()
    second = d2.start(goal="second request")
    for index in range(5):
        seed_run(d2.dsn, f"pad-{index}", request_id="req-pad", state="queued")
    results = race([
        lambda: d2.dispatch(first.pass_text, files=["src/a/"], client=TestClient(d2.api.app)),
        lambda: d2.dispatch(second.pass_text, files=["src/a/"], client=TestClient(d2.api.app)),
    ])
    assert sorted(r.status_code for r in results) == [201, 429], [r.text for r in results]
    assert d2.run_count(first.request_id) + d2.run_count(second.request_id) == 3


def _failed_child(d2, lead, **kwargs):
    child = d2.dispatch(lead.pass_text, **kwargs).json()["run_id"]
    set_run(d2.dsn, child, state="failed")
    return child


def test_d24_the_same_retry_twice_is_one_new_run_and_a_retry_of_a_retry_is_refused(d2):
    lead = d2.start()
    first = _failed_child(d2, lead, files=["src/a/"], task="work")
    plain = d2.dispatch(lead.pass_text, files=["src/a/"], task="work")
    assert plain.status_code == 200 and plain.json()["run_id"] == first  # no retry flag: the same run
    retry = d2.dispatch(lead.pass_text, files=["src/a/"], task="work", retry_of=first)
    again = d2.dispatch(lead.pass_text, files=["src/a/"], task="work", retry_of=first)
    assert (retry.status_code, again.status_code) == (201, 200), (retry.text, again.text)
    assert retry.json()["run_id"] == again.json()["run_id"] != first
    assert run_row(d2.dsn, retry.json()["run_id"], "retry_of, state") == (first, "queued")
    assert d2.run_count(lead.request_id) == 3
    results = race([lambda: d2.dispatch(lead.pass_text, files=["src/a/"], task="work", retry_of=first,
                                        client=TestClient(d2.api.app)) for _ in range(4)])
    assert {r.json()["run_id"] for r in results} == {retry.json()["run_id"]}
    set_run(d2.dsn, retry.json()["run_id"], state="failed")
    second = d2.dispatch(lead.pass_text, files=["src/a/"], task="work", retry_of=retry.json()["run_id"])
    assert second.status_code == 409 and detail_code(second) == "retry_of_retry"
    assert d2.run_count(lead.request_id) == 3


def test_d24_a_retry_needs_a_failed_or_cancelled_run_that_matches_and_a_tool_without_outside_effects(d2):
    lead = d2.start()
    live = d2.dispatch(lead.pass_text, files=["src/a/"], task="live").json()["run_id"]
    for state in ("queued", "running", "stopping", "succeeded", "unknown"):
        set_run(d2.dsn, live, state=state)
        refused = d2.dispatch(lead.pass_text, files=["src/a/"], task="live", retry_of=live)
        assert refused.status_code == 409 and detail_code(refused) == "not_retryable", state
    set_run(d2.dsn, live, state="cancelled")
    mismatch = d2.dispatch(lead.pass_text, files=["src/a/"], task="a different task", retry_of=live)
    assert mismatch.status_code == 409 and detail_code(mismatch) == "retry_mismatch"
    assert d2.dispatch(lead.pass_text, files=["src/a/"], task="live", retry_of="no-such-run").status_code == 404
    ok = d2.dispatch(lead.pass_text, files=["src/a/"], task="live", retry_of=live)
    assert ok.status_code == 201
    # a tool that can write outside its container: the retry would repeat an unknown effect
    d2.write_module("codex", 'version = "1"\nexternal_write = true\n')
    set_run(d2.dsn, ok.json()["run_id"], state="failed")
    other = _failed_child(d2, lead, files=["src/b/"], task="b")
    refused = d2.dispatch(lead.pass_text, files=["src/b/"], task="b", retry_of=other)
    assert refused.status_code == 409 and detail_code(refused) == "effects_unknown"


def test_d27_a_dispatch_that_leaves_no_free_reviewer_is_refused_and_leaves_no_row(d2):
    lead = d2.start(harnesses=["claude", "codex", "opencode"])
    codex = d2.dispatch(lead.pass_text, harness="codex", files=["src/a/"], task="a")
    assert codex.status_code == 201  # opencode could still review
    count = d2.run_count(lead.request_id)
    refused = d2.dispatch(lead.pass_text, harness="opencode", files=["src/b/"], task="b")
    assert refused.status_code == 409 and detail_code(refused) == "reviewer_needed"
    assert d2.run_count(lead.request_id) == count
    # a run that never delivered does not make anything
    set_run(d2.dsn, codex.json()["run_id"], state="cancelled")
    ok = d2.dispatch(lead.pass_text, harness="opencode", files=["src/b/"], task="b")
    assert ok.status_code == 201
    opencode = ok.json()["run_id"]
    set_run(d2.dsn, codex.json()["run_id"], state="failed")
    # codex made nothing, but a new codex run would use the last free reviewer
    refused_again = d2.dispatch(lead.pass_text, harness="codex", files=["src/c/"], task="c")
    assert refused_again.status_code == 409 and detail_code(refused_again) == "reviewer_needed"
    # a delivered run, an unfinished run and an unknown run all make
    delivered = json.dumps({"outcome": "succeeded", "report": "a report"})  # a succeeded run counts when it delivered
    for state in ("succeeded", "unknown", "running", "queued"):
        set_run(d2.dsn, opencode, state=state, receipt_json=delivered)
        again = d2.dispatch(lead.pass_text, harness="codex", files=["src/d/"], task=f"d {state}")
        assert again.status_code == 409 and detail_code(again) == "reviewer_needed", state
    count = d2.run_count(lead.request_id)
    set_run(d2.dsn, opencode, state="failed")  # nobody made anything with opencode: codex is allowed again
    assert d2.dispatch(lead.pass_text, harness="codex", files=["src/d/"], task="d again").status_code == 201
    assert d2.run_count(lead.request_id) == count + 1


def test_d27_the_model_maker_comes_from_the_vendor_of_the_module(d2):
    for harness in ("claude", "codex"):
        d2.write_module(harness, 'version = "1"\nvendor = "acme"\n')
    d2.reload()
    lead = d2.start(harnesses=["claude", "codex", "opencode"])
    # claude and codex share a maker, so with claude as the lead only opencode could still review
    refused = d2.dispatch(lead.pass_text, harness="opencode", files=["src/b/"], task="b")
    assert refused.status_code == 409 and detail_code(refused) == "reviewer_needed"
    assert d2.run_count(lead.request_id) == 1
    assert d2.dispatch(lead.pass_text, harness="codex", files=["src/a/"], task="a").status_code == 201


def test_d27_earlier_check_and_review_runs_do_not_count_as_makers(d2):
    for harness, vendor in (("claude", "va"), ("codex", "vb"), ("opencode", "vc")):
        d2.write_module(harness, f'version = "1"\nvendor = "{vendor}"\n')
    d2.reload()
    lead = d2.start(harnesses=["claude", "codex", "opencode"])
    codex = d2.dispatch(lead.pass_text, harness="codex", files=["src/a/"], task="a").json()["run_id"]
    refused = d2.dispatch(lead.pass_text, harness="opencode", files=["src/b/"], task="b")
    assert refused.status_code == 409 and detail_code(refused) == "reviewer_needed"
    with connect(d2.dsn) as conn:
        conn.execute("UPDATE engine.engine_runs SET kind = 'review', state = 'succeeded' WHERE run_id = %s", (codex,))
    assert d2.dispatch(lead.pass_text, harness="opencode", files=["src/b/"], task="b").status_code == 201


# ---------------------------------------------------------------- section 10: stop

def _branch(d2):
    """lead -> B (-> B1, B2) and C. B1 is claimed, B2 is still queued (four places are taken)."""
    lead = d2.start(harnesses=["claude", "codex"])
    b = d2.dispatch(lead.pass_text, harness="codex", files=["src/b/"], task="b").json()["run_id"]
    c = d2.dispatch(lead.pass_text, harness="codex", files=["src/c/"], task="c").json()["run_id"]
    passes = d2.claim_all()
    b1 = d2.dispatch(passes[b], harness="codex", files=["src/b/1/"], task="b1").json()["run_id"]
    b2 = d2.dispatch(passes[b], harness="codex", files=["src/b/2/"], task="b2").json()["run_id"]
    passes.update(d2.claim_all())
    assert run_row(d2.dsn, b1)[0] == "running" and run_row(d2.dsn, b2)[0] == "queued"
    return lead, b, c, b1, b2, passes


def test_d12_stopping_a_branch_of_three_stops_them_and_leaves_the_siblings_alone(d2):
    lead, b, c, b1, b2, passes = _branch(d2)
    response = d2.stop_branch(b)
    assert response.status_code == 200, response.text
    assert set(response.json()["stopped"]) == {b, b1} and response.json()["cancelled"] == [b2]
    assert [run_row(d2.dsn, r)[0] for r in (b, b1, b2)] == ["stopping", "stopping", "cancelled"]
    assert [run_row(d2.dsn, r)[0] for r in (lead.run_id, c)] == ["running", "running"]
    # the runner is told to stop exactly those two, and only its report gives `cancelled`
    beat = heartbeat(d2.client, RUNNER, runs=[lead.run_id, b, b1, c])
    assert set(beat.json()["stop"]) == {b, b1}
    for run_id in (b, b1):
        assert d2.finish(run_id, "cancelled").status_code == 200
    assert [run_row(d2.dsn, r)[0] for r in (b, b1, b2, c, lead.run_id)] == [
        "cancelled", "cancelled", "cancelled", "running", "running"]
    assert d2.request_row(lead.request_id, "state")[0] == "active"


def test_d12_a_stopped_branch_refuses_new_dispatches_and_its_pass_dies(d2):
    lead, b, c, b1, b2, passes = _branch(d2)
    d2.stop_branch(b)
    count = d2.run_count(lead.request_id)
    for run_id in (b, b1):
        refused = d2.dispatch(passes[run_id], harness="codex", files=["src/b/9/"], task="new")
        assert refused.status_code == 401, (run_id, refused.text)
    assert d2.dispatch(passes[c], harness="codex", files=["src/c/9/"], task="sibling still may").status_code == 201
    assert d2.run_count(lead.request_id) == count + 1


def test_d12_a_stop_that_is_not_proven_in_30_seconds_is_unknown(d2):
    lead, b, c, b1, b2, passes = _branch(d2)
    d2.stop_branch(b)
    set_run(d2.dsn, b1, updated_at=iso(now() - timedelta(seconds=31)))
    set_run(d2.dsn, b, updated_at=iso(now() - timedelta(seconds=5)))
    heartbeat(d2.client, RUNNER, runs=[lead.run_id, b, c])
    assert run_row(d2.dsn, b1)[0] == "unknown" and run_row(d2.dsn, b)[0] == "stopping"
    late = d2.finish(b1, "cancelled")
    assert late.status_code == 409  # a report after the proof window changes nothing
    assert run_row(d2.dsn, b1)[0] == "unknown"
    assert d2.finish(b, "cancelled").status_code == 200


def test_d12_a_killed_run_is_cancelled_unless_it_held_a_tool_that_writes_outside(d2):
    d2.write_module("codex", 'version = "1"\nexternal_write = false\n')
    d2.write_module("antigravity", 'version = "1"\nexternal_write = true\n')
    lead = d2.start(harnesses=["claude", "codex", "antigravity"])
    safe = d2.dispatch(lead.pass_text, harness="codex", files=["src/a/"], task="a").json()["run_id"]
    risky = d2.dispatch(lead.pass_text, harness="antigravity", files=["src/b/"], task="b").json()["run_id"]
    d2.claim_all()
    assert d2.stop_branch(safe).status_code == 200 and d2.stop_branch(risky).status_code == 200
    assert d2.finish(safe, "cancelled").status_code == 200
    assert d2.finish(risky, "cancelled").status_code == 200
    assert run_row(d2.dsn, safe)[0] == "cancelled"
    assert run_row(d2.dsn, risky, "state, error_text") == ("unknown", "effects_unknown")


def test_d12_stop_request_and_stop_all(d2):
    one = d2.start()
    child = d2.dispatch(one.pass_text, files=["src/a/"], task="a").json()["run_id"]
    other = d2.start(goal="other")
    d2.dispatch(other.pass_text, files=["src/a/"], task="a")
    stopped = d2.client.post(f"/engine/v1/requests/{one.request_id}/stop", headers=SESSION)
    assert stopped.status_code == 200, stopped.text
    assert d2.request_row(one.request_id, "state")[0] == "stopped"
    states = {r[0]: r[1] for r in d2.runs(one.request_id, "run_id, state")}
    assert states[one.run_id] == "stopping" and states[child] in ("stopping", "cancelled")
    assert d2.request_row(other.request_id, "state")[0] == "active"
    assert {r[1] for r in d2.runs(other.request_id, "run_id, state")} <= {"running", "queued"}
    assert d2.dispatch(one.pass_text, files=["src/b/"], task="b").status_code in (401, 403)
    everything = d2.client.post("/engine/v1/dispatch/stop-all", headers=SESSION)
    assert everything.status_code == 200, everything.text
    assert d2.request_row(other.request_id, "state")[0] == "stopped"
    assert {r[1] for r in d2.runs(other.request_id, "run_id, state")} <= {"stopping", "cancelled"}
    assert d2.dispatch(other.pass_text, files=["src/b/"], task="b").status_code in (401, 403)


def test_d12_the_stop_routes_need_a_session_of_the_workspace(d2):
    lead, b, c, b1, b2, passes = _branch(d2)
    for path in (f"/engine/v1/runs/{b}/stop-branch", f"/engine/v1/requests/{lead.request_id}/stop",
                 "/engine/v1/dispatch/stop-all"):
        assert d2.client.post(path).status_code == 401, path
        assert d2.client.post(path, headers={"Authorization": f"Bearer {passes[b]}"}).status_code in (401, 403)
    assert d2.client.post(f"/engine/v1/runs/{b}/stop-branch", headers=OTHER_WORKSPACE).status_code == 404
    assert d2.client.post(f"/engine/v1/requests/{lead.request_id}/stop", headers=OTHER_WORKSPACE).status_code == 404
    assert run_row(d2.dsn, b)[0] == "running"


# ---------------------------------------------------------------- section 9: check and review gate

def _deliver(d2, lead, patch=PATCH):
    response = d2.finish(lead.run_id, "succeeded", patch=patch)
    assert response.status_code == 200, response.text
    return response


def _gate_run(d2, kind):
    passes = d2.claim_all()
    claimed = [d2.claimed[r] for r in passes if d2.claimed[r]["kind"] == kind]
    assert len(claimed) == 1, (kind, passes, [d2.claimed[r]["kind"] for r in passes])
    return claimed[0], passes[claimed[0]["run_id"]]


def _check_ok(d2, lead, patch_sha=PATCH_SHA):
    run, _ = _gate_run(d2, "check")
    assert d2.finish(run["run_id"], "succeeded", patch_sha256=patch_sha).status_code == 200
    return run


def test_d23_a_lead_that_succeeds_while_a_child_runs_stops_it_and_waits_for_the_proof(d2):
    lead = d2.start(harnesses=["claude", "codex"])
    running = d2.dispatch(lead.pass_text, harness="codex", files=["src/a/"], task="a").json()["run_id"]
    queued = d2.dispatch(lead.pass_text, harness="codex", files=["src/b/"], task="b").json()["run_id"]
    d2.claim_all()
    set_run(d2.dsn, queued, state="queued", runner_id=None)
    assert run_row(d2.dsn, running)[0] == "running"
    _deliver(d2, lead)
    assert run_row(d2.dsn, running)[0] == "stopping" and run_row(d2.dsn, queued)[0] == "cancelled"
    assert d2.request_row(lead.request_id, "state")[0] == "active"  # not checking: the container is not proven dead
    assert d2.gate_runs(lead.request_id, "check") == []
    assert d2.client.get(f"/engine/v1/requests/{lead.request_id}", headers=SESSION).json()["state"] == "active"
    assert d2.request_row(lead.request_id, "state")[0] == "active"
    assert d2.finish(running, "cancelled").status_code == 200
    assert d2.request_row(lead.request_id, "state")[0] == "checking"
    checks = d2.gate_runs(lead.request_id, "check")
    assert len(checks) == 1 and checks[0][1] == "queued"


def test_d23_a_descendant_that_is_unknown_gives_needs_owner(d2):
    lead = d2.start(harnesses=["claude", "codex"])
    child = d2.dispatch(lead.pass_text, harness="codex", files=["src/a/"], task="a").json()["run_id"]
    d2.claim_all()
    set_run(d2.dsn, child, state="unknown")
    _deliver(d2, lead)
    state, reason = d2.request_row(lead.request_id, "state, reason")
    assert (state, reason) == ("needs_owner", "unknown_run")
    assert d2.gate_runs(lead.request_id, "check") == []


def test_d2x_a_lead_without_a_patch_or_a_failed_lead_needs_the_owner(d2):
    lead = d2.start()
    assert d2.finish(lead.run_id, "succeeded").status_code == 200
    assert d2.request_row(lead.request_id, "state, reason") == ("needs_owner", "no_patch")
    other = d2.start(goal="second")
    d2.finish(other.run_id, "failed", code="exit_1")
    assert d2.request_row(other.request_id, "state, reason") == ("needs_owner", "lead_failed")
    assert d2.gate_runs(other.request_id, "check") == []


def test_d2x_a_report_without_sources_needs_the_owner_and_is_not_checked(d2):
    lead = d2.start(kind="report")
    assert d2.finish(lead.run_id, "succeeded", report={"answer": "text"}).status_code == 200
    assert d2.request_row(lead.request_id, "state, reason") == ("needs_owner", "no_sources")
    body = d2.client.get(f"/engine/v1/requests/{lead.request_id}", headers=SESSION).json()
    assert body["state"] == "needs_owner" and body["checked"] is False
    assert d2.gate_runs(lead.request_id, "check") == [] and d2.run_count(lead.request_id) == 1


def test_d2x_check_then_review_on_the_same_patch_is_done(d2):
    lead = d2.start()
    _deliver(d2, lead, PATCH_WITH_TESTS)
    sha = _sha(PATCH_WITH_TESTS)
    assert d2.request_row(lead.request_id, "state, patch_sha256") == ("checking", sha)
    check, check_pass = _gate_run(d2, "check")
    assert (check["harness"], check["paths"], check["patch"], check["patch_sha256"]) == (
        "check", [], PATCH_WITH_TESTS, sha)
    assert check["repo"] == "vetaos" and check["base_sha"] == BASE and check["parent_run_id"] == lead.run_id
    nope = d2.dispatch(check_pass, harness="codex", files=["src/a/"], task="no")
    assert nope.status_code == 403 and detail_code(nope) == "gate_run"
    listing = {"stage": "delivered", "failed": [], "failed_total": 0, "fingerprint": "4" * 64,
               "changed_files": ["src/a.txt", "engine/tests/test_a.py"], "changed_files_total": 2,
               "changed_test_files": ["engine/tests/test_a.py"], "changed_test_files_total": 1}
    assert d2.finish(check["run_id"], "succeeded", patch_sha256=sha, report=listing).status_code == 200
    assert d2.request_row(lead.request_id, "state")[0] == "checking"  # the check alone is not done
    review, _ = _gate_run(d2, "review")
    assert review["harness"] == "codex" and review["paths"] == [] and review["parent_run_id"] == lead.run_id
    assert review["patch"] == PATCH_WITH_TESTS and review["patch_sha256"] == sha
    task = d2.task_of(review["run_id"])
    assert task.index("engine/tests/test_a.py") < task.index("src/a.txt")  # changed test files come first
    verdict = review_report("PASS", sha)
    assert d2.finish(review["run_id"], "succeeded", report=verdict).status_code == 200
    state, runs_used = d2.request_row(lead.request_id, "state, runs_used")
    assert (state, runs_used) == ("done", 3)
    body = d2.client.get(f"/engine/v1/requests/{lead.request_id}", headers=SESSION).json()
    assert body["state"] == "done" and body["checked"] is True and body["patch_sha256"] == sha
    receipt = json.loads(run_row(d2.dsn, review["run_id"], "receipt_json")[0])
    assert json.loads(receipt["report"]) == verdict


def test_d2x_the_reviewer_is_the_first_harness_of_the_order_whose_maker_made_no_run(d2):
    lead = d2.start(harnesses=["claude", "codex", "opencode"])
    child = d2.dispatch(lead.pass_text, harness="codex", files=["src/a/"], task="a").json()["run_id"]
    d2.claim_all()
    assert d2.finish(child, "succeeded", report={"answer": "done"}).status_code == 200
    _deliver(d2, lead)
    _check_ok(d2, lead)
    review, _ = _gate_run(d2, "review")
    assert review["harness"] == "opencode"


def test_d2x_without_a_free_reviewer_the_owner_decides(d2):
    for harness in ("claude", "codex", "opencode"):
        d2.write_module(harness, 'version = "1"\nvendor = "acme"\n')
    d2.reload()
    lead = d2.start()
    _deliver(d2, lead)
    _check_ok(d2, lead)
    assert d2.request_row(lead.request_id, "state, reason") == ("needs_owner", "no_reviewer")
    assert d2.gate_runs(lead.request_id, "review") == []


def test_d2x_check_and_review_runs_count_toward_max_runs(d2):
    lead = d2.start(max_runs=2)
    _deliver(d2, lead)
    _check_ok(d2, lead)
    assert d2.request_row(lead.request_id, "state, reason, runs_used") == ("needs_owner", "no_runs_left", 2)
    assert d2.gate_runs(lead.request_id, "review") == []


def test_d15_a_review_verdict_for_another_patch_hash_is_refused(d2):
    lead = d2.start()
    _deliver(d2, lead)
    _check_ok(d2, lead)
    review, _ = _gate_run(d2, "review")
    refused = d2.finish(review["run_id"], "succeeded", report=review_report("PASS", OTHER_PATCH_SHA))
    assert refused.status_code == 409 and detail_code(refused) == "review_patch_mismatch", refused.text
    state, reason = d2.request_row(lead.request_id, "state, reason")
    assert state != "done" and (state, reason) == ("needs_owner", "review_patch_mismatch")
    assert run_row(d2.dsn, review["run_id"])[0] == "failed"


@pytest.mark.parametrize("report", [None, "not json", {"verdict": "MAYBE", "patch_sha256": PATCH_SHA},
                                    {"verdict": "PASS"}, ["PASS"]])
def test_d15_a_review_without_a_valid_verdict_is_never_done(d2, report):
    lead = d2.start()
    _deliver(d2, lead)
    _check_ok(d2, lead)
    review, _ = _gate_run(d2, "review")
    d2.finish(review["run_id"], "succeeded", report=report)
    state, reason = d2.request_row(lead.request_id, "state, reason")
    assert state == "needs_owner" and reason == "review_invalid"


def test_d15_a_check_for_another_patch_hash_is_refused(d2):
    lead = d2.start()
    _deliver(d2, lead)
    run, _ = _gate_run(d2, "check")
    refused = d2.finish(run["run_id"], "succeeded", patch_sha256=OTHER_PATCH_SHA)
    assert refused.status_code == 409 and detail_code(refused) == "check_patch_mismatch"
    assert d2.request_row(lead.request_id, "state, reason") == ("needs_owner", "check_patch_mismatch")
    assert d2.gate_runs(lead.request_id, "review") == []


def test_d2x_a_failed_review_gives_one_repair_lead_run_with_the_findings(d2):
    lead = d2.start()
    _deliver(d2, lead)
    _check_ok(d2, lead)
    review, _ = _gate_run(d2, "review")
    findings = [{"severity": "high", "file": "src/a.txt", "line": 1, "failing_case": "ZZ-unique-finding-ZZ"}]
    assert d2.finish(review["run_id"], "succeeded", report=review_report("FAIL", findings=findings)).status_code == 200
    state, rounds, runs_used = d2.request_row(lead.request_id, "state, repair_rounds, runs_used")
    assert (state, rounds, runs_used) == ("active", 1, 4)
    leads = [r for r in d2.runs(lead.request_id, "run_id, state, parent_run_id, harness, kind")
             if r[2] is None and r[0] != lead.run_id]
    assert len(leads) == 1 and leads[0][1] == "queued" and leads[0][3] == "claude"
    task = d2.task_of(leads[0][0])
    assert "fix the thing" in task and "ZZ-unique-finding-ZZ" in task


def test_d16_the_same_check_failure_twice_gives_needs_owner_and_no_third_lead_run(d2):
    lead = d2.start()
    _deliver(d2, lead)
    run, _ = _gate_run(d2, "check")
    failed = d2.finish(run["run_id"], "failed", code="check_failed", patch_sha256=PATCH_SHA,
                       report=check_failed_report(FINGERPRINTS[0]))
    assert failed.status_code == 200
    assert d2.request_row(lead.request_id, "state, repair_rounds") == ("active", 1)
    passes = d2.claim_all()
    repair = [r for r in passes if d2.claimed[r]["kind"] not in ("check", "review")]
    assert len(repair) == 1
    assert d2.finish(repair[0], "succeeded", patch=PATCH).status_code == 200
    assert d2.request_row(lead.request_id, "state")[0] == "checking"
    run2, _ = _gate_run(d2, "check")
    d2.finish(run2["run_id"], "failed", code="check_failed", patch_sha256=PATCH_SHA,
              report=check_failed_report(FINGERPRINTS[0]))
    assert d2.request_row(lead.request_id, "state, reason") == ("needs_owner", "same_failure")
    lead_runs = [r for r in d2.runs(lead.request_id, "run_id, parent_run_id") if r[1] is None]
    assert len(lead_runs) == 2
    assert d2.claim_all() == {}


def test_d16_two_repair_rounds_at_most_and_then_the_owner_decides(d2):
    lead = d2.start()
    current = lead.run_id
    for round_no in range(3):
        d2.finish(current, "succeeded", patch=PATCH)
        run, _ = _gate_run(d2, "check")
        d2.finish(run["run_id"], "failed", code="check_failed", patch_sha256=PATCH_SHA,
                  report=check_failed_report(FINGERPRINTS[round_no]))
        if round_no < 2:
            assert d2.request_row(lead.request_id, "state, repair_rounds") == ("active", round_no + 1)
            passes = d2.claim_all()
            current = next(r for r in passes if d2.claimed[r]["kind"] not in ("check", "review"))
    assert d2.request_row(lead.request_id, "state, reason, repair_rounds") == ("needs_owner", "repair_limit", 2)
    assert len([r for r in d2.runs(lead.request_id, "run_id, parent_run_id") if r[1] is None]) == 3


def test_d2x_changed_tests_that_fail_the_old_tests_need_the_owner(d2):
    lead = d2.start()
    _deliver(d2, lead, PATCH_WITH_TESTS)
    run, _ = _gate_run(d2, "check")
    d2.finish(run["run_id"], "failed", code="tests_changed", patch_sha256=_sha(PATCH_WITH_TESTS),
              report=check_failed_report(FINGERPRINTS[0], "old_tests"))
    assert d2.request_row(lead.request_id, "state, reason") == ("needs_owner", "tests_changed")
    assert [r for r in d2.runs(lead.request_id, "run_id, parent_run_id") if r[1] is None
            and r[0] != lead.run_id] == []


def test_d2x_a_check_that_cannot_run_needs_the_owner_and_never_repairs(d2):
    lead = d2.start()
    _deliver(d2, lead)
    run, _ = _gate_run(d2, "check")
    d2.finish(run["run_id"], "failed", code="runner_error")
    assert d2.request_row(lead.request_id, "state, reason") == ("needs_owner", "check_error")


def test_d2x_a_check_killed_at_the_deadline_needs_the_owner_and_never_repairs(d2):
    lead = d2.start()
    _deliver(d2, lead)
    run, _ = _gate_run(d2, "check")
    done = d2.finish(run["run_id"], "failed", code="deadline_exceeded", exit_code=137)
    assert done.status_code == 200, done.text
    assert d2.request_row(lead.request_id, "state, reason, repair_rounds") == (
        "needs_owner", "check_error", 0)
    assert [r for r in d2.runs(lead.request_id, "run_id, parent_run_id")
            if r[1] is None and r[0] != lead.run_id] == []
    assert d2.claim_all() == {}


def _seeded_lead(d2, request_id, lead_id="seed-lead"):
    """A request and a running lead that the engine did not create: its lead harness `fake` and repo
    `fixture` are not in roles.toml or repos/. The gate must still end in a clean answer, never a 500."""
    seed_run(d2.dsn, lead_id, request_id=request_id, state="running", runner_id="seed-runner",
             heartbeat_age=0, repo="fixture", base_sha=BASE)
    return lead_id


def test_d2x_a_failed_check_of_a_request_with_an_unknown_lead_harness_needs_the_owner_and_is_no_500(d2):
    lead_id = _seeded_lead(d2, "req-unknown-lead")
    assert d2.finish(lead_id, "succeeded", patch=PATCH, runner="seed-runner").status_code == 200
    run, _ = _gate_run(d2, "check")
    failed = d2.finish(run["run_id"], "failed", code="check_failed", patch_sha256=PATCH_SHA,
                       report=check_failed_report(FINGERPRINTS[0]))
    assert failed.status_code == 200, failed.text
    assert run_row(d2.dsn, run["run_id"])[0] == "failed"
    assert d2.request_row("req-unknown-lead", "state, reason") == ("needs_owner", "lead_harness_unknown")


def test_d2x_a_review_for_a_repo_without_a_repo_file_still_gets_queued(d2):
    lead_id = _seeded_lead(d2, "req-unknown-repo")
    assert d2.finish(lead_id, "succeeded", patch=PATCH_WITH_TESTS, runner="seed-runner").status_code == 200
    run, _ = _gate_run(d2, "check")
    listing = {"stage": "delivered", "failed": [], "failed_total": 0, "fingerprint": "4" * 64,
               "changed_files": ["src/a.txt", "engine/tests/test_a.py"], "changed_files_total": 2,
               "changed_test_files": ["engine/tests/test_a.py"], "changed_test_files_total": 1}
    ok = d2.finish(run["run_id"], "succeeded", patch_sha256=_sha(PATCH_WITH_TESTS), report=listing)
    assert ok.status_code == 200, ok.text
    reviews = d2.gate_runs("req-unknown-repo", "review")
    assert len(reviews) == 1 and reviews[0][1] == "queued"
    task = d2.task_of(reviews[0][0])
    assert "Changed test files:" in task and "src/a.txt" in task


# ================================================================ D2 rulings of 2026-12-22 (engine side)
# "D2, old tests come back without reading the patch" (the review task uses the list the check run sends),
# "D2, no run outlives its request", "D2, a finish that can never be accepted" (engine side).
# These rows replace the earlier header-parser row; see evidence/D2-relock-reason.txt.

def _listing(files, tests, stage="delivered"):
    return {"stage": stage, "failed": [], "failed_total": 0, "fingerprint": "4" * 64,
            "changed_files": list(files), "changed_files_total": len(files),
            "changed_test_files": list(tests), "changed_test_files_total": len(tests)}


def _review_task_after_check(d2, report, patch=PATCH):
    lead = d2.start()
    _deliver(d2, lead, patch)
    run, _ = _gate_run(d2, "check")
    ok = d2.finish(run["run_id"], "succeeded", patch_sha256=_sha(patch), report=report)
    assert ok.status_code == 200, ok.text
    review, _ = _gate_run(d2, "review")
    return d2.task_of(review["run_id"])


def test_d22_the_review_task_uses_the_list_of_changed_files_from_the_check_report(d2):
    names = ["engine/tests/test_é.py", "tests/x b/test_a.py"]
    files = ["src/a.txt", "src/é.py", *names]
    task = _review_task_after_check(d2, _listing(files, names))
    for name in files:
        assert name in task, name
    assert max(task.index(n) for n in names) < task.index("src/a.txt")  # changed test files come first
    assert "forge" in task.lower()  # the reviewer is told to look for a result that was faked on purpose


def test_d22_without_a_list_the_review_task_says_the_list_is_missing_and_reads_no_patch_text(d2):
    patch = "--- a/src/a.txt\n+++ b/src/a.txt\n@@ -1 +1 @@\n-a\n+b\n"
    for report in (None, "not json", {"stage": "delivered"}, {"changed_files": "src/a.txt"}):
        task = _review_task_after_check(d2, report, patch)
        assert "list of changed files is missing" in task
        assert "src/a.txt" not in task and "Changed test files:" not in task


def test_d22_the_engine_has_no_parser_of_patch_text():
    assert not hasattr(dispatch_module, "_changed_paths")


def _lead_with_children(d2, **over):
    lead = d2.start(harnesses=["claude", "codex"], **over)
    a = d2.dispatch(lead.pass_text, harness="codex", files=["src/a/"], task="a").json()["run_id"]
    d2.claim_all()
    b = d2.dispatch(lead.pass_text, harness="codex", files=["src/b/"], task="b").json()["run_id"]
    assert run_row(d2.dsn, a)[0] == "running" and run_row(d2.dsn, b)[0] == "queued"
    return lead, a, b


def _children_cut_off(d2, lead, a, b):
    assert run_row(d2.dsn, a)[0] == "stopping" and run_row(d2.dsn, b)[0] == "cancelled"
    assert d2.claim_all() == {}  # nothing of this request is left to start
    assert d2.finish(a, "cancelled").status_code == 200
    assert run_row(d2.dsn, a)[0] == "cancelled"


def test_d2x_a_report_that_is_refused_leaves_no_child_running_or_queued(d2):
    lead, a, b = _lead_with_children(d2, kind="report")
    assert d2.finish(lead.run_id, "succeeded", report={"a": 1}).status_code == 200
    assert d2.request_row(lead.request_id, "state")[0] == "needs_owner"
    _children_cut_off(d2, lead, a, b)


@pytest.mark.parametrize("how", ["failed", "cancelled", "no_patch"])
def test_d2x_a_lead_that_ends_badly_leaves_no_child_running_or_queued(d2, how):
    lead, a, b = _lead_with_children(d2)
    if how == "no_patch":
        assert d2.finish(lead.run_id, "succeeded").status_code == 200
    elif how == "failed":
        assert d2.finish(lead.run_id, "failed", code="exit_1").status_code == 200
    else:
        set_run(d2.dsn, lead.run_id, state="stopping")
        assert d2.finish(lead.run_id, "cancelled").status_code == 200
    assert d2.request_row(lead.request_id, "state")[0] == "needs_owner"
    _children_cut_off(d2, lead, a, b)


def test_d2x_a_request_that_moves_on_from_checking_cuts_off_what_is_left(d2):
    lead = d2.start(harnesses=["claude", "codex"])
    _deliver(d2, lead)
    run, _ = _gate_run(d2, "check")
    # the lead is finished; two stray child rows of this request that nothing else would end:
    seed_run(d2.dsn, "stray-queued", request_id=lead.request_id, state="queued", parent=lead.run_id, harness="codex")
    seed_run(d2.dsn, "stray-running", request_id=lead.request_id, state="running", parent=lead.run_id,
             harness="codex", runner_id=RUNNER, heartbeat_age=0)
    d2.finish(run["run_id"], "failed", code="runner_error")
    assert d2.request_row(lead.request_id, "state, reason") == ("needs_owner", "check_error")
    assert run_row(d2.dsn, "stray-queued")[0] == "cancelled" and run_row(d2.dsn, "stray-running")[0] == "stopping"


def test_d2x_the_next_request_is_not_blocked_by_the_leftovers_of_a_finished_one(d2):
    lead = d2.start(kind="report", max_runs=20)
    for i in range(7):
        assert d2.dispatch(lead.pass_text, files=[f"src/{i}/"], task=str(i)).status_code == 201
    assert d2.finish(lead.run_id, "succeeded", report={"a": 1}).status_code == 200
    other = d2.start()
    assert d2.dispatch(other.pass_text, files=["docs/a/"]).status_code == 201
    assert d2.dispatch(other.pass_text, files=["docs/b/"], task="z").status_code == 201


def _expire(d2, run_id=None, request_id=None):
    with connect(d2.dsn) as conn:
        if run_id:
            conn.execute("UPDATE engine.engine_runs SET deadline_at = now() - interval '1 hour' WHERE run_id = %s",
                         (run_id,))
        if request_id:
            conn.execute("UPDATE engine.requests SET deadline_at = now() - interval '1 hour' WHERE request_id = %s",
                         (request_id,))


def _sweep(d2):
    d2.claim_all()
    heartbeat(d2.client, RUNNER, [])


def test_d2x_a_queued_child_past_its_deadline_is_failed_with_the_deadline_code(d2):
    lead = d2.start()
    child = d2.dispatch(lead.pass_text, files=["src/a/"]).json()["run_id"]
    _expire(d2, run_id=child)
    _sweep(d2)
    assert run_row(d2.dsn, child, "state, error_text") == ("failed", "deadline_exceeded")
    assert d2.request_row(lead.request_id, "state")[0] == "active"  # the lead goes on without it


def test_d2x_a_queued_lead_past_its_deadline_is_failed_and_the_request_moves_on(d2):
    created = d2.create().json()
    approved = d2.client.post(f"/engine/v1/requests/{created['request_id']}/approve",
                              json={"digest": created["digest"]}, headers=SESSION).json()
    lead_id, request_id = approved["lead_run_id"], created["request_id"]
    _expire(d2, run_id=lead_id, request_id=request_id)
    _sweep(d2)
    assert run_row(d2.dsn, lead_id, "state, error_text") == ("failed", "deadline_exceeded")
    assert d2.request_row(request_id, "state, reason") == ("needs_owner", "lead_failed")


def test_d2x_a_queued_check_run_past_its_deadline_is_failed_and_the_request_moves_on(d2):
    lead = d2.start()
    _deliver(d2, lead)
    (check_row,) = d2.gate_runs(lead.request_id, "check")
    _expire(d2, run_id=check_row[0], request_id=lead.request_id)
    _sweep(d2)
    assert run_row(d2.dsn, check_row[0], "state, error_text") == ("failed", "deadline_exceeded")
    assert d2.request_row(lead.request_id, "state, reason") == ("needs_owner", "check_error")


def _leftovers(d2, request_id, state, workspace="default"):
    seed_request(d2.dsn, request_id, state=state, workspace=workspace)
    seed_run(d2.dsn, f"{request_id}-q", request_id=request_id, state="queued")
    seed_run(d2.dsn, f"{request_id}-r", request_id=request_id, state="running", runner_id=RUNNER, heartbeat_age=0)
    return f"{request_id}-q", f"{request_id}-r"


@pytest.mark.parametrize("state", ["needs_owner", "stopped", "done"])
def test_d2x_stop_request_reaches_every_unfinished_run_whatever_the_state_of_the_request(d2, state):
    queued, running = _leftovers(d2, f"req-left-{state}", state)
    response = d2.client.post(f"/engine/v1/requests/req-left-{state}/stop", headers=SESSION)
    assert response.status_code == 200, response.text
    assert run_row(d2.dsn, queued)[0] == "cancelled" and run_row(d2.dsn, running)[0] == "stopping"
    assert d2.request_row(f"req-left-{state}", "state")[0] in ("stopped", "done")


def test_d2x_stop_all_reaches_every_unfinished_run_of_the_workspace_and_no_other(d2):
    mine = {s: _leftovers(d2, f"req-all-{s}", s) for s in ("needs_owner", "stopped", "done", "active", "checking")}
    other = _leftovers(d2, "req-all-other", "needs_owner", workspace="ws-vetaos-2026")
    response = d2.client.post("/engine/v1/dispatch/stop-all", headers=SESSION)
    assert response.status_code == 200, response.text
    for state, (queued, running) in mine.items():
        assert run_row(d2.dsn, queued)[0] == "cancelled", state
        assert run_row(d2.dsn, running)[0] == "stopping", state
    assert run_row(d2.dsn, other[0])[0] == "queued" and run_row(d2.dsn, other[1])[0] == "running"


def test_d2x_a_report_over_the_limit_is_refused_with_413_and_the_run_stays_open(d2):
    lead = d2.start(kind="report")
    too_big = d2.finish(lead.run_id, "succeeded", report="x" * 262145)
    assert too_big.status_code == 413
    assert run_row(d2.dsn, lead.run_id)[0] == "running"
    # The engine's own limit is 262144 characters, but api.py already refuses any body over 262144 bytes (older, shared by
    # every route, out of D2's scope), and the JSON envelope counts. So the largest report that always gets through is below it.
    assert d2.finish(lead.run_id, "succeeded", report="x" * 200000).status_code == 200


@pytest.mark.parametrize("code", ["tests_changed", "check_failed"])
def test_d2x_a_check_report_at_the_new_limits_is_accepted_and_a_runner_error_retry_ends_the_gate(d2, code):
    lead = d2.start()
    _deliver(d2, lead)
    run, _ = _gate_run(d2, "check")
    names = [f"c::test_{i}_" + "x" * 270 for i in range(200)]
    report = {"stage": "old_tests", "failed": names, "failed_total": 900, "fingerprint": "5" * 64,
              "changed_files": names, "changed_files_total": 900, "changed_test_files": names,
              "changed_test_files_total": 900}
    assert len(json.dumps(report)) < 262144
    assert d2.finish(run["run_id"], "failed", code=code, patch_sha256=PATCH_SHA, report=report).status_code == 200
    assert d2.request_row(lead.request_id, "state")[0] in ("needs_owner", "active")


def test_d2x_the_runner_error_retry_without_patch_and_report_is_accepted_for_a_check_run(d2):
    lead = d2.start()
    _deliver(d2, lead)
    run, _ = _gate_run(d2, "check")
    body = {"runner_id": RUNNER, "outcome": "failed", "code": "runner_error", "exit_code": None,
            "patch": None, "patch_sha256": None}
    answer = d2.client.post(f"/runner/v1/runs/{run['run_id']}/finish", json=body, headers=AUTH)
    assert answer.status_code == 200, answer.text
    assert d2.request_row(lead.request_id, "state, reason") == ("needs_owner", "check_error")


# ================================================================ second review (reviews/D2.json, tree a59571e4)
# Ruling "D2, a free reviewer": only runs that delivered a patch or a report count as makers.

@pytest.mark.parametrize("delivers,status", [("nothing", 201), ("patch", 409), ("report", 409)])
def test_d27_a_finished_run_that_delivered_neither_patch_nor_report_is_not_a_maker(d2, delivers, status):
    lead = d2.start(harnesses=["claude", "codex", "opencode"])
    child = d2.dispatch(lead.pass_text, harness="opencode", files=["src/a/"], task="a").json()["run_id"]
    d2.claim_all()
    kwargs = {"nothing": {}, "patch": {"patch": PATCH}, "report": {"report": {"answer": "x"}}}[delivers]
    assert d2.finish(child, "succeeded", **kwargs).status_code == 200
    # opencode is the only free reviewer left if codex is used: allowed only when opencode made nothing
    answer = d2.dispatch(lead.pass_text, harness="codex", files=["src/b/"], task="b")
    assert answer.status_code == status, answer.text
    if status == 409:
        assert detail_code(answer) == "reviewer_needed"


def test_d27_at_the_gate_a_succeeded_run_without_patch_or_report_does_not_choose_the_reviewer(d2):
    lead = d2.start(harnesses=["claude", "codex", "opencode"])
    child = d2.dispatch(lead.pass_text, harness="codex", files=["src/a/"], task="a").json()["run_id"]
    d2.claim_all()
    assert d2.finish(child, "succeeded").status_code == 200
    _deliver(d2, lead)
    _check_ok(d2, lead)
    review, _ = _gate_run(d2, "review")
    assert review["harness"] == "codex"  # codex made nothing, so it is still the first free reviewer


# ================================================================ ruling "D2, one finish body": both limits meet in one test
# The bytes the real runner client sends go to the real engine app (its 262,144-byte body guard included).

import io  # noqa: E402
import sys  # noqa: E402
import types  # noqa: E402
import urllib.error  # noqa: E402
from pathlib import Path  # noqa: E402

from dispatch_support import RUNNER_TOKEN  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "runner"))


def _real_runner(d2, monkeypatch, tmp_path):
    """A runner whose client is the real EngineClient; urlopen hands the exact request bytes to the real app."""
    from veta_runner import engine as engine_client
    from veta_runner import lifecycle
    from veta_runner.config import Config

    sent = []

    class Response:
        def __init__(self, answer):
            self.status = answer.status_code
            self._raw = answer.content

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def read(self):
            return self._raw

    def urlopen(request, timeout=None):
        sent.append(request.data)
        headers = {k: v for k, v in request.header_items() if k.lower() != "content-length"}
        answer = d2.client.post(request.full_url.replace("http://engine.test", ""), content=request.data, headers=headers)
        if answer.status_code >= 400:
            raise urllib.error.HTTPError(request.full_url, answer.status_code, "x", {}, io.BytesIO(answer.content))
        return Response(answer)

    monkeypatch.setattr(engine_client.urllib.request, "urlopen", urlopen)
    runner = lifecycle.Runner(Config(
        engine_url="http://engine.test", token=RUNNER_TOKEN, modules_dir=str(tmp_path / "modules"),
        state_dir=str(tmp_path / "state"), repo_base=str(tmp_path)))
    runner.runner_id = RUNNER
    runner.client = engine_client.EngineClient("http://engine.test", RUNNER_TOKEN)
    return runner, sent


def _go(runner, run_id, outcome, code, patch, report):
    run = types.SimpleNamespace(run_id=run_id, forgotten=False, terminal_handled=False)
    sha = None if patch is None else _sha(patch)
    return runner._finish_until_done(run, outcome, code, 0, patch, sha, report=report)


def test_d2x_a_patch_of_much_non_ascii_text_under_200_kib_reaches_the_engine(d2, monkeypatch, tmp_path):
    runner, sent = _real_runner(d2, monkeypatch, tmp_path)
    lead = d2.start()
    patch = "diff --git a/src/a.txt b/src/a.txt\n--- a/src/a.txt\n+++ b/src/a.txt\n@@ -1 +1 @@\n-a\n" + "".join(
        "+" + "日本語のテキスト" * 4 + "\n" for _ in range(2000))
    assert 150_000 < len(patch.encode("utf-8")) < 200 * 1024
    assert _go(runner, lead.run_id, "succeeded", None, patch, None) is True
    assert len(sent) == 1 and len(sent[0]) <= 262144 and b"\\u" not in sent[0]
    state, error_text = run_row(d2.dsn, lead.run_id, "state, error_text")
    assert (state, error_text) == ("succeeded", None)
    assert d2.request_row(lead.request_id, "state")[0] == "checking"


def test_d2x_a_patch_and_a_report_that_fit_alone_but_not_together_end_as_report_too_large_not_runner_error(
        d2, monkeypatch, tmp_path):
    runner, sent = _real_runner(d2, monkeypatch, tmp_path)
    lead = d2.start()
    _deliver(d2, lead)
    check_run, _ = _gate_run(d2, "check")
    patch = "+" + "a" * 150_000 + "\n"
    assert _go(runner, check_run["run_id"], "succeeded", None, patch, "r" * 150_000) is True
    assert len(sent) == 1 and len(sent[0]) < 1000  # the oversized body was never sent
    assert run_row(d2.dsn, check_run["run_id"], "state, error_text") == ("failed", "report_too_large")


def test_d2x_a_report_that_is_too_large_alone_ends_as_report_too_large_not_runner_error(d2, monkeypatch, tmp_path):
    runner, sent = _real_runner(d2, monkeypatch, tmp_path)
    lead = d2.start(kind="report")
    assert _go(runner, lead.run_id, "succeeded", None, None, "r" * 262_100) is True
    assert len(sent) == 1 and len(sent[0]) < 1000
    assert run_row(d2.dsn, lead.run_id, "state, error_text") == ("failed", "report_too_large")


def test_d2x_a_patch_that_is_too_large_in_the_body_ends_as_patch_too_large_not_runner_error(d2, monkeypatch, tmp_path):
    runner, sent = _real_runner(d2, monkeypatch, tmp_path)
    lead = d2.start()
    assert _go(runner, lead.run_id, "succeeded", None, "\n" * 150_000, None) is True
    assert len(sent) == 1 and len(sent[0]) < 1000
    assert run_row(d2.dsn, lead.run_id, "state, error_text") == ("failed", "patch_too_large")


# ------------------------------------------------------------ D3: the run pass, /agent/v1 and `veta`

import json  # noqa: E402
from datetime import datetime, timezone  # noqa: E402

from d2_support import PATCH, PATCH_SHA, SESSION, detail_code, race  # noqa: E402
from d3_support import bearer, emit, live_server, veta  # noqa: E402

AGENT_CALLS = (
    ("get", "/agent/v1/status", None),
    ("post", "/agent/v1/dispatch", {"harness": "codex", "files": ["src/x/"], "task": "later"}),
    ("post", "/agent/v1/wait", {"runs": []}),
    ("get", "/agent/v1/runs/{run}/result", None),
    ("post", "/agent/v1/runs/{run}/stop", None),
)


def _agent(d2, pass_text, method, path, body=None, run="run-none"):
    kwargs = {"headers": bearer(pass_text)}
    if method == "post":
        kwargs["json"] = body or {}
    return getattr(d2.client, method)(path.format(run=run), **kwargs)


def _child(d2, pass_text, files, task, **kwargs):
    response = d2.dispatch(pass_text, files=files, task=task, **kwargs)
    assert response.status_code == 201, response.text
    return response.json()["run_id"]


def _family(d2):
    """A lead with two claimed children, a and b. Child a (claude) has one claimed child."""
    lead = d2.start()
    a = _child(d2, lead.pass_text, ["src/a/"], "task for a", harness="claude")
    b = _child(d2, lead.pass_text, ["src/b/"], "task for b")
    passes = d2.claim_all()
    grandchild = _child(d2, passes[a], ["src/a/x/"], "task for the grandchild")
    passes.update(d2.claim_all())
    return lead, a, b, grandchild, passes


@pytest.mark.parametrize("ending", ["succeeded", "failed", "stopping", "unknown"])
def test_d11_a_pass_is_refused_after_its_run_ended(d2, ending):
    lead = d2.start()
    child = _child(d2, lead.pass_text, ["src/a/"], "t", harness="claude")
    pass_text = d2.claim_all()[child]
    assert _agent(d2, pass_text, "get", "/agent/v1/status").status_code == 200
    if ending == "stopping":
        assert d2.stop_branch(child).status_code == 200
    elif ending == "unknown":
        set_run(d2.dsn, child, state="unknown")
    else:
        assert d2.finish(child, ending, code=None if ending == "succeeded" else "exit_1").status_code == 200
    before = d2.run_count(lead.request_id)
    for method, path, body in AGENT_CALLS:
        response = _agent(d2, pass_text, method, path, body, run=child)
        assert response.status_code == 401, (path, response.text)
        assert detail_code(response) == "pass_invalid"
    assert d2.run_count(lead.request_id) == before


def test_d11_a_pass_is_refused_on_every_other_route(d2):
    lead = d2.start()
    checked, expected, walked = 0, 0, set()
    for path, operations in d2.api.app.openapi()["paths"].items():  # app.routes hides included routers
        if not path.startswith(("/engine/", "/runner/", "/api/")):
            continue
        url = path.replace("{request_id}", lead.request_id).replace("{run_id}", lead.run_id)
        walked.add(path)
        url = url.replace("{protocol_id}", "p").replace("{command_id}", "c").replace("{task_key}", "t")
        for method in (name.upper() for name in operations):
            expected += 3
            for headers in (
                {**bearer(lead.pass_text), "X-Workspace-Id": "default"},
                {"X-Session-Token": lead.pass_text, "X-Workspace-Id": "default"},
                {"X-Veta-Session": lead.pass_text, "X-Workspace-Id": "default"},
            ):
                kwargs = {"headers": headers}
                if method == "POST":
                    kwargs["json"] = {"runner_id": "runner-t", "events": []}
                response = d2.client.request(method, url, **kwargs)
                assert response.status_code in (401, 403), (method, url, response.status_code, response.text)
                checked += 1
    assert checked == expected
    assert {"/engine/v1/requests/{request_id}/stream", "/runner/v1/claim", "/api/ledger/runs",
            "/engine/v1/dispatch/stop-all"} <= walked
    assert run_row(d2.dsn, lead.run_id)[0] == "running"


def test_d11_a_pass_of_another_run_reaches_nothing_outside_its_own_tree(d2):
    lead, a, b, grandchild, passes = _family(d2)
    for caller, target in ((b, a), (b, grandchild), (a, b), (a, lead.run_id), (grandchild, a), (b, b)):
        caller_pass = passes[caller]
        for response in (
            _agent(d2, caller_pass, "get", "/agent/v1/runs/{run}/result", run=target),
            _agent(d2, caller_pass, "post", "/agent/v1/runs/{run}/stop", run=target),
            _agent(d2, caller_pass, "post", "/agent/v1/wait", {"runs": [target]}),
        ):
            assert response.status_code == 403, (caller, target, response.text)
            assert detail_code(response) == "not_descendant"
    for run_id in (lead.run_id, a, b, grandchild):
        assert run_row(d2.dsn, run_id)[0] == "running"
    assert run_row(d2.dsn, b, "waiting_at")[0] is None  # a refused wait frees no place
    seen = _agent(d2, passes[b], "get", "/agent/v1/status").json()
    assert seen["run_id"] == b and seen["runs"] == []
    mine = _agent(d2, lead.pass_text, "get", "/agent/v1/status").json()
    assert {r["run_id"] for r in mine["runs"]} == {a, b, grandchild}
    assert "task for" not in json.dumps(mine)
    assert _agent(d2, lead.pass_text, "get", "/agent/v1/runs/{run}/result", run=grandchild).status_code == 200
    # a run of another request is as foreign as a run that does not exist
    assert d2.finish(grandchild).status_code == 200  # one of the four places is free for the other lead
    other = d2.start(harnesses=["claude", "codex", "opencode"], paths=["other/"])
    for target in (other.run_id, "run-does-not-exist"):
        response = _agent(d2, lead.pass_text, "post", "/agent/v1/runs/{run}/stop", run=target)
        assert (response.status_code, detail_code(response)) == (403, "not_descendant")


def test_d11_a_user_session_is_refused_on_agent_routes(d2):
    lead = d2.start()
    for method, path, body in AGENT_CALLS:
        for headers in (SESSION, {**bearer("sess-aayan-01"), "X-Workspace-Id": "default"}, {}):
            kwargs = {"headers": headers}
            if method == "post":
                kwargs["json"] = body or {}
            response = getattr(d2.client, method)(path.format(run=lead.run_id), **kwargs)
            assert response.status_code == 401, (path, headers, response.text)
    assert d2.run_count(lead.request_id) == 1


def test_d11_the_pass_is_stored_only_as_a_hash_and_never_logged(d2, caplog, capfd):
    lead = d2.start()
    child = _child(d2, lead.pass_text, ["src/a/"], "t")
    child_pass = d2.claim_all()[child]
    emit(d2.client, child, f"my pass is {child_pass}.", f"{child_pass}{child_pass}", f"x{child_pass}y")
    for method, path, body in AGENT_CALLS:
        _agent(d2, child_pass, method, path, body, run=child)
    dumps = []
    with connect(d2.dsn) as conn:
        for table in ("requests", "engine_runs", "run_specs", "audit_events"):
            dumps.append(str(conn.execute(f"SELECT * FROM engine.{table}").fetchall()))
    captured = capfd.readouterr()
    everything = "".join(dumps) + caplog.text + captured.out + captured.err
    assert child_pass not in everything and lead.pass_text not in everything
    assert "my pass is [pass]." in everything
    assert run_row(d2.dsn, child, "pass_sha256")[0] == _sha(child_pass)


def test_d3x_stored_events_carry_no_task_text_and_no_runner_token(d2):
    lead = d2.start(goal="rewrite the billing module today")
    task = 'change "the parser" so it works\nand then also update the documentation page'
    child = _child(d2, lead.pass_text, ["src/a/"], task)
    emit(d2.client, lead.run_id, f"running: {task.splitlines()[0]}", json.dumps({"cmd": task}),
         "goal was: rewrite the billing module today", f"token {RUNNER_TOKEN}")
    d2.claim_all()
    emit(d2.client, child, f"got {task.splitlines()[1]}")
    with connect(d2.dsn) as conn:
        stored = str(conn.execute("SELECT payload_json FROM engine.audit_events ORDER BY run_id, sequence_no").fetchall())
    assert "got [task]" in stored and "goal was: [task]" in stored and "token [token]" in stored
    assert "billing module" not in stored and RUNNER_TOKEN not in stored
    assert "update the documentation" not in stored


def test_d3x_wait_marks_the_parent_as_waiting_and_that_frees_a_place(d2):
    lead = d2.start()
    idle = _agent(d2, lead.pass_text, "post", "/agent/v1/wait")
    assert idle.status_code == 200 and idle.json() == {"finished": True, "runs": []}
    assert run_row(d2.dsn, lead.run_id, "waiting_at")[0] is None  # nothing to wait on
    a = _child(d2, lead.pass_text, ["src/a/"], "a")
    b = _child(d2, lead.pass_text, ["src/b/"], "b")
    d2.claim_all()
    waiting = _agent(d2, lead.pass_text, "post", "/agent/v1/wait")
    assert waiting.status_code == 200
    assert waiting.json()["finished"] is False
    assert {(r["run_id"], r["state"]) for r in waiting.json()["runs"]} == {(a, "running"), (b, "running")}
    until = run_row(d2.dsn, lead.run_id, "waiting_at")[0]
    ahead = (until - datetime.now(timezone.utc)).total_seconds()
    assert 25 < ahead <= 30
    for name, files in (("c", ["src/c/"]), ("d", ["src/d/"]), ("e", ["src/e/"])):
        _child(d2, lead.pass_text, files, name)
    assert len(d2.claim_all()) == 2  # a, b, c, d work; the waiting lead does not count; e stays queued
    one = _agent(d2, lead.pass_text, "post", "/agent/v1/wait", {"runs": [a]})
    assert [r["run_id"] for r in one.json()["runs"]] == [a]
    d2.finish(a)
    done = _agent(d2, lead.pass_text, "post", "/agent/v1/wait", {"runs": [a]}).json()
    assert done == {"finished": True, "runs": [{"run_id": a, "state": "succeeded"}]}


def test_d3x_result_gives_report_and_patch_only_when_the_run_is_finished(d2):
    lead = d2.start()
    child = _child(d2, lead.pass_text, ["src/a/"], "t")
    early = _agent(d2, lead.pass_text, "get", "/agent/v1/runs/{run}/result", run=child).json()
    assert early == {"run_id": child, "state": "queued", "code": None, "report": None, "patch": None,
                     "patch_sha256": None}
    d2.claim_all()
    d2.finish(child, patch=PATCH, report="what I did")
    done = _agent(d2, lead.pass_text, "get", "/agent/v1/runs/{run}/result", run=child).json()
    assert done == {"run_id": child, "state": "succeeded", "code": None, "report": "what I did",
                    "patch": PATCH, "patch_sha256": PATCH_SHA}
    failed = _child(d2, lead.pass_text, ["src/b/"], "u")
    d2.claim_all()
    d2.finish(failed, "failed", code="out_of_scope")
    result = _agent(d2, lead.pass_text, "get", "/agent/v1/runs/{run}/result", run=failed).json()
    assert (result["state"], result["code"]) == ("failed", "out_of_scope")


def test_d3x_a_run_stops_its_own_branch_and_nothing_else(d2):
    lead, a, b, grandchild, passes = _family(d2)
    response = _agent(d2, lead.pass_text, "post", "/agent/v1/runs/{run}/stop", run=a)
    assert response.status_code == 200
    assert sorted(response.json()["stopped"]) == sorted([a, grandchild])
    assert [run_row(d2.dsn, r)[0] for r in (a, grandchild, b, lead.run_id)] == [
        "stopping", "stopping", "running", "running"]
    assert _agent(d2, passes[a], "get", "/agent/v1/status").status_code == 401


@pytest.mark.parametrize("body", [
    {"task": "bad \ud800 text"}, {"task": "nul \x00 text"}, {"retry_of": {"a": 1}}, {"retry_of": "a\x00"},
    {"files": ["src/\ud800"]},
])
def test_d3x_text_that_the_database_cannot_hold_is_refused_not_an_error(d2, body):
    lead = d2.start()
    payload = {"harness": "codex", "files": ["src/a/"], "task": "t", **body}
    response = d2.client.post("/agent/v1/dispatch", content=json.dumps(payload).encode(),
                              headers={**bearer(lead.pass_text), "Content-Type": "application/json"})
    assert response.status_code == 400, response.text
    assert d2.run_count(lead.request_id) == 1


@pytest.mark.parametrize("body", [{"runs": "x"}, {"runs": [1]}, {"runs": ["a"] * 51}, {"other": 1}, []])
def test_d3x_a_bad_wait_body_is_refused(d2, body):
    lead = d2.start()
    response = _agent(d2, lead.pass_text, "post", "/agent/v1/wait", body or [1])
    assert response.status_code in (400, 422), response.text


def test_d3x_agent_routes_answer_503_on_sqlite(tmp_path, monkeypatch):
    import veta_engine.api as api

    monkeypatch.delenv("VETA_ENGINE_DSN", raising=False)
    monkeypatch.setenv("VETA_ENGINE_DB", str(tmp_path / "e.db"))
    monkeypatch.setenv("VETA_ENGINE_LEDGER_DB", str(tmp_path / "l.db"))
    importlib.reload(api)
    try:
        client = TestClient(api.app)
        for method, path, body in AGENT_CALLS:
            kwargs = {"headers": bearer("anything")}
            if method == "post":
                kwargs["json"] = body or {}
            response = getattr(client, method)(path.format(run="r"), **kwargs)
            assert response.status_code == 503, (path, response.text)
    finally:
        monkeypatch.delenv("VETA_ENGINE_DB", raising=False)
        monkeypatch.delenv("VETA_ENGINE_LEDGER_DB", raising=False)
        importlib.reload(api)


def test_d09_the_same_dispatch_through_veta_twice_and_at_the_same_moment_is_one_run(d2, tmp_path):
    lead = d2.start()
    args = ("dispatch", "codex", "--files", "src/a/", "--task", "same")
    with live_server(d2.api.app) as url:
        first = veta(url, lead.pass_text, tmp_path, *args)
        second = veta(url, lead.pass_text, tmp_path, *args)
        assert (first.returncode, second.returncode) == (0, 0), first.stderr + second.stderr
        assert first.stdout == second.stdout and first.stdout.startswith("run-")
        assert d2.run_count(lead.request_id) == 2
        results = race([lambda: veta(url, lead.pass_text, tmp_path, "dispatch", "codex", "--files", "docs/",
                                     "--task", "burst") for _ in range(6)])
        assert [r.returncode for r in results] == [0] * 6, [r.stderr for r in results]
        assert len({r.stdout for r in results}) == 1
        assert d2.run_count(lead.request_id) == 3
        assert d2.request_row(lead.request_id, "runs_used")[0] == 3


def test_d3x_veta_drives_a_child_from_dispatch_to_result(d2, tmp_path):
    lead = d2.start(max_runs=2)
    with live_server(d2.api.app) as url:
        def run(*args):
            return veta(url, lead.pass_text, tmp_path, *args)

        child = run("dispatch", "codex", "--files", "src/a/", "--task", "build it").stdout.strip()
        assert run("result", child).returncode == 4
        waiting = run("wait", child, "--for", "1")
        assert (waiting.returncode, waiting.stdout) == (75, f"{child} queued\n"), waiting.stderr
        full = run("dispatch", "codex", "--files", "src/b/", "--task", "more")
        assert full.returncode == 75 and "no_room" in full.stderr
        refused = run("dispatch", "codex", "--files", "elsewhere/", "--task", "out")
        assert refused.returncode == 3 and "paths_outside_parent" in refused.stderr
        d2.claim_all()
        d2.finish(child, report="built")
        assert run("wait").returncode == 0
        assert run("result", child).stdout == "built"
        assert json.loads(run("status").stdout)["runs"][0]["state"] == "succeeded"
        assert run("stop", lead.run_id).returncode == 3
        assert run("stop", child).returncode == 0
    d2.finish(lead.run_id, "failed", code="exit_1")


# ------------------------------------------------ D3: ruling "a pass in what a run sends"


def _everything_stored(dsn):
    with connect(dsn) as conn:
        return "".join(
            str(conn.execute(f"SELECT * FROM engine.{table}").fetchall())
            for table in ("requests", "engine_runs", "run_specs", "audit_events")
        )


def _claimed_child(d2):
    lead = d2.start()
    child = _child(d2, lead.pass_text, ["src/a/"], "t", harness="claude")
    return lead, child, d2.claim_all()[child]


@pytest.mark.parametrize("outcome", ["succeeded", "failed"])
def test_d11_the_pass_is_taken_out_of_everything_finish_stores(d2, outcome):
    lead, child, child_pass = _claimed_child(d2)
    report = json.dumps({"notes": [child_pass, f"x{child_pass}y"]})
    response = d2.finish(child, outcome, code=f"exit_{child_pass}", report=report,
                         patch=PATCH, patch_sha256=child_pass)
    assert response.status_code == 200, response.text
    result = _agent(d2, lead.pass_text, "get", "/agent/v1/runs/{run}/result", run=child)
    assert child_pass not in result.text
    assert json.loads(result.json()["report"]) == {"notes": ["[pass]", "x[pass]y"]}
    assert result.json()["patch"] == PATCH
    assert child_pass not in _everything_stored(d2.dsn)


@pytest.mark.parametrize("outcome", ["succeeded", "failed", "cancelled"])
def test_d11_a_patch_with_the_pass_fails_the_run_and_is_not_stored(d2, outcome):
    lead, child, child_pass = _claimed_child(d2)
    patch = PATCH + f"+key = 'k{child_pass}'\n"
    if outcome == "cancelled":
        assert d2.stop_branch(child).status_code == 200
    response = d2.finish(child, outcome, patch=patch, report="done")
    assert response.status_code == 200 and response.json() == {"state": "failed"}, response.text
    result = _agent(d2, lead.pass_text, "get", "/agent/v1/runs/{run}/result", run=child).json()
    assert (result["state"], result["code"]) == ("failed", "pass_in_patch")
    assert (result["patch"], result["patch_sha256"], result["report"]) == (None, None, "done")
    stored = _everything_stored(d2.dsn)
    assert child_pass not in stored and _sha(patch) not in stored
    assert run_row(d2.dsn, child, "artifact_sha256")[0] is None


def test_d11_a_lead_patch_with_the_pass_never_reaches_the_gate(d2):
    lead = d2.start()
    patch = PATCH + f"+{lead.pass_text}\n"
    assert d2.finish(lead.run_id, patch=patch).json() == {"state": "failed"}
    assert d2.request_row(lead.request_id, "patch_sha256")[0] is None
    assert d2.run_count(lead.request_id) == 1
    assert lead.pass_text not in _everything_stored(d2.dsn)


@pytest.mark.parametrize("field", [
    "task", "files", "harness", "kind", "retry_of", "minutes", "extra", "nested", "key",
])
def test_d11_a_dispatch_that_carries_the_callers_pass_is_refused(d2, field):
    lead = d2.start()
    leak = f"a{lead.pass_text}b"
    body = {"harness": "codex", "files": ["src/a/"], "task": "t"}
    body.update({
        "files": {"files": [f"src/{lead.pass_text}"]},
        "extra": {"note": leak},
        "nested": {"note": [{"a": leak}]},
        "key": {leak: 1},
    }.get(field, {field: leak}))
    response = d2.client.post("/agent/v1/dispatch", json=body, headers=bearer(lead.pass_text))
    assert response.status_code == 400, response.text
    assert detail_code(response) == "pass_in_body" and lead.pass_text not in response.text
    assert d2.run_count(lead.request_id) == 1
    assert lead.pass_text not in _everything_stored(d2.dsn)


def test_d11_the_pass_of_a_finished_run_is_dead(d2):
    lead, child, child_pass = _claimed_child(d2)
    d2.finish(child, report=child_pass)
    response = _agent(d2, child_pass, "get", "/agent/v1/status")
    assert (response.status_code, detail_code(response)) == (401, "pass_invalid")


def test_d11_a_pass_in_a_url_does_not_reach_the_access_log(d2, capfd):
    import httpx
    import uvicorn
    from d3_support import socket as sockets

    lead = d2.start()
    with sockets.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(d2.api.app, host="127.0.0.1", port=port, log_level="info"))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    try:
        deadline = time.time() + 20
        while not server.started:
            assert time.time() < deadline and thread.is_alive()
            time.sleep(0.02)
        for path in (f"/agent/v1/runs/{lead.pass_text}/result", f"/agent/v1/status?x={lead.pass_text}",
                     f"//agent/v1/runs/{lead.pass_text}/result", f"/%61gent/v1/runs/{lead.pass_text}/result"):
            httpx.get(f"http://127.0.0.1:{port}{path}", headers=bearer(lead.pass_text))
    finally:
        server.should_exit = True
        thread.join(timeout=20)
    captured = capfd.readouterr()
    log = captured.out + captured.err
    assert "/agent/v1/status" in log and lead.pass_text not in log


def test_d11_the_pass_of_any_live_run_is_never_stored_from_run_text(d2):
    lead, a, b, grandchild, passes = _family(d2)
    deep = passes[grandchild]
    assert emit(d2.client, b, f"saw {deep}").status_code == 200
    d2.finish(a, report=f"{deep} {lead.pass_text}", code=f"exit_{deep}", patch=PATCH, patch_sha256=deep)
    result = _agent(d2, lead.pass_text, "get", "/agent/v1/runs/{run}/result", run=a).json()
    assert result["report"] == "[pass] [pass]"
    refused = d2.dispatch(lead.pass_text, files=["src/c/"], task=f"use {passes[b]}")
    assert (refused.status_code, detail_code(refused)) == (400, "pass_in_body")
    stored = _everything_stored(d2.dsn)
    assert all(secret not in stored for secret in (deep, lead.pass_text, passes[b]))


def test_d11_a_patch_with_another_live_pass_is_not_stored(d2):
    lead, a, b, grandchild, passes = _family(d2)
    d2.finish(a, patch=PATCH + f"+{passes[grandchild]}\n")
    result = _agent(d2, lead.pass_text, "get", "/agent/v1/runs/{run}/result", run=a).json()
    assert (result["state"], result["code"], result["patch"]) == ("failed", "pass_in_patch", None)
    assert passes[grandchild] not in _everything_stored(d2.dsn)
