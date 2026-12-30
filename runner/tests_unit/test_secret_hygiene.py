"""A run's login tokens stay out of evidence and patches, and a crash before the first container leaves no copy."""
import json
import os
from pathlib import Path
import shutil
import subprocess

import pytest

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
    assert "not saved" in logged and "login" in logged.lower()
    assert stored_token not in logged


def test_unreadable_login_leaves_no_container_log_or_patch(tmp_path, monkeypatch):
    runner = _runner(tmp_path)
    scratch, work, _ = _work_repo(tmp_path)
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
    (work / "src" / "a.txt").write_text("changed\n")
    monkeypatch.setattr(lifecycle, "_docker_logs_capped", lambda *a: f"leak {stored_token}\n")
    runner._save_evidence("r-unreadable-work", "cid", scratch)
    ev = runner.evidence_dir / "r-unreadable-work"
    assert (ev / "container.log").read_text() == (
        "container.log not saved: a login file could not be read\n"
    )
    assert (ev / "work.patch").read_text() == (
        "work.patch not saved: a login file could not be read\n"
    )
    for name in ("reason.txt", "container.log", "work.patch"):
        text = (ev / name).read_text(encoding="utf-8", errors="replace")
        assert stored_token not in text and host_token not in text


def _login_run(tmp_path):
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
    store = tmp_path / "state" / "creds" / "claude" / ".tool" / "creds.json"
    store.parent.mkdir(parents=True)
    for path in (home / ".tool" / "creds.json", store):
        path.write_text(json.dumps({"access_token": "-".join(("first", "login")) + "-" + "f" * 20}))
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
    lifecycle._run_secrets(run)  # as before the container starts; both logins are renewed after that
    (home / ".tool" / "creds.json").write_text(json.dumps({"access_token": home_token}))
    store.write_text(json.dumps({"access_token": stored_token}))
    return runner, run


def _evaluate_with_login(tmp_path, token):
    runner, run = _login_run(tmp_path)
    (run.work / "src" / "a.txt").write_text(f"leak {token}\n")
    return runner._evaluate(run, 0)


@pytest.mark.parametrize("after", ["cleared", "rotated"])
def test_evidence_redacts_a_login_token_seen_earlier_in_the_run(tmp_path, monkeypatch, after):
    runner = _runner(tmp_path)
    scratch, work, _ = _work_repo(tmp_path, "run")
    home = scratch / "home"
    home_creds = home / ".tool" / "creds.json"
    home_creds.parent.mkdir(parents=True)
    stored = runner.state_dir / "creds" / "claude" / ".tool" / "creds.json"
    stored.parent.mkdir(parents=True)
    run = lifecycle.Run({
        "run_id": "r-mid", "harness": "claude", "repo": "r", "base_sha": "a" * 40,
        "deadline_at": "2999-01-01T00:00:00Z", "pass": "",
    })
    run.work, run.scratch = work, scratch
    run.container_id = "cid"
    run.paths, run.snapshot_before = ["src/"], snapshot_tree(work / ".git")
    run.home, run.home_cred_path, run.stored_cred_path = home, home_creds, stored
    first = "-".join(("first", "login")) + "-" + "f" * 20
    seen = "-".join(("middle", "login")) + "-" + "m" * 20
    for path in (home_creds, stored):
        path.write_text(json.dumps({"access_token": first}))
    lifecycle._run_secrets(run)  # the run sees the first token
    for path in (home_creds, stored):
        path.write_text(json.dumps({"access_token": seen}))
    lifecycle._fresh_run_secrets(run)  # and then the middle token
    later = "{}" if after == "cleared" else json.dumps({
        "access_token": "-".join(("last", "login")) + "-" + "l" * 20,
    })
    for path in (home_creds, stored):
        path.write_text(later)
    (work / "README.md").write_text(f"leak {seen}\n")  # out of scope, so evidence is saved
    monkeypatch.setattr(lifecycle, "_docker_logs_capped", lambda *a: f"log {seen}\n")
    assert runner._evaluate(run, 0) == ("failed", "out_of_scope", 0, None, None)
    ev = runner.evidence_dir / run.run_id
    for name in ("reason.txt", "container.log", "work.patch"):
        assert seen not in (ev / name).read_text(encoding="utf-8", errors="replace"), name
    assert "[secret]" in (ev / "container.log").read_text()
    assert "not saved" in (ev / "work.patch").read_text()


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


def test_login_file_subscription_type_is_not_a_secret(tmp_path, monkeypatch):
    runner = _runner(tmp_path)
    scratch = tmp_path / "scratch"
    home = scratch / "home"
    (home / ".tool").mkdir(parents=True)
    token = "-".join(("renewed", "login")) + "-" + "t" * 20
    (home / ".tool" / "creds.json").write_text(json.dumps({
        "subscriptionType": "enterprise-annual-plan", "rateLimitTier": "default_standard-tier", "accessToken": token,
    }))
    (scratch / "credential_path").write_text(".tool/creds.json")
    monkeypatch.setattr(lifecycle, "_docker_logs_capped", lambda *a: f"enterprise-annual-plan default_standard-tier {token}\n")
    runner._save_evidence("r-tier", "cid", scratch)
    log = (runner.evidence_dir / "r-tier" / "container.log").read_text()
    assert log == "enterprise-annual-plan default_standard-tier [secret]\n"


def test_evidence_opens_a_renewed_private_login_before_redaction(tmp_path, monkeypatch):
    runner = _runner(tmp_path)
    scratch = tmp_path / "scratch"
    home = scratch / "home"
    creds = home / ".tool" / "creds.json"
    creds.parent.mkdir(parents=True)
    renewed = "-".join(("renewed", "login")) + "-" + "r" * 20
    creds.write_text(json.dumps({"accessToken": renewed}))
    creds.chmod(0o000)
    (scratch / "credential_path").write_text(".tool/creds.json")
    opened = []

    def open_login(home_arg, relative):
        opened.append((Path(home_arg), relative))
        creds.chmod(0o600)

    monkeypatch.setattr(runner, "_open_login_to_runner", open_login)
    monkeypatch.setattr(lifecycle, "_docker_logs_capped", lambda *a: f"renewed {renewed}\n")
    runner._save_evidence("r-renewed", "cid", scratch)
    ev = runner.evidence_dir / "r-renewed"
    assert opened
    assert renewed not in (ev / "container.log").read_text()
    assert "[secret]" in (ev / "container.log").read_text()
    assert "not read" not in (ev / "reason.txt").read_text().lower()


# ------------------------------------------------------------------ review of 7afeb51

HOME_TOKEN = "-".join(("home", "token")) + "-" + "h" * 20
NEW_TOKEN = "-".join(("new", "login")) + "-" + "n" * 20


def _saved(runner, run_id, name):
    return (runner.evidence_dir / run_id / name).read_text()


def test_a_login_in_a_folder_closed_to_the_runner_is_opened_once_or_counts_as_unreadable(tmp_path, monkeypatch):
    runner = _runner(tmp_path)
    scratch, work, _ = _work_repo(tmp_path)
    creds = scratch / "home" / ".tool" / "creds.json"
    creds.parent.mkdir(parents=True)
    creds.write_text(json.dumps({"access_token": NEW_TOKEN}))
    store = runner.state_dir / "creds" / "claude" / ".tool" / "creds.json"
    store.parent.mkdir(parents=True)
    store.write_text("{}")
    (work / "src" / "a.txt").write_text(f"leaked {NEW_TOKEN}\n")
    monkeypatch.setattr(lifecycle, "_docker_logs_capped", lambda *a: f"log {NEW_TOKEN}\n")
    opened = []
    monkeypatch.setattr(runner, "_open_login_to_runner", lambda *a: opened.append(a))
    creds.parent.chmod(0o000)
    try:
        runner._save_evidence("no-path", "cid", scratch)  # found by its stored copy
        (scratch / "credential_path").write_text(".tool/creds.json")
        runner._save_evidence("path", "cid", scratch)
        assert len(opened) == 2, "one try for each evidence"
        for run_id in ("no-path", "path"):
            assert "home login file not read" in _saved(runner, run_id, "reason.txt")
            assert _saved(runner, run_id, "container.log").startswith("container.log not saved")
            assert _saved(runner, run_id, "work.patch").startswith("work.patch not saved")
        monkeypatch.setattr(runner, "_open_login_to_runner", lambda *a: creds.parent.chmod(0o755))
        runner._save_evidence("opened", "cid", scratch)
        assert _saved(runner, "opened", "container.log") == "log [secret]\n"
        assert "contained a secret value" in _saved(runner, "opened", "work.patch")
    finally:
        creds.parent.chmod(0o755)


@pytest.mark.parametrize("side", ["new", "old", "unchanged part"])
def test_a_login_value_inside_a_binary_file_is_refused(tmp_path, side):
    scratch, work, git_host = _work_repo(tmp_path)
    data = b"\0start\n" + b"x\n" * 50 + b"end\n"
    secret = data.replace(b"start", HOME_TOKEN.encode())
    old, new = {"new": (data, secret), "old": (secret, data), "unchanged part": (secret, secret + b"more\n")}[side]
    (work / "src" / "b.bin").write_bytes(old)
    _git(work, "add", ".")
    _git(work, "commit", "-qm", "binary")
    shutil.rmtree(git_host)
    shutil.copytree(work / ".git", git_host)
    (work / "src" / "b.bin").write_bytes(new)
    (tmp_path / "run").mkdir()
    runner, run = _login_run(tmp_path / "run")
    run.work, run.scratch, run.snapshot_before = work, scratch, snapshot_tree(work / ".git")
    assert runner._evaluate(run, 0) == ("failed", "secret_in_patch", 0, None, None)
    (scratch / "home" / ".tool").mkdir(parents=True)
    (scratch / "home" / ".tool" / "creds.json").write_text(json.dumps({"access_token": HOME_TOKEN}))
    (scratch / "credential_path").write_text(".tool/creds.json")
    runner._save_evidence("binary", None, scratch)
    assert _saved(runner, "binary", "work.patch") == "work.patch not saved: it contained a secret value\n"

    # a binary file without a value still passes
    _git(work, "checkout", "-q", "--", ".")
    (work / "src" / "c.bin").write_bytes(data)
    run.snapshot_before = snapshot_tree(work / ".git")
    outcome, code, _exit, patch, _sha = runner._evaluate(run, 0)
    assert (outcome, code) == ("succeeded", None) and "GIT binary patch" in patch


class _Stream:
    """Log lines; before a line is handed on, its step runs."""

    def __init__(self, *steps):
        self.steps = list(steps)

    def readline(self):
        if not self.steps:
            return b""
        step, line = self.steps.pop(0)
        step()
        return line.encode()

    def close(self):
        pass


def _pump(monkeypatch, runner, run, *steps):
    class FakeLogs:
        def __init__(self, *args, **kwargs):
            self.stdout, self.stderr = _Stream(*steps), _Stream()

        def wait(self, timeout=None):
            return 0

    monkeypatch.setattr(lifecycle.subprocess, "Popen", FakeLogs)
    runner._start_logs(run, "cid")
    runner._finish_logs(run)
    monkeypatch.undo()
    return "".join(run.events_q.get()[1] for _ in range(run.events_q.qsize()))


def test_a_login_renewed_during_the_run_does_not_go_out_in_events_or_the_report(tmp_path, monkeypatch):
    runner, run = _login_run(tmp_path)

    def renew():
        run.home_cred_path.write_text(json.dumps({"access_token": NEW_TOKEN}))

    text = _pump(monkeypatch, runner, run, (lambda: None, "start\n"), (renew, "x" * 8180 + NEW_TOKEN + "\n"),
                 (lambda: run.home_cred_path.write_text("{}"), f"later {NEW_TOKEN}\n"))
    assert text == "start" + "x" * 8180 + "[secret]later [secret]"

    renew()
    sent = []
    monkeypatch.setattr(runner.client, "finish", lambda run_id, payload: sent.append(payload) or (200, {}))
    run.secrets = None
    lifecycle._run_secrets(run)
    latest = NEW_TOKEN.upper()
    run.home_cred_path.write_text(json.dumps({"access_token": latest}))
    runner._finish_until_done(run, "succeeded", None, 0, None, None, report=f"old={NEW_TOKEN} new={latest}")
    assert sent[0]["report"] == "old=[secret] new=[secret]"


def test_an_event_that_waited_in_the_queue_is_cleaned_with_the_login_valid_when_it_is_sent(tmp_path, monkeypatch):
    runner, run = _login_run(tmp_path)
    sent = []
    monkeypatch.setattr(runner.client, "events", lambda run_id, runner_id, batch: sent.extend(batch) or (200, {}))
    for item in (("container_started", "cid"), ("stdout", f"key {NEW_TOKEN}"), None):
        run.events_q.put(item)
    run.home_cred_path.write_text(json.dumps({"access_token": NEW_TOKEN}))
    runner._event_sender(run)
    assert sent == [("container_started", "cid"), ("stdout", "key [secret]")]


def test_a_login_renewed_after_a_long_line_was_queued_is_redacted_whole(tmp_path, monkeypatch):
    runner, run = _login_run(tmp_path)
    line = "x" * 8180 + NEW_TOKEN + "\n"

    class FakeLogs:
        def __init__(self, *args, **kwargs):
            self.stdout, self.stderr = _Stream((lambda: None, line)), _Stream()

        def wait(self, timeout=None):
            return 0

    monkeypatch.setattr(lifecycle.subprocess, "Popen", FakeLogs)
    runner._start_logs(run, "cid")
    runner._finish_logs(run)
    monkeypatch.undo()
    run.home_cred_path.write_text(json.dumps({"access_token": NEW_TOKEN}))
    sent = []
    monkeypatch.setattr(runner.client, "events", lambda run_id, runner_id, batch: sent.extend(batch) or (200, {}))
    run.events_q.put(None)
    runner._event_sender(run)
    stdout = [data for kind, data in sent if kind == "stdout"]
    joined = "".join(stdout)
    assert NEW_TOKEN not in joined and "[secret]" in joined
    for chunk in stdout:
        assert NEW_TOKEN[:12] not in chunk and NEW_TOKEN[12:] not in chunk


def test_docker_logs_keeps_stdout_and_stderr_lines_apart(tmp_path, monkeypatch):
    token = "-".join(("split", "login")) + "-" + "s" * 20
    half = len(token) // 2
    (tmp_path / "bin").mkdir()
    program = tmp_path / "bin" / "docker"
    program.write_text(
        "#!/bin/sh\n"
        f"printf 'pre %s' '{token[:half]}'\n"
        "printf 'warn\\n' >&2\n"
        f"printf '%s\\n' '{token[half:]}'\n"
    )
    program.chmod(0o755)
    monkeypatch.setenv("PATH", str(tmp_path / "bin") + os.pathsep + os.environ["PATH"])
    runner = _runner(tmp_path)
    scratch = tmp_path / "scratch"
    creds = scratch / "home" / ".tool" / "creds.json"
    creds.parent.mkdir(parents=True)
    creds.write_text(json.dumps({"access_token": token}))
    (scratch / "credential_path").write_text(".tool/creds.json")
    runner._save_evidence("r-streams", "cid", scratch)
    text = (runner.evidence_dir / "r-streams" / "container.log").read_text()
    assert "[secret]" in text and "warn" in text and token not in text


def test_more_login_value_shapes_are_found():
    token = "-".join(("more", "shapes")) + "-" + "s" * 20
    basic = "dXNlcjpzZWNyZXR0b2tlbjEyMzQ1"
    for data in (
        json.dumps({"url": f"https://{token}:x-oauth-basic@github.com/r"}),
        json.dumps({"auth": f"Basic {basic}"}),
        json.dumps({"auth": f"Token {token}"}),
        f"oauth_token: {token}\n",
        f"account=me token={token}\n",
        f"machine example.invalid login user password {token}\n",
    ):
        expected = basic if "Basic" in data else token
        assert expected in lifecycle._login_tokens(data.encode()), data


def test_live_output_is_withheld_while_the_login_cannot_be_read(tmp_path, monkeypatch):
    runner, run = _login_run(tmp_path)
    opened = []
    runner._open_login_to_runner = lambda *a: opened.append(a)

    def link():
        run.home_cred_path.unlink()
        run.home_cred_path.symlink_to(tmp_path / "elsewhere")

    lines = [(lambda: None, f"key {NEW_TOKEN}\n")] * 3
    text = _pump(monkeypatch, runner, run, (lambda: None, "start\n"), (link, f"key {NEW_TOKEN}\n"), *lines)
    assert text == "start" + "[output withheld: a login file could not be read]" * 4
    assert len(opened) == 1, "not one helper container per line"


@pytest.mark.parametrize("changed", [True, False])
def test_a_login_unreadable_at_the_verdict_fails_the_run_without_patch_or_report(tmp_path, monkeypatch, changed):
    runner, run = _login_run(tmp_path)
    monkeypatch.setattr(runner, "_open_login_to_runner", lambda *a: None)
    hidden = tmp_path / "hidden"
    hidden.write_text(json.dumps({"access_token": NEW_TOKEN}))
    run.home_cred_path.unlink()
    run.home_cred_path.symlink_to(hidden)
    if changed:
        (run.work / "src" / "a.txt").write_text(f"leak {NEW_TOKEN}\n")
    assert runner._evaluate(run, 0) == ("failed", "login_unreadable", 0, None, None)
    sent = []
    monkeypatch.setattr(runner.client, "finish", lambda run_id, payload: sent.append(payload) or (200, {}))
    runner._finish_until_done(run, "succeeded", None, 0, "patch", "sha", report=f"see {NEW_TOKEN}")
    assert (sent[0]["outcome"], sent[0]["code"]) == ("failed", "login_unreadable")
    assert sent[0]["patch"] is None and sent[0]["patch_sha256"] is None and "report" not in sent[0]


def test_login_values_inside_other_strings_are_found():
    token = "-".join(("made", "up")) + "-" + "v" * 20
    for data in (
        f"API_KEY={token}\n", f"export API_KEY = '{token}' # note\n", f'AUTH="Bearer {token}"\n',
        f"Authorization: bearer {token}\n", f"https://user:{token}@example.invalid/x\n",
        json.dumps({"auth": f"Bearer {token}"}), json.dumps({"account": {"access_token": token}}),
        json.dumps({"account": [{"id": 1, "key": token}]}), json.dumps({"url": f"https://user:{token}@example.invalid"}),
    ):
        assert token in lifecycle._login_tokens(data.encode()), data
    plain = {"account": "someone.long@example.invalid", "scopes": ["repository:read:everything"], "name": "a" * 20}
    assert lifecycle._login_tokens(json.dumps(plain).encode()) == []
    assert lifecycle._login_tokens(b"email=a.b@example.invalid") == ["email=a.b@example.invalid"]


def test_a_log_cut_at_the_limit_does_not_end_in_half_a_login_value(tmp_path, monkeypatch):
    (tmp_path / "bin").mkdir()
    program = tmp_path / "bin" / "docker"
    program.write_text(f"#!/bin/sh\ncat '{tmp_path / 'log'}'\n")
    program.chmod(0o755)
    monkeypatch.setenv("PATH", str(tmp_path / "bin") + os.pathsep + os.environ["PATH"])
    first = "first\n"
    (tmp_path / "log").write_text(first + "x" * (1000 - len(first) - 15) + NEW_TOKEN + "\nlast\n")
    assert lifecycle._docker_logs_capped("cid", 1000) == first + "[log cut here: the rest is not saved]\n"
    (tmp_path / "log").write_text("y" * 1000)
    assert lifecycle._docker_logs_capped("cid", 1000) == "y" * 1000, "a log of exactly the limit is whole"


def test_a_recorded_login_path_that_is_not_utf8_counts_as_an_unreadable_login(tmp_path, monkeypatch):
    runner = _runner(tmp_path)
    scratch, work, _ = _work_repo(tmp_path)
    (scratch / "home").mkdir()
    (scratch / "credential_path").write_bytes(b"\xff\xfe")
    (work / "src" / "a.txt").write_text("changed\n")
    monkeypatch.setattr(lifecycle, "_docker_logs_capped", lambda *a: f"log {NEW_TOKEN}\n")
    runner._save_evidence("bad-path", "cid", scratch)
    assert "login file not read" in _saved(runner, "bad-path", "reason.txt")
    assert _saved(runner, "bad-path", "container.log").startswith("container.log not saved")
    assert _saved(runner, "bad-path", "work.patch").startswith("work.patch not saved")
