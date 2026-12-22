"""Slice D1, runner side: rows D04, D05, D06, D13, D17, D18 plus the basic run and stop paths.

Contract: DISPATCH-CONTRACT-V3.md sections 7 and 8. These rows need real Docker. In the CI job `runner`
VETA_DOCKER_TESTS=1 makes a missing Docker a failure. On a machine without Docker they skip and say so.
"""
import json
import time
from datetime import datetime, timezone

import pytest

import dispatch_support as ds
from conftest import _docker, wait_for

pytestmark = pytest.mark.usefixtures("docker_ready")


def _wait_state(stack, run_id, wanted, timeout=90):
    wanted = (wanted,) if isinstance(wanted, str) else tuple(wanted)
    return wait_for(lambda: stack.state(run_id) in wanted and stack.state(run_id),
                    f"{run_id} to be {wanted}", timeout=timeout)


def _wait_harness_running(stack, run_id):
    wait_for(lambda: stack.state(run_id) == "running" and stack.harness_running(run_id),
             f"{run_id} running with a live harness container")


def _result_lines(stack, run_id):
    return [json.loads(line[len("RESULT "):]) for line in stack.stdout(run_id) if line.startswith("RESULT ")]


# ---------------------------------------------------------------- basics

def test_d1x_a_run_is_one_throwaway_container_and_reports_its_outcome(stack):
    stack.seed("ok-run", "succeed")
    stack.seed("bad-run", "fail")
    stack.start_runner()
    assert _wait_state(stack, "ok-run", ("succeeded", "failed")) == "succeeded"
    assert _wait_state(stack, "bad-run", ("succeeded", "failed")) == "failed"
    receipt = json.loads(stack.row("bad-run", "receipt_json")[0])
    assert receipt["exit_code"] == 3
    assert "fake: hello" in stack.stdout("ok-run")
    for run_id in ("ok-run", "bad-run"):
        wait_for(lambda r=run_id: not stack.containers(r), f"{run_id} containers removed", timeout=30)
        wait_for(lambda r=run_id: not stack.networks(r), f"{run_id} network removed", timeout=30)
        assert len(stack.events(run_id, "container_started")) == 1


def test_d1x_stopping_run_is_killed_and_reported_cancelled(stack):
    stack.seed("halt", "hang")
    stack.start_runner()
    _wait_harness_running(stack, "halt")
    ds.set_run(stack.dsn, "halt", state="stopping")
    assert _wait_state(stack, "halt", ("cancelled", "unknown", "failed")) == "cancelled"
    assert not stack.harness_running("halt")


# ---------------------------------------------------------------- D04

def test_d04_runner_killed_mid_run_then_restarted_run_is_unknown_container_killed_no_second_start(stack):
    stack.seed("d04", "hang")
    stack.start_runner()
    _wait_harness_running(stack, "d04")
    stack.kill_runner()
    time.sleep(1)
    assert stack.harness_running("d04"), "the container must outlive its runner until the deadline"
    stack.start_runner()  # a new process: a new runner id, lists containers by label
    assert _wait_state(stack, "d04", ("unknown", "succeeded", "failed", "cancelled")) == "unknown"
    wait_for(lambda: not stack.containers("d04", running_only=True), "the d04 containers to be dead", timeout=60)
    time.sleep(4)  # several claim rounds: nothing may start it again
    assert stack.state("d04") == "unknown"
    assert len(stack.events("d04", "container_started")) == 1
    assert stack.containers("d04", running_only=True) == []
    evidence = stack.state_dir / "evidence" / "d04"
    assert evidence.is_dir() and any(evidence.iterdir()), "what the run wrote is saved as evidence"


# ---------------------------------------------------------------- D05

def test_d05_engine_killed_mid_run_run_is_unknown_and_container_killed(stack):
    stack.seed("d05", "hang")
    stack.start_runner()
    _wait_harness_running(stack, "d05")
    stack.kill_engine()
    time.sleep(3)
    assert stack.runner.poll() is None, "the runner survives an engine outage"
    assert stack.harness_running("d05"), "nothing kills the container while the engine is away"
    stack.start_engine()
    assert _wait_state(stack, "d05", ("unknown", "succeeded", "failed", "cancelled")) == "unknown"
    wait_for(lambda: not stack.containers("d05", running_only=True), "the d05 containers to be dead", timeout=60)
    time.sleep(3)
    assert stack.state("d05") == "unknown"
    evidence = stack.state_dir / "evidence" / "d05"
    assert evidence.is_dir() and any(evidence.iterdir())


def test_d05_late_success_after_engine_restart_is_never_success(stack):
    stack.seed("d05-late", "slow-succeed 5")
    stack.start_runner()
    _wait_harness_running(stack, "d05-late")
    stack.kill_engine()
    wait_for(lambda: not stack.harness_running("d05-late"), "the harness to finish alone", timeout=40)
    stack.start_engine()
    assert _wait_state(stack, "d05-late", ("unknown", "succeeded", "failed", "cancelled")) == "unknown"
    time.sleep(8)  # the runner retries its final report; the engine must keep refusing it
    state, receipt, artifact = stack.row("d05-late", "state, receipt_json, artifact_sha256")
    assert state == "unknown" and receipt is None and artifact is None
    assert stack.containers("d05-late", running_only=True) == []


# ---------------------------------------------------------------- D06

def test_d06_container_ignoring_its_deadline_is_dead_at_the_deadline_with_the_runner_stopped(stack):
    stack.seed("d06", "ignore-stop", deadline_seconds=25)
    stack.start_runner()
    _wait_harness_running(stack, "d06")
    stack.kill_runner()
    time.sleep(1)
    assert stack.harness_running("d06")
    (deadline,) = stack.row("d06", "extract(epoch FROM deadline_at)")
    wait_for(lambda: not stack.harness_running("d06"), "the container to die at its deadline", timeout=60)
    ids = [line.split()[0] for line in stack.containers("d06") if " harness" in line]
    assert len(ids) == 1
    info = json.loads(_docker("inspect", ids[0]).stdout)[0]["State"]
    assert info["Running"] is False and info["ExitCode"] == 137
    finished = datetime.fromisoformat(info["FinishedAt"].replace("Z", "+00:00").split(".")[0] + "+00:00")
    finished = finished.replace(tzinfo=timezone.utc).timestamp()
    assert deadline - 5 <= finished <= deadline + 10, (finished - float(deadline))
    assert stack.runner.poll() is not None  # nobody but the container's own timeout did it


# ---------------------------------------------------------------- D13

def test_d13_patch_inside_scope_is_succeeded_with_the_patch(stack):
    stack.seed("d13-ok", "write-inside src/new.txt")
    stack.start_runner()
    assert _wait_state(stack, "d13-ok", ("succeeded", "failed")) == "succeeded"
    state, artifact, receipt = stack.row("d13-ok", "state, artifact_sha256, receipt_json")
    patch = json.loads(receipt)["patch"]
    assert "src/new.txt" in patch and "+inside" in patch
    assert artifact == ds.sha256_hex(patch)


@pytest.mark.parametrize("mode", ["write-outside", "write-sibling", "symlink-out", "edit-git"])
def test_d13_patch_leaving_its_scope_uses_a_symlink_or_edits_git_is_failed_out_of_scope(stack, mode):
    run_id = f"d13-{mode}"
    stack.seed(run_id, mode)
    stack.start_runner()
    assert _wait_state(stack, run_id, ("succeeded", "failed")) == "failed"
    state, error, artifact = stack.row(run_id, "state, error_text, artifact_sha256")
    assert (state, error) == ("failed", "out_of_scope")
    assert artifact is None, "a patch that leaves its scope is never delivered"


# ---------------------------------------------------------------- D17

def test_d17_harness_opening_a_private_address_is_refused_by_the_proxy(stack):
    stack.seed("d17", "private-net")
    stack.start_runner()
    assert _wait_state(stack, "d17", ("succeeded", "failed")) == "succeeded"
    lines = stack.stdout("d17")
    assert any(line.startswith("PROXY http") for line in lines), "the container is told to use its proxy"
    results = {r["target"]: r for r in _result_lines(stack, "d17")}
    assert set(results) == {"10.255.255.1", "172.17.0.1", "169.254.169.254", "192.168.1.1",
                            "localhost", "example.com"}
    for target, result in results.items():
        assert result["direct"] != "connected", (target, result)
        assert result["proxy"] == "403", (target, result)


# ---------------------------------------------------------------- D18

def test_d18_a_hook_planted_in_the_home_does_not_reach_the_next_run(stack):
    stack.seed("d18-a", "plant-hook")
    stack.start_runner()
    assert _wait_state(stack, "d18-a", ("succeeded", "failed")) == "succeeded"
    stack.seed("d18-b", "report-home")
    assert _wait_state(stack, "d18-b", ("succeeded", "failed")) == "succeeded"
    lines = stack.stdout("d18-b")
    files = json.loads(next(line for line in lines if line.startswith("HOME "))[len("HOME "):])
    assert ".hook-planted" not in files and ".bashrc" not in files, files
    assert ".fake/creds.json" in files, "only the credential file is copied in"
    creds = json.loads(next(line for line in lines if line.startswith("CREDS "))[len("CREDS "):])
    assert creds == {"account": "tester@example.invalid", "n": 1}, "a changed credential is copied back"
    assert json.loads(stack.creds.read_text()) == creds
