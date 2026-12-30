"""Run one task end to end on this host with temporary parts only: database, Engine, runner. By hand.

  cd runner && VETA_TOOL_CREDS=<folder> python tests_tools/run_task.py <task.json> <out folder> [--approve] [--replay <patch>]

Without --approve it makes the draft, prints its terms and stops: no model runs and no sign-in is read.
--approve approves exactly that draft, so it is only for a task file the owner said yes to.
--replay (with --approve) replaces the lead with a fake tool that only applies that patch: no Claude, no login,
no image pull. Everything else (Engine, runner, check) is the real path.
Needs Docker, the images of the module and of the repository's check, and veta-proxy:local.
VETA_TEST_PG_IMAGE names a Postgres image that is already there.
"""
import argparse
import base64
import json
import os
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
import tomllib
import uuid
from pathlib import Path

RUNNER_DIR = Path(__file__).resolve().parents[1]
for folder in (RUNNER_DIR / "tests_tools", RUNNER_DIR / "tests", RUNNER_DIR):
    sys.path.insert(0, str(folder))

from conftest import _docker, _free_port, wait_for  # noqa: E402  (first: it puts the engine tests on the path)

import test_d2_runner as d2  # noqa: E402
import test_engine_bridge_docker as bridge  # noqa: E402
from tool_files import return_login  # noqa: E402

REPO = RUNNER_DIR.parent
TOOL = "claude"
LOGIN = Path(".claude/.credentials.json")

# The test stack's session token is fixed and public. A real run gets its own, and the Engine only listens on
# loopback. The runner token of the tests is already new for every process.
d2.SESSION_TOKEN = secrets.token_urlsafe(32)
d2.SESSION["X-Session-Token"] = d2.SESSION_TOKEN
bridge.published_hosts = lambda: ["127.0.0.1"]


def check_image_at_base(repo: str, base_sha: str, repo_root: Path = REPO) -> str:
    proc = subprocess.run(
        ["git", "-C", str(repo_root), "show", f"{base_sha}:modules/repos/{repo}.toml"],
        check=True, capture_output=True, text=True,
    )
    return tomllib.loads(proc.stdout)["check"]["image"]


def replay_module_toml(image: str, patch_text: str) -> str:
    """module.toml of the fake tool: its image is the check image, it only applies the base64 patch in /work."""
    encoded = base64.b64encode(patch_text.encode("utf-8")).decode("ascii")
    script = (
        f"echo {encoded} | base64 -d > /tmp/veta-replay.patch && "
        "cd /work && git -c safe.directory=/work apply /tmp/veta-replay.patch"
    )
    return "\n".join([
        'version = "replay-1"',
        'vendor = "replay"',
        "enabled = true",
        f"image = {json.dumps(image)}",
        f"command = {json.dumps(['sh', '-c', script])}",
        "external_write = false",
        "",
        "[limits]",
        'memory = "256m"',
        "",
        "[login]",
        'command = ["fake", "login"]',
        'credential_file = ".fake/creds.json"',
        'account_field = "account"',
        "",
        "[network]",
        'hosts = ["registry.example.test"]',  # as in the tests: a proxy wants one host, none is called
        "",
    ])


class TaskStack(bridge.RigStack):
    """The Rig stack of the tests, with the real tool module (or the replay fake) and a copy of this repository."""

    def __init__(self, task, tmp_path, dsn, port, network, patch=None):
        self.task = task
        self.patch = patch
        super().__init__(tmp_path, dsn, "", port, network)

    def write_module(self, image=None, account_field=None):
        if self.patch is None:
            (self.modules / "fake").rmdir()
            shutil.copytree(REPO / "modules" / "harnesses" / TOOL, self.modules / TOOL)
            return
        # As in the tests, the fake stands in for Claude under its name: the task and its terms stay as they are.
        text = replay_module_toml(check_image_at_base(self.task["repo"], self.task["base_sha"]), self.patch)
        (self.modules / "fake" / "module.toml").write_text(text)
        (self.modules / "fake").rename(self.modules / TOOL)

    def _make_repo(self):
        repo = self.repo_base / self.task["repo"]
        subprocess.run(["git", "clone", "-q", "--no-hardlinks", str(REPO), str(repo)], check=True)
        subprocess.run(["git", "-C", str(repo), "checkout", "-q", self.task["base_sha"]], check=True)
        self.repo_toml = ""  # the test stack writes a repos/fixture.toml, which nothing asks for here
        return self.task["base_sha"]


def run(stack, task, out, approve):
    time.sleep(5)  # the runner's first heartbeat
    status, draft = stack.post("/engine/v1/requests", task, d2.SESSION)
    assert status == 201, draft
    print("DRAFT", json.dumps(draft, indent=2))
    if not approve:
        return
    status, approved = stack.post(f"/engine/v1/requests/{draft['request_id']}/approve",
                                  {"digest": draft["digest"]}, d2.SESSION)
    assert status == 200, approved
    lead = approved["lead_run_id"]

    def finished():
        # A dead part never ends the request, so say so at once.
        assert stack.runner.poll() is None, "the runner stopped, see runner.log"
        running = _docker("inspect", "-f", "{{.State.Running}}", stack.container).stdout.strip()
        assert running == "true", "the engine stopped, see engine.log"
        try:
            return stack.get(f"/engine/v1/requests/{draft['request_id']}/result")
        except OSError:  # 409 while the request is not finished
            return None

    runs = stack.state_dir / "runs"

    def runs_removed():  # the runner copies a renewed sign-in back, then removes the run's folder
        deadline = time.time() + 120
        while time.time() < deadline and runs.is_dir() and any(runs.iterdir()):
            time.sleep(2)

    try:
        result = wait_for(finished, "the request to end", timeout=task["max_minutes"] * 60 + 900, every=5)
    except BaseException:
        # Stop through the Engine first: killing the runner would lose a sign-in that the run renewed.
        stack.post(f"/engine/v1/requests/{draft['request_id']}/stop", headers=d2.SESSION)
        runs_removed()
        raise
    # A long result line arrives in several events, so join them before reading it.
    stdout, lines = "".join(stack.stdout(lead)), []
    (out / "model-stream.jsonl").write_text(stdout)
    if (start := stdout.rfind('{"type":"result"')) >= 0:
        lines = [json.dumps(json.JSONDecoder().raw_decode(stdout, start)[0])]
    usage = stack.get("/engine/v1/usage/daily")
    (out / "result.json").write_text(json.dumps(result, indent=2))
    (out / "patch.diff").write_text(result.get("patch") or "")
    (out / "model-result.jsonl").write_text("\n".join(lines))
    (out / "usage.json").write_text(json.dumps(usage, indent=2))
    print("LEAD", stack.state(lead))
    print("RESULT", json.dumps({key: value for key, value in result.items() if key != "patch"}, indent=2))
    print("MODEL_RESULT", *lines, sep="\n")
    print("USAGE", json.dumps(usage))
    print("PATCH", result.get("patch") or "(none)", sep="\n")
    runs_removed()
    print("RUN_FOLDERS_LEFT", sorted(path.name for path in runs.iterdir()) if runs.is_dir() else [])


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("task")
    parser.add_argument("out")
    parser.add_argument("--approve", action="store_true")
    parser.add_argument("--replay")
    args = parser.parse_args()
    assert args.approve or args.replay is None, "--replay needs --approve"
    task = json.loads(Path(args.task).read_text())
    out = Path(args.out).resolve()
    out.mkdir(parents=True, exist_ok=True)
    approve = args.approve
    patch = None
    if args.replay is not None:
        patch = Path(args.replay).read_text(encoding="utf-8")
    login = Path(os.environ["VETA_TOOL_CREDS"]) / TOOL / LOGIN if approve and patch is None else None
    assert login is None or (login.is_file() and not login.is_symlink()), "the runner has no sign-in of its own"

    subprocess.run(["docker", "build", "-q", "-f", str(REPO / "engine" / "Dockerfile"), "-t", bridge.ENGINE_TAG,
                    str(REPO)], check=True, capture_output=True, timeout=600)
    tmp = Path(tempfile.mkdtemp(prefix="veta-task-", dir=out.parent))
    name = f"veta-task-{uuid.uuid4().hex[:8]}"
    stack = stored = None
    try:
        _docker("network", "create", name, check=True)
        _docker("run", "-d", "--name", f"{name}-pg", "--network", name, "-p", "127.0.0.1::5432",
                "-e", "POSTGRES_HOST_AUTH_METHOD=trust", "-e", "POSTGRES_DB=veta",
                os.environ.get("VETA_TEST_PG_IMAGE", "postgres:17-alpine"), check=True, timeout=600)
        wait_for(lambda: _docker("exec", f"{name}-pg", "pg_isready", "-h", "127.0.0.1", "-U",
                                 "postgres").returncode == 0, "postgres ready", timeout=90)
        pg_port = _docker("port", f"{name}-pg", "5432/tcp", check=True).stdout.split()[0].rsplit(":", 1)[1]
        stack = TaskStack(task, tmp, f"postgresql://postgres@127.0.0.1:{pg_port}/veta", _free_port(), name,
                          patch=patch)
        stack.dsn_in_network = f"postgresql://postgres@{name}-pg:5432/veta"
        stack.start_engine()
        if login:
            target = stack.state_dir / "creds" / TOOL / LOGIN
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(login, target)
            target.chmod(0o600)
            stored = target  # only a whole copy may ever be written back
        # No VETA_RUNNER_PROXY_ENGINE_URL: a single task never calls the Engine from inside its run.
        stack.start_runner()
        run(stack, task, out, approve)
    finally:
        try:
            if stack is not None:
                if (tmp / "runner.log").is_file():
                    shutil.copyfile(tmp / "runner.log", out / "runner.log")
                logs = _docker("logs", "--tail", "200", stack.container)
                (out / "engine.log").write_text(logs.stdout + logs.stderr)
                evidence = stack.state_dir / "evidence"
                if evidence.is_dir():
                    shutil.copytree(evidence, out / "evidence", dirs_exist_ok=True)
                stack.stop_all()
                _docker("rm", "-f", stack.container)
            if stored and stored.is_file():
                return_login(stored, login)  # a renewed sign-in must outlive the temporary folder
        finally:
            _docker("rm", "-f", "-v", f"{name}-pg")
            _docker("network", "rm", name)
            shutil.rmtree(tmp, ignore_errors=True)
            if tmp.exists():  # files of the container user
                _docker("run", "--rm", "--network", "none", "--user", "0", "--entrypoint", "/usr/bin/rm",
                        "-v", f"{tmp.parent}:/runs", "veta-proxy:local", "-rf", f"/runs/{tmp.name}")
            print("TEMP_LEFT", tmp.exists())


if __name__ == "__main__":
    main()
