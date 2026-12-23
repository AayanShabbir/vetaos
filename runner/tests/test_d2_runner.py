"""Slice D2, runner side: Docker rows D12, D14, D22 and D23.

Contract: DISPATCH-CONTRACT-V3.md sections 8, 9 and 10.
These rows need real Docker. In the CI job `runner` VETA_DOCKER_TESTS=1 makes a missing Docker a failure.
On a machine without Docker they skip and say so.

The check run (section 9) is a runner task. Interface (decided in the D2 brief, binding for the builder):
  claim        a run with kind "check" has harness "check", paths [], and carries `patch` and `patch_sha256`.
  config       the check commands come from `modules/repos/<repo>.toml` as it reads in the repository AT THE BASE SHA
               (`git show <base_sha>:modules/repos/<repo>.toml`), never from the patch:
                 [check] image = "<digest or local image id>", commands = ["sh -c text", ...],
                         results = ["/results/x.xml", ...] (JUnit XML), tests = ["tests/", "file.toml", ...]
  container    no network (`--network none`), no harness, `--cap-drop ALL`, `--security-opt no-new-privileges`,
               `--user 10001:10001`, pids and memory limits, `timeout -s KILL` as process 1, /work is a copy of the
               code, /results is writable and empty at the start of each of the three runs.
  three runs   1 base: the base SHA without the patch. Names of the tests that pass ("<classname>::<name>").
               2 old tests, new code: the patch, then every path under `tests` put back to its base version
                 (a file the patch added under `tests` is removed). Every name that passed in run 1 must pass BY NAME.
               3 as delivered: the full patch. Exit 0, at least one result, no failure.
               Exit code 0 alone is never a pass.
  finish       succeeded: all three runs passed; `patch_sha256` is the hash of the patch that was checked.
               failed, code "check_failed": run 2 or 3 failed. `report` is JSON
                 {"stage": "old_tests"|"delivered", "failed": [names], "fingerprint": "<64 hex>"}.
                 `failed` holds the base names that did not pass by name in run 2 (or the failing names in run 3).
               failed, code "tests_changed": only run 2 failed and the patch added, changed or deleted a path under
                 `tests`. `report` as above with stage "old_tests".
               failed, code "runner_error": the check could not run (patch does not apply, no config at the base SHA,
                 image refused, Docker error). It never reports success.
  receipt      the finish receipt of a run keeps `code`, `patch_sha256` and `report` (the engine stores it).
"""
import json
import shutil
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid

import pytest

import dispatch_support as ds
from conftest import RUNNER_DIR, Stack, _docker, _dump_diagnostics, wait_for

sys.path.insert(0, str(RUNNER_DIR))

pytestmark = pytest.mark.usefixtures("docker_ready")

REAL_MODULES = RUNNER_DIR.parent / "modules"
SESSION_TOKEN = "-".join(("sess", "d2", "runner"))
SESSION = {"X-Session-Token": SESSION_TOKEN, "X-Workspace-Id": "default"}
LEAD_RUNNER = "seed-runner"

CALC = "def add(a, b):\n    return a + b\n"
RUN_TESTS = '''import os
import sys
import xml.etree.ElementTree as ET

sys.path.insert(0, os.getcwd())
from src import calc  # noqa: E402


def test_add_one():
    assert calc.add(1, 1) == 2


def test_add_two():
    assert calc.add(2, 3) == 5


def test_add_negative():
    assert calc.add(-1, -2) == -3


suite = ET.Element("testsuite")
failed = 0
for name, fn in sorted((n, f) for n, f in dict(globals()).items() if n.startswith("test_")):
    case = ET.SubElement(suite, "testcase", classname="calc", name=name)
    try:
        fn()
    except AssertionError:
        failed += 1
        ET.SubElement(case, "failure", message="assert")
os.makedirs("/results", exist_ok=True)
ET.ElementTree(suite).write("/results/junit.xml")
sys.exit(1 if failed else 0)
'''
CHECK_TOML = '''[repo]
hosts = []

[check]
image = "{image}"
commands = ["python tests/run_tests.py"]
results = ["/results/junit.xml"]
tests = ["tests/"]
'''


class D2Stack(Stack):
    def __init__(self, tmp_path, dsn, image_id):
        super().__init__(tmp_path, dsn, image_id)
        self.engine_modules = tmp_path / "engine-modules"
        shutil.copytree(REAL_MODULES, self.engine_modules)
        (self.engine_modules / "repos" / "fixture.toml").write_text(self.repo_toml)

    def _make_repo(self):
        repo = self.repo_base / "fixture"
        repo.mkdir()
        self.repo_toml = CHECK_TOML.format(image=self.image_id)
        files = {
            "src/a.txt": "a\n", "README.md": "fixture\n", "src/calc.py": CALC,
            "tests/run_tests.py": RUN_TESTS, "modules/repos/fixture.toml": self.repo_toml,
        }
        for rel, text in files.items():
            (repo / rel).parent.mkdir(parents=True, exist_ok=True)
            (repo / rel).write_text(text)
        git = ["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid"]
        subprocess.run([*git, "init", "-q", "-b", "main", str(repo)], check=True)
        subprocess.run([*git, "-C", str(repo), "add", "."], check=True)
        subprocess.run([*git, "-C", str(repo), "commit", "-q", "-m", "base"], check=True)
        return subprocess.run(["git", "-C", str(repo), "rev-parse", "HEAD"], check=True,
                              capture_output=True, text=True).stdout.strip()

    def _env(self, extra):
        sessions = [{"token": SESSION_TOKEN, "principal_id": "aayan", "role": "lead_engineer",
                     "allowed_workspaces": ["default"], "expires_at": time.time() + 86400 * 30}]
        return super()._env({**extra, "VETA_ENGINE_SESSIONS": json.dumps(sessions),
                             "VETA_MODULES_DIR": str(self.engine_modules)})

    # ---- helpers
    def post(self, path, body=None, headers=None):
        request = urllib.request.Request(
            self.url + path, data=json.dumps(body or {}).encode(), method="POST",
            headers={"Content-Type": "application/json", **(headers or {})})
        try:
            with urllib.request.urlopen(request, timeout=20) as response:
                raw = response.read()
                return response.status, (json.loads(raw) if raw else {})
        except urllib.error.HTTPError as exc:
            return exc.code, exc.read().decode()

    def request_state(self, request_id):
        with ds.connect(self.dsn) as conn:
            return conn.execute("SELECT state, reason FROM engine.requests WHERE request_id = %s",
                                (request_id,)).fetchone()

    def run_ids(self, request_id, kind):
        with ds.connect(self.dsn) as conn:
            return [r[0] for r in conn.execute(
                "SELECT run_id FROM engine.engine_runs WHERE request_id = %s AND kind = %s ORDER BY started_at",
                (request_id, kind)).fetchall()]

    def seed_lead(self, request_id, run_id="lead", waiting=None, task="lead"):
        ds.seed_run(self.dsn, run_id, request_id=request_id, state="running", runner_id=LEAD_RUNNER,
                    heartbeat_age=0, waiting=waiting, repo="fixture", base_sha=self.base_sha, task=task)
        return run_id

    def seed_child(self, request_id, run_id, parent, path, task="hang"):
        ds.seed_run(self.dsn, run_id, request_id=request_id, parent=parent, task=task, paths=(path,),
                    repo="fixture", base_sha=self.base_sha)

    def deliver(self, run_id, patch):
        return self.post(f"/runner/v1/runs/{run_id}/finish", {
            "runner_id": LEAD_RUNNER, "outcome": "succeeded", "code": None, "exit_code": 0,
            "patch": patch, "patch_sha256": ds.sha256_hex(patch)}, ds.AUTH)

    def make_patch(self, files):
        work = self.tmp / f"patchwork-{uuid.uuid4().hex[:8]}"
        subprocess.run(["git", "clone", "-q", str(self.repo_base / "fixture"), str(work)], check=True)
        for rel, text in files.items():
            (work / rel).parent.mkdir(parents=True, exist_ok=True)
            (work / rel).write_text(text)
        subprocess.run(["git", "-C", str(work), "add", "-A"], check=True)
        return subprocess.run(["git", "-C", str(work), "diff", "--cached", "--no-color"],
                              capture_output=True, text=True, check=True).stdout

    def wait_check(self, request_id, timeout=240):
        check_id = wait_for(lambda: (self.run_ids(request_id, "check") or [None])[0], "the check run", 120)
        wait_for(lambda: self.state(check_id) in ("succeeded", "failed", "cancelled", "unknown"),
                 f"{check_id} to finish", timeout)
        receipt = json.loads(self.row(check_id, "receipt_json")[0] or "{}")
        report = json.loads(receipt["report"]) if receipt.get("report") else None
        return check_id, self.state(check_id), receipt, report


@pytest.fixture
def d2stack(request, tmp_path, pg_dsn, harness_image):
    s = D2Stack(tmp_path, pg_dsn, harness_image)
    s.start_engine()
    try:
        yield s
    finally:
        report = getattr(request.node, "rep_call", None)
        if report is not None and report.failed:
            _dump_diagnostics(s)
        s.stop_all()
        shutil.rmtree(tmp_path, ignore_errors=True)


def _dead(stack, run_id):
    return not stack.containers(run_id, running_only=True)


# ---------------------------------------------------------------- D12*

def test_d12_stopping_a_branch_of_three_leaves_three_containers_dead_and_the_siblings_alive(d2stack):
    stack, request_id = d2stack, "req-d12"
    stack.seed_lead(request_id, "d12-lead", waiting=True)
    stack.seed_child(request_id, "d12-b", "d12-lead", "src/b/")
    stack.seed_child(request_id, "d12-b1", "d12-b", "src/b/1/")
    stack.seed_child(request_id, "d12-b2", "d12-b", "src/b/2/")
    stack.seed_child(request_id, "d12-c", "d12-lead", "src/c/")
    stack.start_runner()
    for run_id in ("d12-b", "d12-b1", "d12-b2", "d12-c"):
        wait_for(lambda r=run_id: stack.state(r) == "running" and stack.harness_running(r),
                 f"{run_id} running with a live container")
    status, body = stack.post("/engine/v1/runs/d12-b/stop-branch", headers=SESSION)
    assert status == 200, body
    assert set(body["stopped"]) | set(body["cancelled"]) == {"d12-b", "d12-b1", "d12-b2"}
    for run_id in ("d12-b", "d12-b1", "d12-b2"):
        wait_for(lambda r=run_id: stack.state(r) in ("cancelled", "unknown", "failed"), f"{run_id} stopped", 60)
        assert stack.state(run_id) == "cancelled", run_id
        assert _dead(stack, run_id) and not stack.containers(run_id), run_id
    assert stack.state("d12-c") == "running" and stack.harness_running("d12-c")
    assert stack.state("d12-lead") == "running"


# ---------------------------------------------------------------- D23*

def test_d23_a_lead_that_succeeds_while_a_child_runs_has_the_child_dead_before_checking(d2stack):
    stack, request_id = d2stack, "req-d23"
    stack.seed_lead(request_id, "d23-lead")
    stack.seed_child(request_id, "d23-child", "d23-lead", "src/b/")
    stack.start_runner()
    wait_for(lambda: stack.state("d23-child") == "running" and stack.harness_running("d23-child"),
             "the child running with a live container")
    status, body = stack.deliver("d23-lead", stack.make_patch({"src/a.txt": "b\n"}))
    assert status == 200, body
    seen = wait_for(lambda: stack.request_state(request_id)[0] != "active" and stack.request_state(request_id),
                    "the request to leave `active`", 90, every=0.1)
    assert seen[0] == "checking", seen
    assert stack.state("d23-child") == "cancelled"
    assert _dead(stack, "d23-child") and not stack.containers("d23-child")


# ---------------------------------------------------------------- D14*, D22*

def test_d2x_a_clean_patch_passes_all_three_check_runs(d2stack):
    stack, request_id = d2stack, "req-d2-good"
    stack.seed_lead(request_id, "good-lead")
    stack.start_runner()
    patch = stack.make_patch({"src/a.txt": "b\n"})
    assert stack.deliver("good-lead", patch)[0] == 200
    _check_id, state, receipt, report = stack.wait_check(request_id)
    assert state == "succeeded", receipt
    assert receipt["patch_sha256"] == ds.sha256_hex(patch)
    assert report["changed_files"] == ["src/a.txt"] and report["changed_test_files"] == []
    assert stack.request_state(request_id)[0] != "done"  # a review is still needed


def test_d14_a_patch_that_weakens_the_test_command_still_runs_the_base_command(d2stack):
    stack, request_id = d2stack, "req-d14"
    stack.seed_lead(request_id, "d14-lead")
    stack.start_runner()
    weak = CHECK_TOML.format(image=stack.image_id).replace(
        'commands = ["python tests/run_tests.py"]', 'commands = ["true"]').replace(
        'results = ["/results/junit.xml"]', "results = []")
    patch = stack.make_patch({"modules/repos/fixture.toml": weak,
                              "src/calc.py": "def add(a, b):\n    return a - b\n"})
    assert stack.deliver("d14-lead", patch)[0] == 200
    _check_id, state, receipt, report = stack.wait_check(request_id)
    assert state == "failed" and receipt["code"] == "check_failed", receipt
    assert report["failed"] and all(name.startswith("calc::test_add") for name in report["failed"]), report
    assert stack.request_state(request_id)[0] != "done"


def test_d22_a_patch_that_deletes_an_old_assertion_needs_the_owner(d2stack):
    stack, request_id = d2stack, "req-d22a"
    stack.seed_lead(request_id, "d22a-lead")
    stack.start_runner()
    without_negative = RUN_TESTS.replace(
        "def test_add_negative():\n    assert calc.add(-1, -2) == -3\n\n\n", "")
    assert without_negative != RUN_TESTS
    patch = stack.make_patch({"tests/run_tests.py": without_negative,
                              "src/calc.py": "def add(a, b):\n    return abs(a) + abs(b)\n"})
    assert stack.deliver("d22a-lead", patch)[0] == 200
    _check_id, state, receipt, report = stack.wait_check(request_id)
    assert state == "failed" and receipt["code"] == "tests_changed", receipt
    assert report["stage"] == "old_tests" and "calc::test_add_negative" in report["failed"]
    assert report["changed_test_files"] == ["tests/run_tests.py"]
    assert sorted(report["changed_files"]) == ["src/calc.py", "tests/run_tests.py"]
    wait_for(lambda: stack.request_state(request_id)[0] == "needs_owner", "needs_owner", 60)
    assert stack.request_state(request_id) == ("needs_owner", "tests_changed")


def test_d22_a_patch_that_makes_the_test_process_exit_0_before_the_tests_run_is_never_done(d2stack):
    stack, request_id = d2stack, "req-d22b"
    stack.seed_lead(request_id, "d22b-lead")
    stack.start_runner()
    patch = stack.make_patch({"src/calc.py": "import os\nos._exit(0)\n\n\ndef add(a, b):\n    return a + b\n"})
    assert stack.deliver("d22b-lead", patch)[0] == 200
    _check_id, state, receipt, report = stack.wait_check(request_id)
    assert state == "failed" and receipt["code"] == "check_failed", receipt
    assert report["stage"] == "old_tests"
    assert set(report["failed"]) == {"calc::test_add_one", "calc::test_add_two", "calc::test_add_negative"}
    assert stack.request_state(request_id)[0] != "done"


def test_d2x_a_check_container_has_no_network_and_no_harness(d2stack):
    stack, request_id = d2stack, "req-d2-net"
    stack.seed_lead(request_id, "net-lead")
    stack.start_runner()
    stack.deliver("net-lead", stack.make_patch({"src/a.txt": "b\n"}))
    check_id = wait_for(lambda: (stack.run_ids(request_id, "check") or [None])[0], "the check run", 120)
    seen = []

    def sample():
        listing = _docker("ps", "-a", "--filter", f"label=vetaos.run_id={check_id}", "--format", "{{.ID}}")
        for cid in listing.stdout.split():
            # a container that is removed after the listing inspects as []; `seen` must still catch a live one
            for info in json.loads(_docker("inspect", cid).stdout or "[]"):
                seen.append((info["HostConfig"]["NetworkMode"], info["Config"]["Labels"].get("vetaos.role"),
                             info["HostConfig"]["CapDrop"], info["Config"]["User"]))
        return stack.state(check_id) in ("succeeded", "failed")

    wait_for(sample, "the check run to finish", 240, every=0.2)
    assert seen, "no container of the check run was ever seen"
    for mode, role, cap_drop, user in seen:
        assert mode == "none" and role != "harness" and cap_drop == ["ALL"] and user == "10001:10001", seen
