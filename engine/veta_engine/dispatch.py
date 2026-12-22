"""D1 runner routes: claim, heartbeat, events and finish (Postgres only)."""
import hashlib
import hmac
import json
import logging
import os
import secrets
import threading
import time
from datetime import datetime, timezone
from typing import Any, List, Optional, Literal

import psycopg
from fastapi import APIRouter, Depends, Header, HTTPException
from psycopg.rows import dict_row
from pydantic import BaseModel, Field

from veta_engine.ledger import utc_now

DISPATCH_LOCK = "SELECT pg_advisory_xact_lock(hashtext('veta-engine:dispatch'))"
MAX_WORKING = 4
MAX_EVENT_BYTES = 8192
MAX_RUN_EVENT_BYTES = 20 * 1024 * 1024
NO_MEMORY_SECONDS = 60.0
LATEST_ACCOUNTS: dict = {}


def _connect(dsn: str) -> psycopg.Connection:
    return psycopg.connect(
        dsn, row_factory=dict_row, connect_timeout=10, application_name="veta-engine-dispatch"
    )


def _iso(value: Any) -> Any:
    if isinstance(value, datetime):
        return (
            value.astimezone(timezone.utc)
            .isoformat(timespec="milliseconds")
            .replace("+00:00", "Z")
        )
    return value


def _append_event(conn, run_id, epoch, event_type, state, payload, now):
    row = conn.execute(
        "INSERT INTO engine.audit_events (run_id, sequence_no, epoch, event_type, state, "
        "recorded_at, payload_json) "
        "SELECT %s, COALESCE(MAX(sequence_no), 0) + 1, %s, %s, %s, %s, %s "
        "FROM engine.audit_events WHERE run_id = %s RETURNING sequence_no",
        (
            run_id,
            epoch,
            event_type,
            state,
            now,
            json.dumps(payload, sort_keys=True) if payload is not None else None,
            run_id,
        ),
    ).fetchone()
    return row["sequence_no"]


def _sweep(conn, now: str) -> None:
    rows = conn.execute(
        "UPDATE engine.engine_runs "
        "SET state = 'unknown', lease_epoch = lease_epoch + 1, ended_at = %s, "
        "updated_at = %s, error_text = 'heartbeat_lost' "
        "WHERE state IN ('running','stopping') AND runner_id IS NOT NULL "
        "AND heartbeat_at < now() - interval '60 seconds' "
        "RETURNING run_id, lease_epoch",
        (now, now),
    ).fetchall()
    for row in rows:
        _append_event(
            conn, row["run_id"], row["lease_epoch"], "unknown", "unknown",
            {"error": "heartbeat_lost"}, now,
        )


def _sweep_loop(dsn: str) -> None:
    while True:
        time.sleep(5)
        try:
            with _connect(dsn) as conn:
                conn.execute(DISPATCH_LOCK)
                _sweep(conn, utc_now())
        except Exception as exc:
            logging.getLogger("veta_engine").warning(
                "dispatch sweep failed: %s", type(exc).__name__
            )


def start_sweeper(dsn: Optional[str]) -> None:
    if not dsn:
        return
    threading.Thread(
        target=_sweep_loop, args=(dsn,), daemon=True, name="veta-dispatch-sweep"
    ).start()


class ClaimRequest(BaseModel):
    runner_id: str
    allow_child: bool = True
    allow_lead: bool = True


class HeartbeatRun(BaseModel):
    run_id: str
    container: str = ""


class HeartbeatRequest(BaseModel):
    runner_id: str
    runs: List[HeartbeatRun] = Field(default_factory=list)
    accounts: Optional[dict] = None


class EventIn(BaseModel):
    type: str = Field(pattern=r"^[a-z_]{1,32}$")
    data: str


class EventsRequest(BaseModel):
    runner_id: str
    events: List[EventIn]


class FinishRequest(BaseModel):
    runner_id: str
    outcome: Literal["succeeded", "failed", "cancelled"]
    code: Optional[str] = None
    exit_code: Optional[int] = None
    patch: Optional[str] = None
    patch_sha256: Optional[str] = None


def build_router(dsn: Optional[str], ledger) -> APIRouter:
    router = APIRouter(prefix="/runner/v1")
    no_memory_child: Optional[str] = None
    no_memory_since: Optional[float] = None

    def _authorize(authorization: Optional[str] = Header(None, alias="Authorization")) -> None:
        if not dsn:
            raise HTTPException(
                503, "dispatch_requires_postgres: runner routes need Postgres"
            )
        expected = os.getenv("VETA_RUNNER_TOKEN", "").strip()
        if not expected:
            raise HTTPException(503, "runner_disabled: VETA_RUNNER_TOKEN is not set")
        if not authorization or authorization[:7].lower() != "bearer ":
            raise HTTPException(401, "runner_token_invalid: missing or malformed bearer token")
        provided = authorization[7:].strip()
        if not hmac.compare_digest(provided.encode("utf-8"), expected.encode("utf-8")):
            raise HTTPException(401, "runner_token_invalid: token does not match")

    @router.post("/claim")
    def claim(req: ClaimRequest, _auth: None = Depends(_authorize)):
        nonlocal no_memory_child, no_memory_since
        if not ledger.owner_ok():
            raise HTTPException(503, "owner_lost: dispatcher owner lock is not held")
        with _connect(dsn) as conn:
            conn.execute(DISPATCH_LOCK)
            now = utc_now()
            _sweep(conn, now)
            working = conn.execute(
                "SELECT count(*) AS n FROM engine.engine_runs "
                "WHERE state = 'stopping' OR (state = 'running' AND (waiting_at IS NULL OR waiting_at <= now()))"
            ).fetchone()["n"]
            next_child = conn.execute(
                "SELECT e.run_id, e.lease_epoch FROM engine.engine_runs e "
                "JOIN engine.requests r ON r.request_id = e.request_id "
                "WHERE e.state = 'queued' AND r.state = 'active' "
                "AND COALESCE(e.deadline_at, r.deadline_at) > now() "
                "AND e.parent_run_id IS NOT NULL "
                "ORDER BY e.started_at, e.run_id LIMIT 1"
            ).fetchone()
            if req.allow_child or working > 0 or next_child is None:
                no_memory_child, no_memory_since = None, None
            elif no_memory_child != next_child["run_id"]:
                no_memory_child, no_memory_since = next_child["run_id"], time.monotonic()
            elif time.monotonic() - no_memory_since >= NO_MEMORY_SECONDS:
                conn.execute(
                    "UPDATE engine.engine_runs SET state = 'failed', error_text = 'no_memory', "
                    "ended_at = %s, updated_at = %s WHERE run_id = %s",
                    (now, now, next_child["run_id"]),
                )
                _append_event(
                    conn, next_child["run_id"], next_child["lease_epoch"], "finished", "failed",
                    {"outcome": "failed", "code": "no_memory", "exit_code": None}, now,
                )
                no_memory_child, no_memory_since = None, None
            if working >= MAX_WORKING:
                return {"run": None}
            filters = ""
            if not req.allow_child:
                filters += " AND e.parent_run_id IS NULL"
            if not req.allow_lead:
                filters += " AND e.parent_run_id IS NOT NULL"
            picked = conn.execute(
                "SELECT e.run_id, e.request_id, e.parent_run_id, e.harness, "
                "e.kind AS run_kind, e.paths, r.accounts, "
                "COALESCE(e.deadline_at, r.deadline_at) AS deadline_at, "
                "s.task, r.repo, r.base_sha, r.kind AS request_kind, e.lease_epoch "
                "FROM engine.engine_runs e "
                "JOIN engine.requests r ON r.request_id = e.request_id "
                "LEFT JOIN engine.run_specs s ON s.run_id = e.run_id "
                "WHERE e.state = 'queued' AND r.state = 'active' "
                "AND COALESCE(e.deadline_at, r.deadline_at) > now()" + filters +
                " ORDER BY (e.parent_run_id IS NULL), e.started_at, e.run_id "
                "LIMIT 1 FOR UPDATE OF e SKIP LOCKED"
            ).fetchone()
            if picked is None:
                return {"run": None}
            pass_text = secrets.token_urlsafe(32)
            pass_sha256 = hashlib.sha256(pass_text.encode("utf-8")).hexdigest()
            updated = conn.execute(
                "UPDATE engine.engine_runs SET state = 'running', started_at = %s, "
                "updated_at = %s, runner_id = %s, heartbeat_at = now(), deadline_at = %s, "
                "owner_epoch = %s, pass_sha256 = %s WHERE run_id = %s RETURNING lease_epoch",
                (
                    now,
                    now,
                    req.runner_id,
                    picked["deadline_at"],
                    ledger.owner_epoch,
                    pass_sha256,
                    picked["run_id"],
                ),
            ).fetchone()
            _append_event(
                conn, picked["run_id"], updated["lease_epoch"], "claimed", "running",
                {"runner_id": req.runner_id}, now,
            )
            kind = picked["run_kind"] if picked["run_kind"] is not None else picked["request_kind"]
            accounts = picked["accounts"] if isinstance(picked["accounts"], dict) else {}
            account = accounts.get(picked["harness"])
            if not isinstance(account, str):
                account = None
            return {
                "run": {
                    "run_id": picked["run_id"],
                    "request_id": picked["request_id"],
                    "parent_run_id": picked["parent_run_id"],
                    "harness": picked["harness"],
                    "kind": kind,
                    "paths": picked["paths"],
                    "task": picked["task"],
                    "repo": picked["repo"],
                    "base_sha": picked["base_sha"],
                    "deadline_at": _iso(picked["deadline_at"]),
                    "pass": pass_text,
                    "account": account,
                }
            }

    @router.post("/heartbeat")
    def heartbeat(req: HeartbeatRequest, _auth: None = Depends(_authorize)):
        with _connect(dsn) as conn:
            conn.execute(DISPATCH_LOCK)
            if req.accounts:
                for harness, value in req.accounts.items():
                    if isinstance(harness, str) and isinstance(value, str):
                        LATEST_ACCOUNTS[harness] = value
            now = utc_now()
            _sweep(conn, now)
            stop: List[str] = []
            gone: List[str] = []
            for item in req.runs:
                row = conn.execute(
                    "SELECT state, runner_id, lease_epoch FROM engine.engine_runs "
                    "WHERE run_id = %s FOR UPDATE",
                    (item.run_id,),
                ).fetchone()
                if row is None or row["state"] not in ("running", "stopping"):
                    gone.append(item.run_id)
                    continue
                if row["runner_id"] == req.runner_id:
                    conn.execute(
                        "UPDATE engine.engine_runs SET heartbeat_at = now() WHERE run_id = %s",
                        (item.run_id,),
                    )
                    if row["state"] == "stopping":
                        stop.append(item.run_id)
                else:
                    updated = conn.execute(
                        "UPDATE engine.engine_runs SET state = 'unknown', "
                        "lease_epoch = lease_epoch + 1, ended_at = %s, updated_at = %s, "
                        "error_text = 'runner_restarted' WHERE run_id = %s "
                        "RETURNING lease_epoch",
                        (now, now, item.run_id),
                    ).fetchone()
                    _append_event(
                        conn, item.run_id, updated["lease_epoch"], "unknown", "unknown",
                        {"error": "runner_restarted"}, now,
                    )
                    gone.append(item.run_id)
            return {"stop": stop, "gone": gone}

    @router.post("/runs/{run_id}/events")
    def events(run_id: str, req: EventsRequest, _auth: None = Depends(_authorize)):
        with _connect(dsn) as conn:
            conn.execute(DISPATCH_LOCK)
            now = utc_now()
            _sweep(conn, now)
            row = conn.execute(
                "SELECT state, runner_id, lease_epoch FROM engine.engine_runs "
                "WHERE run_id = %s FOR UPDATE",
                (run_id,),
            ).fetchone()
            if row is None:
                raise HTTPException(404, f"run_not_found: run '{run_id}' not found")
            if row["runner_id"] != req.runner_id:
                raise HTTPException(
                    403, f"wrong_runner: run '{run_id}' belongs to another runner"
                )
            if row["state"] not in ("running", "stopping") or row["lease_epoch"] != 0:
                raise HTTPException(
                    409, f"stale_run: run '{run_id}' is not owned by a live lease"
                )
            if any(len(event.data.encode("utf-8")) > MAX_EVENT_BYTES for event in req.events):
                raise HTTPException(
                    413, "event_too_large: event data exceeds 8192 UTF-8 bytes"
                )
            payloads = [{"data": event.data} for event in req.events]
            batch_bytes = sum(
                len(json.dumps(payload, sort_keys=True).encode("utf-8"))
                for payload in payloads
            )
            stored = conn.execute(
                "SELECT COALESCE(SUM(octet_length(payload_json)), 0) AS n "
                "FROM engine.audit_events WHERE run_id = %s",
                (run_id,),
            ).fetchone()["n"]
            if stored + batch_bytes > MAX_RUN_EVENT_BYTES:
                raise HTTPException(
                    413, "run_events_full: run event storage limit reached"
                )
            for event, payload in zip(req.events, payloads):
                _append_event(
                    conn, run_id, row["lease_epoch"], event.type, None, payload, now
                )
            return {"accepted": len(req.events)}

    @router.post("/runs/{run_id}/finish")
    def finish(run_id: str, req: FinishRequest, _auth: None = Depends(_authorize)):
        with _connect(dsn) as conn:
            conn.execute(DISPATCH_LOCK)
            now = utc_now()
            _sweep(conn, now)
            row = conn.execute(
                "SELECT state, runner_id FROM engine.engine_runs WHERE run_id = %s FOR UPDATE",
                (run_id,),
            ).fetchone()
            if row is None:
                raise HTTPException(404, f"run_not_found: run '{run_id}' not found")
            if row["runner_id"] != req.runner_id:
                raise HTTPException(
                    403, f"wrong_runner: run '{run_id}' belongs to another runner"
                )
            error_text = req.code if req.outcome == "failed" else None
            receipt = json.dumps(
                {
                    "outcome": req.outcome,
                    "code": req.code,
                    "exit_code": req.exit_code,
                    "patch_sha256": req.patch_sha256,
                    "patch": req.patch,
                }
            )
            updated = conn.execute(
                "UPDATE engine.engine_runs SET state = %s, ended_at = %s, updated_at = %s, "
                "artifact_sha256 = %s, error_text = %s, receipt_json = %s "
                "WHERE run_id = %s AND lease_epoch = 0 AND state IN ('running','stopping') "
                "AND (owner_epoch IS NULL OR owner_epoch = "
                "(SELECT epoch FROM engine.dispatcher_owner WHERE id = 1)) "
                "AND (%s::text <> 'cancelled' OR state = 'stopping') "
                "RETURNING lease_epoch",
                (
                    req.outcome,
                    now,
                    now,
                    req.patch_sha256,
                    error_text,
                    receipt,
                    run_id,
                    req.outcome,
                ),
            ).fetchone()
            if updated is None:
                raise HTTPException(
                    409, f"stale_run: run '{run_id}' is not owned by a live dispatcher"
                )
            _append_event(
                conn, run_id, updated["lease_epoch"], "finished", req.outcome,
                {"outcome": req.outcome, "code": req.code, "exit_code": req.exit_code}, now,
            )
            return {"state": req.outcome}

    return router
