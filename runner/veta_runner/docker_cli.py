"""Thin subprocess wrapper around the docker CLI."""
import subprocess

from veta_runner.config import log


class DockerError(Exception):
    pass


def docker(args, timeout: float = 120, quiet: bool = False) -> subprocess.CompletedProcess:
    try:
        proc = subprocess.run(
            ["docker", *args], capture_output=True, text=True, timeout=timeout
        )
    except FileNotFoundError as exc:
        if not quiet:
            log(f"docker command failed: docker not found ({exc})")
        raise DockerError("docker not found") from exc
    except subprocess.TimeoutExpired as exc:
        if not quiet:
            log(f"docker {' '.join(args)} timed out after {timeout}s")
        raise DockerError(f"docker timeout: {args[:2]}") from exc
    if proc.returncode != 0 and not quiet:
        detail = (proc.stderr or proc.stdout or "").strip().replace("\n", " ")[:400]
        log(f"docker command failed rc={proc.returncode}: docker {' '.join(args)} :: {detail}")
    return proc


def docker_ok(args, timeout: float = 120, quiet: bool = False) -> str:
    proc = docker(args, timeout=timeout, quiet=quiet)
    if proc.returncode != 0:
        detail = (proc.stderr or proc.stdout or "").strip()[:400]
        raise DockerError(f"docker {' '.join(args[:2])} failed rc={proc.returncode}: {detail}")
    return proc.stdout


def inspect_field(container_id: str, template: str, quiet: bool = True) -> str:
    proc = docker(["inspect", "--format", template, container_id], timeout=30, quiet=quiet)
    if proc.returncode != 0:
        return ""
    return proc.stdout.strip()
