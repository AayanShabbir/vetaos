"""A report run reaches the web gate through its proxy; a change run never does. Needs Docker."""
import hashlib
import http.server
import json
import threading

import pytest

import dispatch_support as ds
from conftest import _docker, wait_for

pytestmark = pytest.mark.usefixtures("docker_ready")


class _Gate(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        auth = self.headers.get("Authorization") or ""
        self.server.seen.append((self.path, auth))
        accepted = False
        if auth.startswith("Bearer "):
            digest = hashlib.sha256(auth[7:].encode("utf-8")).hexdigest()
            try:
                lines = self.server.passes.read_text().splitlines()
            except OSError:
                lines = []
            accepted = any(
                len(parts) == 2 and parts[1] == digest
                for parts in (line.split() for line in lines)
            )
        code, body = (200, b'{"ok": true}') if accepted else (401, b'{"error": "pass_refused"}')
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def test_a_report_run_reaches_the_gate_and_a_change_run_does_not(stack):
    passes = stack.tmp / "passes"
    original = f"other-run {'a' * 64}\n"
    passes.write_text(original)
    gate = http.server.ThreadingHTTPServer(("0.0.0.0", 0), _Gate)
    gate.seen, gate.passes = [], passes
    threading.Thread(target=gate.serve_forever, daemon=True).start()
    gateway = _docker(
        "network", "inspect", "bridge", "--format", "{{range .IPAM.Config}}{{.Gateway}} {{end}}",
        check=True,
    ).stdout.split()[0]
    url = f"http://{gateway}:{gate.server_address[1]}"
    try:
        ds.seed_run(stack.dsn, "wg-report", request_id="req-wg-report",
                    task="webgate http://example.test/", paths=(), repo="fixture",
                    base_sha=stack.base_sha)
        with ds.connect(stack.dsn) as conn:
            conn.execute(
                "UPDATE engine.requests SET kind = 'report' WHERE request_id = 'req-wg-report'"
            )
        ds.seed_run(stack.dsn, "wg-change", request_id="req-wg-change",
                    task=f"webgate_raw {url}", paths=(), repo="fixture",
                    base_sha=stack.base_sha)
        stack.start_runner(env={
            "VETA_RUNNER_WEBGATE_URL": url,
            "VETA_RUNNER_WEBGATE_PASSES": str(passes),
        })
        wait_for(lambda: stack.state("wg-report") in ("succeeded", "failed"),
                 "the report run to finish", timeout=120)
        wait_for(lambda: stack.state("wg-change") in ("succeeded", "failed"),
                 "the change run to finish", timeout=120)
        assert stack.state("wg-report") == "succeeded", stack.stdout("wg-report")
        assert stack.state("wg-change") == "succeeded", stack.stdout("wg-change")
        report = [line for line in stack.stdout("wg-report") if line.startswith("WEBGATE ")]
        change = [line for line in stack.stdout("wg-change") if line.startswith("WEBGATE_RAW ")]
        assert report, stack.stdout("wg-report")
        assert json.loads(report[0][len("WEBGATE "):])["status"] == "200", report
        assert change, stack.stdout("wg-change")
        assert json.loads(change[0][len("WEBGATE_RAW "):])["status"] == "403", change
        assert len(gate.seen) == 1, gate.seen
        path, auth = gate.seen[0]
        assert path.startswith("/v1/fetch?url=http%3A%2F%2Fexample.test")
        assert auth.startswith("Bearer ")
        assert auth[7:] not in "\n".join(stack.stdout("wg-report"))
        wait_for(lambda: passes.read_text() == original, "the gate line to be removed", timeout=30)
    finally:
        gate.shutdown()
        gate.server_close()
