"""The Rig's deploy shape: the engine in a container on its own network, published on loopback and on
Docker's default bridge. A request goes through the real routes (create, approve, run, check, patch) and
the run reaches the engine through its proxy at the bridge address. Needs real Docker.

On a host whose firewall allows one port only, set VETA_TEST_ENGINE_PORT. VETA_TEST_PG_IMAGE names a
Postgres image that is already there.
"""
import json
import os
import re
import subprocess
import urllib.request
import uuid

import pytest

from conftest import ENGINE_DIR, _docker, _dump_diagnostics, _free_port, wait_for
from test_d2_runner import SESSION, D2Stack

import dispatch_support as ds

COMPOSE = ENGINE_DIR / "deploy" / "rig" / "compose.rig.yml"
ENGINE_TAG = "veta-engine:test"
BRIDGE = "172.17.0.1"


def published_hosts():
    """The addresses the Rig's compose file publishes. The test publishes exactly these."""
    return re.findall(r'^\s*- "([0-9.]+):\$\{VETA_ENGINE_PORT\}:8000"', COMPOSE.read_text(), re.M)


class RigStack(D2Stack):
    def __init__(self, tmp_path, dsn, image_id, port, network):
        super().__init__(tmp_path, dsn, image_id)
        self.port, self.url = port, f"http://127.0.0.1:{port}"
        self.network = network
        self.container = f"veta-test-engine-{uuid.uuid4().hex[:8]}"
        (self.state_dir / "creds" / "fake").rename(self.state_dir / "creds" / "claude")
        # the fake tool stands in for Claude: same name and role, its own image, switched on
        module = (self.modules / "claude" / "module.toml").read_text()
        (self.engine_modules / "harnesses" / "claude" / "module.toml").write_text(module)

    def write_module(self, image=None, account_field="account"):
        super().write_module(image, account_field)
        (self.modules / "fake").rename(self.modules / "claude")

    def start_engine(self):
        env = self._env({"VETA_RUNNER_TOKEN": ds.RUNNER_TOKEN})
        publish = [arg for host in published_hosts() for arg in ("-p", f"{host}:{self.port}:8000")]
        _docker(
            "run", "-d", "--name", self.container, "--network", self.network, *publish,
            "-e", f"VETA_ENGINE_DSN={self.dsn_in_network}",
            "-e", f"VETA_RUNNER_TOKEN={ds.RUNNER_TOKEN}",
            "-e", f"VETA_ENGINE_SESSIONS={env['VETA_ENGINE_SESSIONS']}",
            "-v", f"{self.engine_modules}:/opt/veta/modules:ro",
            ENGINE_TAG, check=True,
        )

        def ready():
            try:
                with urllib.request.urlopen(f"{self.url}/health/ready", timeout=1) as response:
                    return response.status == 200
            except Exception:
                return False

        wait_for(ready, "engine ready", timeout=60)

    def get(self, path):
        request = urllib.request.Request(self.url + path, headers=SESSION)
        with urllib.request.urlopen(request, timeout=20) as response:
            return json.loads(response.read())


@pytest.fixture
def rig_stack(request, tmp_path, harness_image):
    subprocess.run(["docker", "build", "-q", "-f", str(ENGINE_DIR / "Dockerfile"), "-t", ENGINE_TAG,
                    str(ENGINE_DIR.parent)], check=True, capture_output=True, timeout=600)
    name = f"veta-test-{uuid.uuid4().hex[:8]}"
    stack = None
    try:
        _docker("network", "create", name, check=True)
        _docker("run", "-d", "--name", f"{name}-pg", "--network", name, "-p", "127.0.0.1::5432",
                "-e", "POSTGRES_HOST_AUTH_METHOD=trust", "-e", "POSTGRES_DB=veta",
                os.environ.get("VETA_TEST_PG_IMAGE", "postgres:17-alpine"), check=True, timeout=600)
        # -h: the first start of the image runs a socket-only server, then restarts it
        wait_for(lambda: _docker("exec", f"{name}-pg", "pg_isready", "-h", "127.0.0.1", "-U",
                                 "postgres").returncode == 0, "postgres ready", timeout=90)
        pg_port = _docker("port", f"{name}-pg", "5432/tcp", check=True).stdout.split()[0].rsplit(":", 1)[1]
        port = int(os.environ.get("VETA_TEST_ENGINE_PORT") or _free_port())
        stack = RigStack(tmp_path, f"postgresql://postgres@127.0.0.1:{pg_port}/veta", harness_image,
                         port, name)
        stack.dsn_in_network = f"postgresql://postgres@{name}-pg:5432/veta"
        stack.start_engine()
        yield stack
    finally:
        report = getattr(request.node, "rep_call", None)
        if stack is not None:
            if report is not None and report.failed:
                _dump_diagnostics(stack)
                print(_docker("logs", "--tail", "40", stack.container).stdout)
            stack.stop_all()
            _docker("rm", "-f", stack.container)
        _docker("rm", "-f", "-v", f"{name}-pg")
        _docker("network", "rm", name)


def test_the_rig_compose_publishes_loopback_and_the_bridge_only():
    assert published_hosts() == ["127.0.0.1", BRIDGE]


def test_a_request_runs_through_the_engine_published_on_the_bridge(rig_stack):
    stack = rig_stack
    stack.start_runner({"VETA_RUNNER_PROXY_ENGINE_URL": f"http://{BRIDGE}:{stack.port}"})
    body = {
        "goal": f"agent-write {BRIDGE} {stack.port} src/new.txt", "kind": "change", "repo": "fixture",
        "base_sha": stack.base_sha, "lead_harness": "claude", "harnesses": ["claude"], "paths": ["src/"],
        "max_runs": 5, "max_minutes": 10,
    }

    def draft():
        """Approval binds the account the runner reported, so wait for its first heartbeat."""
        status, made = stack.post("/engine/v1/requests", body, SESSION)
        assert status == 201, made
        return made if made["terms"]["accounts"]["claude"] == ds.ACCOUNT else None

    made = wait_for(draft, "a draft with the runner's account", timeout=60)
    status, approved = stack.post(f"/engine/v1/requests/{made['request_id']}/approve",
                                  {"digest": made["digest"]}, SESSION)
    assert status == 200, approved
    lead = approved["lead_run_id"]
    wait_for(lambda: stack.state(lead) in ("succeeded", "failed", "unknown"), "the run", timeout=180)
    assert stack.state(lead) == "succeeded", stack.stdout(lead)
    agent = dict(line[6:].split(" ", 1) for line in stack.stdout(lead) if line.startswith("AGENT "))
    assert json.loads(agent["status"])["body"]["run_id"] == lead
    assert json.loads(agent["engine"])["code"] == "403"

    check_id, state, receipt, _report = stack.wait_check(made["request_id"])
    assert state == "succeeded", receipt
    wait_for(lambda: stack.request_state(made["request_id"])[0] != "active", "the request to end", timeout=180)
    result = stack.get(f"/engine/v1/requests/{made['request_id']}/result")
    assert "+++ b/src/new.txt" in result["patch"]
    assert receipt["patch_sha256"] == result["patch_sha256"] == ds.sha256_hex(result["patch"])
    print(f"request state {result['state']}, reason {result['reason']}, checked {result['checked']}, "
          f"check {check_id}")
