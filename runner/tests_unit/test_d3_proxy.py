"""Slice D3: the way from a run to the engine. Ruling "D3, the way from a run to the engine" (section 14).

The proxy of a run forwards `GET`/`POST /agent/v1/...` to one engine address that the runner gives it, and
nothing else. No Docker: the proxy runs on a loopback port against a fake engine.
"""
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
PASS = "-".join(("proxy", "test", "pass"))


def _load_proxy():
    spec = importlib.util.spec_from_file_location("veta_proxy_d3", PROXY_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


# Set to the Rust program to run the same tests against it.
BIN = os.environ.get("VETA_PROXY_BIN")


@pytest.fixture
def start():
    """start(hosts, engine_url) -> port of a proxy that is stopped after the test."""
    stops = []

    def start_rust(hosts, engine_url):
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        process = subprocess.Popen([BIN], env={
            "PROXY_BIND": "127.0.0.1", "PROXY_PORT": str(port),
            "PROXY_ALLOWED_HOSTS": ",".join(hosts), "PROXY_ENGINE_URL": engine_url or "",
        })
        stops.append(lambda: (process.kill(), process.wait()))
        for _ in range(250):
            try:
                socket.create_connection(("127.0.0.1", port), timeout=1).close()
                return port
            except OSError:
                time.sleep(0.02)
        pytest.fail("the proxy did not start")

    def start_python(hosts, engine_url):
        server = _serve(_load_proxy().make_server(hosts, "127.0.0.1", 0, engine_url=engine_url))
        stops.append(lambda: (server.shutdown(), server.server_close()))
        return server.server_address[1]

    yield start_rust if BIN else start_python
    for stop in stops:
        stop()


class _Engine(http.server.BaseHTTPRequestHandler):
    def _answer(self):
        length = int(self.headers.get("Content-Length") or 0)
        self.server.seen.append((self.command, self.path, self.headers, self.rfile.read(length)))  # names in any case
        body = b'{"ok": true}'
        self.send_response(self.server.status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Set-Cookie", "leak=1")
        self.send_header("Location", "http://10.0.0.1/elsewhere")
        self.end_headers()
        self.wfile.write(body)

    do_GET = do_POST = _answer

    def log_message(self, *args):
        pass


def _serve(server):
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


@pytest.fixture
def engine():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), _Engine)
    server.seen, server.status = [], 200
    _serve(server)
    yield server
    server.shutdown()
    server.server_close()


@pytest.fixture
def proxy(engine, start):
    return start({"127.0.0.1", "registry.example.test"}, f"http://127.0.0.1:{engine.server_address[1]}")


def _send(port, raw):
    """Send raw bytes, read until the proxy closes."""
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


def _request(method="GET", target="/agent/v1/status", headers=(), body=b""):
    lines = [f"{method} {target} HTTP/1.1", "Host: proxy:3128", f"Authorization: Bearer {PASS}", *headers]
    if body:
        lines.append(f"Content-Length: {len(body)}")
    return ("\r\n".join(lines) + "\r\n\r\n").encode("latin-1") + body


def test_agent_routes_are_forwarded_with_the_pass_and_the_body(engine, proxy, capfd):
    got = _send(proxy, _request())
    assert got.startswith(b"HTTP/1.1 200") and got.endswith(b'{"ok": true}')
    assert b"Connection: close" in got and b"Set-Cookie" not in got and b"Location" not in got
    posted = _send(proxy, _request("POST", "/agent/v1/runs/run-1/stop", body=b'{"a":1}'))
    assert posted.startswith(b"HTTP/1.1 200")
    assert [(m, p) for m, p, _, _ in engine.seen] == [
        ("GET", "/agent/v1/status"), ("POST", "/agent/v1/runs/run-1/stop")]
    assert engine.seen[0][2]["Authorization"] == f"Bearer {PASS}"
    assert engine.seen[1][3] == b'{"a":1}'
    assert engine.seen[0][2]["Host"] == f"127.0.0.1:{engine.server_address[1]}"  # never the one the run sent
    captured = capfd.readouterr()
    assert PASS not in captured.out + captured.err


def test_the_engine_status_is_passed_through(engine, proxy):
    engine.status = 429
    assert _send(proxy, _request()).startswith(b"HTTP/1.1 429")


@pytest.mark.parametrize("target", [
    "/engine/v1/requests", "/runner/v1/claim", "/health/live", "/", "/agent/v1", "/agent/v1/", "/agent/v2/status",
    "/agent/v1/../engine/v1/requests", "/agent/v1/%2e%2e/engine/v1/requests", "/agent/v1/..%2f..%2fengine",
    "/agent/v1%2fstatus", "/agent%2fv1/status", "/agent/v1/a%2Fb", "/agent/v1/%2E%2E", "/agent/v1/./status",
    "//agent/v1/status", "/agent//v1/status", "/agent/v1//status", "/agent/v1/status/..",
    "/agent/v1/status;/engine", "/agent/v1\\..\\engine", "/agent/v1/status?x=1", "/agent/v1/status#f",
    "/AGENT/v1/status", "/agent/v1/st\u00e4tus",
    "http://10.0.0.1/agent/v1/status", "http://engine/agent/v1/status", "*",
])
def test_any_other_path_is_refused_and_never_reaches_the_engine(engine, proxy, target):
    assert _send(proxy, _request(target=target)).startswith(b"HTTP/1.1 403"), target
    assert engine.seen == []


@pytest.mark.parametrize("raw", [
    _request("DELETE"), _request("PUT", body=b"x"), _request("OPTIONS"), _request("get"),
    _request("POST", headers=("Transfer-Encoding: chunked",), body=b"0\r\n\r\n"),
    _request("POST", headers=("Content-Length: 3",), body=b"abcd"),
    _request("POST", headers=("Content-Length: -1",)),
    _request("POST", headers=("Content-Length: 1x",)),
    _request("POST", headers=("Content-Length: 262145",)),
    _request(headers=("Authorization: Bearer second",)),
    _request(headers=("X-A: 1\nX-B: 2",)),
    _request(headers=("Transfer-Encoding : chunked",)),
    _request(headers=(" folded: 1",)),
    _request(headers=("X: " + "a" * 20000,)),
    b"GET /agent/v1/status\r\n\r\n",
    b"GET  /agent/v1/status HTTP/1.1\r\n\r\n",
    b"GET /agent/v1/status HTTP/1.1\n\n",
])
def test_requests_the_proxy_cannot_read_one_way_only_are_refused(engine, proxy, raw):
    got = _send(proxy, raw)
    assert got == b"" or got.startswith(b"HTTP/1.1 403"), got[:80]
    assert engine.seen == []


@pytest.mark.parametrize("second", ["/engine/v1/requests", "/agent/v1/status"])
def test_a_second_request_on_the_same_connection_does_not_get_through(engine, proxy, second):
    got = _send(proxy, _request() + _request(target=second))
    assert got.count(b"HTTP/1.1 ") == 1 and got.startswith(b"HTTP/1.1 200")
    with_body = _send(proxy, _request("POST", "/agent/v1/wait", body=b"{}") + _request(target=second))
    assert with_body.count(b"HTTP/1.1 ") == 1
    assert [p for _, p, _, _ in engine.seen] == ["/agent/v1/status", "/agent/v1/wait"]


def test_the_engine_is_no_connect_target_even_when_its_host_is_listed(engine, proxy):
    got = _send(proxy, b"CONNECT 127.0.0.1:443 HTTP/1.1\r\n\r\n")
    assert got.startswith(b"HTTP/1.1 403")


def test_connect_to_a_listed_engine_name_is_refused_before_it_is_resolved(monkeypatch, start):
    if not BIN:  # the Rust program has the same order, but its resolver cannot be replaced from here
        load = _load_proxy

        def no_resolve():
            module = load()
            monkeypatch.setattr(module, "resolve_public", lambda host: pytest.fail(f"resolved {host}"))
            return module

        monkeypatch.setitem(globals(), "_load_proxy", no_resolve)
    port = start({"engine.example.test"}, "https://Engine.example.test:8000")
    got = _send(port, b"CONNECT engine.example.test.:443 HTTP/1.1\r\n\r\n")
    assert got.startswith(b"HTTP/1.1 403")


@pytest.mark.parametrize("engine_url,status", [(None, b"403"), ("http://127.0.0.1:9", b"502")])
def test_without_an_engine_address_nothing_is_forwarded_and_a_dead_engine_is_502(start, engine_url, status):
    assert _send(start(set(), engine_url), _request()).startswith(b"HTTP/1.1 " + status)
