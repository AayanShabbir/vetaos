"""Slice D3: the live event stream. Rulings "D3, stream route" and "D3, live event stream" (section 14).

GET /engine/v1/requests/{request_id}/stream?after=<event id>   user session only, server-sent events.
  Every stored event of the request's runs is one `event: event` message. Its `id:` is the event id that
  a later call gives back as `after`. Its data is {run_id, seq, type, state, at, payload}.
  The stream sends `event: end` and closes when the request has ended and every event is sent.
"""
import json
import threading
import time
from urllib.parse import quote

import httpx
import pytest
from fastapi.testclient import TestClient

from d2_support import OTHER_WORKSPACE, SESSION, make_d2_env, restore_api
from d3_support import bearer, emit, live_server, read_sse
from dispatch_support import RUNNER_TOKEN, connect

from veta_engine import dispatch as dispatch_module


@pytest.fixture
def d3(pg_dsn, monkeypatch, tmp_path):
    env = make_d2_env(pg_dsn, monkeypatch, tmp_path)
    try:
        yield env
    finally:
        dispatch_module.LATEST_ACCOUNTS.clear()
        restore_api(monkeypatch)


def _url(request_id, after=None):
    url = f"/engine/v1/requests/{request_id}/stream"
    return url if after is None else f"{url}?after={quote(after, safe='')}"


def _whole(d3, request_id, after=None):
    """The stream of an ended request is finite, so TestClient can read it."""
    response = d3.client.get(_url(request_id, after), headers=SESSION)
    assert response.status_code == 200, response.text
    assert response.headers["content-type"].startswith("text/event-stream")
    return read_sse(response.text.split("\n"))


def _child(d3, lead, path, task):
    response = d3.dispatch(lead.pass_text, files=[path], task=task)
    assert response.status_code == 201, response.text
    return response.json()["run_id"]


def _stored(d3, request_id):
    with connect(d3.dsn) as conn:
        return {tuple(r) for r in conn.execute(
            "SELECT a.run_id, a.sequence_no FROM engine.audit_events a "
            "JOIN engine.engine_runs e ON e.run_id = a.run_id WHERE e.request_id = %s", (request_id,)
        ).fetchall()}


def _keys(messages):
    return [(m[2]["run_id"], m[2]["seq"]) for m in messages if m[1] == "event"]


def _ended(d3):
    lead = d3.start()
    child = _child(d3, lead, "src/a/", "child work item")
    d3.claim_all()
    emit(d3.client, lead.run_id, "one")
    emit(d3.client, child, "two", "three")
    emit(d3.client, lead.run_id, "four")
    d3.client.post(f"/engine/v1/requests/{lead.request_id}/stop", headers=SESSION)
    for run_id in (lead.run_id, child):
        d3.finish(run_id, "cancelled")
    return lead, child


def test_d3_stream_sends_every_stored_event_in_order_then_ends(d3):
    lead, child = _ended(d3)
    messages = _whole(d3, lead.request_id)
    assert messages[-1][1] == "end"
    assert set(_keys(messages)) == _stored(d3, lead.request_id)
    assert len(_keys(messages)) == len(set(_keys(messages)))
    for run_id in (lead.run_id, child):
        seqs = [seq for r, seq in _keys(messages) if r == run_id]
        assert seqs == sorted(seqs) and seqs[0] == 1
    lines = [m[2]["payload"]["data"] for m in messages if m[1] == "event" and m[2]["type"] == "stdout"]
    assert lines == ["one", "two", "three", "four"]
    assert [m[2]["at"] for m in messages[:-1]] == sorted(m[2]["at"] for m in messages[:-1])
    assert len({m[0] for m in messages[:-1]}) == len(messages) - 1


def test_d3_stream_resumes_after_any_id_with_no_gap_and_no_repeat(d3):
    lead, _ = _ended(d3)
    full = _whole(d3, lead.request_id)
    for index, message in enumerate(full[:-1]):
        rest = _whole(d3, lead.request_id, after=message[0])
        assert _keys(rest) == _keys(full)[index + 1:], index
        assert rest[-1][1] == "end"


@pytest.mark.parametrize("after", ["nonsense", "run-a", "run-a:x", "run-a:-1", "a:1,", "a:" + "9" * 30, "x" * 5000])
def test_d3_stream_refuses_an_event_id_it_did_not_make(d3, after):
    lead, _ = _ended(d3)
    assert d3.client.get(_url(lead.request_id, after), headers=SESSION).status_code == 400


def test_d3_stream_serves_a_user_session_of_the_workspace_only(d3):
    lead, _ = _ended(d3)
    url = _url(lead.request_id)
    for headers in (
        {**bearer(lead.pass_text), "X-Workspace-Id": "default"},
        {"X-Session-Token": lead.pass_text, "X-Workspace-Id": "default"},
        bearer(RUNNER_TOKEN),
        {},
    ):
        response = d3.client.get(url, headers=headers)
        assert response.status_code in (401, 403), (headers, response.status_code)
    assert d3.client.get(url, headers=OTHER_WORKSPACE).status_code == 404
    assert d3.client.get(_url("req-nope"), headers=SESSION).status_code == 404


def test_d3_stream_answers_503_on_sqlite(tmp_path, monkeypatch):
    import importlib

    import veta_engine.api as api

    monkeypatch.delenv("VETA_ENGINE_DSN", raising=False)
    monkeypatch.setenv("VETA_ENGINE_DB", str(tmp_path / "e.db"))
    monkeypatch.setenv("VETA_ENGINE_LEDGER_DB", str(tmp_path / "l.db"))
    importlib.reload(api)
    try:
        assert TestClient(api.app).get(_url("req-1"), headers=SESSION).status_code == 503
    finally:
        monkeypatch.delenv("VETA_ENGINE_DB", raising=False)
        monkeypatch.delenv("VETA_ENGINE_LEDGER_DB", raising=False)
        importlib.reload(api)


def _open(base, request_id, after=None):
    return httpx.stream("GET", base + _url(request_id, after), headers=SESSION, timeout=15)


def test_d3_stream_stays_open_follows_new_events_and_resumes_without_gap(d3):
    lead = d3.start()
    child = _child(d3, lead, "src/a/", "child work item")
    d3.claim_all()
    emit(d3.client, lead.run_id, "before")
    with live_server(d3.api.app) as base:
        later = threading.Timer(1.5, lambda: emit(d3.client, child, "while open"))
        later.start()
        with _open(base, lead.request_id) as response:
            seen = []
            for message in _iter_messages(response):
                seen.append(message)
                assert message[1] == "event"
                if message[2]["payload"] == {"data": "while open"}:
                    break
        later.join()
        emit(d3.client, lead.run_id, "while away")
        emit(d3.client, child, "while away too")
        d3.client.post(f"/engine/v1/requests/{lead.request_id}/stop", headers=SESSION)
        finisher = threading.Timer(1.5, lambda: [d3.finish(r, "cancelled") for r in (lead.run_id, child)])
        finisher.start()
        with _open(base, lead.request_id, seen[-1][0]) as response:
            rest = list(_iter_messages(response))  # returns: the stream ends by itself
        finisher.join()
    assert rest[-1][1] == "end"
    keys = _keys(seen) + _keys(rest)
    assert len(keys) == len(set(keys))
    assert set(keys) == _stored(d3, lead.request_id)
    # it did not end while the stopping runs still had their last event to send
    assert [m[2]["type"] for m in rest if m[1] == "event"].count("finished") == 2


def _iter_messages(response):
    block = []
    for line in response.iter_lines():
        block.append(line)
        if line == "":
            yield from read_sse(block)
            block = []


def test_d3_an_open_stream_holds_no_transaction_and_no_dispatch_lock(d3):
    lead = d3.start()
    with live_server(d3.api.app) as base:
        with _open(base, lead.request_id) as response:
            messages = _iter_messages(response)
            next(messages)
            # hold the dispatch lock from outside: a stream that needs it would now stand still
            with connect(d3.dsn) as holder:
                holder.autocommit = False
                holder.execute("SELECT pg_advisory_xact_lock(hashtext('veta-engine:dispatch'))")
                holder.execute(
                    "INSERT INTO engine.audit_events (run_id, sequence_no, epoch, event_type, state, "
                    "recorded_at, payload_json) VALUES (%s, 99, 0, 'stdout', NULL, now()::text, '{\"data\":\"x\"}')",
                    (lead.run_id,),
                )
                holder.commit()
                holder.execute("SELECT pg_advisory_xact_lock(hashtext('veta-engine:dispatch'))")
                holder.execute(
                    "INSERT INTO engine.audit_events (run_id, sequence_no, epoch, event_type, state, "
                    "recorded_at, payload_json) VALUES (%s, 100, 0, 'stdout', NULL, now()::text, '{\"data\":\"y\"}')",
                    (lead.run_id,),
                )
                holder.commit()
                holder.execute("SELECT pg_advisory_xact_lock(hashtext('veta-engine:dispatch'))")
                with connect(d3.dsn) as other:  # commit a third event while the lock is still held
                    other.execute(
                        "INSERT INTO engine.audit_events (run_id, sequence_no, epoch, event_type, state, "
                        "recorded_at, payload_json) VALUES (%s, 101, 0, 'stdout', NULL, now()::text, "
                        "'{\"data\":\"under lock\"}')", (lead.run_id,),
                    )
                for message in messages:
                    if message[2]["payload"] == {"data": "under lock"}:
                        break
                holder.rollback()
            for _ in range(20):  # a short read may be caught between two statements, never an old one
                with connect(d3.dsn) as conn:
                    busy = conn.execute(
                        "SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() "
                        "AND pid <> pg_backend_pid() AND state <> 'idle' "
                        "AND xact_start < clock_timestamp() - interval '400 milliseconds'"
                    ).fetchone()[0]
                assert busy == 0
                time.sleep(0.11)


def test_d3_stream_never_carries_task_text_pass_or_token(d3):
    goal = "replace the payment gateway adapter"
    lead = d3.start(goal=goal)
    task = "rewrite the invoice renderer\nand keep the old output format"
    # the lead prints the child's task before the child exists
    emit(d3.client, lead.run_id, f"$ veta dispatch codex --task '{task.splitlines()[1]}'",
         json.dumps({"task": task}), f"Goal: {goal}", f"PASS={lead.pass_text}", f"T={RUNNER_TOKEN}")
    child = _child(d3, lead, "src/a/", task)
    child_pass = d3.claim_all()[child]
    emit(d3.client, child, task, f"Bearer {child_pass}")
    d3.client.post(f"/engine/v1/requests/{lead.request_id}/stop", headers=SESSION)
    for run_id in (lead.run_id, child):
        d3.finish(run_id, "cancelled")
    text = d3.client.get(_url(lead.request_id), headers=SESSION).text
    assert "event: end" in text and "PASS=[pass]" in text
    for secret in (lead.pass_text, child_pass, RUNNER_TOKEN, "invoice renderer", "old output format",
                   "payment gateway"):
        assert secret not in text, secret


def test_d3_stream_ends_when_the_session_dies(d3):
    lead = d3.start()
    token = "-".join(("stream", "test", "session"))
    identity = d3.api.session_service.register_session(token, "aayan", "engineer", {"default"}, time.time() + 600)
    with live_server(d3.api.app) as base:
        with httpx.stream("GET", base + _url(lead.request_id), timeout=15,
                          headers={"X-Session-Token": token, "X-Workspace-Id": "default"}) as response:
            messages = _iter_messages(response)
            next(messages)
            identity.is_active = False
            assert all(message[1] != "end" for message in messages)  # it closes, and not as "request ended"
