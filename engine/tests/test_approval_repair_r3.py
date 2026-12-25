"""P4b-2 repair r3: bad approval TTL refuses startup; reserved content: command_id refused on submit."""
import hashlib
import json
import uuid

from live_engine import executed_count, last_line, refused_start, store_settings

WS = "ws-vetaos-2026"
AUTH_HEADERS = {
    "X-Session-Token": "sess-aayan-01",
    "X-Workspace-Id": WS,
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
            "title": "Repair r3 project",
            "project_type": "software",
            "declared_intent": "Reject invalid TTL config and reserved content: command_id",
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


def test_invalid_approval_ttl_refuses_startup(backend):
    bad = []
    for raw in ("inf", "-inf", "nan", "0", "-5", "abc"):
        refusal = refused_start({**store_settings(backend), "VETA_APPROVAL_TTL_S": raw})
        code, line = (0, "started") if refusal is None else (refusal[0], last_line(refusal[1]))
        if not (code != 0 and "ProtocolValidationError" in line and "VETA_APPROVAL_TTL_S" in line):
            bad.append((raw, code, line))
    assert not bad, f"VETA_APPROVAL_TTL_S values not refused at startup: {bad}"


def test_command_id_submit_rejects_reserved_content_namespace(backend, live_engine):
    client = live_engine.client
    info = _intake_and_approve_protocol(client, "proj-submit-ns")
    digest = _digest(TASK, None, info["protocol_id"], info["protocol_digest"])
    reserved_key = f"content:{WS}:{digest}"

    before = executed_count(client, AUTH_HEADERS, info["protocol_id"])
    response = client.post(
        "/engine/v1/tasks/submit",
        json={
            "task_key": TASK,
            "protocol_id": info["protocol_id"],
            "protocol_digest": info["protocol_digest"],
            "command_id": reserved_key,
        },
        headers=AUTH_HEADERS,
    )
    assert response.status_code == 400, (
        f"reserved content: command_id accepted on submit: {response.status_code} {response.text}"
    )
    assert response.json()["detail"].startswith("command_id prefix 'content:' is reserved")
    assert executed_count(client, AUTH_HEADERS, info["protocol_id"]) - before == 0
    rows = _approval_rows(backend, reserved_key, ["consumed_at"])
    assert rows == [], f"reserved content: command_id created an approval row: {rows}"
