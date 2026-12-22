"""Slice D2, first commit: proof that the host has no address on the network of a run.

Ruling "D1 and D2, proof that the host has no address": after the proxy joined the network and before the
harness starts, the runner tries, from inside the proxy container, to connect to the gateway address of that
network. A connection or "refused" means the host answers: no container starts, the run is failed with code
runner_error. "No route" or a timeout is the pass. A missing gateway address in `inspect` is a pass.

Interface (decided in the D2 brief): module veta_runner.hostproof with
  network_gateway(network) -> Optional[str]          the IPAM gateway of `docker network inspect`
  host_answers(container, gateway, port=9, timeout=3.0) -> bool
        runs `docker exec <container> python -c <probe> <gateway> <port> <timeout>`; the probe prints exactly one
        word: connected | refused | noroute | timeout. True only for connected and refused.
  check_network(network, container) -> None          raises veta_runner.docker_cli.DockerError when the host answers
Every docker call goes through the module-level name `docker` of veta_runner.hostproof.
"""
import json
import subprocess

import pytest

from veta_runner import hostproof
from veta_runner.docker_cli import DockerError


def _done(stdout="", code=0):
    return subprocess.CompletedProcess(args=[], returncode=code, stdout=stdout, stderr="")


def _fake(monkeypatch, gateway="172.30.0.1", word="timeout", ipam=True):
    calls = []

    def fake_docker(args, timeout=120, quiet=False):
        calls.append(list(args))
        if args[:2] == ["network", "inspect"]:
            config = [{"Subnet": "172.30.0.0/16", **({"Gateway": gateway} if gateway else {})}] if ipam else []
            return _done(json.dumps([{"IPAM": {"Config": config}}]))
        if args[0] == "exec":
            return _done(word + "\n")
        raise AssertionError(args)

    monkeypatch.setattr(hostproof, "docker", fake_docker)
    return calls


def test_d2x_the_gateway_comes_from_the_ipam_config_of_the_network(monkeypatch):
    _fake(monkeypatch)
    assert hostproof.network_gateway("net1") == "172.30.0.1"
    _fake(monkeypatch, gateway=None)
    assert hostproof.network_gateway("net1") is None
    _fake(monkeypatch, ipam=False)
    assert hostproof.network_gateway("net1") is None


@pytest.mark.parametrize("word,answers", [("connected", True), ("refused", True), ("noroute", False),
                                          ("timeout", False)])
def test_d2x_connected_and_refused_mean_the_host_answers_noroute_and_timeout_do_not(monkeypatch, word, answers):
    calls = _fake(monkeypatch, word=word)
    assert hostproof.host_answers("proxy-1", "172.30.0.1", port=9, timeout=1.0) is answers
    exec_call = next(c for c in calls if c[0] == "exec")
    assert exec_call[1] == "proxy-1" and "172.30.0.1" in exec_call and "python" in exec_call


def test_d2x_a_probe_that_prints_anything_else_counts_as_the_host_answering(monkeypatch):
    _fake(monkeypatch, word="???")
    assert hostproof.host_answers("proxy-1", "172.30.0.1") is True  # fail closed


@pytest.mark.parametrize("word", ["connected", "refused", "???"])
def test_d2x_check_network_refuses_when_the_host_answers(monkeypatch, word):
    _fake(monkeypatch, word=word)
    with pytest.raises(DockerError):
        hostproof.check_network("net1", "proxy-1")


@pytest.mark.parametrize("word", ["noroute", "timeout"])
def test_d2x_check_network_passes_on_noroute_or_timeout(monkeypatch, word):
    _fake(monkeypatch, word=word)
    hostproof.check_network("net1", "proxy-1")


def test_d2x_a_network_without_a_gateway_address_is_a_pass_and_nothing_is_probed(monkeypatch):
    calls = _fake(monkeypatch, gateway=None)
    hostproof.check_network("net1", "proxy-1")
    assert not [c for c in calls if c[0] == "exec"]


def test_d2x_a_probe_that_cannot_run_is_not_a_proof(monkeypatch):
    def broken(args, timeout=120, quiet=False):
        if args[:2] == ["network", "inspect"]:
            return _done(json.dumps([{"IPAM": {"Config": [{"Gateway": "172.30.0.1"}]}}]))
        return _done("", code=1)

    monkeypatch.setattr(hostproof, "docker", broken)
    with pytest.raises(DockerError):
        hostproof.check_network("net1", "proxy-1")
