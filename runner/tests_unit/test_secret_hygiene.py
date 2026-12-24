"""A run's login tokens stay out of evidence and patches, and a crash before the first container leaves no copy."""
import json
import shutil
import subprocess

from veta_runner import lifecycle
from veta_runner.config import Config
from veta_runner.scope import snapshot_tree

GIT = ["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid"]


def _runner(tmp_path, **config):
    return lifecycle.Runner(Config(
        engine_url="http://127.0.0.1:1", token="t", modules_dir=str(tmp_path / "modules"),
        state_dir=str(tmp_path / "state"), repo_base=str(tmp_path / "repos"), **config,
    ))


def _git(path, *args):
    subprocess.run([*GIT, "-C", str(path), *args], check=True, capture_output=True, text=True)


def _work_repo(tmp_path, name="s"):
    scratch = tmp_path / name
    work = scratch / "work"
    work.mkdir(parents=True)
    _git(work, "init", "-q", "-b", "main")
    (work / "src").mkdir()
    (work / "src" / "a.txt").write_text("a\n")
    _git(work, "add", ".")
    _git(work, "commit", "-qm", "base")
    shutil.copytree(work / ".git", scratch / "git-host", symlinks=True)
    return scratch, work, scratch / "git-host"


def test_evidence_redacts_login_tokens_from_home_and_store_and_withholds_secret_patch(tmp_path, monkeypatch):
    runner = _runner(tmp_path)
    scratch, work, _ = _work_repo(tmp_path)
    renewed = "-".join(("renewed", "login")) + "-" + "r" * 20
    stored = "-".join(("stored", "login")) + "-" + "s" * 20
    home = scratch / "home"
    (home / ".tool").mkdir(parents=True)
    (home / ".tool" / "creds.json").write_text(json.dumps({
        "token_type": "Bearer", "scope": "read:org", "access_token": renewed,
    }))
    store = runner.state_dir / "creds" / "claude" / ".tool" / "creds.json"
    store.parent.mkdir(parents=True)
    store.write_text(json.dumps({"refresh_token": stored}))
    (work / "src" / "a.txt").write_text(f"secret {stored}\n")
    monkeypatch.setattr(
        lifecycle, "_docker_logs_capped", lambda *a: f"log {renewed} and {stored} scope read:org\n"
    )
    runner._save_evidence("r-secret", "cid", scratch)
    ev = runner.evidence_dir / "r-secret"
    for path in ev.iterdir():
        if path.is_file():
            text = path.read_text(encoding="utf-8", errors="replace")
            assert renewed not in text and stored not in text
    log = (ev / "container.log").read_text()
    assert "[secret]" in log and "scope read:org" in log
    patch = (ev / "work.patch").read_text()
    assert "a.txt" not in patch and "not saved" in patch


def test_evidence_notes_an_unreadable_login_and_does_not_crash(tmp_path, monkeypatch):
    runner = _runner(tmp_path)
    scratch = tmp_path / "scratch"
    home = scratch / "home"
    (home / ".tool").mkdir(parents=True)
    host_secret = tmp_path / "host-secret"
    host_token = "-".join(("host", "token")) + "-" + "h" * 20
    host_secret.write_text(json.dumps({"access_token": host_token}))
    (home / ".tool" / "creds.json").symlink_to(host_secret)
    stored_token = "-".join(("stored", "token")) + "-" + "s" * 20
    store = runner.state_dir / "creds" / "claude" / ".tool" / "creds.json"
    store.parent.mkdir(parents=True)
    store.write_text(json.dumps({"access_token": stored_token}))
    monkeypatch.setattr(lifecycle, "_docker_logs_capped", lambda *a: f"leak {stored_token}\n")
    runner._save_evidence("r-unreadable", "cid", scratch)
    ev = runner.evidence_dir / "r-unreadable"
    reason = (ev / "reason.txt").read_text()
    assert "login" in reason.lower() and "not read" in reason.lower()
    assert host_token not in reason and stored_token not in reason
    logged = (ev / "container.log").read_text()
    assert stored_token not in logged and "[secret]" in logged


def _evaluate_with_login(tmp_path, token):
    repo = tmp_path / "repo"
    repo.mkdir()
    _git(repo, "init", "-q", "-b", "main")
    (repo / "src").mkdir()
    (repo / "src" / "a.txt").write_text("a\n")
    _git(repo, "add", ".")
    _git(repo, "commit", "-qm", "base")
    work = tmp_path / "work"
    subprocess.run([*GIT, "clone", "-q", str(repo), str(work)], check=True)
    scratch = tmp_path / "scratch"
    scratch.mkdir()
    shutil.copytree(work / ".git", scratch / "git-host")
    before = snapshot_tree(work / ".git")
    home = tmp_path / "home"
    (home / ".tool").mkdir(parents=True)
    home_token = "-".join(("home", "token")) + "-" + "h" * 20
    stored_token = "-".join(("stored", "token")) + "-" + "s" * 20
    (home / ".tool" / "creds.json").write_text(json.dumps({"access_token": home_token}))
    store = tmp_path / "state" / "creds" / "claude" / ".tool" / "creds.json"
    store.parent.mkdir(parents=True)
    store.write_text(json.dumps({"access_token": stored_token}))
    (work / "src" / "a.txt").write_text(f"leak {token}\n")
    runner = _runner(tmp_path)
    run = lifecycle.Run({
        "run_id": "r-patch", "harness": "claude", "repo": "r", "base_sha": "a" * 40,
        "deadline_at": "2999-01-01T00:00:00Z", "pass": "",
    })
    run.work, run.scratch = work, scratch
    run.paths, run.snapshot_before = ["src/"], before
    run.home = home
    run.home_cred_path = home / ".tool" / "creds.json"
    run.stored_cred_path = store
    return runner._evaluate(run, 0)


def test_a_patch_holding_a_home_login_token_fails_with_secret_in_patch(tmp_path):
    token = "-".join(("home", "token")) + "-" + "h" * 20
    result = _evaluate_with_login(tmp_path, token)
    assert result == ("failed", "secret_in_patch", 0, None, None)


def test_a_patch_holding_a_stored_login_token_fails_with_secret_in_patch(tmp_path):
    token = "-".join(("stored", "token")) + "-" + "s" * 20
    result = _evaluate_with_login(tmp_path, token)
    assert result == ("failed", "secret_in_patch", 0, None, None)


def test_recovery_removes_a_leftover_run_folder_and_its_web_gate_line(tmp_path, monkeypatch):
    passes = tmp_path / "passes"
    other_line = f"other-run {'d' * 64}\n"
    passes.write_text(other_line + f"crashed {'e' * 64}\n")
    runner = _runner(tmp_path, webgate_url="http://127.0.0.1:9000", webgate_passes=str(passes))
    leftover = runner.runs_dir / "crashed"
    (leftover / "home" / ".tool").mkdir(parents=True)
    (leftover / "home" / ".tool" / "creds.json").write_text("{}")

    def fake_docker(args, timeout=120, quiet=False):
        return subprocess.CompletedProcess(args, 0, "", "")

    monkeypatch.setattr(lifecycle, "docker", fake_docker)
    runner._recover_startup()
    assert not leftover.exists()
    assert passes.read_text() == other_line
