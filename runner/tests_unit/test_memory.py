from veta_runner.config import GIB, MIB
from veta_runner.memory import claim_allowance, read_mem_available_bytes, young_limit_bytes


class _Run:
    def __init__(self, started, limit):
        self.container_started_at = started
        self.limit_bytes = limit


def test_claim_allowance_thresholds():
    limit = 1536 * MIB
    assert claim_allowance(2 * GIB + limit, limit) == (True, False)
    assert claim_allowance(2 * GIB + limit - 1, limit) == (False, False)
    assert claim_allowance(2 * GIB + 2 * limit, limit) == (True, True)
    assert claim_allowance(2 * GIB + 2 * limit - 1, limit) == (True, False)


def test_young_containers_count_at_full_limit():
    limit = 1536 * MIB
    available = 2 * GIB + 2 * limit
    assert claim_allowance(available, limit, limit) == (True, False)
    assert claim_allowance(available + limit, limit, limit) == (True, True)
    now = 1000.0
    runs = [_Run(now - 10, 256 * MIB), _Run(now - 90, 512 * MIB), _Run(None, 128 * MIB)]
    assert young_limit_bytes(runs, now) == (256 + 128) * MIB


def test_read_mem_available(tmp_path):
    path = tmp_path / "meminfo"
    path.write_text("MemTotal: 8192 kB\nMemAvailable: 2048 kB\nMemFree: 1 kB\n")
    assert read_mem_available_bytes(str(path)) == 2048 * 1024
    path.write_text("MemTotal: 1 kB\n")
    try:
        read_mem_available_bytes(str(path))
    except ValueError:
        pass
    else:
        raise AssertionError("missing MemAvailable must raise")
