import pytest

from veta_runner.config import (
    ConfigError,
    DEFAULT_LIMIT_BYTES,
    GIB,
    MIB,
    load_config,
    parse_memory,
    parse_module,
)


def _env():
    return {
        "VETA_ENGINE_URL": "http://127.0.0.1:9/",
        "VETA_RUNNER_TOKEN": "t",
        "VETA_RUNNER_MODULES_DIR": "/m",
        "VETA_RUNNER_STATE_DIR": "/s",
        "VETA_RUNNER_REPO_BASE": "/r",
    }


def test_config_requires_each_variable_and_sets_defaults():
    cfg = load_config(_env())
    assert cfg.engine_url == "http://127.0.0.1:9"
    assert (cfg.heartbeat_s, cfg.claim_s) == (2.0, 1.0)
    for name in list(_env()):
        env = _env()
        del env[name]
        with pytest.raises(ConfigError) as info:
            load_config(env)
        assert name in str(info.value)
    custom = _env()
    custom["VETA_RUNNER_HEARTBEAT_S"] = "0.5"
    custom["VETA_RUNNER_CLAIM_S"] = "0.25"
    assert (load_config(custom).heartbeat_s, load_config(custom).claim_s) == (0.5, 0.25)


def test_parse_memory_and_module(tmp_path):
    assert parse_memory("1536m") == 1536 * MIB
    assert parse_memory("1g") == GIB
    with pytest.raises(ValueError):
        parse_memory("lots")
    digest = "sha256:" + "ab" * 32
    path = tmp_path / "module.toml"
    path.write_text(
        'version = "test-1"\n'
        f'image = "{digest}"\n'
        'command = ["python", "/opt/fake/harness.py"]\n\n'
        "[limits]\n"
        'memory = "256m"\n\n'
        "[login]\n"
        'credential_file = ".fake/creds.json"\n'
        'account_field = "account"\n\n'
        "[network]\n"
        'hosts = ["registry.example.test"]\n'
    )
    module = parse_module(str(path))
    assert module.image == digest
    assert module.command == ["python", "/opt/fake/harness.py"]
    assert module.memory == "256m" and module.memory_bytes == 256 * MIB
    assert module.credential_file == ".fake/creds.json"
    assert module.hosts == ["registry.example.test"]
    assert module.version == "test-1"
    defaults = tmp_path / "defaults.toml"
    defaults.write_text(f'image = "{digest}"\ncommand = ["true"]\n')
    default_module = parse_module(str(defaults))
    assert default_module.memory == "1536m"
    assert default_module.memory_bytes == DEFAULT_LIMIT_BYTES
    assert default_module.hosts == []
