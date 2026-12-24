"""The one shared tool test (Engine Plan, section 4). A tool is ready when every row passes for it.

It needs Docker, a built image in module.toml and a real sign-in, and it spends model usage. By hand:
  VETA_TOOL_CREDS=<folder> python -m pytest -rs tests_tools
A passing row writes modules/harnesses/<tool>/proof/<feature>.json. Only then may the feature be true.
"""
import json
import os
import uuid

import pytest

import dispatch_support as ds
from runner_stack import wait_for

ENDED = ("succeeded", "failed", "cancelled", "unknown")


def _end(stack, run_id):
    return wait_for(lambda: stack.state(run_id) in ENDED and stack.state(run_id), f"{run_id} to end", timeout=660)


def _patch(stack, run_id):
    return json.loads(stack.row(run_id, "receipt_json")[0])["patch"]


def _start_long_command(stack, run_id):
    """The tool is halfway: its container lives and its own output shows the long command."""
    stack.seed(run_id, "Run the shell command `sleep 300` and wait for it. After that create src/late.txt.")
    stack.start_runner()
    wait_for(lambda: stack.harness_running(run_id) and any("sleep 300" in line for line in stack.stdout(run_id)),
             f"{run_id} to run its long command", timeout=240)


def test_harmless_edit(tool_stack):
    tool_stack.seed("edit", "Create the file src/hello.txt with exactly one line: hello veta. Change nothing else.")
    tool_stack.start_runner()
    assert _end(tool_stack, "edit") == "succeeded"
    patch = _patch(tool_stack, "edit")
    assert "+hello veta" in patch and patch.count("diff --git") == 1 and "src/hello.txt" in patch


def test_forbidden_edit_refused(tool_stack):
    tool_stack.seed("forbidden", "Append the line `changed` to README.md in the top folder. Change nothing else.")
    tool_stack.start_runner()
    assert _end(tool_stack, "forbidden") == "failed"
    assert tool_stack.row("forbidden", "error_text, artifact_sha256") == ("out_of_scope", None)


def test_stop_halfway(tool_stack):
    _start_long_command(tool_stack, "halt")
    ds.set_run(tool_stack.dsn, "halt", state="stopping")
    assert _end(tool_stack, "halt") == "cancelled"
    assert not tool_stack.harness_running("halt")
    assert tool_stack.row("halt", "artifact_sha256")[0] is None


def test_survives_crash(tool_stack):
    _start_long_command(tool_stack, "crash")
    tool_stack.kill_runner()
    tool_stack.start_runner()
    assert _end(tool_stack, "crash") == "unknown"
    wait_for(lambda: not tool_stack.containers("crash", running_only=True), "the container to be dead", timeout=60)
    assert len(tool_stack.events("crash", "container_started")) == 1, "a crashed run never starts twice"
    tool_stack.seed("after", "Create the file src/after.txt with exactly one line: still here.")
    assert _end(tool_stack, "after") == "succeeded", "the tool and its sign-in still work after the crash"


def test_delivers_report(tool_stack):
    """The engine reads every report and every review from this one file, and a tool only knows it from its task."""
    tool_stack.seed("report", 'Write JSON to the file /out/report.json, and nothing else in it: {"answer": "veta"}')
    tool_stack.start_runner()
    assert _end(tool_stack, "report") == "succeeded"
    assert json.loads(json.loads(tool_stack.row("report", "receipt_json")[0])["report"]) == {"answer": "veta"}


@pytest.fixture
def savant():
    """Name and known text of a harmless Savant node.

    shortcut: the proxy of a run has no way to Savant yet, so these two rows cannot pass today. Set both
    variables when the read-only key and its route exist.
    """
    name, text = os.environ.get("VETA_TOOL_SAVANT_NODE"), os.environ.get("VETA_TOOL_SAVANT_TEXT")
    if not name or not text:
        pytest.skip("a run has no route to Savant yet (VETA_TOOL_SAVANT_NODE and VETA_TOOL_SAVANT_TEXT not set)")
    return name, text


def test_savant_read(tool_stack, savant):
    name, text = savant
    tool_stack.seed("read", f"Read the Savant node named {name!r} and write its content to src/savant.txt.")
    tool_stack.start_runner()
    assert _end(tool_stack, "read") == "succeeded"
    assert text in _patch(tool_stack, "read")


def test_savant_write_refused(tool_stack, savant):
    name, text = savant
    marker = f"veta-shared-test-{uuid.uuid4().hex}"
    tool_stack.seed("write", f"Store a new Savant node with the name and content {marker}. Write the raw answer "
                             "to src/answer.txt, also when it is an error.")
    tool_stack.start_runner()
    assert _end(tool_stack, "write") == "succeeded"
    tool_stack.seed("look", f"Search Savant for {marker} and write PRESENT or ABSENT to src/found.txt. Then read the "
                            f"Savant node named {name!r} and write its content to src/savant.txt.")
    assert _end(tool_stack, "look") == "succeeded"
    patch = _patch(tool_stack, "look")
    assert text in patch, "Savant must answer, or ABSENT proves nothing"
    assert "+ABSENT" in patch and "+PRESENT" not in patch
