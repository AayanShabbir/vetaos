#!/usr/bin/env python3
"""Minimal proxy for one run: CONNECT to allowlisted hosts on port 443, and the engine's agent routes.

A host is resolved first, and the CONNECT is refused if any resolved address is private, loopback,
link-local, CGNAT, multicast or reserved.

`GET` and `POST` on `/agent/v1/...` go to the one engine address in PROXY_ENGINE_URL, which the runner
sets. The path is not normalized: only a path that is already plain is accepted, so there is nothing
that the proxy and the engine could read differently. One request per connection. Everything else gets
HTTP 403. Nothing of a request is logged.
"""
import http.client
import ipaddress
import os
import re
import select
import socket
import socketserver
import ssl
import time
from urllib.parse import urlsplit

MAX_HEADER_BYTES = 16384
MAX_BODY_BYTES = 262144  # the engine's own request limit
MAX_ANSWER_BYTES = 8 * 1024 * 1024
ENGINE_TIMEOUT = 30
# no dot, no percent, no backslash, no empty segment, no query
REQUEST_LINE = re.compile(rb"(GET|POST) (/agent/v1(?:/[A-Za-z0-9_-]+)+) HTTP/1\.[01]")
GATE_LINE = re.compile(rb"(GET|HEAD) (\S+) HTTP/1\.[01]")
HEADER_LINE = re.compile(rb"([!#$%&'*+.^_`|~0-9A-Za-z-]+):[ \t]*([\t\x20-\x7e\x80-\xff]*)")
BLOCKED_NETWORKS = [
    ipaddress.ip_network(cidr)
    for cidr in (
        "0.0.0.0/8",
        "10.0.0.0/8",
        "100.64.0.0/10",
        "127.0.0.0/8",
        "169.254.0.0/16",
        "172.16.0.0/12",
        "192.0.0.0/24",
        "192.0.2.0/24",
        "192.168.0.0/16",
        "198.18.0.0/15",
        "198.51.100.0/24",
        "203.0.113.0/24",
        "224.0.0.0/4",
        "240.0.0.0/4",
        "::1/128",
        "fc00::/7",
        "fe80::/10",
        "ff00::/8",
        "2001:db8::/32",
    )
]


def normalize_host(host: str) -> str:
    return host.strip().strip("[]").rstrip(".").lower()


def allowed_hosts_from_env() -> set:
    raw = os.environ.get("PROXY_ALLOWED_HOSTS", "")
    return {normalize_host(item) for item in raw.split(",") if item.strip()}


def is_public_address(address: str) -> bool:
    try:
        ip = ipaddress.ip_address(address)
    except ValueError:
        return False
    if ip.version == 6 and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    if (
        not ip.is_global
        or ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
    ):
        return False
    for network in BLOCKED_NETWORKS:
        if network.version == ip.version and ip in network:
            return False
    return True


def resolve_public(host: str):
    try:
        infos = socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)
    except OSError:
        return []
    resolved = []
    for family, socktype, proto, _canonname, sockaddr in infos:
        if not is_public_address(sockaddr[0]):
            return []
        resolved.append((family, socktype, proto, sockaddr))
    return resolved


def gate_request(line: bytes, webgate):
    """(method, path and query) of an HTTP-proxy request for the gate's routes, or None."""
    if webgate is None:
        return None
    match = GATE_LINE.fullmatch(line)
    if match is None:
        return None
    method = match.group(1).decode()
    raw = match.group(2).decode("latin-1")
    if any(ord(ch) < 0x21 or ord(ch) > 0x7E for ch in raw):
        return None
    try:
        parts = urlsplit(raw)
        port = parts.port or 80
    except ValueError:
        return None
    scheme, host, expected_port, base = webgate
    if (
        parts.scheme != scheme
        or not parts.hostname
        or parts.username is not None
        or parts.password is not None
        or parts.fragment
        or parts.hostname.lower() != host
        or port != expected_port
        or parts.path not in (base + "/v1/fetch", base + "/v1/search")
    ):
        return None
    target = parts.path + (("?" + parts.query) if parts.query else "")
    return method, target


def parse_webgate(url):
    """(scheme, lower host, port, base path) of the gate as the proxy reaches it, or None."""
    if not url:
        return None
    parts = urlsplit(url)
    if (
        parts.scheme != "http"
        or not parts.hostname
        or parts.username is not None
        or parts.password is not None
    ):
        raise ValueError("PROXY_WEBGATE_URL must be an http address")
    return parts.scheme, parts.hostname.lower(), parts.port or 80, parts.path.rstrip("/")


class Handler(socketserver.BaseRequestHandler):
    def _reply(self, code: int) -> None:
        self._answer(code, b"", None)

    def _answer(self, code: int, body: bytes, content_type, extra=()) -> None:
        head = f"HTTP/1.1 {code} {http.client.responses.get(code, 'Unknown')}\r\n"
        if content_type:
            head += f"Content-Type: {content_type}\r\n"
        for name, value in extra:
            if value is not None and not any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in value):
                head += f"{name}: {value}\r\n"
        head += f"Content-Length: {len(body)}\r\nConnection: close\r\n\r\n"
        try:
            self.request.sendall(head.encode("latin-1") + body)
            # Say "done", then swallow what the client still sends: closing on unread bytes would
            # reset the connection and lose the answer. Those bytes are never acted on.
            self.request.shutdown(socket.SHUT_WR)
            self.request.settimeout(1)
            end = time.monotonic() + 2
            while time.monotonic() < end and self.request.recv(65536):
                pass
        except OSError:
            pass

    def _relay(self, data: bytes) -> None:
        """Forward one request for /agent/v1/ to the engine, a gate request to the gate, or refuse it."""
        head, separator, body = data.partition(b"\r\n\r\n")
        lines = head.split(b"\r\n")
        engine_line = REQUEST_LINE.fullmatch(lines[0])
        gate = gate_request(lines[0], self.server.webgate) if engine_line is None else None
        fields = [HEADER_LINE.fullmatch(item) for item in lines[1:]]
        if not separator or not all(fields) or (engine_line is None and gate is None):
            self._reply(403)
            return
        if engine_line is not None:
            if self.server.engine is None:
                self._reply(403)
                return
            scheme, host, port, base = self.server.engine
            method = engine_line.group(1).decode()
            target = base + engine_line.group(2).decode()
            route = "engine"
        else:
            scheme, host, port, base = self.server.webgate
            method, target = gate
            route = "gate"
        headers = {}
        for field in fields:
            headers.setdefault(field.group(1).lower(), []).append(field.group(2).strip())
        lengths = headers.get(b"content-length", [b"0"])
        authorization = headers.get(b"authorization", [])
        if (
            b"transfer-encoding" in headers
            or len(lengths) != 1
            or not re.fullmatch(rb"[0-9]{1,7}", lengths[0])
            or int(lengths[0]) > MAX_BODY_BYTES
            or len(authorization) > 1
            or (method in ("GET", "HEAD") and int(lengths[0]))
        ):
            self._reply(403)
            return
        length = int(lengths[0])
        while len(body) < length:
            try:
                chunk = self.request.recv(min(65536, length - len(body)))
            except OSError:
                return
            if not chunk:
                return
            body += chunk
        body = body[:length]  # anything after it is a second request, and is dropped

        if route == "gate":
            upstream = http.client.HTTPConnection(host, port, timeout=ENGINE_TIMEOUT)
            try:
                upstream.putrequest(method, target, skip_accept_encoding=True)
                upstream.putheader("Connection", "close")
                if authorization:
                    upstream.putheader("Authorization", authorization[0])
                upstream.endheaders(None)
                response = upstream.getresponse()
                answer = response.read(MAX_ANSWER_BYTES + 1)
                status, content_type = response.status, response.getheader("Content-Type")
                extra = [
                    (name, response.getheader(name))
                    for name in ("x-veta-status", "x-veta-final-url")
                    if response.getheader(name) is not None
                ]
            except (OSError, http.client.HTTPException, ValueError):
                self._reply(502)
                return
            finally:
                upstream.close()
            if len(answer) > MAX_ANSWER_BYTES:
                self._reply(502)
                return
            self._answer(status, answer, content_type, extra)
            return

        if scheme == "https":
            upstream = http.client.HTTPSConnection(
                host, port, timeout=ENGINE_TIMEOUT, context=ssl.create_default_context()
            )
        else:
            upstream = http.client.HTTPConnection(host, port, timeout=ENGINE_TIMEOUT)
        try:
            upstream.putrequest(method, target, skip_accept_encoding=True)
            upstream.putheader("Connection", "close")
            if authorization:
                upstream.putheader("Authorization", authorization[0])
            if method == "POST":
                upstream.putheader("Content-Type", "application/json")
                upstream.putheader("Content-Length", str(length))
            upstream.endheaders(body if method == "POST" else None)
            response = upstream.getresponse()
            answer = response.read(MAX_ANSWER_BYTES + 1)
            status, content_type = response.status, response.getheader("Content-Type")
        except (OSError, http.client.HTTPException, ValueError):
            self._reply(502)
            return
        finally:
            upstream.close()
        if len(answer) > MAX_ANSWER_BYTES:
            self._reply(502)
            return
        self._answer(status, answer, content_type)

    def handle(self) -> None:
        conn = self.request
        try:
            conn.settimeout(10)
        except OSError:
            return
        data = b""
        # a bare blank line ends the read too: it is refused below instead of waited for
        while b"\r\n\r\n" not in data and b"\n\n" not in data and len(data) < MAX_HEADER_BYTES:
            try:
                chunk = conn.recv(4096)
            except OSError:
                return
            if not chunk:
                break
            data += chunk
        if not data:
            return
        first_line = data.split(b"\r\n", 1)[0].decode("latin-1", "replace")
        parts = first_line.split()
        if len(parts) < 3 or parts[0].upper() != "CONNECT":
            if len(data.partition(b"\r\n\r\n")[0]) >= MAX_HEADER_BYTES:
                self._reply(403)
            else:
                self._relay(data)
            return
        authority = parts[1]
        host, sep, port = authority.rpartition(":")
        if not sep or not host or port != "443":
            self._reply(403)
            return
        host = normalize_host(host)
        # the engine is reached only through the path rule above, never through a tunnel
        if host not in self.server.allowed_hosts or host == self.server.engine_host:
            self._reply(403)
            return
        candidates = resolve_public(host)
        if not candidates:
            self._reply(403)
            return
        upstream = None
        for family, socktype, proto, sockaddr in candidates:
            try:
                candidate = socket.socket(family, socktype, proto)
                candidate.settimeout(10)
                candidate.connect(sockaddr)
                upstream = candidate
                break
            except OSError:
                try:
                    candidate.close()
                except OSError:
                    pass
        if upstream is None:
            self._reply(502)
            return
        try:
            conn.sendall(b"HTTP/1.1 200 Connection Established\r\n\r\n")
        except OSError:
            upstream.close()
            return
        try:
            conn.settimeout(None)
            upstream.settimeout(None)
            peers = {conn: upstream, upstream: conn}
            while True:
                readable, _, _ = select.select([conn, upstream], [], [], 300)
                if not readable:
                    break
                for source in readable:
                    try:
                        payload = source.recv(65536)
                    except OSError:
                        payload = b""
                    if not payload:
                        return
                    try:
                        peers[source].sendall(payload)
                    except OSError:
                        return
        finally:
            try:
                upstream.close()
            except OSError:
                pass


class ProxyServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def parse_engine(url):
    """(scheme, host, port, base path) of the engine, or None when there is no address."""
    if not url:
        return None
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise ValueError("PROXY_ENGINE_URL must be an http or https address")
    port = parts.port or (443 if parts.scheme == "https" else 80)
    return parts.scheme, parts.hostname, port, parts.path.rstrip("/")


def make_server(
    allowed_hosts, host: str = "0.0.0.0", port: int = 3128, engine_url=None, webgate_url=None
) -> ProxyServer:
    engine = parse_engine(engine_url)
    server = ProxyServer((host, port), Handler)
    server.allowed_hosts = {normalize_host(item) for item in allowed_hosts}
    server.engine = engine
    server.engine_host = normalize_host(engine[1]) if engine else None
    server.webgate = parse_webgate(webgate_url)
    return server


def main() -> None:
    port = int(os.environ.get("PROXY_PORT", "3128"))
    server = make_server(
        allowed_hosts_from_env(), "0.0.0.0", port, os.environ.get("PROXY_ENGINE_URL"),
        os.environ.get("PROXY_WEBGATE_URL"),
    )
    try:
        server.serve_forever()
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
