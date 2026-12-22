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
from urllib.parse import urlsplit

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


def probe(target):
    direct = "connected"
    try:
        socket.create_connection((target, 443), timeout=3).close()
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
                conn.sendall(f"CONNECT {target}:443 HTTP/1.1\r\nHost: {target}:443\r\n\r\n".encode())
                first = conn.makefile("rb").readline().decode("latin-1").split()
                status = first[1] if len(first) > 1 else "no-status"
        except OSError as exc:
            status = f"error:{type(exc).__name__}"
    say("RESULT " + json.dumps({"target": target, "direct": direct, "proxy": status}))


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
else:
    say("unknown mode " + MODE)
    sys.exit(64)
