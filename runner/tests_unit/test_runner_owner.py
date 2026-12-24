"""Every container and network carries the runner's own label, and recovery lists only that label."""
import inspect

from veta_runner import lifecycle


def test_the_owner_label_follows_the_state_folder(tmp_path):
    first = lifecycle.owner_label(tmp_path / "state")
    assert first == lifecycle.owner_label(tmp_path / "state")
    assert first != lifecycle.owner_label(tmp_path / "other")
    assert first.startswith("vetaos.runner=") and len(first) == len("vetaos.runner=") + 16


def test_every_create_call_sets_the_owner_label():
    source = inspect.getsource(lifecycle)
    created = source.count('f"vetaos.run_id={run.run_id}"')
    assert created == 4
    assert source.count('"--label",\n') >= created * 2
    assert source.count("self.owner_label,\n") == created + 1  # and the scratch removal helper
    assert 'f"label={self.owner_label}"' in inspect.getsource(lifecycle.Runner._remove_labelled_networks)
    assert 'f"label={self.owner_label}"' in inspect.getsource(lifecycle.Runner._recover_startup)
    assert "label=vetaos.run_id" not in source
