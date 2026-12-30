"""The built proxy image tunnels a listed public host on 443 and refuses an unlisted one.

Needs Docker and the public internet; the build of the image is proven by CI before this runs.
"""
import socket
import ssl
import uuid

import pytest

from conftest import _docker, wait_for
from veta_runner import lifecycle

pytestmark = pytest.mark.usefixtures("docker_ready")

LISTED = "example.com"
UNLISTED = "example.org"


def _has_public_internet():
    try:
        socket.create_connection((LISTED, 443), timeout=5).close()
    except OSError as exc:
        pytest.skip(f"no public internet: cannot reach {LISTED}:443 from this host ({exc})")


def _connect(port, host):
    conn = socket.create_connection(("127.0.0.1", port), timeout=10)
    conn.sendall(f"CONNECT {host}:443 HTTP/1.1\r\nHost: {host}:443\r\n\r\n".encode())
    head = b""
    while b"\r\n\r\n" not in head:
        chunk = conn.recv(1)
        if not chunk:
            break
        head += chunk
    return conn, head


@pytest.fixture
def proxy_port():
    _has_public_internet()
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    name = f"veta-proxy-public-{uuid.uuid4().hex[:8]}"
    cid = _docker(
        "run", "-d", "--name", name,
        "--cap-drop", "ALL", "--security-opt", "no-new-privileges",
        "--pids-limit", "128", "--memory", "128m", "--memory-swap", "128m", "--cpus", "1",
        "--user", "10001:10001",
        "-p", f"127.0.0.1:{port}:3128",
        "-e", f"PROXY_ALLOWED_HOSTS={LISTED}",
        "-e", "PROXY_PORT=3128",
        lifecycle.PROXY_IMAGE,
        check=True,
    ).stdout.strip()
    try:
        wait_for(lambda: _reachable(port), "the proxy image to listen on 3128", timeout=30)
        yield port
    finally:
        _docker("rm", "-f", cid)


def _reachable(port):
    try:
        socket.create_connection(("127.0.0.1", port), timeout=1).close()
        return True
    except OSError:
        return False


def test_a_listed_public_host_tunnels_through_the_proxy_image(proxy_port):
    conn, head = _connect(proxy_port, LISTED)
    try:
        assert head.startswith(b"HTTP/1.1 200"), head
        with ssl.create_default_context().wrap_socket(conn, server_hostname=LISTED) as tls:
            tls.sendall(f"GET / HTTP/1.1\r\nHost: {LISTED}\r\nConnection: close\r\n\r\n".encode())
            answer = b""
            while True:
                chunk = tls.recv(65536)
                if not chunk:
                    break
                answer += chunk
        assert b" 200 " in answer.split(b"\r\n", 1)[0], answer[:80]
    finally:
        conn.close()


def test_an_unlisted_public_host_gets_403_from_the_proxy_image(proxy_port):
    conn, head = _connect(proxy_port, UNLISTED)
    try:
        assert head.startswith(b"HTTP/1.1 403"), head
    finally:
        conn.close()
