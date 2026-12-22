"""Slice D2, first commit: the Docker proof that the host has no address on the network of a run.

Ruling "D1 and D2, proof that the host has no address" (DISPATCH-CONTRACT-V3.md section 14). A plain internal
network leaves the gateway address on the host, so the proof must show red there and pass on a network with
`com.docker.network.bridge.inhibit_ipv4=true`. Needs real Docker; in the CI job `runner` VETA_DOCKER_TESTS=1
makes a missing Docker a failure. The module `veta_runner.hostproof` is described in
`tests_unit/test_d2_hostproof.py`.
"""
import socket
import sys
import threading
import uuid

import pytest

from conftest import RUNNER_DIR, _docker

sys.path.insert(0, str(RUNNER_DIR))

pytestmark = pytest.mark.usefixtures("docker_ready")


def test_d2_the_host_proof_is_red_on_an_internal_network_without_the_setting(harness_image):
    from veta_runner import hostproof

    server = socket.socket()
    server.bind(("0.0.0.0", 0))
    server.listen(16)
    port = server.getsockname()[1]

    def accept_loop():
        while True:
            try:
                conn, _addr = server.accept()
            except OSError:
                return
            conn.close()

    threading.Thread(target=accept_loop, daemon=True).start()
    tag = uuid.uuid4().hex[:8]
    red, green = f"d2-red-{tag}", f"d2-green-{tag}"
    try:
        _docker("network", "create", "--internal", red, check=True)
        _docker("network", "create", "--internal", "-o", "com.docker.network.bridge.inhibit_ipv4=true",
                green, check=True)
        for net in (red, green):
            _docker("run", "-d", "--name", f"{net}-c", "--network", net, "--entrypoint", "sleep",
                    harness_image, "120", check=True)
        red_gateway = hostproof.network_gateway(red)
        assert red_gateway, "a plain internal network must show a gateway address"
        assert hostproof.host_answers(f"{red}-c", red_gateway, port=port) is True
        with pytest.raises(Exception):
            hostproof.check_network(red, f"{red}-c")
        hostproof.check_network(green, f"{green}-c")
        green_gateway = hostproof.network_gateway(green)
        if green_gateway:
            assert hostproof.host_answers(f"{green}-c", green_gateway, port=port) is False
    finally:
        server.close()
        for net in (red, green):
            _docker("rm", "-f", f"{net}-c")
            _docker("network", "rm", net)
