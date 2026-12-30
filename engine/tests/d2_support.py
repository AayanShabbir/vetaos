"""Test helpers for slice D2 (requests, roles, dispatch rules, stop, check and review gate). Postgres only.

Route shapes (decided in the D2 brief, binding for the builder). Errors are `{"detail": "<code>: <text>"}`.
  POST /engine/v1/requests                       session  -> 201 {request_id, state: "draft", digest, terms, ...}
  GET  /engine/v1/requests/{id}                  session  -> 200 {request_id, state, reason, checked, kind, goal, repo,
                                                   base_sha, lead_harness, harnesses, paths, max_runs, max_minutes,
                                                   runs_used, repair_rounds, patch_sha256, digest, terms, runs: [...]}
  POST /engine/v1/requests/{id}/approve {digest} session  -> 200 {request_id, state: "active", lead_run_id}
  POST /agent/v1/dispatch                        pass     body {harness, kind?, files, task, minutes?, retry_of?}
                                                          -> 201 {run_id, state, existing: false} | 200 {.., existing: true}
  POST /engine/v1/runs/{id}/stop-branch          session  -> 200 {stopped: [...], cancelled: [...]}
  POST /engine/v1/requests/{id}/stop             session  -> 200
  POST /engine/v1/dispatch/stop-all              session  -> 200
Runner finish accepts one more optional field: `report` (a string of at most 262144 characters).
Claim answers for gate runs carry `kind` "check" or "review", plus `patch` and `patch_sha256`.
"""
import hashlib
import json
import shutil
import threading
import tomllib
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from dispatch_support import AUTH, RUNNER_TOKEN, claim, connect, heartbeat, run_row, sha256_hex

REAL_MODULES = Path(__file__).resolve().parents[2] / "modules"
SESSION = {"X-Session-Token": "sess-aayan-01", "X-Workspace-Id": "default"}
OTHER_WORKSPACE = {"X-Session-Token": "sess-aayan-01", "X-Workspace-Id": "ws-vetaos-2026"}
BASE = "a" * 40
RUNNER = "runner-t"
PATCH = (
    "diff --git a/src/a.txt b/src/a.txt\n--- a/src/a.txt\n+++ b/src/a.txt\n@@ -1 +1 @@\n-a\n+b\n"
)
PATCH_SHA = sha256_hex(PATCH)
OTHER_PATCH_SHA = sha256_hex("another patch")
FINGERPRINTS = ["1" * 64, "2" * 64, "3" * 64]


class D2Env:
    def __init__(self, api, dsn, modules):
        self.api = api
        self.dsn = dsn
        self.modules = modules
        self.client = TestClient(api.app)

    def reload(self):
        import importlib

        importlib.reload(self.api)
        self.client = TestClient(self.api.app)

    def write_module(self, harness, text):
        folder = self.modules / "harnesses" / harness
        folder.mkdir(parents=True, exist_ok=True)
        (folder / "module.toml").write_text(text)

    # ---- requests
    def create(self, **over):
        body = {
            "goal": "fix the thing", "kind": "change", "repo": "vetaos", "base_sha": BASE,
            "lead_harness": "claude", "harnesses": ["claude", "codex", "antigravity", "opencode"],
            "paths": ["src/", "docs/"], "max_runs": 10, "max_minutes": 60,
        }
        body.update(over)
        return self.client.post("/engine/v1/requests", json=body, headers=SESSION)

    def start(self, **over):
        """Create, approve and claim the lead run. Returns Lead with the pass of the running lead."""
        created = self.create(**over)
        assert created.status_code == 201, created.text
        request_id = created.json()["request_id"]
        approved = self.client.post(
            f"/engine/v1/requests/{request_id}/approve",
            json={"digest": created.json()["digest"]}, headers=SESSION,
        )
        assert approved.status_code == 200, approved.text
        lead_id = approved.json()["lead_run_id"]
        passes = self.claim_all()
        assert lead_id in passes, (lead_id, passes)
        return Lead(request_id, lead_id, passes[lead_id])

    def claim_all(self, runner=RUNNER):
        """Claim until nothing is left. Returns {run_id: pass}; the run bodies are kept in .claimed."""
        passes, self.claimed = {}, getattr(self, "claimed", {})
        for _ in range(12):
            response = claim(self.client, runner)
            assert response.status_code == 200, response.text
            run = response.json()["run"]
            if run is None:
                break
            passes[run["run_id"]] = run["pass"]
            self.claimed[run["run_id"]] = run
        return passes

    def dispatch(self, pass_text, harness="codex", files=("src/a/",), task="do it", kind=None,
                 minutes=None, retry_of=None, client=None):
        body = {"harness": harness, "files": list(files), "task": task}
        if kind is not None:
            body["kind"] = kind
        if minutes is not None:
            body["minutes"] = minutes
        if retry_of is not None:
            body["retry_of"] = retry_of
        return (client or self.client).post(
            "/agent/v1/dispatch", json=body, headers={"Authorization": f"Bearer {pass_text}"}
        )

    def finish(self, run_id, outcome="succeeded", code=None, patch=None, report=None,
               patch_sha256=None, runner=RUNNER, exit_code=None):
        body = {
            "runner_id": runner, "outcome": outcome, "code": code,
            "exit_code": (0 if outcome == "succeeded" else 1) if exit_code is None else exit_code,
            "patch": patch, "patch_sha256": patch_sha256 or (None if patch is None else sha256_hex(patch)),
        }
        if report is not None:
            body["report"] = report if isinstance(report, str) else json.dumps(report)
        return self.client.post(f"/runner/v1/runs/{run_id}/finish", json=body, headers=AUTH)

    def stop_branch(self, run_id, headers=SESSION):
        return self.client.post(f"/engine/v1/runs/{run_id}/stop-branch", headers=headers)

    # ---- reads
    def request_row(self, request_id, columns="state, reason, runs_used, repair_rounds, patch_sha256"):
        with connect(self.dsn) as conn:
            return conn.execute(
                f"SELECT {columns} FROM engine.requests WHERE request_id = %s", (request_id,)
            ).fetchone()

    def runs(self, request_id, columns="run_id, state, parent_run_id, harness, kind"):
        with connect(self.dsn) as conn:
            return conn.execute(
                f"SELECT {columns} FROM engine.engine_runs WHERE request_id = %s "
                "ORDER BY started_at, run_id", (request_id,)
            ).fetchall()

    def run_count(self, request_id):
        return len(self.runs(request_id, "run_id"))

    def task_of(self, run_id):
        with connect(self.dsn) as conn:
            return conn.execute(
                "SELECT task FROM engine.run_specs WHERE run_id = %s", (run_id,)
            ).fetchone()[0]

    def gate_runs(self, request_id, kind):
        return [r for r in self.runs(request_id, "run_id, state, harness, kind, parent_run_id")
                if r[3] == kind]


class Lead:
    def __init__(self, request_id, run_id, pass_text):
        self.request_id, self.run_id, self.pass_text = request_id, run_id, pass_text


def detail_code(response):
    detail = response.json().get("detail", "")
    return detail.split(":", 1)[0] if isinstance(detail, str) else detail


def check_failed_report(fingerprint, stage="delivered"):
    return {"stage": stage, "failed": ["tests/test_x.py::test_a"], "fingerprint": fingerprint}


def review_report(verdict="PASS", patch_sha256=PATCH_SHA, findings=()):
    return {"verdict": verdict, "patch_sha256": patch_sha256, "findings": list(findings)}


def sourced_report(*names):
    return {"text": "the answer", "claims": [
        {"claim": f"claim {name}", "source": f"https://example.invalid/{name}"} for name in names]}


def verdicts(*values, unlisted=()):
    return {"claims": [{"n": n, "verdict": value} for n, value in enumerate(values, 1)], "unlisted": list(unlisted)}


def make_d2_env(pg_dsn, monkeypatch, tmp_path):
    import importlib

    import veta_engine.api as api

    modules = tmp_path / "modules"
    # Every tool is switched on without any facts: a row that needs facts of a tool writes them with write_module.
    shutil.copytree(REAL_MODULES, modules, ignore=shutil.ignore_patterns("module.toml"))
    for name in tomllib.loads((modules / "harnesses" / "roles.toml").read_text()):
        if name != "review":
            (modules / "harnesses" / name).mkdir(exist_ok=True)
            (modules / "harnesses" / name / "module.toml").write_text("enabled = true\n")
    monkeypatch.setenv("VETA_ENGINE_DSN", pg_dsn)
    monkeypatch.delenv("VETA_ENGINE_DB", raising=False)
    monkeypatch.delenv("VETA_ENGINE_LEDGER_DB", raising=False)
    monkeypatch.setenv("VETA_RUNNER_TOKEN", RUNNER_TOKEN)
    monkeypatch.setenv("VETA_MODULES_DIR", str(modules))
    importlib.reload(api)
    return D2Env(api, pg_dsn, modules)


def restore_api(monkeypatch):
    import importlib

    import veta_engine.api as api

    for key in ("VETA_ENGINE_DSN", "VETA_RUNNER_TOKEN", "VETA_MODULES_DIR"):
        monkeypatch.delenv(key, raising=False)
    importlib.reload(api)


def race(functions):
    """Run the functions at the same moment. Returns their results in order."""
    barrier = threading.Barrier(len(functions))
    results = [None] * len(functions)

    def go(index, fn):
        barrier.wait()
        results[index] = fn()

    threads = [threading.Thread(target=go, args=(i, fn)) for i, fn in enumerate(functions)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    return results
