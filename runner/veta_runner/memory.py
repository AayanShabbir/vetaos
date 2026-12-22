"""Memory arithmetic for claim decisions (contract section 7)."""
from typing import Iterable

from veta_runner.config import DEFAULT_LIMIT_BYTES, GIB, MIB


def claim_allowance(
    available_bytes: int,
    limit_bytes: int = DEFAULT_LIMIT_BYTES,
    young_bytes: int = 0,
) -> tuple[bool, bool]:
    """Return (allow_child, allow_lead) for the claim request."""
    effective = int(available_bytes) - int(young_bytes)
    gap = 2 * GIB
    return (
        effective >= gap + limit_bytes,
        effective >= gap + 2 * limit_bytes,
    )


def read_mem_available_bytes(path: str = "/proc/meminfo") -> int:
    with open(path, "r", encoding="utf-8") as handle:
        for line in handle:
            if line.startswith("MemAvailable:"):
                parts = line.split()
                if len(parts) >= 2:
                    return int(parts[1]) * 1024
    raise ValueError(f"MemAvailable not found in {path}")


def young_limit_bytes(runs: Iterable, now: float) -> int:
    total = 0
    for run in runs:
        started = getattr(run, "container_started_at", None)
        if started is None or now - started < 60:
            total += getattr(run, "limit_bytes", DEFAULT_LIMIT_BYTES)
    return total
