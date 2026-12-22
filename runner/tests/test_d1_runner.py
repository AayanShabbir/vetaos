"""Slice D1, runner side: rows D04, D05, D06, D13, D17, D18 plus the basic run and stop paths.

Contract: DISPATCH-CONTRACT-V3.md sections 7 and 8. These rows need real Docker. In the CI job `runner`
VETA_DOCKER_TESTS=1 makes a missing Docker a failure. On a machine without Docker they skip and say so.
"""
import json
import socket
import subprocess
import threading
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
    assert creds == {"account": ds.ACCOUNT, "n": 1}, "a changed credential is copied back"
    assert json.loads(stack.creds.read_text()) == creds


# ---------------------------------------------------------------- helpers for the rows below

def _json_stdout(stack, run_id, prefix):
    return [json.loads(line[len(prefix):]) for line in stack.stdout(run_id) if line.startswith(prefix)]


def _never_started(stack, run_id):
    assert stack.containers(run_id) == [], "no container, not even a proxy, may start"
    assert stack.networks(run_id) == []
    assert stack.events(run_id, "container_started") == []


def _dead_at_deadline(stack, run_id):
    """Wait for the run's container to die; return docker's State and the deadline in epoch seconds."""
    (deadline,) = stack.row(run_id, "extract(epoch FROM deadline_at)")
    wait_for(lambda: not stack.harness_running(run_id), f"{run_id} container to die", timeout=70)
    ids = [line.split()[0] for line in stack.containers(run_id) if " harness" in line]
    assert len(ids) == 1
    info = json.loads(_docker("inspect", ids[0]).stdout)[0]["State"]
    finished = datetime.fromisoformat(info["FinishedAt"].replace("Z", "+00:00").split(".")[0] + "+00:00")
    return info, finished.replace(tzinfo=timezone.utc).timestamp(), float(deadline)


# ---------------------------------------------------------------- D19 (section 8 network, ruling "D1, D19")

def test_d19_a_run_cannot_reach_another_run(stack):
    stack.seed("d19-b", "listen 9000")
    stack.start_runner()
    wait_for(lambda: any(line.startswith("LISTEN ") for line in stack.stdout("d19-b")), "run B to listen")
    lines = stack.stdout("d19-b")
    assert "SELFTEST ok" in lines, "the listener must work for its own run, or the refusal proves nothing"
    ip = next(line for line in lines if line.startswith("LISTEN "))[len("LISTEN "):].split(":")[0]
    stack.seed("d19-a", f"probe 9000 {ip}")
    assert _wait_state(stack, "d19-a", ("succeeded", "failed")) == "succeeded"
    (result,) = _json_stdout(stack, "d19-a", "RESULT ")
    assert result["direct"] != "connected" and result["proxy"] == "403", result
    time.sleep(2)
    assert not [line for line in stack.stdout("d19-b") if line.startswith("CONNECTED-FROM")]


def test_d19_a_run_cannot_reach_a_listener_on_the_docker_host_address(stack):
    server = socket.socket()
    server.bind(("0.0.0.0", 0))
    server.listen(16)
    port = server.getsockname()[1]
    seen = []

    def accept_loop():
        while True:
            try:
                conn, addr = server.accept()
            except OSError:
                return
            seen.append(addr[0])
            conn.close()

    threading.Thread(target=accept_loop, daemon=True).start()
    try:
        gateway = _docker("network", "inspect", "bridge", "--format",
                          "{{(index .IPAM.Config 0).Gateway}}").stdout.strip()
        assert gateway
        control = _docker("run", "--rm", "--network", "bridge", stack.image_id, "python", "-c",
                          f"import socket;socket.create_connection(('{gateway}',{port}),5).close()")
        assert control.returncode == 0, control.stderr
        wait_for(lambda: len(seen) >= 1, "the host listener to see the control container")
        before = len(seen)
        stack.seed("d19-host", f"probe {port} {gateway} GATEWAY SUBNET1")
        stack.start_runner()
        assert _wait_state(stack, "d19-host", ("succeeded", "failed")) == "succeeded"
        results = {r["target"]: r for r in _json_stdout(stack, "d19-host", "RESULT ")}
        assert set(results) == {gateway, "GATEWAY", "SUBNET1"}
        for target, result in results.items():
            assert result["direct"] != "connected", (target, result)
            assert result["proxy"] in ("403", "none"), (target, result)
        time.sleep(1)
        assert len(seen) == before, "the run reached the host listener"
    finally:
        server.close()


def test_d19_a_run_cannot_reach_a_public_host_that_is_not_listed(stack):
    stack.seed("d19-pub", "probe 443 1.1.1.1 example.org")
    stack.start_runner()
    assert _wait_state(stack, "d19-pub", ("succeeded", "failed")) == "succeeded"
    results = {r["target"]: r for r in _json_stdout(stack, "d19-pub", "RESULT ")}
    assert set(results) == {"1.1.1.1", "example.org"}
    for target, result in results.items():
        assert result["direct"] != "connected" and result["proxy"] == "403", (target, result)


def test_d19_the_network_of_a_run_has_no_address_on_the_host(stack):
    stack.seed("d19-net", "hang")
    stack.start_runner()
    _wait_harness_running(stack, "d19-net")
    (network,) = stack.networks("d19-net")
    info = json.loads(_docker("network", "inspect", network).stdout)[0]
    assert info["Internal"] is True
    assert info["Options"].get("com.docker.network.bridge.inhibit_ipv4") == "true"
    shown = subprocess.run(["ip", "-4", "-o", "addr", "show", "dev", "br-" + info["Id"][:12]],
                           capture_output=True, text=True)
    assert "inet " not in shown.stdout, shown.stdout


# ---------------------------------------------------------------- D25 (section 3 account, ruling "D1, D25")

def test_d25_account_changed_between_approval_and_launch_no_container_starts(stack):
    stack.seed("d25-changed", "succeed", accounts={"fake": "someone-else@example.invalid"})
    stack.start_runner()
    assert _wait_state(stack, "d25-changed", ("succeeded", "failed")) == "failed"
    assert stack.row("d25-changed", "error_text")[0] == "account_changed"
    time.sleep(2)
    _never_started(stack, "d25-changed")


def test_d25_an_approval_without_the_harness_account_fails_account_changed(stack):
    stack.seed("d25-missing", "succeed", accounts={})
    stack.start_runner()
    assert _wait_state(stack, "d25-missing", ("succeeded", "failed")) == "failed"
    assert stack.row("d25-missing", "error_text")[0] == "account_changed"
    _never_started(stack, "d25-missing")


def test_d25_a_tool_that_hides_its_account_is_not_verified_and_equals_only_not_verified(stack):
    stack.write_module(account_field=None)
    stack.seed("d25-nv-real", "succeed")  # approved a real account, the login shows none
    stack.seed("d25-nv-ok", "succeed", accounts={"fake": "not verified"})
    stack.start_runner()
    assert _wait_state(stack, "d25-nv-ok", ("succeeded", "failed")) == "succeeded"
    assert _wait_state(stack, "d25-nv-real", ("succeeded", "failed")) == "failed"
    assert stack.row("d25-nv-real", "error_text")[0] == "account_changed"
    _never_started(stack, "d25-nv-real")


def test_d25_a_login_that_shows_an_account_does_not_equal_not_verified(stack):
    stack.seed("d25-shown", "succeed", accounts={"fake": "not verified"})
    stack.start_runner()
    assert _wait_state(stack, "d25-shown", ("succeeded", "failed")) == "failed"
    assert stack.row("d25-shown", "error_text")[0] == "account_changed"
    _never_started(stack, "d25-shown")


def test_d25_account_field_is_a_dotted_path_into_the_login_file(stack):
    stack.creds.write_text(json.dumps({"user": {"email": ds.ACCOUNT}, "n": 0}))
    stack.write_module(account_field="user.email")
    stack.seed("d25-dotted", "succeed")
    stack.start_runner()
    assert _wait_state(stack, "d25-dotted", ("succeeded", "failed")) == "succeeded"


# ---------------------------------------------------------------- D26 (section 8, ruling 10)

def test_d26_a_process_in_the_container_cannot_kill_stop_or_trace_process_1(stack):
    stack.seed("d26", "attack-pid1", deadline_seconds=30)
    stack.start_runner()
    wait_for(lambda: "attacked" in stack.stdout("d26"), "the attack to finish")
    time.sleep(3)
    assert stack.harness_running("d26"), "process 1 must survive kill, stop and trace from inside"
    stack.kill_runner()
    info, finished, deadline = _dead_at_deadline(stack, "d26")
    assert info["ExitCode"] == 137
    assert deadline - 5 <= finished <= deadline + 10, finished - deadline
    attempts = [line for line in stack.stdout("d26") if line.startswith("ATTACK")]
    assert not any("mem written" in line for line in attempts), attempts
    assert not any("ptrace result=0" in line for line in attempts), attempts


# ---------------------------------------------------------------- rulings "nothing a run leaves behind may act on the host", "image digest"

@pytest.mark.parametrize("how", ["file", "parent"])
def test_d1_login_swapped_for_a_link_to_a_host_file_is_not_stored_as_the_next_login(stack, how):
    original = stack.creds.read_text()
    secret_dir = stack.tmp / "host-secret-dir"
    secret_dir.mkdir()
    (secret_dir / "creds.json").write_text("HOST-ONLY")
    run_id = f"d1-login-{how}"
    task = f"swap-login-link {secret_dir / 'creds.json'}" if how == "file" else f"swap-login-parent {secret_dir}"
    stack.seed(run_id, task)
    stack.start_runner()
    assert _wait_state(stack, run_id, ("succeeded", "failed")) == "succeeded"
    time.sleep(1)
    assert stack.creds.read_text() == original
    assert "HOST-ONLY" not in stack.creds.read_text()


def test_d1_a_git_config_edited_by_a_killed_run_runs_nothing_on_the_host(stack):
    marker = stack.tmp / "ran-evidence"
    stack.seed("d1-evil-git", f"evil-git {marker}")
    stack.start_runner()
    wait_for(lambda: "ready" in stack.stdout("d1-evil-git"), "the run to edit .git and wait")
    ds.set_run(stack.dsn, "d1-evil-git", state="unknown")  # the engine lost the run: runner gets `gone`
    evidence = stack.state_dir / "evidence" / "d1-evil-git"
    wait_for(lambda: (evidence / "container.log").exists(), "evidence to be saved", timeout=60)
    time.sleep(3)
    assert not marker.exists(), "a command from the run's .git config ran on the host"
    assert (evidence / "reason.txt").exists()


def test_d1_a_nested_repository_in_the_work_tree_is_out_of_scope_and_runs_nothing(stack):
    marker = stack.tmp / "ran-nested"
    stack.seed("d1-nested", f"evil-nested {marker}")
    stack.start_runner()
    assert _wait_state(stack, "d1-nested", ("succeeded", "failed")) == "failed"
    assert stack.row("d1-nested", "error_text, artifact_sha256") == ("out_of_scope", None)
    time.sleep(2)
    assert not marker.exists()


def test_d1_a_named_pipe_in_git_is_out_of_scope_and_does_not_block_the_runner(stack):
    stack.seed("d1-fifo", "fifo-in-git")
    stack.seed("d1-after", "succeed")
    stack.start_runner()
    assert _wait_state(stack, "d1-fifo", ("succeeded", "failed")) == "failed"
    assert stack.row("d1-fifo", "error_text")[0] == "out_of_scope"
    assert _wait_state(stack, "d1-after", ("succeeded", "failed")) == "succeeded"


def test_d1_a_module_whose_image_has_no_digest_is_refused_and_no_container_starts(stack):
    stack.write_module(image="python:3.12-slim-bookworm")
    stack.seed("d1-nodigest", "succeed")
    stack.start_runner()
    assert _wait_state(stack, "d1-nodigest", ("succeeded", "failed")) == "failed"
    assert stack.row("d1-nodigest", "error_text")[0]
    _never_started(stack, "d1-nodigest")
