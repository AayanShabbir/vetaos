"""The replay fake module of tests_tools/run_task.py parses and applies its embedded patch."""
import importlib.util
import subprocess
from pathlib import Path

from veta_runner.config import parse_module

RUNNER = Path(__file__).resolve().parents[1]
_spec = importlib.util.spec_from_file_location("run_task", RUNNER / "tests_tools" / "run_task.py")
run_task = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(run_task)

GIT = ["git", "-c", "user.name=t", "-c", "user.email=t@example.invalid"]
DIGEST = "sha256:" + "cd" * 32


def _git(repo, *args):
    return subprocess.run([*GIT, "-C", str(repo), *args], check=True,
                          capture_output=True, text=True).stdout


def test_replay_module_toml_parses_and_its_command_applies_the_patch_in_a_temp_folder(tmp_path):
    work = tmp_path / "work"
    work.mkdir()
    (work / "src").mkdir()
    (work / "src" / "a.txt").write_text("base\n")
    (work / "modules" / "repos").mkdir(parents=True)
    (work / "modules" / "repos" / "fixture.toml").write_text(
        f'[check]\nimage = "{DIGEST}"\ncommands = ["true"]\nresults = ["/results/x.xml"]\ntests = []\n')
    subprocess.run([*GIT, "init", "-q", "-b", "main", str(work)], check=True)
    _git(work, "add", ".")
    _git(work, "commit", "-qm", "base")
    base_sha = _git(work, "rev-parse", "HEAD").strip()
    (work / "src" / "a.txt").write_text("patched\n")
    patch = _git(work, "diff", "--no-color")
    _git(work, "checkout", "--", "src/a.txt")

    assert run_task.check_image_at_base("fixture", base_sha, repo_root=work) == DIGEST
    module_dir = tmp_path / "fake"
    module_dir.mkdir()
    (module_dir / "module.toml").write_text(run_task.replay_module_toml(DIGEST, patch))
    module = parse_module(str(module_dir / "module.toml"))
    assert module.image == DIGEST and module.credential_file == ".fake/creds.json"
    assert module.command[:2] == ["sh", "-c"]
    script = module.command[2].replace("/work", str(work)).replace(
        "/tmp/veta-replay.patch", str(tmp_path / "veta-replay.patch"))
    subprocess.run(["sh", "-c", script], check=True, cwd=tmp_path)
    assert (work / "src" / "a.txt").read_text() == "patched\n"
