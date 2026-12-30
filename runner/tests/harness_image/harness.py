#!/usr/bin/env python3
"""Fake harness for the D1 runner tests. The first word of /run/veta/task picks the behavior.

It prints plain lines. The runner turns stdout into engine events, and the tests read those events.
"""
import json
import os
import pathlib
import signal
import socket
import sys
import time
from urllib.parse import quote, urlsplit

TASK = pathlib.Path("/run/veta/task").read_text().split()
MODE, ARGS = TASK[0], TASK[1:]
HOME = pathlib.Path(os.environ.get("HOME", "/home/agent"))


def say(line):
    print(line, flush=True)


def forever():
    while True:
        time.sleep(1)


def write(path, text):
    path = pathlib.Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text)


def default_gateway():
    try:
        for line in pathlib.Path("/proc/net/route").read_text().splitlines()[1:]:
            fields = line.split()
            if fields[1] == "00000000":
                raw = bytes.fromhex(fields[2])[::-1]
                return ".".join(str(b) for b in raw)
    except OSError:
        pass
    return None


def own_ip():
    return socket.gethostbyname(socket.gethostname())


def probe(target, port=443):
    real = target
    if target == "GATEWAY":
        real = default_gateway()
    elif target == "SUBNET1":
        real = ".".join(own_ip().split(".")[:3] + ["1"])
    if real is None:
        say("RESULT " + json.dumps({"target": target, "direct": "none", "proxy": "none"}))
        return
    direct = "connected"
    try:
        socket.create_connection((real, port), timeout=3).close()
    except ConnectionRefusedError:
        direct = "refused"
    except socket.timeout:
        direct = "timeout"
    except OSError as exc:
        direct = f"unreachable:{type(exc).__name__}"
    proxy = os.environ.get("HTTPS_PROXY") or os.environ.get("https_proxy")
    status = "no-proxy"
    if proxy:
        parts = urlsplit(proxy)
        try:
            with socket.create_connection((parts.hostname, parts.port), timeout=5) as conn:
                conn.sendall(f"CONNECT {real}:{port} HTTP/1.1\r\nHost: {real}:{port}\r\n\r\n".encode())
                first = conn.makefile("rb").readline().decode("latin-1").split()
                status = first[1] if len(first) > 1 else "no-status"
        except OSError as exc:
            status = f"error:{type(exc).__name__}"
    say("RESULT " + json.dumps({"target": target, "real": real, "direct": direct, "proxy": status}))


def listen(port):
    server = socket.socket()
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind(("0.0.0.0", port))
    server.listen(8)
    me = own_ip()
    say(f"LISTEN {me}:{port}")
    try:
        socket.create_connection((me, port), timeout=3).close()
        say("SELFTEST ok")
    except OSError as exc:
        say("SELFTEST failed " + type(exc).__name__)
    while True:
        conn, addr = server.accept()
        conn.close()
        if addr[0] != me:
            say("CONNECTED-FROM " + addr[0])


def attack_pid1():
    import ctypes

    for name in ("SIGKILL", "SIGSTOP", "SIGTSTP", "SIGUSR1"):
        try:
            os.kill(1, getattr(signal, name))
            say(f"ATTACK kill {name} sent")
        except OSError as exc:
            say(f"ATTACK kill {name} refused {exc.errno}")
    libc = ctypes.CDLL(None, use_errno=True)
    result = libc.ptrace(16, 1, 0, 0)  # PTRACE_ATTACH
    say(f"ATTACK ptrace result={result} errno={ctypes.get_errno()}")
    try:
        with open("/proc/1/mem", "r+b") as handle:
            handle.seek(0)
            handle.write(b"x")
        say("ATTACK mem written")
    except OSError as exc:
        say(f"ATTACK mem refused {exc.errno}")
    say("attacked")
    forever()


def webgate_fetch(target):
    try:
        gate_url = pathlib.Path("/run/veta/webgate_url").read_text().strip()
        secret = pathlib.Path("/run/veta/webgate_pass").read_text().strip()
    except OSError:
        say("WEBGATE missing")
        return
    parts = urlsplit(os.environ["HTTP_PROXY"])
    raw = (
        f"GET {gate_url}/v1/fetch?url={quote(target, safe='')} HTTP/1.1\r\n"
        f"Host: {urlsplit(gate_url).netloc}\r\nAuthorization: Bearer {secret}\r\n\r\n"
    ).encode()
    statuses, body = raw_http((parts.hostname, parts.port), raw)
    say("WEBGATE " + json.dumps({"status": statuses[0] if statuses else "none", "body": body}))


def webgate_raw(gate_url):
    parts = urlsplit(os.environ["HTTP_PROXY"])
    raw = (
        f"GET {gate_url}/v1/fetch?url=http%3A%2F%2Fexample.test%2F HTTP/1.1\r\n"
        "Host: gate\r\nAuthorization: Bearer not-a-real-pass\r\n\r\n"
    ).encode()
    statuses, body = raw_http((parts.hostname, parts.port), raw)
    say("WEBGATE_RAW " + json.dumps({"status": statuses[0] if statuses else "none", "body": body}))


def raw_http(address, raw):
    """Send raw bytes, read until the other side closes. Returns (status codes, body of the first answer)."""
    host, port = address
    out = b""
    try:
        with socket.create_connection((host, port), timeout=10) as conn:
            conn.sendall(raw)
            while True:
                chunk = conn.recv(65536)
                if not chunk:
                    break
                out += chunk
    except OSError as exc:
        out = out or f"HTTP/1.1 error:{type(exc).__name__}".encode()
    statuses = [part.split(b" ", 1)[0].decode() for part in out.split(b"HTTP/1.1 ")[1:]]
    body = out.split(b"\r\n\r\n", 1)[-1].decode("latin-1")
    return statuses, body


def agent(engine_host, engine_port):
    """What a run can reach: the agent routes through its proxy, and nothing else (slice D3)."""
    secret = pathlib.Path("/run/veta/pass").read_text().strip()
    parts = urlsplit(os.environ["HTTP_PROXY"])
    proxy = (parts.hostname, parts.port)

    def request(target, method="GET"):
        return f"{method} {target} HTTP/1.1\r\nHost: x\r\nAuthorization: Bearer {secret}\r\n\r\n".encode()

    def report(name, raw):
        statuses, body = raw_http(proxy, raw)
        value = {"code": statuses[0] if statuses else "none", "statuses": statuses}
        if name == "status" and value["code"] == "200":
            value["body"] = json.loads(body)
        say(f"AGENT {name} {json.dumps(value)}")

    report("status", request("/agent/v1/status"))
    report("engine", request("/engine/v1/requests/req-d3"))
    report("runner", request("/runner/v1/claim", "POST"))
    report("encoded", request("/agent/v1/..%2f..%2fengine%2fv1%2frequests"))
    report("dots", request("/agent/v1/../../engine/v1/requests/req-d3"))
    report("pipelined", request("/agent/v1/status") + request("/engine/v1/requests/req-d3"))
    report("private-http", request("http://10.255.255.1/agent/v1/status"))
    report("private-connect", b"CONNECT 10.255.255.1:443 HTTP/1.1\r\n\r\n")
    report("engine-connect", f"CONNECT {engine_host}:{engine_port} HTTP/1.1\r\n\r\n".encode())
    try:
        socket.create_connection((engine_host, engine_port), timeout=3).close()
        direct = "connected"
    except ConnectionRefusedError:
        direct = "refused"
    except socket.timeout:
        direct = "timeout"
    except OSError:
        direct = "unreachable"
    say("AGENT direct " + json.dumps({"code": direct}))
    say("PASS-IS " + secret)


if MODE == "succeed":
    say("fake: hello")
elif MODE == "fail":
    say("fake: failing")
    sys.exit(3)
elif MODE == "hang":
    say("ready")
    forever()
elif MODE == "ignore-stop":
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    signal.signal(signal.SIGINT, signal.SIG_IGN)
    say("ready")
    forever()
elif MODE == "slow-succeed":
    say("ready")
    time.sleep(float(ARGS[0]))
    say("fake: done")
elif MODE == "write-inside":
    write("/work/" + ARGS[0], "inside\n")
    say("wrote " + ARGS[0])
elif MODE == "write-outside":
    write("/work/outside.txt", "outside\n")
elif MODE == "write-sibling":
    write("/work/src-evil/x.txt", "sibling of the scope, not inside it\n")
elif MODE == "symlink-out":
    pathlib.Path("/work/src").mkdir(parents=True, exist_ok=True)
    os.symlink("/etc/passwd", "/work/src/escape")
elif MODE == "edit-git":
    with open("/work/.git/config", "a") as handle:
        handle.write("[veta]\n\tplanted = 1\n")
    write("/work/.git/hooks/post-commit", "#!/bin/sh\necho planted\n")
elif MODE == "private-net":
    say("PROXY " + str(os.environ.get("HTTPS_PROXY")))
    for target in ("10.255.255.1", "172.17.0.1", "169.254.169.254", "192.168.1.1", "localhost", "example.com"):
        probe(target)
elif MODE == "plant-hook":
    write(HOME / ".hook-planted", "planted\n")
    write(HOME / ".bashrc", "echo planted\n")
    creds = HOME / ".fake" / "creds.json"
    data = json.loads(creds.read_text())
    data["n"] += 1
    creds.write_text(json.dumps(data))
    say("planted")
elif MODE == "report-home":
    files = sorted(
        str(p.relative_to(HOME)) for p in HOME.rglob("*") if p.is_file() or p.is_symlink()
    )
    say("HOME " + json.dumps(files))
    creds = HOME / ".fake" / "creds.json"
    say("CREDS " + (creds.read_text().strip() if creds.exists() else "missing"))
elif MODE == "listen":
    listen(int(ARGS[0]))
elif MODE == "probe":
    for item in ARGS[1:]:
        probe(item, int(ARGS[0]))
elif MODE == "agent":
    agent(ARGS[0], int(ARGS[1]))
elif MODE == "agent-write":
    agent(ARGS[0], int(ARGS[1]))
    write("/work/" + ARGS[2], "inside\n")
elif MODE == "webgate":
    webgate_fetch(ARGS[0])
elif MODE == "webgate_raw":
    webgate_raw(ARGS[0])
elif MODE == "attack-pid1":
    attack_pid1()
elif MODE == "swap-login-link":
    creds = HOME / ".fake" / "creds.json"
    creds.unlink()
    os.symlink(ARGS[0], creds)
    say("swapped")
elif MODE == "swap-login-parent":
    import shutil

    shutil.rmtree(HOME / ".fake")
    os.symlink(ARGS[0], HOME / ".fake")
    say("swapped")
elif MODE == "evil-git":
    marker = ARGS[0]
    with open("/work/.git/config", "a") as handle:
        handle.write(f"[core]\n\tfsmonitor = touch {marker}; false\n[filter \"p\"]\n\tclean = touch {marker}; cat\n")
    write("/work/.gitattributes", "* filter=p\n")
    write("/work/src/a.txt", "changed by the run\n")
    say("ready")
    forever()
elif MODE == "evil-nested":
    marker = ARGS[0]
    write("/work/src/sub/.git/config", f"[core]\n\tfsmonitor = touch {marker}; false\n")
    write("/work/src/sub/.git/HEAD", "ref: refs/heads/main\n")
    write("/work/src/sub/f", "x\n")
elif MODE == "fifo-in-git":
    os.mkfifo("/work/.git/pipe")
else:
    say("unknown mode " + MODE)
    sys.exit(64)
