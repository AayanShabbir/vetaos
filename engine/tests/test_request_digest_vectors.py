"""The app hashes the terms itself before the approval dialog, so both sides pin the same vectors."""
import json
from pathlib import Path

import pytest

from veta_engine import dispatch

_NAME = "vectors/request_digest.json"
_FILE = Path(__file__).parent / _NAME
_VECTORS = json.loads(_FILE.read_text())["vectors"]


@pytest.mark.parametrize("vector", _VECTORS, ids=[v["name"] for v in _VECTORS])
def test_request_digest_vector(vector):
    assert dispatch._digest(vector["terms"]) == vector["digest"]


def test_the_app_pins_the_same_vectors():
    app_copy = Path(__file__).resolve().parents[2] / "desktop" / "test" / _NAME
    if not app_copy.exists():
        pytest.skip("engine checked out without the app")
    assert app_copy.read_bytes() == _FILE.read_bytes()
