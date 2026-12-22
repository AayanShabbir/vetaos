"""Proxy logic has no Docker dependency: test the allowlist and private-address refusal."""
import importlib.util
import socket
import threading
from pathlib import Path

PROXY_PATH = Path(__file__).resolve().parent.parent / "proxy" / "proxy.py"


def _load_proxy():
    spec = importlib.util.spec_from_file_location("veta_proxy_under_test", PROXY_PATH)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _connect(port, request):
    with socket.create_connection(("127.0.0.1", port), timeout=5) as conn:
        conn.sendall(request)
        return conn.makefile("rb").readline().decode("latin-1")


def test_private_address_classification():
    proxy = _load_proxy()
    for address in ("10.0.0.1", "172.17.0.1", "169.254.169.254", "192.168.1.1",
                    "127.0.0.1", "100.64.1.1", "224.0.0.1", "240.0.0.1", "0.0.0.0"):
        assert not proxy.is_public_address(address), address
    assert proxy.is_public_address("93.184.216.34")


def test_proxy_refuses_non_connect_disallowed_and_private_resolution():
    proxy = _load_proxy()
    server = proxy.make_server({"localhost", "registry.example.test"}, "127.0.0.1", 0)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    port = server.server_address[1]
    try:
        assert " 403 " in _connect(port, b"GET http://example.com/ HTTP/1.1\r\n\r\n")
        assert " 403 " in _connect(
            port, b"CONNECT example.com:443 HTTP/1.1\r\nHost: example.com:443\r\n\r\n"
        )
        # localhost is allowlisted but resolves to a private address after DNS.
        assert " 403 " in _connect(
            port, b"CONNECT localhost:443 HTTP/1.1\r\nHost: localhost:443\r\n\r\n"
        )
        assert " 403 " in _connect(
            port, b"CONNECT registry.example.test:80 HTTP/1.1\r\n\r\n"
        )
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=5)
