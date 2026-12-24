"""What a row of the shared tool test leaves on disk: its proof and a renewed login."""
import os
import tempfile
from pathlib import Path

from veta_runner.modules import proof_text


def save_proof(folder: Path, data: dict, feature: str, passed: bool) -> None:
    path = folder / "proof" / f"{feature}.json"
    if not passed:
        path.unlink(missing_ok=True)
        return
    path.parent.mkdir(exist_ok=True)
    path.write_text(proof_text(folder.name, data, feature), encoding="utf-8")


def return_login(stored: Path, login: Path) -> None:
    """Many vendors end the old login when they renew it, so a renewed one must outlive the test."""
    renewed, login = stored.read_bytes(), login.resolve()
    if renewed == login.read_bytes():
        return
    fd, temp_name = tempfile.mkstemp(prefix=f".{login.name}.", dir=login.parent)  # mode 0600
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(renewed)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_name, login)
    except OSError:
        os.unlink(temp_name)
        raise
