"""The background sweeper must be gone before the interpreter finalizes: a thread that still writes to
stderr then aborts the process (exit 134, "could not acquire lock for <stderr>")."""
import os
import subprocess
import sys
import textwrap
import threading
from pathlib import Path

from fastapi.testclient import TestClient

from veta_engine import dispatch

ENGINE = Path(__file__).resolve().parents[1]
UNREACHABLE = "host=127.0.0.1 port=1 connect_timeout=1"


def _sweepers():
    return [t for t in threading.enumerate() if t.name == "veta-dispatch-sweep" and t.is_alive()]


def test_the_sweeper_has_ended_before_the_interpreter_finalizes():
    # atexit runs last registered first: this check is registered before the engine's, so it runs after it
    code = textwrap.dedent(f"""
        import atexit, os, threading
        def check():
            alive = [t.name for t in threading.enumerate() if t.name == "veta-dispatch-sweep"]
            os.write(1, ("alive=%d\\n" % len(alive)).encode())
        atexit.register(check)
        from veta_engine import dispatch
        dispatch.start_sweeper({UNREACHABLE!r})
        dispatch.start_sweeper({UNREACHABLE!r})
    """)
    proc = subprocess.run(
        [sys.executable, "-c", code], cwd=ENGINE, capture_output=True, text=True, timeout=60,
        env={**os.environ, "PYTHONPATH": str(ENGINE)},
    )
    assert proc.returncode == 0, proc.stderr
    assert proc.stdout == "alive=0\n"


def test_app_shutdown_ends_the_sweeper(monkeypatch):
    import veta_engine.api as api

    monkeypatch.setattr(api, "dsn", UNREACHABLE)
    monkeypatch.setattr(api, "_schema_check", lambda: {}, raising=False)
    before = set(_sweepers())
    with TestClient(api.app):
        started = set(_sweepers()) - before
        assert len(started) == 1
    assert not any(t.is_alive() for t in started)
