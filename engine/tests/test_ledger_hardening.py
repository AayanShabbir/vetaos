import os
import sqlite3
import time
import uuid
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from approval_support import approve_submit
from live_engine import (
    ENGINE_ROOT,
    last_line,
    refused_start,
    running_engine,
    store_settings,
)

AUTH_HEADERS = {
    "X-Session-Token": "sess-aayan-01",
    "X-Workspace-Id": "ws-vetaos-2026",
}


def _approve_protocol(client, project_id):
    intake = client.post(
        "/engine/v1/projects/intake",
        json={
            "project_id": project_id,
            "title": "Ledger hardening project",
            "project_type": "software",
            "declared_intent": "Verify ledger hardening",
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


def test_validation_rejection_persists_nothing_and_resubmit_runs_once(backend, api_env):
    import veta_engine.api as api

    client = TestClient(api.app)
    info = _approve_protocol(client, f"proj-f2-{uuid.uuid4().hex[:8]}")
    command_id = f"cmd-f2-{uuid.uuid4().hex[:8]}"
    payload = {
        "task_key": "architecture_spec_plan",
        "protocol_id": info["protocol_id"],
        "protocol_digest": info["protocol_digest"],
        "command_id": command_id,
    }
    approve_submit(client, command_id, payload)

    before_executor_runs = len(api.engine_protocol.executor.executed_runs)
    rejected = client.post("/engine/v1/tasks/submit", json=payload, headers=AUTH_HEADERS)

    rows_after_rejection = backend.run_rows(command_id, ["run_id", "state", "receipt_ref"])

    predecessor_id = f"cmd-pred-{uuid.uuid4().hex[:8]}"
    predecessor_payload = {
        "task_key": "context_repo_inventory",
        "protocol_id": info["protocol_id"],
        "protocol_digest": info["protocol_digest"],
        "command_id": predecessor_id,
    }
    approve_submit(client, predecessor_id, predecessor_payload)
    predecessor = client.post(
        "/engine/v1/tasks/submit",
        json=predecessor_payload,
        headers=AUTH_HEADERS,
    )
    accepted = client.post("/engine/v1/tasks/submit", json=payload, headers=AUTH_HEADERS)
    replay = client.post("/engine/v1/tasks/submit", json=payload, headers=AUTH_HEADERS)

    assert rejected.status_code == 400, rejected.text
    assert predecessor.status_code == 200, predecessor.text
    assert accepted.status_code == 200, f"resubmit after dependency: {accepted.status_code} {accepted.text}"
    assert rows_after_rejection == [], f"rejected submit persisted rows: {rows_after_rejection}"
    receipt = accepted.json()["receipt"]
    assert receipt["task_key"] == "architecture_spec_plan"
    assert replay.status_code == 200, replay.text
    assert replay.json()["receipt"] == receipt
    assert len(api.engine_protocol.executor.executed_runs) - before_executor_runs == 2

    rows = backend.run_rows(command_id, ["state", "receipt_ref"])
    assert len(rows) == 1
    assert rows[0][0] == "succeeded"
    assert rows[0][1] == receipt["run_id"]


def _timed_start(settings):
    started = time.monotonic()
    refusal = refused_start(settings)
    return refusal, time.monotonic() - started


def _start_with_db_paths(main_db, ledger_db):
    """Start the engine on two paths. Returns its refusal (None if it came up) and the seconds it took.

    The time an engine needs to refuse a configuration without any database is taken off, so the
    seconds are the construction and not the start of the process.
    """
    no_store, process_start = _timed_start({"VETA_ENGINE_FIXTURE": "0"})
    assert no_store is not None, "an engine without a store and without the fixture flag came up"
    refusal, elapsed = _timed_start(
        {"VETA_ENGINE_DB": str(main_db), "VETA_ENGINE_LEDGER_DB": str(ledger_db)}
    )
    return refusal, elapsed - process_start


def test_same_file_db_and_ledger_db_fails_fast_naming_env_vars(tmp_path):
    shared_file = tmp_path / "engine.db"
    alias = tmp_path / "ledger-alias.db"
    alias.symlink_to(shared_file)

    refusal, elapsed = _start_with_db_paths(shared_file, alias)

    assert refusal is not None, "same-file VETA_ENGINE_DB/VETA_ENGINE_LEDGER_DB was accepted"
    assert elapsed < 2.0, f"construction took {elapsed:.2f}s"
    message = last_line(refusal[1])
    assert "VETA_ENGINE_DB" in message and "VETA_ENGINE_LEDGER_DB" in message


def test_same_file_hardlink_ledger_db_fails_fast(tmp_path):
    shared_file = tmp_path / "engine.db"
    shared_file.write_bytes(b"")
    alias = tmp_path / "ledger-hardlink.db"
    os.link(shared_file, alias)

    refusal, elapsed = _start_with_db_paths(shared_file, alias)

    assert refusal is not None, "hardlink VETA_ENGINE_LEDGER_DB to VETA_ENGINE_DB was accepted"
    assert elapsed < 2.0, f"construction took {elapsed:.2f}s"
    message = last_line(refusal[1])
    assert "VETA_ENGINE_DB" in message and "VETA_ENGINE_LEDGER_DB" in message


def test_same_file_case_variant_ledger_db_depends_on_volume(tmp_path):
    shared_file = tmp_path / "engine.db"
    shared_file.write_bytes(b"")
    variant = tmp_path / "ENGINE.DB"
    case_insensitive = variant.exists() and os.path.samefile(shared_file, variant)

    refusal, elapsed = _start_with_db_paths(shared_file, variant)

    if case_insensitive:
        assert refusal is not None, (
            "case-variant VETA_ENGINE_LEDGER_DB on a case-insensitive volume was accepted"
        )
        assert elapsed < 2.0, f"construction took {elapsed:.2f}s"
        message = last_line(refusal[1])
        assert "VETA_ENGINE_DB" in message and "VETA_ENGINE_LEDGER_DB" in message
    else:
        assert refusal is None, f"distinct case-variant file was rejected: {refusal}"
        assert variant.exists()
        assert not os.path.samefile(shared_file, variant)


def test_default_ledger_path_is_memory():
    """Without a path the ledger lives in memory: a restart begins an empty one and no file appears."""
    files_before = sorted(os.listdir(ENGINE_ROOT))
    for _ in range(2):
        with running_engine() as engine:
            assert engine.client.get("/health/ready").json()["checks"]["owner"]["epoch"] == 1
            empty = engine.client.get("/api/ledger/runs", headers=AUTH_HEADERS)
            assert empty.status_code == 200 and empty.json()["runs"] == [], empty.text
            cancel = engine.client.post("/engine/v1/commands/cmd-memory/cancel", headers=AUTH_HEADERS)
            assert cancel.status_code == 200, cancel.text
            stored = engine.client.get("/api/ledger/runs", headers=AUTH_HEADERS).json()["runs"]
            assert [run["command_id"] for run in stored] == ["cmd-memory"]
    assert sorted(os.listdir(ENGINE_ROOT)) == files_before


def test_file_ledger_survives_app_recreation(backend):
    command_id = f"cmd-durable-{uuid.uuid4().hex[:8]}"
    with running_engine(store_settings(backend)) as engine:
        client = engine.client
        info = _approve_protocol(client, f"proj-durable-{uuid.uuid4().hex[:8]}")
        payload = {
            "task_key": "context_repo_inventory",
            "protocol_id": info["protocol_id"],
            "protocol_digest": info["protocol_digest"],
            "command_id": command_id,
        }
        approve_submit(client, command_id, payload)
        first = client.post("/engine/v1/tasks/submit", json=payload, headers=AUTH_HEADERS)
        assert first.status_code == 200, first.text
        receipt = first.json()["receipt"]

    with running_engine(store_settings(backend)) as engine:
        recreated = engine.client
        replay = recreated.post("/engine/v1/tasks/submit", json=payload, headers=AUTH_HEADERS)
        assert replay.status_code == 200, replay.text
        assert replay.json()["receipt"] == receipt

        listing = recreated.get("/api/ledger/runs?limit=200", headers=AUTH_HEADERS)
        assert listing.status_code == 200, listing.text
        matching = [run for run in listing.json()["runs"] if run["command_id"] == command_id]
        assert len(matching) == 1
        assert matching[0]["state"] == "succeeded"


def test_readme_documents_ledger_durability():
    readme = (Path(__file__).resolve().parents[1] / "README.md").read_text(encoding="utf-8")
    assert "VETA_ENGINE_LEDGER_DB" in readme
    assert ":memory:" in readme
    assert "not durable" in readme
