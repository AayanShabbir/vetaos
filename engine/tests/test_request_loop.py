"""The request loop for a signed-in user: list requests, read a finished result, an image with modules/.

Route shapes. Errors are `{"detail": "<code>: <text>"}`.
  GET /engine/v1/requests?limit=50&before=<request id>   session -> 200 {requests: [...newest first], next}
  GET /engine/v1/requests/{id}/result                    session -> 200 {request_id, kind, state, reason, checked,
                                                         run_id, harness, run_kind, code, report, patch, patch_sha256,
                                                         runs: [{run_id, parent_run_id, harness, kind, state, retry_of}]}
                                                         409 not_finished until the request has ended
"""
import importlib
import json
import re
import tomllib
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from veta_engine import dispatch as dispatch_module

from d2_support import (
    OTHER_PATCH_SHA,
    OTHER_WORKSPACE,
    PATCH,
    PATCH_SHA,
    SESSION,
    check_failed_report,
    detail_code,
    make_d2_env,
    restore_api,
    review_report,
    sourced_report,
    verdicts,
)
from dispatch_support import connect, seed_request

ROOT = Path(__file__).resolve().parents[2]
LIST = "/engine/v1/requests"
ROLES = tomllib.loads((ROOT / "modules" / "harnesses" / "roles.toml").read_text(encoding="utf-8"))
HARNESSES = sorted(set(ROLES) - {"review"})


@pytest.fixture
def env(pg_dsn, monkeypatch, tmp_path):
    d2 = make_d2_env(pg_dsn, monkeypatch, tmp_path)
    try:
        yield d2
    finally:
        dispatch_module.LATEST_ACCOUNTS.clear()
        restore_api(monkeypatch)


def result(env, request_id, headers=SESSION):
    return env.client.get(f"{LIST}/{request_id}/result", headers=headers)


def ids(response):
    assert response.status_code == 200, response.text
    return [item["request_id"] for item in response.json()["requests"]]


def seed_at(env, request_id, second, **over):
    seed_request(env.dsn, request_id, **over)
    with connect(env.dsn) as conn:
        conn.execute(
            "UPDATE engine.requests SET created_at = '2026-01-01T00:00:00Z'::timestamptz "
            "+ make_interval(secs => %s) WHERE request_id = %s", (second, request_id),
        )


def run_gate(env, request_id, kind, **finish):
    """Claim the open gate run of this kind and finish it."""
    env.claim_all()
    run_id = env.gate_runs(request_id, kind)[-1][0]
    response = env.finish(run_id, **finish)
    assert response.status_code == 200, response.text


# --------------------------------------------------------------------------- list


def test_list_is_empty_without_requests(env):
    response = env.client.get(LIST, headers=SESSION)
    assert response.status_code == 200, response.text
    assert response.json() == {"requests": [], "next": None}


def test_list_shows_each_request_with_its_state(env):
    draft = env.create(goal="second").json()["request_id"]
    lead = env.start(goal="first")
    items = {i["request_id"]: i for i in env.client.get(LIST, headers=SESSION).json()["requests"]}
    assert set(items) == {draft, lead.request_id}
    created = items[draft].pop("created_at")
    assert re.fullmatch(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z", created)
    assert items[draft] == {
        "request_id": draft, "state": "draft", "reason": None, "checked": False, "kind": "change",
        "goal": "second", "repo": "vetaos", "lead_harness": "claude",
        "harnesses": ["antigravity", "claude", "codex", "opencode"], "runs_used": 0, "max_runs": 10,
        "deadline_at": None, "run_states": [],
    }
    assert items[lead.request_id]["state"] == "active"
    assert items[lead.request_id]["runs_used"] == 1
    assert items[lead.request_id]["deadline_at"]


def test_list_is_newest_first_and_pages_without_gap_or_repeat(env):
    for number in range(5):
        seed_at(env, f"req-{number}", number // 2)  # two pairs share one creation time
    everything = ids(env.client.get(LIST, headers=SESSION))
    assert everything == ["req-4", "req-3", "req-2", "req-1", "req-0"]
    seen, before = [], None
    for _ in range(3):
        params = {"limit": 2, **({"before": before} if before else {})}
        response = env.client.get(LIST, params=params, headers=SESSION)
        seen += ids(response)
        before = response.json()["next"]
    assert seen == everything and before is None


def test_list_has_no_next_when_the_last_page_is_exactly_full(env):
    for number in range(2):
        seed_at(env, f"req-{number}", number)
    assert env.client.get(LIST, params={"limit": 2}, headers=SESSION).json()["next"] is None


def test_list_shows_only_the_workspace_of_the_session(env):
    seed_at(env, "req-mine", 1)
    seed_at(env, "req-theirs", 2, workspace="ws-vetaos-2026")
    assert ids(env.client.get(LIST, headers=SESSION)) == ["req-mine"]
    assert ids(env.client.get(LIST, headers=OTHER_WORKSPACE)) == ["req-theirs"]
    response = env.client.get(LIST, params={"before": "req-theirs"}, headers=SESSION)
    assert (response.status_code, detail_code(response)) == (400, "bad_cursor")


@pytest.mark.parametrize("params,code", [
    ({"limit": 0}, "bad_limit"), ({"limit": 101}, "bad_limit"),
    ({"before": "nope"}, "bad_cursor"), ({"before": "a\x00b"}, "bad_cursor"),
])
def test_list_refuses_a_bad_page(env, params, code):
    response = env.client.get(LIST, params=params, headers=SESSION)
    assert (response.status_code, detail_code(response)) == (400, code)


# --------------------------------------------------------------------------- result


def test_result_of_a_checked_change_is_the_lead_patch(env):
    lead = env.start()
    assert detail_code(result(env, lead.request_id)) == "not_finished"
    env.finish(lead.run_id, patch=PATCH, report="what I did")
    response = result(env, lead.request_id)  # checking: the patch is not a result yet
    assert (response.status_code, detail_code(response)) == (409, "not_finished")
    assert "diff --git" not in response.text
    run_gate(env, lead.request_id, "check", patch_sha256=PATCH_SHA, report={"stage": "delivered"})
    run_gate(env, lead.request_id, "review", report=review_report())
    response = result(env, lead.request_id)
    assert response.status_code == 200, response.text
    body = response.json()
    runs = body.pop("runs")
    assert body.pop("usage")["cost_usd"] == {"known": None, "unknown_runs": 2}  # the lead and the review
    assert [(r["parent_run_id"], r["kind"], r["state"]) for r in runs] == [
        (None, "lead", "succeeded"), (lead.run_id, "check", "succeeded"), (lead.run_id, "review", "succeeded")]
    assert body == {
        "request_id": lead.request_id, "kind": "change", "state": "done", "reason": None, "checked": True,
        "run_id": lead.run_id, "harness": "claude", "run_kind": "lead", "code": None, "report": "what I did",
        "patch": PATCH, "patch_sha256": PATCH_SHA,
    }


@pytest.mark.parametrize("harness", HARNESSES)
def test_a_checked_report_comes_back_from_every_harness(env, harness):
    lead = env.start(kind="report", lead_harness=harness, harnesses=[harness])
    env.finish(lead.run_id, report=sourced_report("a"))
    run_gate(env, lead.request_id, "review", report=verdicts("supported"))
    body = result(env, lead.request_id).json()
    assert (body["state"], body["checked"], body["patch"]) == ("done", True, None)
    assert json.loads(body["report"]) == sourced_report("a")
    assert body["runs"][-1]["harness"] != harness  # another harness reviewed it
    assert (body["kind"], body["harness"], body["run_kind"]) == ("report", harness, ROLES[harness]["kinds"][0])
    item = env.client.get(LIST, headers=SESSION).json()["requests"][0]
    assert (item["kind"], item["lead_harness"], item["harnesses"]) == ("report", harness, [harness])
    assert (item["state"], item["checked"]) == ("done", True)


def test_claims_of_does_not_accept_a_report_without_text():
    claims = [{"claim": "claim a", "source": "https://example.invalid/a"}]
    assert dispatch_module._claims_of(json.dumps({"claims": claims})) is None


def test_a_report_that_changed_files_never_returns_its_patch(env):
    lead = env.start(kind="report")
    env.finish(lead.run_id, patch=PATCH, report=sourced_report("a"))
    run_gate(env, lead.request_id, "review", report=verdicts("supported"))
    response = result(env, lead.request_id)
    assert response.status_code == 200, response.text
    body = response.json()
    assert (body["state"], body["checked"], body["patch"], body["patch_sha256"]) == ("done", True, None, None)
    assert "diff --git" not in response.text


@pytest.mark.parametrize("harness", HARNESSES)
def test_a_checked_change_comes_back_from_every_harness(env, harness):
    lead = env.start(lead_harness=harness, harnesses=[harness])
    env.finish(lead.run_id, patch=PATCH)
    run_gate(env, lead.request_id, "check", patch_sha256=PATCH_SHA, report={"stage": "delivered"})
    run_gate(env, lead.request_id, "review", report=review_report())
    body = result(env, lead.request_id).json()
    assert (body["state"], body["checked"], body["patch"], body["harness"]) == ("done", True, PATCH, harness)
    assert body["runs"][-1]["harness"] != harness  # another harness reviewed it


def test_the_result_names_every_run_and_the_run_that_started_it(env):
    lead = env.start(kind="report", harnesses=["claude", "deepseek"])
    child = env.dispatch(lead.pass_text, harness="deepseek", files=("docs/a/",)).json()["run_id"]
    env.claim_all()
    env.finish(child, report="facts")
    env.finish(lead.run_id, report=sourced_report("a"))
    run_gate(env, lead.request_id, "review", report=verdicts("supported"))
    body = result(env, lead.request_id).json()
    assert (body["run_id"], json.loads(body["report"])) == (lead.run_id, sourced_report("a"))
    review_id = body["runs"][-1]["run_id"]
    assert [{key: value for key, value in run.items() if key != "usage"} for run in body["runs"]] == [
        {"run_id": lead.run_id, "parent_run_id": None, "harness": "claude", "kind": "lead",
         "state": "succeeded", "retry_of": None},
        {"run_id": child, "parent_run_id": lead.run_id, "harness": "deepseek", "kind": "research",
         "state": "succeeded", "retry_of": None},
        {"run_id": review_id, "parent_run_id": lead.run_id, "harness": "codex", "kind": "review",
         "state": "succeeded", "retry_of": None},
    ]


def test_result_after_a_repair_is_the_repaired_patch(env):
    lead = env.start()
    env.finish(lead.run_id, patch="diff --git a/src/old b/src/old\n")
    run_gate(env, lead.request_id, "check", outcome="failed", code="check_failed",
             report=check_failed_report("1" * 64))
    env.claim_all()
    repair = [r for r in env.runs(lead.request_id) if r[2] is None][-1][0]
    assert repair != lead.run_id
    env.finish(repair, patch=PATCH)
    run_gate(env, lead.request_id, "check", patch_sha256=PATCH_SHA, report={"stage": "delivered"})
    run_gate(env, lead.request_id, "review", report=review_report())
    body = result(env, lead.request_id).json()
    assert (body["state"], body["run_id"], body["patch"]) == ("done", repair, PATCH)


def test_result_that_needs_the_owner_shows_the_patch_as_not_checked(env):
    lead = env.start()
    env.finish(lead.run_id, patch=PATCH)
    run_gate(env, lead.request_id, "check", outcome="failed", code="tests_changed")
    body = result(env, lead.request_id).json()
    assert (body["state"], body["reason"], body["checked"]) == ("needs_owner", "tests_changed", False)
    assert body["patch"] == PATCH


def test_result_of_a_failed_lead_carries_its_code_and_no_patch(env):
    lead = env.start()
    env.finish(lead.run_id, outcome="failed", code="out_of_scope", patch=PATCH)
    body = result(env, lead.request_id).json()
    assert (body["state"], body["reason"], body["code"]) == ("needs_owner", "lead_failed", "out_of_scope")
    assert (body["patch"], body["patch_sha256"]) == (None, None)


def test_result_of_a_stopped_draft_or_run_is_empty_not_an_error(env):
    seed_request(env.dsn, "req-stopped", state="stopped")  # no run at all
    body = result(env, "req-stopped").json()
    assert (body["state"], body["run_id"], body["patch"], body["report"]) == ("stopped", None, None, None)
    lead = env.start()
    env.client.post(f"{LIST}/{lead.request_id}/stop", headers=SESSION)
    body = result(env, lead.request_id).json()  # the container may still be stopping
    assert (body["state"], body["checked"], body["patch"]) == ("stopped", False, None)


def test_a_patch_that_is_not_the_checked_one_is_never_handed_out(env):
    lead = env.start()
    env.finish(lead.run_id, patch=PATCH, patch_sha256=OTHER_PATCH_SHA)  # the text does not match its hash
    run_gate(env, lead.request_id, "check", patch_sha256=OTHER_PATCH_SHA, report={"stage": "delivered"})
    run_gate(env, lead.request_id, "review", report=review_report(patch_sha256=OTHER_PATCH_SHA))
    response = result(env, lead.request_id)
    assert (response.status_code, detail_code(response)) == (409, "patch_mismatch")
    assert "diff --git" not in response.text


def test_result_of_a_draft_another_workspace_or_nothing(env):
    draft = env.create().json()["request_id"]
    assert (result(env, draft).status_code, detail_code(result(env, draft))) == (409, "not_finished")
    for request_id, headers in ((draft, OTHER_WORKSPACE), ("req-none", SESSION), ("a%00b", SESSION)):
        response = result(env, request_id, headers)
        assert (response.status_code, detail_code(response)) == (404, "request_not_found")


# --------------------------------------------------------------------------- both


def test_both_routes_need_a_session_and_refuse_a_pass(env):
    lead = env.start()
    for path in (LIST, f"{LIST}/{lead.request_id}/result"):
        for headers in ({}, {"Authorization": f"Bearer {lead.pass_text}"}, {"X-Session-Token": lead.pass_text}):
            response = env.client.get(path, headers={**headers, "X-Workspace-Id": "default"})
            assert response.status_code == 401, (path, response.text)


def test_both_routes_answer_503_on_sqlite(tmp_path, monkeypatch):
    import veta_engine.api as api

    monkeypatch.delenv("VETA_ENGINE_DSN", raising=False)
    monkeypatch.setenv("VETA_ENGINE_DB", str(tmp_path / "e.db"))
    monkeypatch.setenv("VETA_ENGINE_LEDGER_DB", str(tmp_path / "l.db"))
    importlib.reload(api)
    try:
        for path in (LIST, f"{LIST}/r/result"):
            response = TestClient(api.app).get(path, headers=SESSION)
            assert (response.status_code, detail_code(response)) == (503, "dispatch_requires_postgres")
    finally:
        monkeypatch.delenv("VETA_ENGINE_DB", raising=False)
        monkeypatch.delenv("VETA_ENGINE_LEDGER_DB", raising=False)
        importlib.reload(api)


# --------------------------------------------------------------------------- image
# These rows run without Docker. deploy/image-smoke.sh builds and starts the real image in CI.


@pytest.mark.parametrize("compose", ["engine/docker-compose.yml", "engine/deploy/rig/compose.rig.yml"])
def test_every_engine_image_is_built_from_a_context_that_holds_modules(compose):
    import yaml

    path = ROOT / compose
    services = yaml.safe_load(path.read_text(encoding="utf-8"))["services"]
    builds = [service["build"] for service in services.values() if "build" in service]
    assert builds
    for build in builds:
        context = (path.parent / build["context"]).resolve()
        assert (context / "modules" / "harnesses" / "roles.toml").is_file(), context
        assert (context / build["dockerfile"]).resolve() == ROOT / "engine" / "Dockerfile"


def test_the_build_context_lets_only_engine_and_modules_in():
    lines = (ROOT / ".dockerignore").read_text(encoding="utf-8").split()
    assert lines[0] == "*"
    assert [line for line in lines if line.startswith("!")] == ["!engine", "!modules"]
    assert {"**/.env", "**/*.db", "**/*.pem", "**/*.key"} <= set(lines)
