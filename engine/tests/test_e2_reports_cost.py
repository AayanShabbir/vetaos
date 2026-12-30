"""E2: a report is checked claim by claim by a harness of another vendor, and each run reports what it cost.

A report is JSON {"text": ..., "claims": [{"claim", "source"}, ...]}. The review answers JSON
{"claims": [{"n": 1, "verdict": "supported" | "not supported" | "not found"}, ...], "unlisted": [<fact>, ...]}.
"""
import json
import os
from pathlib import Path

import pytest

from veta_engine import dispatch as dispatch_module

from d2_support import (
    AUTH, OTHER_PATCH_SHA, PATCH, PATCH_SHA, RUNNER, SESSION, detail_code, make_d2_env, restore_api, review_report,
    sourced_report, verdicts,
)
from dispatch_support import connect, seed_request, seed_run

REQUESTS = "/engine/v1/requests"
USAGE = {"tokens_in": 1000, "tokens_out": 50, "tokens_cached": 800, "cost_usd": 0.1, "cost_source": "tool"}
NONE = dict.fromkeys(USAGE)


@pytest.fixture
def env(pg_dsn, monkeypatch, tmp_path):
    d2 = make_d2_env(pg_dsn, monkeypatch, tmp_path)
    try:
        yield d2
    finally:
        dispatch_module.LATEST_ACCOUNTS.clear()
        restore_api(monkeypatch)


def deliver(env, **over):
    lead = env.start(kind="report", **over)
    assert env.finish(lead.run_id, report=sourced_report("a", "b")).status_code == 200
    return lead


def review(env, request_id, report, **over):
    env.claim_all()
    run_id = env.gate_runs(request_id, "review")[-1][0]
    assert env.finish(run_id, report=report, **over).status_code == 200
    return run_id


def state(env, request_id):
    return env.request_row(request_id, "state, reason, repair_rounds")


def get(env, request_id, tail=""):
    return env.client.get(f"{REQUESTS}/{request_id}{tail}", headers=SESSION).json()


# --------------------------------------------------------------------------- checked reports


def test_the_lead_of_a_report_is_told_the_format_and_a_change_is_not(env):
    report, change = env.start(kind="report"), env.start()
    assert env.task_of(report.run_id).startswith("fix the thing\n") and '"claims"' in env.task_of(report.run_id)
    assert env.task_of(change.run_id) == "fix the thing"


@pytest.mark.parametrize("report", [
    None, "the answer", {"text": "x"}, {"text": "x", "claims": []}, {"text": "x", "claims": ["a"]},
    {"text": "x", "claims": [{"claim": "a"}]}, {"text": "x", "claims": [{"claim": "a", "source": "  "}]},
    {"text": "x", "claims": [{"claim": "a", "source": "s"}, {"claim": "b", "source": None}]},
    {"text": "x", "claims": [{"claim": "a", "source": "s"}] * 201}, "[" * 100_000,
])
def test_a_report_without_a_source_for_every_claim_is_refused(env, report):
    lead = env.start(kind="report")
    assert env.finish(lead.run_id, report=report).status_code == 200
    assert state(env, lead.request_id) == ("needs_owner", "no_sources", 0)
    assert env.gate_runs(lead.request_id, "review") == []
    assert get(env, lead.request_id)["checked"] is False


@pytest.mark.parametrize("harness,reviewer", [("claude", "codex"), ("codex", "opencode")])
def test_a_report_is_reviewed_by_another_vendor_and_done_when_every_claim_is_supported(env, harness, reviewer):
    lead = deliver(env, lead_harness=harness)
    assert state(env, lead.request_id)[0] == "checking" and get(env, lead.request_id)["checked"] is False
    (run,) = env.gate_runs(lead.request_id, "review")
    assert (run[2], run[4]) == (reviewer, lead.run_id)
    task = env.task_of(run[0])
    assert "claim a" in task and "https://example.invalid/b" in task
    review(env, lead.request_id, verdicts("supported", "supported"))
    assert env.claimed[run[0]]["patch"] is None
    assert state(env, lead.request_id) == ("done", None, 0)
    assert get(env, lead.request_id)["checked"] is True
    assert get(env, lead.request_id, "/result")["checked"] is True
    assert env.client.get(REQUESTS, headers=SESSION).json()["requests"][0]["checked"] is True


def test_a_claim_that_is_not_supported_gives_a_repair_round_and_then_done(env):
    lead = deliver(env)
    review(env, lead.request_id, verdicts("supported", "not supported"))
    assert state(env, lead.request_id) == ("active", None, 1)
    env.claim_all()
    repair = [r for r in env.runs(lead.request_id) if r[2] is None][-1][0]
    task = env.task_of(repair)
    assert repair != lead.run_id and '"claims"' in task and "previous report" in task
    assert "claim b" in task and "not supported" in task and "claim a" not in task
    env.finish(repair, report=sourced_report("a", "c"))
    review(env, lead.request_id, verdicts("supported", "supported"))
    assert state(env, lead.request_id) == ("done", None, 1)
    assert get(env, lead.request_id, "/result")["run_id"] == repair


def test_a_source_that_the_reviewer_cannot_open_goes_to_the_owner_and_costs_no_repair(env):
    lead = deliver(env)
    review(env, lead.request_id, verdicts("supported", "not found"))
    assert state(env, lead.request_id) == ("needs_owner", "sources_not_found", 0)
    lead = deliver(env)  # a refuted claim beside it is still worth a repair
    review(env, lead.request_id, verdicts("not supported", "not found"))
    assert state(env, lead.request_id) == ("active", None, 1)


def test_a_refuted_claim_cannot_pass_by_leaving_the_list_and_staying_in_the_text(env):
    lead = env.start(kind="report")
    report = {**sourced_report("a", "b"), "text": "A is true. B is true."}
    env.finish(lead.run_id, report=report)
    review(env, lead.request_id, verdicts("supported", "not supported"))
    env.claim_all()
    repair = [r for r in env.runs(lead.request_id) if r[2] is None][-1][0]
    env.finish(repair, report={**sourced_report("a"), "text": report["text"]})
    task = env.task_of(env.gate_runs(lead.request_id, "review")[-1][0])
    assert "A is true. B is true." in task and "claim b" in task and '"unlisted"' in task
    review(env, lead.request_id, verdicts("supported", unlisted=["B is true"]))
    assert state(env, lead.request_id) == ("active", None, 2)
    assert get(env, lead.request_id)["checked"] is False
    repair = [r for r in env.runs(lead.request_id) if r[2] is None][-1][0]
    assert "B is true" in env.task_of(repair) and "not listed" in env.task_of(repair)


@pytest.mark.parametrize("bad", ["\ud800", "\x00"])
def test_text_that_postgres_cannot_store_never_blocks_a_finish(env, bad):
    report = {"text": f"text {bad}", "claims": [{"claim": f"bad {bad}", "source": f"s {bad}"}]}
    lead = env.start(kind="report")
    assert env.finish(lead.run_id, report=report).status_code == 200
    assert state(env, lead.request_id)[0] == "checking"
    review(env, lead.request_id, verdicts("not supported", unlisted=[f"fact {bad}"]))
    assert state(env, lead.request_id) == ("active", None, 1)


def test_the_reviewer_gets_the_report_as_it_was_sent(env):
    deep = "[" * 900 + "]" * 900
    report = '{"text": "B is true", "text": "b", "deep": %s, "claims": [{"claim": "a", "source": "s"}]}' % deep
    lead = env.start(kind="report")
    assert env.finish(lead.run_id, report=report).status_code == 200
    assert report in env.task_of(env.gate_runs(lead.request_id, "review")[-1][0])


def test_a_check_with_a_test_name_that_postgres_cannot_store_still_finishes(env):
    lead = env.start()
    env.finish(lead.run_id, patch=PATCH)
    env.claim_all()
    check = env.gate_runs(lead.request_id, "check")[-1][0]
    report = {"stage": "delivered", "failed": ["test_x[\ud800\x00]"], "fingerprint": "a" * 64}
    assert env.finish(check, outcome="failed", code="check_failed", report=report).status_code == 200
    assert state(env, lead.request_id) == ("active", None, 1)


def test_repairs_of_a_report_stop_at_the_same_failure_and_at_the_limit(env):
    for names, reason in ((["b", "b"], "same_failure"), (["b", "c", "d"], "repair_limit")):
        lead = env.start(kind="report")
        for name in names:
            env.claim_all()
            maker = [r for r in env.runs(lead.request_id) if r[2] is None][-1][0]
            env.finish(maker, report=sourced_report(name))
            review(env, lead.request_id, verdicts("not supported"))
        assert state(env, lead.request_id) == ("needs_owner", reason, len(names) - 1)


@pytest.mark.parametrize("answer", [
    None, "fine", {"claims": []}, verdicts("supported"), verdicts("supported", "supported", "supported"),
    verdicts("supported", "maybe"), {**verdicts(), "claims": [{"n": 1, "verdict": "supported"}] * 2},
    {**verdicts(), "claims": [{"n": True, "verdict": "supported"}, {"n": 2, "verdict": "supported"}]},
    verdicts([], "supported"), review_report(),
    {"claims": verdicts("supported", "supported")["claims"]}, verdicts("supported", "supported", unlisted=[" "]),
    verdicts("supported", "supported", unlisted=[1]), {**verdicts("supported", "supported"), "unlisted": "none"},
])
def test_a_review_that_does_not_judge_every_claim_once_never_ends_done(env, answer):
    lead = deliver(env)
    review(env, lead.request_id, answer)
    assert state(env, lead.request_id) == ("needs_owner", "review_invalid", 0)


def test_a_report_with_no_reviewer_or_no_run_left_needs_the_owner(env):
    assert state(env, deliver(env, max_runs=1).request_id)[:2] == ("needs_owner", "no_runs_left")
    lead = deliver(env)
    review(env, lead.request_id, None, outcome="failed", code="exit_1")
    assert state(env, lead.request_id)[:2] == ("needs_owner", "review_error")


def test_every_task_names_the_files_that_the_runner_reads_and_mounts(env):
    lead = deliver(env)
    assert "/out/report.json" in env.task_of(lead.run_id)
    assert "/out/report.json" in env.task_of(env.gate_runs(lead.request_id, "review")[0][0])
    change = env.start()
    env.finish(change.run_id, patch=PATCH)
    env.claim_all()
    env.finish(env.gate_runs(change.request_id, "check")[0][0], patch_sha256=PATCH_SHA)
    task = env.task_of(env.gate_runs(change.request_id, "review")[0][0])
    assert "/out/report.json" in task and "/run/veta/patch" in task


def test_a_tool_that_is_not_switched_on_is_never_started_and_never_picked_as_reviewer(env):
    change = env.start(harnesses=["antigravity", "claude"])
    report = env.start(kind="report", lead_harness="codex", harnesses=["codex"])
    env.write_module("opencode", "enabled = false\n")  # it is before claude in the review order
    env.write_module("antigravity", 'enabled = "yes"\n')
    for refused, status in (
        (env.create(harnesses=["claude", "opencode"]), 400), (env.dispatch(change.pass_text, "antigravity"), 403),
    ):
        assert (refused.status_code, detail_code(refused)) == (status, "harness_disabled")
    env.finish(report.run_id, report=sourced_report("a"))
    assert env.gate_runs(report.request_id, "review")[0][2] == "claude"
    (env.modules / "harnesses" / "claude" / "module.toml").unlink()
    assert detail_code(env.create(harnesses=["claude"])) == "harness_disabled"


def test_children_end_before_the_report_is_reviewed(env):
    lead = env.start(kind="report")
    child = env.dispatch(lead.pass_text).json()["run_id"]
    env.claim_all()
    env.finish(lead.run_id, report=sourced_report("a"))
    assert state(env, lead.request_id)[0] == "active" and env.gate_runs(lead.request_id, "review") == []
    env.finish(child, outcome="cancelled")
    assert state(env, lead.request_id)[0] == "checking"


def test_a_report_that_ended_before_reports_were_checked_is_not_called_checked(env):
    seed_request(env.dsn, "req-old", state="done")
    seed_run(env.dsn, "old-review", request_id="req-old", state="succeeded", harness="codex")
    with connect(env.dsn) as conn:  # a review that the lead dispatched itself is not the review of the engine
        conn.execute("UPDATE engine.requests SET kind = 'report' WHERE request_id = 'req-old'")
        conn.execute("UPDATE engine.engine_runs SET kind = 'review' WHERE run_id = 'old-review'")
    assert get(env, "req-old", "/result")["checked"] is False


# --------------------------------------------------------------------------- cost


def finish_with(env, run_id, usage, **over):
    body = {"runner_id": RUNNER, "outcome": "succeeded", "exit_code": 0, "usage": usage, **over}
    return env.client.post(f"/runner/v1/runs/{run_id}/finish", json=body, headers=AUTH)


def test_cost_is_stored_per_run_and_summed_with_the_unknown_runs_named(env):
    lead = env.start(kind="report")
    assert get(env, lead.request_id)["usage"]["cost_usd"] == {"known": None, "unknown_runs": 1}
    child = env.dispatch(lead.pass_text).json()["run_id"]
    assert get(env, lead.request_id)["usage"]["cost_usd"]["unknown_runs"] == 1  # a queued run cost nothing yet
    env.claim_all()
    assert finish_with(env, child, {**USAGE, "cost_usd": 0.2, "cost_source": "price_list", "tokens_cached": None},
                       report="facts").status_code == 200
    assert finish_with(env, lead.run_id, USAGE, report=json.dumps(sourced_report("a"))).status_code == 200
    review(env, lead.request_id, verdicts("supported"))  # reports no usage
    for body in (get(env, lead.request_id), get(env, lead.request_id, "/result")):
        assert body["usage"] == {
            "tokens_in": {"known": 2000, "unknown_runs": 1}, "tokens_out": {"known": 100, "unknown_runs": 1},
            "tokens_cached": {"known": 800, "unknown_runs": 2}, "cost_usd": {"known": 0.3, "unknown_runs": 1},
            "cost_sources": ["price_list", "tool"],
        }
        assert {r["run_id"]: r["usage"] for r in body["runs"]}[lead.run_id] == USAGE
        assert body["runs"][-1]["usage"] == NONE


def test_a_check_run_uses_no_model_and_is_not_an_unknown_cost(env):
    lead = env.start()
    finish_with(env, lead.run_id, USAGE, patch=PATCH, patch_sha256=PATCH_SHA)
    env.claim_all()
    env.finish(env.gate_runs(lead.request_id, "check")[0][0], patch_sha256=OTHER_PATCH_SHA)
    assert get(env, lead.request_id)["usage"]["cost_usd"] == {"known": 0.1, "unknown_runs": 0}


@pytest.mark.parametrize("bad", [
    {"tokens_in": -1}, {"tokens_in": True}, {"tokens_in": 1.5}, {"tokens_out": 10**13}, {"cost_source": None},
    {"cost_usd": None}, {"cost_usd": -1}, {"cost_usd": "NaN"}, {"cost_source": "a secret-looking Text"},
])
def test_a_usage_that_makes_no_sense_is_refused_and_the_run_stays_open(env, bad):
    lead = env.start(kind="report")
    assert finish_with(env, lead.run_id, {**USAGE, **bad}).status_code == 422
    assert env.runs(lead.request_id, "state") == [("running",)]


# --------------------------------------------------------------------------- the answers the app must accept

ANSWERS = Path(__file__).parent / "vectors" / "engine_answers.json"


def test_the_list_says_which_runs_may_still_be_alive(env):
    module = env.modules / "harnesses" / "claude" / "module.toml"
    env.write_module("claude", "external_write = true\n" + module.read_text().replace("external_write = false\n", ""))
    lead = env.start()

    def alive():
        return env.client.get(REQUESTS, headers=SESSION).json()["requests"][0]["run_states"]

    assert alive() == ["running"]
    assert env.client.post(f"{REQUESTS}/{lead.request_id}/stop", headers=SESSION).status_code == 200
    assert alive() == ["stopping"]
    assert env.finish(lead.run_id, "cancelled").status_code == 200
    assert env.runs(lead.request_id, "state, error_text")[0] == ("unknown", "effects_unknown")
    assert alive() == []


def shape(value):
    """Every key and every type, so that a new, missing or renamed field is seen and an id or a time is not."""
    if isinstance(value, dict):
        return {key: shape(item) for key, item in value.items()}
    return [shape(item) for item in value] if isinstance(value, list) else type(value).__name__


def test_the_saved_answers_that_the_app_is_tested_with_are_the_ones_the_engine_gives(env, monkeypatch):
    """After a wanted change of an answer: VETA_SAVE_VECTORS=1, then copy the file to desktop/test/vectors/."""
    monkeypatch.setenv("VETA_ENGINE_HOST", "test-host")
    draft = env.create().json()["request_id"]
    change = env.start()
    finish_with(env, change.run_id, USAGE, patch=PATCH, patch_sha256=PATCH_SHA)
    env.claim_all()
    env.finish(env.gate_runs(change.request_id, "check")[0][0], patch_sha256=PATCH_SHA)
    review(env, change.request_id, review_report())
    report = env.start(kind="report")
    finish_with(env, report.run_id, USAGE, report=json.dumps(sourced_report("a")))
    review(env, report.request_id, verdicts("supported"))
    answers = {
        "list": env.client.get(REQUESTS, headers=SESSION).json(),
        "draft": get(env, draft),
        **{name: {"read": get(env, lead.request_id), "result": get(env, lead.request_id, "/result")}
           for name, lead in (("change", change), ("report", report))},
    }
    assert [row["checked"] for row in answers["list"]["requests"]] == [True, True, False]
    if os.getenv("VETA_SAVE_VECTORS"):
        ANSWERS.write_text(json.dumps(answers, indent=1) + "\n")
    assert shape(answers) == shape(json.loads(ANSWERS.read_text()))
    app_copy = Path(__file__).resolve().parents[2] / "desktop" / "test" / "vectors" / ANSWERS.name
    if app_copy.parent.exists():  # absent when the engine is checked out without the app
        assert app_copy.read_bytes() == ANSWERS.read_bytes()
