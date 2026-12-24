"""The proxy forwards a report run's request to the web gate and refuses everything else."""
import http.server
import importlib.util
import os
import socket
import subprocess
import threading
import time
from pathlib import Path

import pytest

PROXY_PATH = Path(__file__).resolve().parent.parent / "proxy" / "proxy.py"
PASS = "-".join(("gate", "test", "pass")) + "-" + "p" * 20


def _load_proxy():
    spec = importlib.util.spec_from_file_location("veta_proxy_webgate", PROXY_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class _Gate(http.server.BaseHTTPRequestHandler):
    def _answer(self):
        self.server.seen.append((self.command, self.path, self.headers))  # names match in any case
        body = self.server.body
        self.send_response(self.server.status)
        self.send_header("Content-Type", "application/json")
        self.send_header("x-veta-status", str(self.server.status))
        self.send_header("x-veta-final-url", "http://example.test/final")
        self.send_header("Set-Cookie", "leak=1")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    do_GET = do_HEAD = _answer

    def log_message(self, *args):
        pass


def _serve(server):
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


@pytest.fixture
def gate():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _Gate)
    server.seen, server.status, server.body = [], 200, b'{"ok": true}'
    _serve(server)
    yield server
    server.shutdown()
    server.server_close()


# Set to the Rust program to run the same tests against it.
BIN = os.environ.get("VETA_PROXY_BIN")


class _RustProxy:
    def __init__(self, process):
        self.process = process

    def shutdown(self):
        self.process.kill()
        self.process.wait()

    def server_close(self):
        pass


def _start_rust(webgate_url, engine_url):
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    process = subprocess.Popen([BIN], env={
        "PROXY_BIND": "127.0.0.1", "PROXY_PORT": str(port),
        "PROXY_ALLOWED_HOSTS": "",
        "PROXY_ENGINE_URL": engine_url or "", "PROXY_WEBGATE_URL": webgate_url or "",
    })
    for _ in range(250):
        try:
            socket.create_connection(("127.0.0.1", port), timeout=1).close()
            return _RustProxy(process), port
        except OSError:
            time.sleep(0.02)
    process.kill()
    process.wait()
    pytest.fail("the proxy did not start")


def _proxy(gate=None, url=None, engine_url=None):
    webgate_url = url if url is not None else (
        f"http://127.0.0.1:{gate.server_address[1]}" if gate is not None else None
    )
    if BIN:
        return _start_rust(webgate_url, engine_url)
    module = _load_proxy()
    server = _serve(module.make_server(set(), "127.0.0.1", 0, engine_url=engine_url,
                                       webgate_url=webgate_url))
    return server, server.server_address[1]


def _send(port, raw):
    with socket.create_connection(("127.0.0.1", port), timeout=10) as conn:
        conn.sendall(raw)
        out = b""
        while True:
            try:
                chunk = conn.recv(65536)
            except ConnectionResetError:
                break
            if not chunk:
                break
            out += chunk
    return out


def _request(gate, target=None, method="GET", headers=(), body=b""):
    host, port = gate.server_address
    path = target if target is not None else "/v1/fetch?url=http%3A%2F%2Fexample.test%2F&x=1"
    lines = [f"{method} http://{host}:{port}{path} HTTP/1.1",
             f"Host: {host}:{port}", f"Authorization: Bearer {PASS}", *headers]
    if body:
        lines.append(f"Content-Length: {len(body)}")
    return ("\r\n".join(lines) + "\r\n\r\n").encode("latin-1") + body


def test_a_gate_fetch_is_forwarded_with_the_pass_query_and_headers(gate):
    server, port = _proxy(gate)
    try:
        got = _send(port, _request(gate))
    finally:
        server.shutdown()
        server.server_close()
    assert got.startswith(b"HTTP/1.1 200") and got.endswith(b'{"ok": true}')
    assert b"x-veta-status: 200" in got and b"x-veta-final-url: http://example.test/final" in got
    assert b"Set-Cookie" not in got
    assert len(gate.seen) == 1
    method, path, headers = gate.seen[0]
    assert (method, path) == ("GET", "/v1/fetch?url=http%3A%2F%2Fexample.test%2F&x=1")
    assert headers["Authorization"] == f"Bearer {PASS}"
    assert headers["Host"] == f"127.0.0.1:{gate.server_address[1]}"


def test_search_and_head_are_forwarded(gate):
    server, port = _proxy(gate)
    try:
        search = _send(port, _request(gate, "/v1/search?q=x"))
        head = _send(port, _request(gate, "/v1/fetch?url=http%3A%2F%2Fa.test", method="HEAD"))
    finally:
        server.shutdown()
        server.server_close()
    assert search.startswith(b"HTTP/1.1 200")
    assert head.startswith(b"HTTP/1.1 200")
    assert [(m, p) for m, p, _ in gate.seen] == [
        ("GET", "/v1/search?q=x"), ("HEAD", "/v1/fetch?url=http%3A%2F%2Fa.test"),
    ]


def test_a_gate_error_status_passes_through(gate):
    gate.status, gate.body = 401, b'{"error":"pass_refused"}'
    server, port = _proxy(gate)
    try:
        got = _send(port, _request(gate))
    finally:
        server.shutdown()
        server.server_close()
    assert got.startswith(b"HTTP/1.1 401") and got.endswith(b'{"error":"pass_refused"}')


@pytest.mark.parametrize("target", [
    "/v1/other", "/v1/fetch/..", "/v1/fetch/../v1/search", "/v1/fetch/x", "/engine/v1/requests",
    "/v1/fetch?url=x#frag", "/v1/%66etch?url=x",
])
def test_other_gate_paths_are_refused(gate, target):
    server, port = _proxy(gate)
    try:
        got = _send(port, _request(gate, target))
    finally:
        server.shutdown()
        server.server_close()
    assert got.startswith(b"HTTP/1.1 403") and gate.seen == []


@pytest.mark.parametrize("raw", [
    lambda g: f"GET http://127.0.0.1:{g.server_address[1] + 1}/v1/fetch?url=x HTTP/1.1\r\nHost: g\r\n\r\n".encode(),
    lambda g: f"GET https://127.0.0.1:{g.server_address[1]}/v1/fetch?url=x HTTP/1.1\r\nHost: g\r\n\r\n".encode(),
    lambda g: f"GET http://u:p@127.0.0.1:{g.server_address[1]}/v1/fetch?url=x HTTP/1.1\r\nHost: g\r\n\r\n".encode(),
    lambda g: f"GET http://localhost:{g.server_address[1]}/v1/fetch?url=x HTTP/1.1\r\nHost: g\r\n\r\n".encode(),
    lambda g: f"POST http://127.0.0.1:{g.server_address[1]}/v1/fetch?url=x HTTP/1.1\r\nHost: g\r\n\r\n".encode(),
    lambda g: b"GET /v1/fetch?url=x HTTP/1.1\r\nHost: g\r\n\r\n",
    lambda g: f"GET http://127.0.0.1:{g.server_address[1]}/v1/fetch?url=x HTTP/1.1\r\nHost: g\r\nAuthorization: Bearer a\r\nAuthorization: Bearer b\r\n\r\n".encode(),
    lambda g: f"GET http://127.0.0.1:{g.server_address[1]}/v1/fetch?url=x HTTP/1.1\r\nHost: g\r\nContent-Length: 1\r\n\r\nx".encode(),
])
def test_requests_that_are_not_a_gate_get_are_refused(gate, raw):
    server, port = _proxy(gate)
    try:
        got = _send(port, raw(gate))
    finally:
        server.shutdown()
        server.server_close()
    assert got.startswith(b"HTTP/1.1 403"), got[:80]
    assert gate.seen == []


def test_gate_request_rules_without_sockets():
    if BIN:
        pytest.skip("the rules are tested inside the Rust program")
    module = _load_proxy()
    webgate = module.parse_webgate("http://Gate.test:7819/")
    assert webgate == ("http", "gate.test", 7819, "")
    assert module.gate_request(
        b"GET http://gate.test:7819/v1/fetch?url=http%3A%2F%2Fa.test HTTP/1.1", webgate
    ) == ("GET", "/v1/fetch?url=http%3A%2F%2Fa.test")
    assert module.gate_request(b"HEAD http://gate.test:7819/v1/fetch?url=x HTTP/1.1", webgate) == (
        "HEAD", "/v1/fetch?url=x"
    )
    assert module.gate_request(b"GET http://gate.test:7819/v1/search?q=x HTTP/1.1", webgate) == (
        "GET", "/v1/search?q=x"
    )
    for line in (
        b"GET http://gate.test:7820/v1/fetch?url=x HTTP/1.1",
        b"GET http://other.test:7819/v1/fetch?url=x HTTP/1.1",
        b"GET http://gate.test:7819/agent/v1/status HTTP/1.1",
        b"GET http://user:pass@gate.test:7819/v1/fetch?url=x HTTP/1.1",
        b"GET http://gate.test:7819/v1/fetch?url=x#f HTTP/1.1",
        b"POST http://gate.test:7819/v1/fetch?url=x HTTP/1.1",
        b"GET /v1/fetch?url=x HTTP/1.1",
    ):
        assert module.gate_request(line, webgate) is None, line
    assert module.gate_request(b"GET http://gate.test:7819/v1/fetch HTTP/1.1", None) is None
    with pytest.raises(ValueError):
        module.parse_webgate("https://gate.test:7819")


def test_without_gate_settings_the_gate_is_unreachable(gate):
    server, port = _proxy(url="", engine_url="http://127.0.0.1:9")
    try:
        got = _send(port, _request(gate))
    finally:
        server.shutdown()
        server.server_close()
    assert got.startswith(b"HTTP/1.1 403") and gate.seen == []
