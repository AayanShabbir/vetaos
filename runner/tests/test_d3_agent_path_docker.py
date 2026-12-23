"""Slice D3, the Docker row of the ruling "D3, the way from a run to the engine": a real container reaches
`/agent/v1/*` through its proxy and nothing else. Needs real Docker; CI job `runner`, VETA_DOCKER_TESTS=1.

The engine listens on every interface here, because the proxy container reaches it over the Docker bridge.
"""
import json
import subprocess
import sys

import pytest

from conftest import ENGINE_DIR, Stack, _docker, _dump_diagnostics, wait_for

import dispatch_support as ds


class OpenStack(Stack):
    def start_engine(self):
        original = subprocess.Popen

        def popen(args, **kwargs):
            return original(["0.0.0.0" if a == "127.0.0.1" else a for a in args], **kwargs)

        subprocess.Popen = popen
        try:
            super().start_engine()
        finally:
            subprocess.Popen = original


@pytest.fixture
def open_stack(request, tmp_path, pg_dsn, harness_image, monkeypatch):
    gateway = _docker(
        "network", "inspect", "bridge", "--format", "{{range .IPAM.Config}}{{.Gateway}} {{end}}", check=True,
    ).stdout.split()[0]
    stack = OpenStack(tmp_path, pg_dsn, harness_image)
    stack.gateway = gateway
    monkeypatch.setenv("VETA_RUNNER_PROXY_ENGINE_URL", f"http://{gateway}:{stack.port}")
    stack.start_engine()
    try:
        yield stack
    finally:
        report = getattr(request.node, "rep_call", None)
        if report is not None and report.failed:
            _dump_diagnostics(stack)
        stack.stop_all()


def test_d3_a_container_reaches_the_agent_routes_and_nothing_else(open_stack):
    stack = open_stack
    stack.seed("d3", f"agent {stack.gateway} {stack.port}")
    stack.start_runner()
    wait_for(lambda: stack.state("d3") in ("succeeded", "failed", "unknown"), "the run to finish", timeout=120)
    assert stack.state("d3") == "succeeded", stack.stdout("d3")
    results = {}
    for line in stack.stdout("d3"):
        if line.startswith("AGENT "):
            name, value = line[6:].split(" ", 1)
            results[name] = json.loads(value)
    assert results["status"]["code"] == "200"
    assert results["status"]["body"]["run_id"] == "d3"
    for name in ("engine", "runner", "encoded", "dots", "private-http", "private-connect", "engine-connect"):
        assert results[name]["code"] == "403", (name, results[name])
    assert results["pipelined"]["statuses"] == ["200"]
    assert results["direct"]["code"] in ("unreachable", "timeout", "refused")
    printed = "\n".join(stack.stdout("d3"))
    assert "PASS-IS [secret]" in printed or "PASS-IS [pass]" in printed
    with ds.connect(stack.dsn) as conn:
        digest = conn.execute("SELECT pass_sha256 FROM engine.engine_runs WHERE run_id = 'd3'").fetchone()[0]
        stored = [r[0] for r in conn.execute(
            "SELECT payload_json FROM engine.audit_events WHERE run_id = 'd3'").fetchall()]
    words = " ".join(filter(None, stored)).replace('"', " ").split()
    assert digest and all(ds.sha256_hex(word) != digest for word in words)
