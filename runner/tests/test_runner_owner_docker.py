"""A runner removes only the containers it created (needs Docker)."""
import uuid

from conftest import _docker, runner_label, wait_for


def test_a_runner_removes_its_own_leftover_and_no_other(stack):
    made = []

    def leftover(label):
        run_id = f"left-{uuid.uuid4().hex[:8]}"
        cid = _docker("run", "-d", "--label", f"vetaos.run_id={run_id}", "--label", "vetaos.role=harness",
                      "--label", label, "--entrypoint", "python", stack.image_id,
                      "-c", "import time; time.sleep(300)", check=True).stdout.strip()
        made.append(cid)
        return cid

    def exists(cid):
        return _docker("inspect", cid).returncode == 0

    try:
        other = leftover("vetaos.runner=somebody-else")
        unlabelled = leftover("vetaos.note=made-before-owner-labels")
        own = leftover(runner_label(stack.state_dir))
        stack.start_runner()
        wait_for(lambda: not exists(own), "the runner to remove its own leftover")
        assert exists(other)
        assert exists(unlabelled)
    finally:
        for cid in made:
            _docker("rm", "-f", cid)
