"""The stack of the D1 rows (Postgres, engine, runner, Docker), with a real tool folder as its module.

This folder is apart from tests/, because CI allows no skipped row there and these rows need a sign-in.
"""
import importlib.util
import os
import shutil
import sys
from pathlib import Path

import pytest

RUNNER_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RUNNER_DIR))
sys.path.insert(0, str(Path(__file__).resolve().parent))

_spec = importlib.util.spec_from_file_location("runner_stack", RUNNER_DIR / "tests" / "conftest.py")
runner_stack = importlib.util.module_from_spec(_spec)
sys.modules["runner_stack"] = runner_stack
_spec.loader.exec_module(runner_stack)
pg_cluster, pg_dsn = runner_stack.pg_cluster, runner_stack.pg_dsn
stack, pytest_runtest_makereport = runner_stack.stack, runner_stack.pytest_runtest_makereport

from tool_files import return_login, save_proof  # noqa: E402
from veta_runner.lifecycle import _read_account_from  # noqa: E402
from veta_runner.modules import validate_folder  # noqa: E402

HARNESSES = RUNNER_DIR.parent / "modules" / "harnesses"
TOOLS = sorted(path.name for path in HARNESSES.iterdir() if path.is_dir())


@pytest.fixture(params=TOOLS)
def tool(request):
    """(folder, parsed module, stored login), or a skip that says what is missing."""
    name = request.param
    if not runner_stack._docker_up():
        pytest.skip("Docker is not available here. This test is run by hand where Docker and a sign-in exist")
    data = validate_folder(HARNESSES / name)
    if not data["image"]:
        pytest.skip(f"{name}: module.toml has no image digest yet. {data.get('disabled_reason', '')}")
    if not data["login"]["credential_file"]:
        pytest.skip(f"{name}: no sign-in file is known. {data.get('disabled_reason', '')}")
    creds = os.environ.get("VETA_TOOL_CREDS")
    if not creds:
        pytest.skip("VETA_TOOL_CREDS is not set: a folder with <tool>/<credential_file> of a real sign-in")
    login = Path(creds) / name / data["login"]["credential_file"]
    if not login.is_file():
        pytest.skip(f"{name}: no sign-in below VETA_TOOL_CREDS/{name}")
    return HARNESSES / name, data, login


@pytest.fixture
def harness_image(tool):
    return tool[1]["image"]  # `stack` takes this image in place of the fake one


@pytest.fixture
def tool_stack(request, tool, stack):
    """The tool takes the place of the module `fake`. seed() queues a task for it."""
    folder, data, login = tool
    # The rows must run before a module can be enabled, so the copy is switched on and the original is not.
    text = (folder / "module.toml").read_text().replace("\nenabled = false\n", "\nenabled = true\n")
    (stack.modules / "fake" / "module.toml").write_text(text)
    relative = Path(data["login"]["credential_file"])
    stored = stack.state_dir / "creds" / "fake" / relative
    stored.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(login, stored)
    stored.chmod(0o600)
    account = _read_account_from(stack.state_dir / "creds" / "fake", relative, data["login"].get("account_field"))
    seed = stack.seed
    stack.seed = lambda run_id, task: seed(run_id, task, accounts={"fake": account}, deadline_seconds=600)
    yield stack
    return_login(stored, login)
    row = getattr(request.node, "rep_call", None)
    if row is not None:
        save_proof(folder, data, request.node.originalname.removeprefix("test_"), row.passed)
