#!/usr/bin/env python3
"""Minimal forward proxy for one run: CONNECT to allowlisted hosts on port 443 only.

Every other request gets HTTP 403. A host is resolved first, and the CONNECT is refused
if any resolved address is private, loopback, link-local, CGNAT, multicast or reserved.
"""
import ipaddress
import os
import select
import socket
import socketserver

MAX_HEADER_BYTES = 16384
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


class Handler(socketserver.BaseRequestHandler):
    def _reply(self, code: int) -> None:
        reason = {403: "Forbidden", 502: "Bad Gateway"}.get(code, "Forbidden")
        try:
            self.request.sendall(
                f"HTTP/1.1 {code} {reason}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".encode()
            )
        except OSError:
            pass

    def handle(self) -> None:
        conn = self.request
        try:
            conn.settimeout(10)
        except OSError:
            return
        data = b""
        while b"\r\n\r\n" not in data and len(data) < MAX_HEADER_BYTES:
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
            self._reply(403)
            return
        authority = parts[1]
        host, sep, port = authority.rpartition(":")
        if not sep or not host or port != "443":
            self._reply(403)
            return
        host = normalize_host(host)
        if host not in self.server.allowed_hosts:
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


def make_server(allowed_hosts, host: str = "0.0.0.0", port: int = 3128) -> ProxyServer:
    server = ProxyServer((host, port), Handler)
    server.allowed_hosts = {normalize_host(item) for item in allowed_hosts}
    return server


def main() -> None:
    port = int(os.environ.get("PROXY_PORT", "3128"))
    server = make_server(allowed_hosts_from_env(), "0.0.0.0", port)
    try:
        server.serve_forever()
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
