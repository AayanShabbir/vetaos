"""Proof that the host has no address on the network of a run.

After the proxy joined the network and before the harness starts, probe the network's gateway
from inside the proxy container. A connection or a refusal means the host answers: fail closed.
"No route", a timeout, or a network without a gateway address is the pass.
"""
import json

from veta_runner.docker_cli import DockerError, docker

PROBE = (
    "import errno,socket,sys\n"
    "host,port,limit=sys.argv[1],int(sys.argv[2]),float(sys.argv[3])\n"
    "try:\n"
    "    socket.create_connection((host, port), limit).close()\n"
    "    print('connected')\n"
    "except OSError as e:\n"
    "    if isinstance(e, (socket.timeout, TimeoutError)):\n"
    "        print('timeout')\n"
    "    elif e.errno in (errno.ECONNREFUSED, 111):\n"
    "        print('refused')\n"
    "    elif e.errno in (errno.ENETUNREACH, errno.EHOSTUNREACH, 101, 113):\n"
    "        print('noroute')\n"
    "    else:\n"
    "        print('error')\n"
)


def network_gateway(network):
    """Return the IPAM gateway address of a Docker network, or None when there is none."""
    proc = docker(["network", "inspect", network], timeout=30, quiet=True)
    if proc.returncode != 0:
        raise DockerError(f"network inspect failed for {network}")
    try:
        info = json.loads(proc.stdout)[0]
        config = (info.get("IPAM") or {}).get("Config") or []
        for entry in config:
            gateway = entry.get("Gateway") if isinstance(entry, dict) else None
            if isinstance(gateway, str) and gateway:
                return gateway
    except (ValueError, IndexError, KeyError, TypeError, AttributeError):
        return None
    return None


def host_answers(container, gateway, port=9, timeout=3.0):
    """Probe the gateway from inside `container`. True unless the probe saw no route or timed out."""
    proc = docker(
        ["exec", container, "python", "-c", PROBE, str(gateway), str(port), str(timeout)],
        timeout=timeout + 10,
        quiet=True,
    )
    if proc.returncode != 0:
        raise DockerError(f"host probe could not run in {container} (rc={proc.returncode})")
    word = (proc.stdout or "").strip()
    if word in ("noroute", "timeout"):
        return False
    return True  # connected, refused, or anything unexpected: fail closed


def check_network(network, container):
    """Raise DockerError when the host answers on the network's gateway address."""
    gateway = network_gateway(network)
    if not gateway:
        return
    if host_answers(container, gateway):
        raise DockerError(f"the host answers at {gateway} on network {network}")
