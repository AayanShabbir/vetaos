"""D2 stage one: the host proof runs after the proxy answers and before the harness, and blocks it."""
import json
import subprocess
import threading
from pathlib import Path

from veta_runner import lifecycle
from veta_runner.config import Config
from veta_runner.docker_cli import DockerError

GIT = ["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid"]
DIGEST = "sha256:" + "ab" * 32
NETWORK_INFO = [{
    "Internal": True,
    "Options": {"com.docker.network.bridge.inhibit_ipv4": "true"},
    "IPAM": {"Config": [{"Gateway": "172.30.0.1"}]},
}]


def _make_repo(base: Path):
    repo = base / "fixture"
    repo.mkdir(parents=True)
    (repo / "src").mkdir()
    (repo / "src" / "a.txt").write_text("a\n")
    subprocess.run([*GIT, "init", "-q", "-b", "main", str(repo)], check=True)
    subprocess.run([*GIT, "-C", str(repo), "add", "."], check=True)
    subprocess.run([*GIT, "-C", str(repo), "commit", "-qm", "base"], check=True)
    return subprocess.run([*GIT, "-C", str(repo), "rev-parse", "HEAD"], check=True,
                          capture_output=True, text=True).stdout.strip()


def _make_module(modules: Path):
    folder = modules / "fake"
    folder.mkdir(parents=True)
    (folder / "module.toml").write_text(
        f'version = "1"\nimage = "{DIGEST}"\ncommand = ["python", "/opt/fake/harness.py"]\n'
    )


def _meta(base_sha):
    return {
        "run_id": "r-proof", "harness": "fake", "repo": "fixture", "base_sha": base_sha,
        "deadline_at": "2099-01-01T00:00:00Z", "paths": ["src/"], "task": "t", "pass": "p",
        "account": "not verified",
    }


def test_d2x_host_proof_runs_after_the_proxy_and_blocks_the_harness_with_runner_error(tmp_path, monkeypatch):
    base_sha = _make_repo(tmp_path / "repos")
    modules = tmp_path / "modules"
    _make_module(modules)
    calls = []

    def fake_docker(args, timeout=120, quiet=False):
        calls.append(list(args))
        if args[:2] == ["network", "inspect"]:
            return subprocess.CompletedProcess(args, 0, json.dumps(NETWORK_INFO), "")
        if args[0] == "exec":
            if len(args) > 5:  # host proof probe carries gateway, port, timeout
                return subprocess.CompletedProcess(args, 0, "refused\n", "")
            return subprocess.CompletedProcess(args, 0, "", "")
        if args[0] == "run" and "vetaos.role=harness" in args:
            return subprocess.CompletedProcess(args, 0, "harness-id\n", "")
        if args[:2] == ["run", "-d"]:
            return subprocess.CompletedProcess(args, 0, "proxy-id\n", "")
        return subprocess.CompletedProcess(args, 0, "", "")

    def fake_docker_ok(args, timeout=120, quiet=False):
        proc = fake_docker(args, timeout=timeout, quiet=quiet)
        if proc.returncode != 0:
            raise DockerError("fake failure")
        return proc.stdout

    monkeypatch.setattr(lifecycle, "docker", fake_docker)
    monkeypatch.setattr(lifecycle, "docker_ok", fake_docker_ok)
    monkeypatch.setattr(lifecycle.hostproof, "docker", fake_docker)

    finished = []
    runner = lifecycle.Runner(Config(
        engine_url="http://127.0.0.1:1", token="x", modules_dir=str(modules),
        state_dir=str(tmp_path / "state"), repo_base=str(tmp_path / "repos"),
    ))
    runner.client = type("Client", (), {
        "finish": lambda _self, run_id, payload: (finished.append((run_id, payload)) or (200, {})),
    })()
    meta = _meta(base_sha)
    run = lifecycle.Run(meta)
    runner._run_worker(run)

    ops = [(i, c) for i, c in enumerate(calls)]
    ready = next(i for i, c in ops if c[0] == "exec" and len(c) == 5)
    proof = next(i for i, c in ops if c[0] == "exec" and len(c) > 5)
    assert ready < proof, "the host proof must run after the proxy answers on 3128"
    assert not [c for c in calls if c[0] == "run" and "vetaos.role=harness" in c], \
        "no harness container may start when the host answers"
    assert len(finished) == 1
    assert finished[0][0] == meta["run_id"]
    assert finished[0][1]["outcome"] == "failed" and finished[0][1]["code"] == "runner_error"
    assert any(c[:2] == ["rm", "-f"] and "proxy-id" in c for c in calls), "proxy must be removed"
    assert any(c[:2] == ["network", "rm"] for c in calls), "network must be removed"
