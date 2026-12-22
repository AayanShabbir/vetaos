import os
import json
import logging
import re
import socket
import sqlite3
import threading
import uuid
import time
from typing import List, Dict, Optional, Any, Literal
from urllib.request import pathname2url
from fastapi import FastAPI, HTTPException, Header, Depends, Query, Path, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from veta_engine.protocol import (
    EngineProtocol,
    ProjectIntake,
    ProtocolValidationError,
    PreExecutionValidationError,
    StoreUnavailable,
    STORE_ERRORS,
    WorkflowCatalog,
    ProtocolState,
    command_content_sha256,
)
from veta_engine.storage import SQLiteProtocolStore
from veta_engine.executor import (
    AdapterIdentity,
    AdapterRejected,
    Attempt,
    ExecutorDisabled,
    MockExecutor,
    Saturated,
    normalize_receipt,
)
from veta_engine.router_client import VetaRouterClient
from veta_engine.auth import VetaSessionService, SessionIdentity
from veta_engine.ledger import SQLiteCommandLedger, LedgerConflict, MAX_LIST_LIMIT
from veta_engine import dispatch as dispatch_routes

MAX_BODY_BYTES = 262144


class _BodyLimitMiddleware:
    """Refuse oversized or chunked request bodies before any handler parses them."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] == "http":
            headers = {name.lower(): value for name, value in scope["headers"]}
            if b"chunked" in headers.get(b"transfer-encoding", b"").lower():
                await _refuse_body(send, 411, "length_required: chunked request bodies are not accepted")
                return
            length = headers.get(b"content-length")
            if length is not None:
                try:
                    too_large = int(length) > MAX_BODY_BYTES
                except ValueError:
                    too_large = False
                if too_large:
                    await _refuse_body(
                        send, 413, f"payload_too_large: request body exceeds {MAX_BODY_BYTES} bytes"
                    )
                    return
        await self.app(scope, receive, send)


async def _refuse_body(send, code: int, detail: str):
    body = json.dumps({"detail": detail}).encode("utf-8")
    await send(
        {
            "type": "http.response.start",
            "status": code,
            "headers": [
                (b"content-type", b"application/json"),
                (b"content-length", str(len(body)).encode()),
            ],
        }
    )
    await send({"type": "http.response.body", "body": body})


app = FastAPI(
    title="Veta Engine API",
    version="1.0.0",
    description="VetaOS Canonical Engine & Execution Protocol API"
)
app.add_middleware(_BodyLimitMiddleware)

# Service URLs
ENGINE_URL = os.getenv("VETA_ENGINE_URL", "http://0.0.0.0:8000")
ROUTER_URL = os.getenv("VETA_ROUTER_URL", "http://veta-router:8001")
router_client = VetaRouterClient(router_url=ROUTER_URL)
session_service = VetaSessionService()


def _same_db_file(first: str, second: str) -> bool:
    try:
        return os.path.samefile(first, second)
    except OSError:
        return os.path.normcase(os.path.realpath(first)) == os.path.normcase(
            os.path.realpath(second)
        )


logger = logging.getLogger("veta_engine")
# uvicorn's default logging config prints "uvicorn.error" at INFO with no extra setup.
uvicorn_logger = logging.getLogger("uvicorn.error")

def _resolve_config() -> Dict[str, Any]:
    """Fail-closed startup configuration; raises before any store is opened."""

    def env(name: str) -> Optional[str]:
        return os.getenv(name, "").strip() or None

    fixture = os.getenv("VETA_ENGINE_FIXTURE") == "1"
    engine_dsn = env("VETA_ENGINE_DSN")
    db_path = env("VETA_ENGINE_DB")
    ledger_db_path = env("VETA_ENGINE_LEDGER_DB")

    if engine_dsn:
        for name, value in (("VETA_ENGINE_DB", db_path), ("VETA_ENGINE_LEDGER_DB", ledger_db_path)):
            if value is not None:
                raise RuntimeError(
                    f"Invalid configuration: VETA_ENGINE_DSN is set, so {name} must be unset"
                )
        return {"fixture": fixture, "dsn": engine_dsn, "db_path": None, "ledger_db_path": None}

    if not fixture:
        for name, value in (("VETA_ENGINE_DB", db_path), ("VETA_ENGINE_LEDGER_DB", ledger_db_path)):
            if value is None:
                raise RuntimeError(
                    f"Invalid configuration: {name} is required when VETA_ENGINE_FIXTURE is not 1 "
                    "and VETA_ENGINE_DSN is unset"
                )
            if not os.path.isabs(value):
                raise RuntimeError(f"Invalid configuration: {name} must be an absolute path")
            if value == ":memory:" or "mode=memory" in value:
                raise RuntimeError(
                    f"Invalid configuration: {name} must be a file path, not an in-memory database"
                )
            if not os.path.isdir(os.path.dirname(value)):
                raise RuntimeError(
                    f"Invalid configuration: {name} parent directory does not exist"
                )
    return {
        "fixture": fixture,
        "dsn": None,
        "db_path": db_path or ":memory:",
        "ledger_db_path": ledger_db_path or ":memory:",
    }


config = _resolve_config()
fixture = config["fixture"]
dsn = config["dsn"]
db_path = config["db_path"]
ledger_db_path = config["ledger_db_path"]

# importlib.reload keeps old module globals; drop the previous owner lock first.
if "command_ledger" in globals():
    command_ledger.release_owner()

owner_id = f"{socket.gethostname()}:{os.getpid()}"
# One uvicorn worker only: a second worker fails the owner lock by design.

if dsn:
    # Postgres backend: protocol store and command ledger both live in schema engine.
    from veta_engine.pg import PgCommandLedger, PgProtocolStore

    store = PgProtocolStore(dsn)
    command_ledger = PgCommandLedger(dsn)
    epoch = command_ledger.acquire_owner(owner_id)
    rehydrated = command_ledger.rehydrate(owner_epoch=epoch)
    rehydrate_args = (
        "REHYDRATE pending=%d unknown=%d terminal=%d",
        rehydrated["pending"],
        rehydrated["unknown"],
        rehydrated["terminal"],
    )
    logger.info(*rehydrate_args)
    uvicorn_logger.info(*rehydrate_args)
else:
    store = SQLiteProtocolStore(db_path=db_path)
    # Compare after the store opens the main DB so inode identity (symlinks, hardlinks,
    # case variants) is visible; the ledger path is not opened yet.
    if (
        db_path != ":memory:"
        and ledger_db_path != ":memory:"
        and _same_db_file(db_path, ledger_db_path)
    ):
        raise RuntimeError(
            "Invalid configuration: VETA_ENGINE_DB and VETA_ENGINE_LEDGER_DB resolve to the same file "
            f"({os.path.realpath(db_path)!r}); use distinct file paths or leave both at ':memory:'"
        )
    command_ledger = SQLiteCommandLedger(db_path=ledger_db_path)
    epoch = command_ledger.acquire_owner(owner_id)
    rehydrated = command_ledger.rehydrate(owner_epoch=epoch)
    rehydrate_args = (
        "REHYDRATE pending=%d unknown=%d terminal=%d",
        rehydrated["pending"],
        rehydrated["unknown"],
        rehydrated["terminal"],
    )
    logger.info(*rehydrate_args)
    uvicorn_logger.info(*rehydrate_args)

app.router.add_event_handler("startup", lambda: dispatch_routes.start_sweeper(dsn))
app.router.add_event_handler("shutdown", dispatch_routes.stop_sweeper)

executor = MockExecutor() if fixture else None
engine_protocol = EngineProtocol(
    store=store,
    catalog=WorkflowCatalog.default(),
    executor=executor,
    ledger=command_ledger,
)
# P5 startup heal (R17): project every task that has ledger runs after rehydrate.
for _protocol_id, _task_key in command_ledger.task_run_keys():
    try:
        engine_protocol.project_task(_protocol_id, _task_key, only_if_running=True)
    except Exception:
        logger.warning(
            "task_projection_pending protocol_id=%s task_key=%s", _protocol_id, _task_key
        )
# P4/P5: four concurrent dispatches per process; no env knob.
_dispatch_slots = threading.BoundedSemaphore(4)

class ProjectIntakeRequest(BaseModel):
    project_id: str = Field(..., description="Unique client project identifier")
    title: str = Field(..., description="Human readable project title")
    project_type: str = Field("software", description="software | infrastructure | research")
    declared_intent: str = Field(..., description="High-level engineering purpose")
    repositories: List[str] = Field(default_factory=list, description="Target repos in scope")
    acceptance_criteria: List[str] = Field(default_factory=list, description="Verifiable completion criteria")
    risk_class: str = Field("medium", description="low | medium | high | critical")

class ApprovalRequest(BaseModel):
    approved_digest: str = Field(
        ..., pattern=r"^[0-9a-f]{64}$", description="Exact sha256 digest being authorized"
    )

def verify_session_auth(
    x_session_token: Optional[str] = Header(None, alias="X-Session-Token"),
    x_veta_session: Optional[str] = Header(None, alias="X-Veta-Session"),
    authorization: Optional[str] = Header(None, alias="Authorization"),
    x_workspace_id: Optional[str] = Header(None, alias="X-Workspace-Id")
):
    """
    Authenticate session and enforce server-side workspace access control list.
    Supports X-Session-Token, Authorization: Bearer <token>, and legacy X-Veta-Session.
    """
    token = None
    if x_session_token:
        token = x_session_token.strip()
    elif authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
    elif x_veta_session:
        token = x_veta_session.strip()

    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required: X-Session-Token, Authorization Bearer, or X-Veta-Session missing"
        )

    if not x_workspace_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Workspace authorization required: X-Workspace-Id header missing"
        )

    workspace_id = x_workspace_id.strip()

    # Validate against Veta Session Service
    identity = session_service.verify_token(token)
    if not identity:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid session token: identity not recognized"
        )

    if identity.is_expired():
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session token expired"
        )

    if not identity.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Session is deactivated"
        )

    # Server-side Workspace ACL check
    if not identity.can_access_workspace(workspace_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Access denied: principal '{identity.principal_id}' is not authorized for workspace '{workspace_id}'"
        )

    return {
        "session_id": identity.session_id,
        "principal_id": identity.principal_id,
        "role": identity.role,
        "workspace_id": workspace_id,
        "identity": identity
    }

app.include_router(dispatch_routes.build_router(dsn, command_ledger, verify_session_auth))

def _read_sqlite(obj: Any, sql: str):
    if obj._shared_conn is not None:
        with obj._lock:
            return obj._shared_conn.execute(sql).fetchone()
    path = os.path.abspath(obj.db_path)
    # immutable=1 unless both sidecars exist: without both there is no live writer, and mode=ro would create the missing one
    # shortcut: a live writer may create sidecars mid-probe; upgrade if that race matters
    immutable = not (os.path.exists(path + "-wal") and os.path.exists(path + "-shm"))
    uri = "file:" + pathname2url(path) + ("?mode=ro&immutable=1" if immutable else "?mode=ro")
    conn = sqlite3.connect(uri, uri=True, timeout=3.0)
    try:
        return conn.execute(sql).fetchone()
    finally:
        conn.close()


def _ping_sqlite(obj: Any, table: str) -> None:
    _read_sqlite(obj, f"SELECT 1 FROM {table} LIMIT 1")


def _schema_check() -> Dict[str, Any]:
    expected = command_ledger.SCHEMA_VERSION
    found = None
    try:
        if dsn:
            import psycopg

            with psycopg.connect(command_ledger.dsn, connect_timeout=3) as conn:
                row = conn.execute(
                    "SELECT value FROM engine.ledger_meta WHERE key = 'schema_version'"
                ).fetchone()
        else:
            row = _read_sqlite(
                command_ledger, "SELECT value FROM ledger_meta WHERE key = 'schema_version'"
            )
        if row is not None:
            found = int(row[0])
    except Exception:
        found = None
    if found == expected:
        return {"ok": True, "expected": expected, "found": found}
    return {"ok": False, "expected": expected, "found": found, "reason": "schema_mismatch"}


def _owner_check() -> Dict[str, Any]:
    try:
        if command_ledger.owner_ok():
            return {"ok": True, "epoch": command_ledger.owner_epoch}
    except Exception:
        pass
    return {"ok": False, "reason": "owner_lost"}


def _executor_identity(executor_obj):
    identity = getattr(executor_obj, "identity", None)
    if identity is None:
        return AdapterIdentity(type(executor_obj).__name__, "0")
    return identity


def _store_ready() -> bool:
    try:
        if dsn:
            import psycopg

            with psycopg.connect(store.dsn, connect_timeout=3) as conn:
                conn.execute("SELECT 1 FROM engine.protocols LIMIT 1").fetchone()
            with psycopg.connect(command_ledger.dsn, connect_timeout=3) as conn:
                conn.execute("SELECT 1 FROM engine.engine_runs LIMIT 1").fetchone()
            return True
        _ping_sqlite(store, "protocols")
        _ping_sqlite(command_ledger, "engine_runs")
        return True
    except Exception:
        return False


def _adapter_health() -> List[Dict[str, Any]]:
    executor_obj = engine_protocol.executor
    if executor_obj is None:
        return [{"name": "none", "version": "0", "ready": False, "reason": "executor_disabled"}]
    identity = getattr(executor_obj, "identity", None)
    name = getattr(identity, "name", None) or type(executor_obj).__name__
    version = getattr(identity, "version", None) or "0"
    check_ready = getattr(executor_obj, "check_ready", None)
    try:
        ready = bool(check_ready()) if callable(check_ready) else False
    except Exception:
        ready = False
    entry = {"name": name, "version": version, "ready": ready}
    if not ready:
        entry["reason"] = "adapter_not_ready"
    return [entry]


@app.get("/health/ready")
def health_ready():
    store_ok = _store_ready()
    backend_name = "postgres" if dsn else "sqlite"
    store_check = {"ok": store_ok, "backend": backend_name}
    if not store_ok:
        store_check["reason"] = "store_unavailable"
    schema_state = _schema_check()
    owner_state = _owner_check()
    all_ok = store_ok and schema_state["ok"] and owner_state["ok"]
    body = {
        "status": "ready" if all_ok else "not_ready",
        "service": "veta-engine",
        "version": "1.0.0",
        "engine_url": ENGINE_URL,
        "router_url": ROUTER_URL,
        "fixture": fixture,
        "checks": {"store": store_check, "schema": schema_state, "owner": owner_state},
        "adapters": _adapter_health(),
    }
    if not all_ok:
        return JSONResponse(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, content=body)
    return body

@app.get("/health/live")
def health_live():
    return {
        "status": "live",
        "service": "veta-engine",
        "version": "1.0.0",
        "engine_url": ENGINE_URL,
        "router_url": ROUTER_URL,
    }

@app.post("/engine/v1/projects/intake-routed", status_code=status.HTTP_201_CREATED)
def intake_project_routed(req: ProjectIntakeRequest, auth: dict = Depends(verify_session_auth)):
    """Intake project after consulting VetaRouter advice endpoint."""
    router_advice = None
    try:
        router_advice = router_client.get_route_advice({
            "project_id": req.project_id,
            "project_type": req.project_type,
            "declared_intent": req.declared_intent,
            "risk_class": req.risk_class
        })
    except Exception as e:
        # If router denies or cannot advise, reject admission
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Router advice failed: {str(e)}"
        )

    if router_advice.get("disposition") == "deny":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=f"Router denied admission: {router_advice.get('reason_code', 'policy_denied')}"
        )

    # Proceed with engine protocol intake
    intake = ProjectIntake(
        project_id=req.project_id,
        title=req.title,
        project_type=req.project_type,
        principal_ref=auth["principal_id"],
        workspace_id=auth["workspace_id"],
        declared_intent=req.declared_intent,
        repositories=req.repositories,
        acceptance_criteria=req.acceptance_criteria,
        risk_class=req.risk_class
    )
    try:
        record = engine_protocol.intake_project(intake)
        return {
            "status": "intake_accepted",
            "protocol_id": record.protocol_id,
            "protocol_digest": record.protocol_digest,
            "project_id": record.project_id,
            "principal_id": auth["principal_id"],
            "workspace_id": auth["workspace_id"],
            "state": record.state.value,
            "workflow_id": record.workflow_id,
            "workflow_version": record.workflow_version,
            "router_advice": router_advice,
            "tasks": [
                {
                    "task_key": t.task_key,
                    "title": t.title,
                    "accountable_role": t.accountable_role,
                    "predecessors": t.predecessors,
                    "requires_approval": t.requires_approval,
                    "status": t.status.value
                }
                for t in record.tasks
            ]
        }
    except ProtocolValidationError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

@app.post("/engine/v1/projects/intake", status_code=status.HTTP_201_CREATED)
def intake_project(req: ProjectIntakeRequest, auth: dict = Depends(verify_session_auth)):
    intake = ProjectIntake(
        project_id=req.project_id,
        title=req.title,
        project_type=req.project_type,
        principal_ref=auth["principal_id"],
        workspace_id=auth["workspace_id"],
        declared_intent=req.declared_intent,
        repositories=req.repositories,
        acceptance_criteria=req.acceptance_criteria,
        risk_class=req.risk_class
    )
    try:
        record = engine_protocol.intake_project(intake)
        return {
            "status": "intake_accepted",
            "protocol_id": record.protocol_id,
            "protocol_digest": record.protocol_digest,
            "project_id": record.project_id,
            "principal_id": auth["principal_id"],
            "workspace_id": auth["workspace_id"],
            "state": record.state.value,
            "workflow_id": record.workflow_id,
            "workflow_version": record.workflow_version,
            "tasks": [
                {
                    "task_key": t.task_key,
                    "title": t.title,
                    "accountable_role": t.accountable_role,
                    "predecessors": t.predecessors,
                    "requires_approval": t.requires_approval,
                    "status": t.status.value
                }
                for t in record.tasks
            ]
        }
    except ProtocolValidationError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

@app.get("/engine/v1/protocols/{protocol_id}")
def get_protocol(protocol_id: str, auth: dict = Depends(verify_session_auth)):
    record = store.get(protocol_id)
    if not record:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Protocol not found")
    if record.workspace_id != auth["workspace_id"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied to this workspace")
    return {
        "protocol_id": record.protocol_id,
        "protocol_digest": record.protocol_digest,
        "project_id": record.project_id,
        "workspace_id": record.workspace_id,
        "principal_ref": record.principal_ref,
        "state": record.state.value,
        "approved_by": record.approved_by,
        "tasks": [
            {
                "task_key": t.task_key,
                "title": t.title,
                "accountable_role": t.accountable_role,
                "predecessors": t.predecessors,
                "status": t.status.value,
                "result": t.result
            }
            for t in record.tasks
        ]
    }

@app.post("/engine/v1/protocols/{protocol_id}/approval")
def approve_protocol(protocol_id: str, req: ApprovalRequest, auth: dict = Depends(verify_session_auth)):
    if not command_ledger.owner_ok():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="owner_lost: dispatcher owner lock is not held",
        )
    if auth["role"] not in ("lead_engineer", "architect"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Approval requires role lead_engineer or architect"
        )
    record = store.get(protocol_id)
    if not record:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Protocol not found")
    if record.workspace_id != auth["workspace_id"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied to this workspace")

    try:
        updated_record = engine_protocol.approve_protocol(
            protocol_id=protocol_id,
            approved_digest=req.approved_digest,
            approver=auth["principal_id"]
        )
        return {
            "status": "approved",
            "protocol_id": updated_record.protocol_id,
            "approval_digest": updated_record.approval_digest,
            "state": updated_record.state.value
        }
    except ProtocolValidationError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))

def _approve_and_respond(command_id: str, req: ApprovalRequest, auth: dict) -> dict:
    if auth["role"] not in ("lead_engineer", "architect"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Approval requires role lead_engineer or architect"
        )
    try:
        approval = command_ledger.approve_command(
            command_id=command_id,
            content_sha256=req.approved_digest,
            approver=auth["principal_id"],
            workspace_id=auth["workspace_id"],
        )
    except ProtocolValidationError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except LedgerConflict as e:
        raise HTTPException(status_code=e.status_code, detail=str(e))
    return {
        "status": "approved",
        "command_id": approval["command_id"],
        "content_sha256": approval["content_sha256"],
        "approved_by": approval["approved_by"],
        "approved_at": approval["approved_at"],
        "expires_at": approval["expires_at"],
    }

@app.post("/engine/v1/commands/{command_id}/approval")
def approve_command(
    req: ApprovalRequest,
    command_id: str = Path(..., max_length=128),
    auth: dict = Depends(verify_session_auth),
):
    if command_id.startswith("content:"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="command_id prefix 'content:' is reserved for content approvals",
        )
    return _approve_and_respond(command_id, req, auth)

@app.post("/engine/v1/commands/{command_id}/approval/revoke")
def revoke_command_approval(
    command_id: str = Path(..., max_length=128),
    auth: dict = Depends(verify_session_auth),
):
    if auth["role"] not in ("lead_engineer", "architect"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Approval requires role lead_engineer or architect",
        )
    try:
        command_ledger.revoke_approval(command_id=command_id, workspace_id=auth["workspace_id"])
    except ProtocolValidationError as e:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except LedgerConflict as e:
        raise HTTPException(status_code=e.status_code, detail=str(e))
    return {"status": "revoked", "command_id": command_id}

@app.post("/engine/v1/approvals/content")
def retired_content_approval(auth: dict = Depends(verify_session_auth)):
    raise HTTPException(
        status_code=status.HTTP_410_GONE,
        detail="legacy_route_removed: /engine/v1/approvals/content is retired; approve a command_id instead",
    )

@app.post("/engine/v1/commands/{command_id}/cancel")
def cancel_command(
    command_id: str = Path(..., max_length=128),
    auth: dict = Depends(verify_session_auth),
):
    workspace_id = auth["workspace_id"]
    try:
        run = command_ledger.cancel_command(
            command_id=command_id,
            workspace_id=workspace_id,
        )
    except LedgerConflict as e:
        raise HTTPException(status_code=e.status_code, detail=str(e))
    if run["state"] == "stopping":
        cancel_result = "not_confirmed"
        executor_obj = engine_protocol.executor
        if executor_obj is not None:
            try:
                cancel_result = executor_obj.cancel(run["run_id"])
            except Exception:
                cancel_result = "not_confirmed"
        if cancel_result == "stopped_no_effect":
            try:
                run = command_ledger.confirm_cancel(run["run_id"])
            except LedgerConflict as e:
                raise HTTPException(status_code=e.status_code, detail=str(e))
            try:
                engine_protocol.project_task(run["protocol_id"], run["task_key"])
            except Exception:
                logger.warning(
                    "task_projection_pending protocol_id=%s task_key=%s",
                    run["protocol_id"],
                    run["task_key"],
                )
        else:
            try:
                run = command_ledger.cancel_command(
                    command_id=command_id, workspace_id=workspace_id
                )
            except LedgerConflict as e:
                raise HTTPException(status_code=e.status_code, detail=str(e))
    if run["state"] == "cancelled":
        return {"status": "cancelled", "command_id": command_id, "run": run}
    if run["state"] == "stopping":
        return JSONResponse(
            status_code=202,
            content={"status": "stopping", "command_id": command_id, "run": run},
        )
    raise HTTPException(
        status_code=status.HTTP_409_CONFLICT,
        detail=str(
            LedgerConflict(
                "CommandNotCancellable",
                f"command '{command_id}' could not be cancelled",
            )
        ),
    )


_READBACK_STATUS = re.compile(r"[A-Za-z0-9_.-]{1,64}")


@app.get("/engine/v1/commands/{command_id}")
def get_command(
    command_id: str = Path(..., max_length=128),
    auth: dict = Depends(verify_session_auth),
):
    run = command_ledger.get_run(command_id, auth["workspace_id"])
    if run is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=str(
                LedgerConflict(
                    "RunNotFound",
                    f"command '{command_id}' not found",
                    status_code=404,
                )
            ),
        )
    readback = None
    if run["state"] in ("stopping", "unknown"):
        executor_obj = engine_protocol.executor
        if executor_obj is not None:
            try:
                value = executor_obj.readback(run["run_id"])
            except Exception:
                value = None
            readback_status = value.get("status") if isinstance(value, dict) else None
            if isinstance(readback_status, str) and _READBACK_STATUS.fullmatch(readback_status):
                readback = {"status": readback_status}
    return {"run": run, "readback": readback}


class ReconcileRequest(BaseModel):
    verdict: Literal["succeeded", "failed", "not_applied"]
    evidence: str
    expected_run_id: str


@app.post("/engine/v1/commands/{command_id}/reconcile")
def reconcile_command(
    req: ReconcileRequest,
    command_id: str = Path(..., max_length=128),
    auth: dict = Depends(verify_session_auth),
):
    if auth["role"] not in ("lead_engineer", "architect"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Approval requires role lead_engineer or architect",
        )
    if not req.evidence.strip() or len(req.evidence.encode("utf-8")) > 4096:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="evidence must be non-blank and at most 4096 UTF-8 bytes",
        )
    if not req.expected_run_id.strip() or len(req.expected_run_id) > 128:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="expected_run_id must be non-blank and at most 128 characters",
        )
    try:
        run = command_ledger.reconcile_command(
            command_id=command_id,
            workspace_id=auth["workspace_id"],
            verdict=req.verdict,
            evidence=req.evidence,
            expected_run_id=req.expected_run_id,
            actor=auth["principal_id"],
        )
    except LedgerConflict as e:
        raise HTTPException(status_code=e.status_code, detail=str(e))
    try:
        engine_protocol.project_task(run["protocol_id"], run["task_key"])
    except Exception:
        logger.warning(
            "task_projection_pending protocol_id=%s task_key=%s",
            run["protocol_id"],
            run["task_key"],
        )
    return {"status": "reconciled", "command_id": command_id, "run": run}


def _execute_with_executor(
    protocol_id: str, task_key: str, attempt: Any = None
) -> Dict[str, Any]:
    if engine_protocol.executor is None:
        raise ExecutorDisabled("No executor configured on Engine")
    if not _dispatch_slots.acquire(blocking=False):
        raise Saturated("dispatch cap reached; retry when a dispatch finishes")
    try:
        return engine_protocol.execute_task(
            protocol_id=protocol_id, task_key=task_key, attempt=attempt
        )
    finally:
        _dispatch_slots.release()


@app.post("/engine/v1/protocols/{protocol_id}/tasks/{task_key}/execute")
def execute_task(protocol_id: str, task_key: str, auth: dict = Depends(verify_session_auth)):
    raise HTTPException(
        status_code=status.HTTP_410_GONE,
        detail="legacy_route_removed: /execute is retired; submit a command_id instead",
    )

@app.get("/api/ledger/runs")
def list_ledger_runs(
    limit: int = Query(50, ge=1, le=MAX_LIST_LIMIT),
    auth: dict = Depends(verify_session_auth),
):
    runs, fetched_at = command_ledger.list_runs(workspace_id=auth["workspace_id"], limit=limit)
    return {
        "state": "live",
        "source": "engine_ledger",
        "fetched_at": fetched_at,
        "runs": runs,
    }


class DirectTaskSubmissionRequest(BaseModel):
    task_key: str = Field(..., max_length=128, description="Task identifier")
    command: Optional[str] = Field(None, max_length=65536, description="Direct command to execute")
    protocol_id: Optional[str] = Field(None, max_length=128, description="Bound protocol ID")
    protocol_digest: Optional[str] = Field(
        None, pattern=r"^[0-9a-f]{64}$", description="Bound protocol digest"
    )
    command_id: Optional[str] = Field(
        None, max_length=128, description="Idempotency key; identical commands map to one ledger run"
    )

@app.post("/engine/v1/tasks/submit", status_code=status.HTTP_200_OK)
def submit_direct_task(req: DirectTaskSubmissionRequest, auth: dict = Depends(verify_session_auth)):
    """
    Direct task submission endpoint.
    Strictly enforces requirement: Reject direct task submissions that lack an approved protocol binding.
    """
    if not req.protocol_id or not req.protocol_digest:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Direct task submission rejected: missing required protocol binding (protocol_id and protocol_digest required)"
        )

    try:
        record = store.get(req.protocol_id)
    except STORE_ERRORS:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="store_unavailable: the protocol store is unavailable",
        )
    if not record:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Protocol binding invalid: protocol '{req.protocol_id}' not found"
        )

    if record.workspace_id != auth["workspace_id"]:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Access denied: protocol binding belongs to another workspace"
        )

    # Check that protocol digest matches approved protocol digest
    if record.protocol_digest != req.protocol_digest:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Protocol binding rejected: supplied protocol_digest does not match protocol record"
        )

    # Enforce that the protocol is in an approved or executing state
    if record.state not in (ProtocolState.APPROVED, ProtocolState.EXECUTING, ProtocolState.VERIFIED_COMPLETE):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Protocol binding rejected: protocol '{req.protocol_id}' has not been approved (state: {record.state.value})"
        )

    # Verify task exists in protocol DAG
    task = next((t for t in record.tasks if t.task_key == req.task_key), None)
    if not task:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Task '{req.task_key}' is not part of protocol DAG '{req.protocol_id}'"
        )

    # Execute task through canonical engine protocol (idempotent command ledger; command_id required)
    if req.command_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="command_id_required: command_id is required for task submission",
        )

    if not req.command_id.strip():
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="command_id must be a non-blank string when provided"
        )

    if req.command_id.startswith("content:"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="command_id prefix 'content:' is reserved for content approvals",
        )

    try:
        execute_started = False

        def _project_task():
            try:
                engine_protocol.project_task(req.protocol_id, req.task_key)
            except Exception:
                logger.warning(
                    "task_projection_pending protocol_id=%s task_key=%s",
                    req.protocol_id,
                    req.task_key,
                )

        def execute_fn(run_id: str) -> Dict[str, Any]:
            nonlocal execute_started
            execute_started = True
            executor_obj = engine_protocol.executor
            if executor_obj is None:
                raise ExecutorDisabled("No executor configured on Engine")
            attempt = Attempt(
                attempt_id=run_id,
                host=socket.gethostname(),
                adapter=_executor_identity(executor_obj),
            )
            receipt = _execute_with_executor(
                protocol_id=req.protocol_id, task_key=req.task_key, attempt=attempt
            )
            return normalize_receipt(receipt, attempt)

        content_sha256 = command_content_sha256(
            task_key=req.task_key,
            command=req.command,
            protocol_id=req.protocol_id,
            protocol_digest=req.protocol_digest,
        )
        adapter_info = None
        executor_obj = engine_protocol.executor
        if executor_obj is not None:
            identity = _executor_identity(executor_obj)
            adapter_info = {
                "name": identity.name,
                "version": identity.version,
                "host": socket.gethostname(),
            }
        try:
            try:
                run, receipt, _created = command_ledger.run_command(
                    command_id=req.command_id,
                    workspace_id=auth["workspace_id"],
                    content_sha256=content_sha256,
                    protocol_id=req.protocol_id,
                    task_key=req.task_key,
                    execute_fn=execute_fn,
                    adapter=adapter_info,
                )
            except LedgerConflict as e:
                raise HTTPException(status_code=e.status_code, detail=str(e))
            except STORE_ERRORS:
                if execute_started:
                    raise
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail="store_unavailable: the command ledger is unavailable",
                )
        except PreExecutionValidationError:
            raise
        except Exception:
            if execute_started:
                _project_task()
            raise
        _project_task()
        if receipt is None:
            if run["state"] in ("running", "stopping"):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=str(LedgerConflict(
                        "run_in_progress",
                        f"command '{req.command_id}' is still running",
                    )),
                )
            if run["state"] == "unknown":
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=str(LedgerConflict(
                        "outcome_unknown",
                        f"command '{req.command_id}' has unknown outcome and is not re-executed",
                    )),
                )
            if run["state"] == "cancelled":
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=str(LedgerConflict(
                        "command_cancelled",
                        f"command '{req.command_id}' was cancelled",
                    )),
                )
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Command '{req.command_id}' already recorded with state '{run['state']}' and no receipt"
            )
        return {
            "status": "submitted_and_executed",
            "protocol_binding": {
                "protocol_id": req.protocol_id,
                "protocol_digest": req.protocol_digest,
                "state": record.state.value
            },
            "task_key": req.task_key,
            "receipt": receipt
        }
    except Saturated as e:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"saturated: {e}",
        )
    except ExecutorDisabled as e:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"executor_disabled: {e}",
        )
    except AdapterRejected:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="adapter_rejected: the adapter refused the attempt before any effect",
        )
    except StoreUnavailable as e:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"store_unavailable: {e}",
        )
    except HTTPException:
        raise
    except ProtocolValidationError as e:
        if execute_started and not isinstance(e, PreExecutionValidationError):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=str(
                    LedgerConflict(
                        "outcome_unknown",
                        f"command '{req.command_id}' has unknown outcome and is not re-executed",
                    )
                ),
            )
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(e))
    except Exception:
        if execute_started:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=str(
                    LedgerConflict(
                        "outcome_unknown",
                        f"command '{req.command_id}' has unknown outcome and is not re-executed",
                    )
                ),
            )
        raise

