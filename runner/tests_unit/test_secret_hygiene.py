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
