"""A runner removes only the containers it created (needs Docker)."""
import uuid

from conftest import _docker, runner_label, wait_for


def test_a_runner_removes_its_own_leftover_and_no_other(stack):
    made, networks = [], []

    def leftover(label):
        run_id = f"left-{uuid.uuid4().hex[:8]}"
        cid = _docker("run", "-d", "--label", f"vetaos.run_id={run_id}", "--label", "vetaos.role=harness",
                      "--label", label, "--entrypoint", "python", stack.image_id,
                      "-c", "import time; time.sleep(300)", check=True).stdout.strip()
        made.append(cid)
        return cid

    def run_of(cid):
        return _docker("inspect", "--format", '{{index .Config.Labels "vetaos.run_id"}}', cid,
                       check=True).stdout.strip()

    def network(run_id, label):
        name = f"veta-owner-{uuid.uuid4().hex[:8]}"
        _docker("network", "create", "--internal", "--label", f"vetaos.run_id={run_id}", "--label", label,
                name, check=True)
        networks.append(name)
        return name

    def exists(cid):
        return _docker("inspect", cid).returncode == 0

    try:
        other = leftover("vetaos.runner=somebody-else")
        unlabelled = leftover("vetaos.note=made-before-owner-labels")
        own = leftover(runner_label(stack.state_dir))
        mine = network(run_of(own), runner_label(stack.state_dir))
        theirs = network(run_of(own), "vetaos.runner=somebody-else")  # same run id, not ours
        stack.start_runner()
        wait_for(lambda: not exists(own), "the runner to remove its own leftover")
        wait_for(lambda: _docker("network", "inspect", mine).returncode != 0, "its own network to go")
        assert _docker("network", "inspect", theirs).returncode == 0
        assert exists(other)
        assert exists(unlabelled)
    finally:
        for cid in made:
            _docker("rm", "-f", cid)
        for name in networks:
            _docker("network", "rm", name)
