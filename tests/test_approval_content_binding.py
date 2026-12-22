"""P4b-2 repair: content-bound approval on every execute route, approvals workspace-scoped."""
import hashlib
import json
import uuid

from fastapi.testclient import TestClient

WS = "ws-vetaos-2026"
AUTH_HEADERS = {
    "X-Session-Token": "sess-aayan-01",
    "X-Workspace-Id": WS,
}
FOREIGN_HEADERS = {
    "X-Session-Token": "sess-aayan-01",
    "X-Workspace-Id": "ws-bridge-veta",
}
TASK = "context_repo_inventory"


def _digest(task_key, command, protocol_id, protocol_digest):
    """Independent implementation of the spec's canonical JSON digest."""
    content = {
        "task_key": task_key,
        "command": command,
        "protocol_id": protocol_id,
        "protocol_digest": protocol_digest,
    }
    raw = json.dumps(content, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _intake_and_approve_protocol(client, prefix):
    intake = client.post(
        "/engine/v1/projects/intake",
        json={
            "project_id": f"{prefix}-{uuid.uuid4().hex[:8]}",
            "title": "Content approval project",
            "project_type": "software",
            "declared_intent": "Bind every execute route to content approval",
        },
        headers=AUTH_HEADERS,
    )
    assert intake.status_code == 201, intake.text
    info = intake.json()
    approval = client.post(
        f"/engine/v1/protocols/{info['protocol_id']}/approval",
        json={"approved_digest": info["protocol_digest"]},
        headers=AUTH_HEADERS,
    )
    assert approval.status_code == 200, approval.text
    return info


def _approval_rows(backend, command_id, columns):
    cols = ", ".join(columns)
    if backend.name == "postgres":
        import psycopg

        with psycopg.connect(backend.dsn) as conn:
            return conn.execute(
                f"SELECT {cols} FROM engine.command_approvals WHERE command_id = %s",
                (command_id,),
            ).fetchall()
    import sqlite3

    conn = sqlite3.connect(backend.ledger_db)
    try:
        return conn.execute(
            f"SELECT {cols} FROM command_approvals WHERE command_id = ?;", (command_id,)
        ).fetchall()
    finally:
        conn.close()


def test_cross_workspace_approve_returns_404_and_writes_nothing(backend, api_env):
    api = api_env
    client = TestClient(api.app)
    info = _intake_and_approve_protocol(client, "proj-content-ws")
    command_id = f"cmd-ws-{uuid.uuid4().hex[:8]}"
    payload = {
        "task_key": TASK,
        "command": "content-ws-owner",
        "protocol_id": info["protocol_id"],
        "protocol_digest": info["protocol_digest"],
        "command_id": command_id,
    }
    digest = _digest(TASK, payload["command"], info["protocol_id"], info["protocol_digest"])
    owner = client.post(
        f"/engine/v1/commands/{command_id}/approval",
        json={"approved_digest": digest},
        headers=AUTH_HEADERS,
    )
    assert owner.status_code == 200, owner.text
    cols = ["workspace_id", "content_sha256", "approved_by", "approved_at", "expires_at", "consumed_at"]
    before_rows = _approval_rows(backend, command_id, cols)

    foreign = client.post(
        f"/engine/v1/commands/{command_id}/approval",
        json={"approved_digest": "0" * 64},
        headers=FOREIGN_HEADERS,
    )
    assert foreign.status_code == 404, (
        f"cross-workspace approve was accepted: {foreign.status_code} {foreign.text}"
    )
    assert "approval_not_found" in foreign.json()["detail"]
    assert _approval_rows(backend, command_id, cols) == before_rows, "cross-workspace approve wrote to the store"

    submitted = client.post("/engine/v1/tasks/submit", json=payload, headers=AUTH_HEADERS)
    assert submitted.status_code == 200, submitted.text
    assert len(api.engine_protocol.executor.executed_runs) == 1


def test_command_id_cannot_use_reserved_content_namespace(backend, api_env):
    api = api_env
    client = TestClient(api.app)
    info = _intake_and_approve_protocol(client, "proj-namespace")
    digest = _digest(TASK, "namespace-cmd", info["protocol_id"], info["protocol_digest"])
    key = f"content:{WS}:{digest}"
    resp = client.post(
        f"/engine/v1/commands/{key}/approval",
        json={"approved_digest": "0" * 64},
        headers=AUTH_HEADERS,
    )
    assert resp.status_code == 400, (
        f"reserved content key accepted as command_id: {resp.status_code} {resp.text}"
    )
    assert "reserved" in resp.json()["detail"]
    assert _approval_rows(backend, key, ["command_id"]) == []
    before = len(api.engine_protocol.executor.executed_runs)
    executed = client.post(
        f"/engine/v1/protocols/{info['protocol_id']}/tasks/{TASK}/execute",
        headers=AUTH_HEADERS,
    )
    assert executed.status_code == 410, executed.text
    assert executed.json()["detail"].startswith("legacy_route_removed:"), executed.text
    assert len(api.engine_protocol.executor.executed_runs) == before
