import json
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor

from fastapi.testclient import TestClient

from veta_engine import api
from veta_engine.auth import VetaSessionService
from veta_engine.executor import MockExecutor
from approval_support import approve_submit
from live_engine import running_engine


def _intake(client, headers, prefix):
    project_id = f"{prefix}-{uuid.uuid4().hex[:8]}"
    resp = client.post(
        "/engine/v1/projects/intake",
        json={
            "project_id": project_id,
            "title": "Approval gate test project",
            "project_type": "software",
            "declared_intent": "Verify the approval gate",
        },
        headers=headers,
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


def _approval_body_fields(client):
    """The fields the published API description gives for the body of a protocol approval."""
    spec = client.get("/openapi.json").json()
    route = spec["paths"]["/engine/v1/protocols/{protocol_id}/approval"]["post"]
    schema = route["requestBody"]["content"]["application/json"]["schema"]
    if "$ref" in schema:
        schema = spec["components"]["schemas"][schema["$ref"].rsplit("/", 1)[1]]
    assert "approved_digest" in schema["properties"]
    return schema["properties"]


def test_t1_fresh_service_has_no_sessions_without_demo_env(monkeypatch):
    monkeypatch.delenv("VETA_ENGINE_DEMO_SESSIONS", raising=False)
    monkeypatch.delenv("VETA_ENGINE_SESSIONS", raising=False)
    with running_engine() as engine:
        for token in ("sess-aayan-01", "veta-sk-valid-token-12345"):
            resp = engine.client.get(
                "/api/ledger/runs",
                headers={"X-Session-Token": token, "X-Workspace-Id": "ws-vetaos-2026"},
            )
            assert resp.status_code == 401, resp.text
            assert resp.json()["detail"] == "Invalid session token: identity not recognized"


def test_t2_demo_flag_creates_no_session(monkeypatch):
    # D1 (contract section 14, "demo tokens leave the product"): the switch no longer exists.
    monkeypatch.setenv("VETA_ENGINE_DEMO_SESSIONS", "1")
    monkeypatch.delenv("VETA_ENGINE_SESSIONS", raising=False)
    service = VetaSessionService()
    assert service._sessions == {}
    for parts in (
        ("sess", "aayan", "01"),
        ("sess", "aayan", "lead"),
        ("sess", "docker", "test"),
        ("veta", "sk", "valid", "token", "12345"),
        ("sess", "expired", "token", "999"),
        ("sess", "restricted", "worker"),
    ):
        assert service.verify_token("-".join(parts)) is None


def test_t3_env_sessions_json_registers_token(monkeypatch):
    monkeypatch.delenv("VETA_ENGINE_DEMO_SESSIONS", raising=False)
    monkeypatch.setenv(
        "VETA_ENGINE_SESSIONS",
        json.dumps(
            [
                {
                    "token": "sess-env-architect",
                    "principal_id": "env-principal",
                    "role": "architect",
                    "allowed_workspaces": ["ws-env-alpha"],
                    "expires_at": time.time() + 3600,
                }
            ]
        ),
    )
    service = VetaSessionService()
    identity = service.verify_token("sess-env-architect")
    assert identity is not None
    assert identity.principal_id == "env-principal"
    assert identity.role == "architect"
    assert identity.can_access_workspace("ws-env-alpha") is True
    assert identity.can_access_workspace("ws-other") is False


def test_t4_contributor_cannot_approve(live_engine):
    client = live_engine.client
    headers = {
        "X-Session-Token": "sess-restricted-worker",
        "X-Workspace-Id": "ws-restricted-alpha",
    }
    info = _intake(client, headers, "proj-t4")
    resp = client.post(
        f"/engine/v1/protocols/{info['protocol_id']}/approval",
        json={"approved_digest": info["protocol_digest"]},
        headers=headers,
    )
    assert resp.status_code == 403, resp.text
    after = client.get(f"/engine/v1/protocols/{info['protocol_id']}", headers=headers)
    assert after.status_code == 200
    assert after.json()["state"] == "awaiting_approval"
    assert after.json()["approved_by"] is None


def test_t5_engineer_cannot_approve(live_engine):
    client = live_engine.client
    headers = {
        "X-Session-Token": "sess-docker-test",
        "X-Workspace-Id": "ws-vetaos-2026",
    }
    info = _intake(client, headers, "proj-t5")
    resp = client.post(
        f"/engine/v1/protocols/{info['protocol_id']}/approval",
        json={"approved_digest": info["protocol_digest"]},
        headers=headers,
    )
    assert resp.status_code == 403, resp.text
    after = client.get(f"/engine/v1/protocols/{info['protocol_id']}", headers=headers)
    assert after.status_code == 200
    assert after.json()["state"] == "awaiting_approval"
    assert after.json()["approved_by"] is None


def test_t6_lead_engineer_approval_records_auth_principal(live_engine):
    client = live_engine.client
    assert "approver" not in _approval_body_fields(client)
    headers = {
        "X-Session-Token": "sess-aayan-01",
        "X-Workspace-Id": "ws-vetaos-2026",
    }
    info = _intake(client, headers, "proj-t6")
    resp = client.post(
        f"/engine/v1/protocols/{info['protocol_id']}/approval",
        json={"approved_digest": info["protocol_digest"], "approver": "someone-else"},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    after = client.get(f"/engine/v1/protocols/{info['protocol_id']}", headers=headers)
    assert after.status_code == 200
    assert after.json()["state"] == "approved"
    assert after.json()["approved_by"] == "aayan"


def test_t7_architect_can_approve(live_engine):
    client = live_engine.client
    headers = {
        "X-Session-Token": "veta-sk-valid-token-12345",
        "X-Workspace-Id": "ws-vetaos-2026",
    }
    info = _intake(client, headers, "proj-t7")
    resp = client.post(
        f"/engine/v1/protocols/{info['protocol_id']}/approval",
        json={"approved_digest": info["protocol_digest"]},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    after = client.get(f"/engine/v1/protocols/{info['protocol_id']}", headers=headers)
    assert after.status_code == 200
    assert after.json()["state"] == "approved"
    assert after.json()["approved_by"] == "aayan"


def test_t8_succeeded_task_cannot_execute_twice(live_engine):
    client = live_engine.client
    headers = {
        "X-Session-Token": "sess-aayan-01",
        "X-Workspace-Id": "ws-vetaos-2026",
    }
    info = _intake(client, headers, "proj-t8")
    protocol_id = info["protocol_id"]
    approval = client.post(
        f"/engine/v1/protocols/{protocol_id}/approval",
        json={"approved_digest": info["protocol_digest"]},
        headers=headers,
    )
    assert approval.status_code == 200, approval.text

    command_id = f"cmd-t8-{uuid.uuid4().hex[:8]}"
    payload = {
        "task_key": "context_repo_inventory",
        "protocol_id": protocol_id,
        "protocol_digest": info["protocol_digest"],
        "command_id": command_id,
    }
    approve_submit(client, command_id, payload, headers)
    first = client.post("/engine/v1/tasks/submit", json=payload, headers=headers)
    assert first.status_code == 200, first.text
    first_receipt = first.json()["receipt"]

    before = client.get(f"/engine/v1/protocols/{protocol_id}", headers=headers)
    assert before.status_code == 200
    first_task = before.json()["tasks"][0]
    assert first_task["task_key"] == "context_repo_inventory"
    assert first_task["status"] == "succeeded"
    first_result = first_task["result"]
    assert first_result == first_receipt

    second_id = f"cmd-t8b-{uuid.uuid4().hex[:8]}"
    second_payload = {**payload, "command_id": second_id}
    approve_submit(client, second_id, second_payload, headers)
    second = client.post("/engine/v1/tasks/submit", json=second_payload, headers=headers)
    assert second.status_code == 400, second.text

    after = client.get(f"/engine/v1/protocols/{protocol_id}", headers=headers)
    assert after.status_code == 200
    assert after.json()["tasks"][0]["status"] == "succeeded"
    assert after.json()["tasks"][0]["result"] == first_result


def test_t9_concurrent_executes_run_executor_once(api_env):
    client = TestClient(api_env.app)
    headers = {
        "X-Session-Token": "sess-aayan-01",
        "X-Workspace-Id": "ws-vetaos-2026",
    }
    info = _intake(client, headers, "proj-t9")
    protocol_id = info["protocol_id"]
    approval = client.post(
        f"/engine/v1/protocols/{protocol_id}/approval",
        json={"approved_digest": info["protocol_digest"]},
        headers=headers,
    )
    assert approval.status_code == 200, approval.text

    class SlowCountingExecutor(MockExecutor):
        def __init__(self):
            super().__init__()
            self.calls = 0
            self.lock = threading.Lock()

        def run_task(self, protocol_record, task, attempt):
            with self.lock:
                self.calls += 1
            time.sleep(0.2)
            return super().run_task(protocol_record, task, attempt)

    executor = SlowCountingExecutor()
    original = api.engine_protocol.executor
    api.engine_protocol.executor = executor
    try:
        command_id = f"cmd-t9-{uuid.uuid4().hex[:8]}"
        payload = {
            "task_key": "context_repo_inventory",
            "protocol_id": protocol_id,
            "protocol_digest": info["protocol_digest"],
            "command_id": command_id,
        }
        approve_submit(client, command_id, payload, headers)
        barrier = threading.Barrier(8)

        def hit(_):
            thread_client = TestClient(api_env.app)
            barrier.wait()
            return thread_client.post("/engine/v1/tasks/submit", json=payload, headers=headers)

        with ThreadPoolExecutor(max_workers=8) as pool:
            responses = list(pool.map(hit, range(8)))
    finally:
        api.engine_protocol.executor = original

    assert executor.calls == 1
    assert [response.status_code for response in responses] == [200] * 8, [r.text for r in responses]
    assert len({response.json()["receipt"]["run_id"] for response in responses}) == 1


def test_t10_executor_raise_resets_task_to_pending_and_retry_succeeds(api_env):
    client = TestClient(api_env.app)
    headers = {
        "X-Session-Token": "sess-aayan-01",
        "X-Workspace-Id": "ws-vetaos-2026",
    }
    info = _intake(client, headers, "proj-t10")
    protocol_id = info["protocol_id"]
    approval = client.post(
        f"/engine/v1/protocols/{protocol_id}/approval",
        json={"approved_digest": info["protocol_digest"]},
        headers=headers,
    )
    assert approval.status_code == 200, approval.text

    class RaiseOnceExecutor(MockExecutor):
        def __init__(self):
            super().__init__()
            self.calls = 0

        def run_task(self, protocol_record, task, attempt):
            self.calls += 1
            if self.calls == 1:
                from veta_engine.executor import AdapterRejected

                raise AdapterRejected("executor rejected before any effect")
            return super().run_task(protocol_record, task, attempt)

    executor = RaiseOnceExecutor()
    original = api.engine_protocol.executor
    api.engine_protocol.executor = executor
    try:
        crash_client = TestClient(api_env.app, raise_server_exceptions=False)
        command_id = f"cmd-t10a-{uuid.uuid4().hex[:8]}"
        payload = {
            "task_key": "context_repo_inventory",
            "protocol_id": protocol_id,
            "protocol_digest": info["protocol_digest"],
            "command_id": command_id,
        }
        approve_submit(client, command_id, payload, headers)
        first = crash_client.post("/engine/v1/tasks/submit", json=payload, headers=headers)
        assert first.status_code == 502, first.text
        assert first.json()["detail"].startswith("adapter_rejected"), first.text

        after = client.get(f"/engine/v1/protocols/{protocol_id}", headers=headers)
        assert after.status_code == 200
        task = after.json()["tasks"][0]
        assert task["task_key"] == "context_repo_inventory"
        assert task["status"] == "pending"

        retry_id = f"cmd-t10b-{uuid.uuid4().hex[:8]}"
        retry_payload = {**payload, "command_id": retry_id}
        approve_submit(client, retry_id, retry_payload, headers)
        second = client.post("/engine/v1/tasks/submit", json=retry_payload, headers=headers)
        assert second.status_code == 200, second.text
    finally:
        api.engine_protocol.executor = original

    assert executor.calls == 2
