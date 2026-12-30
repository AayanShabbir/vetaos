"""Fixtures for the D1 runner tests: real Postgres, real engine process, real runner process, real Docker.

Runner configuration (decided in the D1 brief, binding for the builder). The runner is started as
`python -m veta_runner` with cwd `runner/` and these variables:
  VETA_ENGINE_URL            http://127.0.0.1:<port>
  VETA_RUNNER_TOKEN          bearer token of the runner routes
  VETA_RUNNER_MODULES_DIR    <dir>/<harness>/module.toml (version, image, command, [limits] memory,
                             [login] credential_file + account_field, [network] hosts)
  VETA_RUNNER_STATE_DIR      <dir>/creds/<harness>/<credential_file>  the stored login
                             <dir>/evidence/<run_id>/                  what a killed run wrote
  VETA_RUNNER_REPO_BASE      a run's code comes from <base>/<repo>
  VETA_RUNNER_HEARTBEAT_S    seconds between heartbeats (default 2)
  VETA_RUNNER_CLAIM_S        seconds between claim calls when idle (default 1)
The runner id is new at every process start. Containers and networks carry the label
vetaos.run_id=<run id>; the harness container also has vetaos.role=harness, the proxy vetaos.role=proxy.
The task text and the pass are files in /run/veta/ inside the container (task, pass). A report run
with the gate configured also has webgate_url and webgate_pass there, and its proxy can reach the gate.
"""
import hashlib
import json
import os
import shutil
import signal
import socket
import subprocess
import sys
import time
import urllib.request
import uuid
from pathlib import Path

import pytest

HERE = Path(__file__).resolve().parent
RUNNER_DIR = HERE.parent
ENGINE_DIR = RUNNER_DIR.parent / "engine"
sys.path.insert(0, str(ENGINE_DIR / "tests"))

import dispatch_support as ds  # noqa: E402

PG_BIN = os.environ.get("PG_BIN", "/opt/homebrew/bin")
IMAGE_TAG = "veta-fake-harness:test"


def _docker(*args, check=False, timeout=120):
    return subprocess.run(
        ["docker", *args], capture_output=True, text=True, timeout=timeout, check=check
    )


def _docker_up():
    try:
        return _docker("info", timeout=30).returncode == 0
    except (OSError, subprocess.TimeoutExpired):
        return False


@pytest.fixture(scope="session")
def docker_ready():
    if _docker_up():
        return
    if os.environ.get("VETA_DOCKER_TESTS") == "1":
        pytest.fail("VETA_DOCKER_TESTS=1 but Docker is not available")
    pytest.skip("Docker is not available here; these rows run in the CI job `runner` (VETA_DOCKER_TESTS=1)")


@pytest.fixture(scope="session")
def harness_image(docker_ready):
    _docker("build", "-q", "-t", IMAGE_TAG, str(HERE / "harness_image"), check=True, timeout=600)
    return _docker("image", "inspect", "--format", "{{.Id}}", IMAGE_TAG, check=True).stdout.strip()


def _free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


@pytest.fixture(scope="module")
def pg_cluster(tmp_path_factory):
    port = os.environ.get("VETA_TEST_PG_PORT")
    if port:  # a throwaway server already up on loopback, trusting user postgres (a host with no initdb)
        yield int(port)
        return
    initdb, pg_ctl = os.path.join(PG_BIN, "initdb"), os.path.join(PG_BIN, "pg_ctl")
    if not (os.path.exists(initdb) and os.path.exists(pg_ctl)):
        pytest.fail(f"Postgres binaries not found in {PG_BIN}")
    base = tmp_path_factory.mktemp("pg_cluster")
    data, log = base / "data", base / "postgres.log"
    env = {**os.environ, "LC_ALL": "C", "LANG": "C"}
    subprocess.run([initdb, "-D", str(data), "-U", "postgres", "-A", "trust", "--no-sync", "-E", "UTF8"],
                   check=True, capture_output=True, text=True, env=env)
    port = _free_port()
    subprocess.run([pg_ctl, "-D", str(data), "-l", str(log), "-o",
                    f"-p {port} -h 127.0.0.1 -c unix_socket_directories=", "-w", "-t", "30", "start"],
                   check=True, capture_output=True, text=True, env=env)
    try:
        yield port
    finally:
        # "immediate" leaves shared memory blocks behind on macOS
        stop = [pg_ctl, "-D", str(data), "-w", "stop", "-m"]
        if subprocess.run(stop + ["fast"], capture_output=True).returncode != 0:
            subprocess.run(stop + ["immediate"], capture_output=True)


@pytest.fixture
def pg_dsn(pg_cluster):
    import psycopg

    name = f"veta_{uuid.uuid4().hex[:12]}"
    admin = f"postgresql://postgres@127.0.0.1:{pg_cluster}/postgres"
    with psycopg.connect(admin, autocommit=True) as conn:
        conn.execute(f'CREATE DATABASE "{name}"')
    yield f"postgresql://postgres@127.0.0.1:{pg_cluster}/{name}"
    with psycopg.connect(admin, autocommit=True) as conn:
        conn.execute(f'DROP DATABASE IF EXISTS "{name}" WITH (FORCE)')


def wait_for(check, what, timeout=90, every=0.5):
    deadline = time.time() + timeout
    last = None
    while time.time() < deadline:
        last = check()
        if last:
            return last
        time.sleep(every)
    raise AssertionError(f"timed out after {timeout}s waiting for {what}; last value: {last!r}")


def runner_label(state_dir):
    """Written out, not imported: the Rust runner must label what it creates the same way."""
    return "vetaos.runner=" + hashlib.sha256(str(state_dir.resolve()).encode()).hexdigest()[:16]


class Stack:
    """Postgres + engine process + runner process + a git repo + a module folder."""

    def __init__(self, tmp_path, dsn, image_id):
        self.dsn = dsn
        self.tmp = tmp_path
        self.port = _free_port()
        self.url = f"http://127.0.0.1:{self.port}"
        self.engine = None
        self.runner = None
        self.procs = []
        self.state_dir = tmp_path / "state"
        self.modules = tmp_path / "modules"
        self.repo_base = tmp_path / "repos"
        for d in (self.state_dir, self.repo_base, self.modules / "fake"):
            d.mkdir(parents=True)
        self.image_id = image_id
        self.write_module()
        creds = self.state_dir / "creds" / "fake" / ".fake" / "creds.json"
        creds.parent.mkdir(parents=True)
        creds.write_text(json.dumps({"account": ds.ACCOUNT, "n": 0}))
        self.creds = creds
        self.base_sha = self._make_repo()

    def write_module(self, image=None, account_field="account"):
        """(Re)write modules/fake/module.toml. account_field=None leaves the key out."""
        login = '[login]\ncredential_file = ".fake/creds.json"\n'
        if account_field:
            login += f'account_field = "{account_field}"\n'
        (self.modules / "fake" / "module.toml").write_text(
            f'version = "test-1"\nimage = "{image or self.image_id}"\n'
            'command = ["python", "/opt/fake/harness.py"]\n\n'
            '[limits]\nmemory = "256m"\n\n' + login + '\n'
            '[network]\nhosts = ["registry.example.test"]\n'
        )

    def _make_repo(self):
        repo = self.repo_base / "fixture"
        repo.mkdir()
        git = ["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid"]
        subprocess.run([*git, "init", "-q", "-b", "main", str(repo)], check=True)
        (repo / "src").mkdir()
        (repo / "src" / "a.txt").write_text("a\n")
        (repo / "README.md").write_text("fixture\n")
        subprocess.run([*git, "-C", str(repo), "add", "."], check=True)
        subprocess.run([*git, "-C", str(repo), "commit", "-q", "-m", "base"], check=True)
        return subprocess.run(["git", "-C", str(repo), "rev-parse", "HEAD"], check=True,
                              capture_output=True, text=True).stdout.strip()

    # processes
    def _env(self, extra):
        env = {k: v for k, v in os.environ.items()
               if k not in ("VETA_ENGINE_DB", "VETA_ENGINE_LEDGER_DB", "VETA_ENGINE_DSN", "PYTHONPATH")}
        env.update(extra)
        return env

    def start_engine(self):
        self.engine = subprocess.Popen(
            [sys.executable, "-m", "uvicorn", "veta_engine.api:app", "--host", "127.0.0.1",
             "--port", str(self.port)],
            cwd=ENGINE_DIR,
            env=self._env({"VETA_ENGINE_DSN": self.dsn, "VETA_RUNNER_TOKEN": ds.RUNNER_TOKEN}),
            stdout=open(self.tmp / "engine.log", "ab"), stderr=subprocess.STDOUT,
        )
        self.procs.append(self.engine)

        def ready():
            if self.engine.poll() is not None:
                raise AssertionError(f"engine exited with {self.engine.returncode}")
            try:
                with urllib.request.urlopen(f"{self.url}/health/ready", timeout=1) as r:
                    return r.status == 200
            except Exception:
                return False

        wait_for(ready, "engine ready", timeout=60)

    def kill_engine(self):
        self.engine.kill()
        self.engine.wait(timeout=10)

    def start_runner(self, env=None):
        runner_env = {
            "VETA_ENGINE_URL": self.url,
            "VETA_RUNNER_TOKEN": ds.RUNNER_TOKEN,
            "VETA_RUNNER_MODULES_DIR": str(self.modules),
            "VETA_RUNNER_STATE_DIR": str(self.state_dir),
            "VETA_RUNNER_REPO_BASE": str(self.repo_base),
            "VETA_RUNNER_HEARTBEAT_S": "1",
            "VETA_RUNNER_CLAIM_S": "0.5",
        }
        runner_env.update(env or {})
        binary = os.environ.get("VETA_RUNNER_BIN")
        command = [binary] if binary else [sys.executable, "-m", "veta_runner"]
        self.runner = subprocess.Popen(
            command,
            cwd=RUNNER_DIR,
            env=self._env(runner_env),
            stdout=open(self.tmp / "runner.log", "ab"), stderr=subprocess.STDOUT,
        )
        self.procs.append(self.runner)
        return self.runner

    def kill_runner(self):
        self.runner.send_signal(signal.SIGKILL)
        self.runner.wait(timeout=10)

    # data
    def seed(self, run_id, task, paths=("src/",), deadline_seconds=300, accounts=None):
        ds.seed_run(self.dsn, run_id, request_id=f"req-{run_id}", task=task, paths=paths,
                    repo="fixture", base_sha=self.base_sha, deadline_seconds=deadline_seconds,
                    accounts=accounts)

    def state(self, run_id):
        return ds.run_row(self.dsn, run_id)[0]

    def row(self, run_id, columns):
        return ds.run_row(self.dsn, run_id, columns)

    def events(self, run_id, event_type):
        with ds.connect(self.dsn) as conn:
            rows = conn.execute(
                "SELECT payload_json FROM engine.audit_events WHERE run_id = %s AND event_type = %s "
                "ORDER BY sequence_no", (run_id, event_type)).fetchall()
        return [json.loads(r[0]) for r in rows]

    def stdout(self, run_id):
        return [e["data"] for e in self.events(run_id, "stdout")]

    def containers(self, run_id, running_only=False):
        args = ["ps", "-a", "--filter", f"label=vetaos.run_id={run_id}",
                "--format", '{{.ID}} {{.State}} {{.Label "vetaos.role"}}']
        if running_only:
            args = ["ps", "--filter", f"label=vetaos.run_id={run_id}", "--format",
                    '{{.ID}} {{.State}} {{.Label "vetaos.role"}}']
        return [line for line in _docker(*args).stdout.splitlines() if line.strip()]

    def harness_running(self, run_id):
        return any(" harness" in line for line in self.containers(run_id, running_only=True))

    def networks(self, run_id):
        return _docker("network", "ls", "-q", "--filter", f"label=vetaos.run_id={run_id}").stdout.split()

    def stop_all(self):
        for proc in self.procs:
            if proc.poll() is None:
                proc.kill()
                proc.wait(timeout=10)
        own = f"label={runner_label(self.state_dir)}"
        ids = _docker("ps", "-aq", "--filter", own).stdout.split()
        if ids:
            _docker("rm", "-f", *ids)
        nets = _docker("network", "ls", "-q", "--filter", own).stdout.split()
        if nets:
            _docker("network", "rm", *nets)


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    outcome = yield
    setattr(item, "rep_" + call.when, outcome.get_result())


def _tail(path, lines=60):
    try:
        return "".join(Path(path).read_text(errors="replace").splitlines(keepends=True)[-lines:])
    except OSError:
        return "(no file)"


def _dump_diagnostics(stack):
    """Print what a failed Docker row needs: logs of both processes and of every labelled container."""
    print("\n===== diagnostics: runner.log =====\n" + _tail(stack.tmp / "runner.log"))
    print("===== diagnostics: engine.log =====\n" + _tail(stack.tmp / "engine.log", 25))
    listing = _docker("ps", "-a", "--filter", "label=vetaos.run_id", "--format",
                      '{{.ID}} {{.Names}} {{.State}} {{.Status}} {{.Label "vetaos.role"}}')
    print("===== diagnostics: labelled containers =====\n" + listing.stdout)
    for line in listing.stdout.splitlines():
        cid = line.split()[0]
        logs = _docker("logs", "--tail", "30", cid)
        print(f"----- docker logs {line}\n{logs.stdout}{logs.stderr}")


@pytest.fixture
def stack(request, tmp_path, pg_dsn, harness_image):
    s = Stack(tmp_path, pg_dsn, harness_image)
    s.start_engine()
    try:
        yield s
    finally:
        report = getattr(request.node, "rep_call", None)
        if report is not None and report.failed:
            _dump_diagnostics(s)
        s.stop_all()
        shutil.rmtree(tmp_path, ignore_errors=True)
