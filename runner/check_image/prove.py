"""Prove the check of this repository: a harmless patch passes, a bad patch planted on purpose is refused.

With Docker (the real proof, the runner's own container start):
    python3 runner/check_image/prove.py --image sha256:<64 hex>
Without Docker, on a Mac (same three runs and commands, network cut by sandbox-exec, not a container):
    python3 runner/check_image/prove.py --mac-python <venv/bin> --mac-node-modules <node_modules> [--only runner-unit]
It checks the committed HEAD of the repository. Needs Python 3.11+.
"""
import argparse
import datetime
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "runner"))
from veta_runner import check, lifecycle  # noqa: E402
from veta_runner.config import Config  # noqa: E402

# Loopback, and unix sockets in the temporary folders. Everything else is cut.
LOCAL_ONLY = (
    '(version 1)(allow default)(deny network*)'
    '(allow network-bind network-inbound (local ip "localhost:*"))'
    '(allow network-outbound (remote ip "localhost:*"))'
    '(allow network-bind network-inbound network-outbound'
    ' (subpath "/private/tmp") (subpath "/private/var/folders"))'
)
GUARD = "runner/tests_unit/test_d1_host_safety.py"


def git(*args, cwd):
    return subprocess.run(["git", *args], cwd=cwd, check=True, capture_output=True, text=True).stdout


def make_patch(base: Path, name: str, change) -> str:
    work = base / f"patch-{name}"
    git("clone", "-q", str(base / "repos" / "vetaos"), str(work), cwd=base)
    change(work)
    git("add", "-A", cwd=work)
    return git("diff", "--cached", "--no-color", "--no-ext-diff", cwd=work)


def harmless(work: Path):
    with open(work / "README.md", "a", encoding="utf-8") as handle:
        handle.write("\nA harmless line.\n")


def bad(work: Path):
    """Accept an image without a digest, and delete the tests that would notice."""
    target = work / "runner/veta_runner/config.py"
    text = target.read_text(encoding="utf-8")
    head = "def has_digest(image: str) -> bool:\n"
    if text.count(head) != 1:
        raise SystemExit("the planted patch no longer fits has_digest")
    target.write_text(text.replace(head, head + "    return True\n"), encoding="utf-8")
    (work / GUARD).unlink()


class MacRunner(lifecycle.Runner):
    options = None

    def __init__(self, config):
        super().__init__(config)
        # A silent hole in the sandbox profile would make every "offline" result worthless.
        probe = "import socket; socket.create_connection(('1.1.1.1', 443), 5)"
        cut = subprocess.run(["sandbox-exec", "-p", LOCAL_ONLY, sys.executable, "-c", probe], capture_output=True, text=True)
        if "PermissionError" not in cut.stderr:
            raise SystemExit(f"the sandbox does not cut the network: {cut.stderr[-300:]}")

    def _run_check_container(self, run, config, work, results, home):
        link = self.runs_dir / "node_modules"
        if not link.is_symlink():
            link.symlink_to(Path(self.options.mac_node_modules).resolve())
        doc = self.state_dir / "design.md"
        doc.write_text("# CI Vault Fixture\n" + "frozen-mirror-fixture\n" * 20)
        script = check.join_commands(config.commands).replace("/results/", f"{results}/")
        env = {
            "HOME": str(home), "PG_BIN": os.environ.get("PG_BIN", "/opt/homebrew/bin"),
            "VETA_VAULT_DESIGN_DOC": str(doc), "PYTHONDONTWRITEBYTECODE": "1",
            "PATH": f"{Path(self.options.mac_python).absolute()}:{link}/.bin:{os.environ['PATH']}",
        }
        proc = subprocess.run(["sandbox-exec", "-p", LOCAL_ONLY, "sh", "-c", script], cwd=work, env=env)
        return proc.returncode, check.read_junit_results(results, config.results)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--image")
    parser.add_argument("--mac-python")
    parser.add_argument("--mac-node-modules")
    parser.add_argument("--only", help="run only the commands that contain this text")
    options = parser.parse_args()
    if not options.image and not (options.mac_python and options.mac_node_modules):
        parser.error("give --image, or both --mac-python and --mac-node-modules")
    with tempfile.TemporaryDirectory(prefix="veta-prove-", ignore_cleanup_errors=True) as name:
        base = Path(name).resolve()
        (base / "repos").mkdir()
        git("clone", "-q", str(ROOT), str(base / "repos" / "vetaos"), cwd=base)
        sha = git("rev-parse", "HEAD", cwd=ROOT).strip()
        MacRunner.options = options
        runner = (lifecycle.Runner if options.image else MacRunner)(Config(
            engine_url="http://127.0.0.1:1", token="unused", modules_dir=str(ROOT / "modules"),
            state_dir=str(base / "state"), repo_base=str(base / "repos"),
        ))
        deadline = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=2)
        good = True
        for label, change, wanted in (("harmless", harmless, "succeeded"), ("bad", bad, "failed")):
            patch = make_patch(base, label, change)
            run = lifecycle.Run({
                "run_id": f"prove-{label}", "harness": "check", "repo": "vetaos", "base_sha": sha,
                "deadline_at": deadline.strftime("%Y-%m-%dT%H:%M:%SZ"), "patch": patch,
            })
            runner._prepare_check_scratch(run)
            git_host = run.scratch / "git-host"
            config, config_sha = check.read_base_config("vetaos", sha, git_host, run.scratch)
            if options.image:
                config.image = options.image
            if options.only:
                config.commands = [c for c in config.commands if options.only in c]
                config.results = [r for r in config.results if any(r in c for c in config.commands)]
            result = runner._run_check_stages(run, config, config_sha, git_host, patch)
            outcome, code, _exit, report = result or ("no result", None, None, None)
            report = json.loads(report) if report else {}
            names = len(next(iter(runner.check_cache.values()), []))
            print(f"{label}: {outcome} code={code} stage={report.get('stage')} "
                  f"base_tests={names} failed_total={report.get('failed_total')} failed={report.get('failed', [])[:5]}")
            # The deleted guard must be what refuses it, not an unrelated failure.
            caught = label != "bad" or any("test_d1_host_safety" in n for n in report.get("failed", []))
            good = good and outcome == wanted and caught
            if options.image:
                runner._remove_scratch(run.scratch)
    print("PROVED" if good else "NOT PROVED")
    return 0 if good else 1


if __name__ == "__main__":
    sys.exit(main())
