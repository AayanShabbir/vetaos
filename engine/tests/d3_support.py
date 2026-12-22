"""Test helpers for slice D3 (agent routes, the `veta` command, the event stream). Postgres only."""
import contextlib
import json
import os
import shutil
import socket
import subprocess
import threading
import time
from pathlib import Path

import uvicorn

VETA = Path(__file__).resolve().parents[2] / "cli" / "veta.mjs"


def bearer(pass_text):
    return {"Authorization": f"Bearer {pass_text}"}


@contextlib.contextmanager
def live_server(app):
    """The app on a real loopback port: TestClient cannot read a stream that is still open."""
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(
        app, host="127.0.0.1", port=port, log_level="warning", timeout_graceful_shutdown=2,
    ))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    deadline = time.time() + 20
    while not server.started:
        assert time.time() < deadline and thread.is_alive(), "server did not start"
        time.sleep(0.02)
    try:
        yield f"http://127.0.0.1:{port}"
    finally:
        server.should_exit = True
        thread.join(timeout=20)


def veta(url, pass_text, tmp_path, *args):
    """Run the real `veta` command. Returns CompletedProcess."""
    node = shutil.which("node")
    assert node, "node is needed for the veta rows"
    pass_file = tmp_path / f"pass-{threading.get_ident()}"
    pass_file.write_text(pass_text)
    proc = subprocess.run(
        [node, str(VETA), *args], capture_output=True, text=True, timeout=120,
        env={"PATH": os.environ["PATH"], "VETA_URL": url, "VETA_PASS_FILE": str(pass_file)},
    )
    assert pass_text not in proc.stdout + proc.stderr
    return proc


def emit(client, run_id, *lines, runner="runner-t", kind="stdout", auth=None):
    from dispatch_support import AUTH

    return client.post(
        f"/runner/v1/runs/{run_id}/events",
        json={"runner_id": runner, "events": [{"type": kind, "data": line} for line in lines]},
        headers=auth or AUTH,
    )


def read_sse(lines, stop_after=None):
    """Parse server-sent events from an iterator of lines. Returns [(id, event, data)]."""
    out, ident, name, data = [], None, None, []
    for line in lines:
        if line.startswith(":"):
            continue
        if line == "":
            if name is not None:
                out.append((ident, name, json.loads("\n".join(data)) if data else None))
                if stop_after and len(out) >= stop_after:
                    break
            ident, name, data = None, None, []
            continue
        field, _, value = line.partition(": ")
        if field == "id":
            ident = value
        elif field == "event":
            name = value
        elif field == "data":
            data.append(value)
    return out
