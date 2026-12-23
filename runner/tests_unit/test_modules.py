"""The tool folders in modules/harnesses and their validator."""
import json
import shutil
from pathlib import Path

import pytest

from veta_runner.config import ConfigError, parse_module
from veta_runner.modules import validate_all, validate_folder

HARNESSES = Path(__file__).resolve().parents[2] / "modules" / "harnesses"
DIGEST = "sha256:" + "ab" * 32


@pytest.fixture
def folder(tmp_path):
    """A copy of the codex folder that is complete and enabled."""
    path = tmp_path / "codex"
    shutil.copytree(HARNESSES / "codex", path)
    _edit(path, "enabled = false", "enabled = true")
    _edit(path, 'image = ""', f'image = "{DIGEST}"')
    validate_folder(path)
    return path


def _edit(folder, old, new, name="module.toml"):
    text = (folder / name).read_text()
    assert old in text
    (folder / name).write_text(text.replace(old, new, 1))


def test_every_folder_is_valid_and_reaches_only_its_own_vendor():
    modules = validate_all(HARNESSES)
    assert {name: data["network"]["hosts"] for name, data in modules.items()} == {
        "claude": ["api.anthropic.com", "platform.claude.com"],
        "codex": ["chatgpt.com", "auth.openai.com"],
        "deepseek": ["api.deepseek.com"],
    }
    assert {data["vendor"] for data in modules.values()} == {"anthropic", "openai", "deepseek"}


@pytest.mark.parametrize("name", ["claude", "codex"])
def test_the_package_lock_holds_the_version_and_a_hash_for_every_package(name):
    version = validate_folder(HARNESSES / name)["version"]
    packages = json.loads((HARNESSES / name / "package-lock.json").read_text())["packages"]
    assert version in packages.pop("")["dependencies"].values()
    assert packages and all(p["integrity"].startswith("sha512-") for p in packages.values())


@pytest.mark.parametrize("name", ["claude", "codex", "deepseek"])
def test_the_runner_refuses_a_disabled_module_even_with_an_image(name, tmp_path):
    shutil.copytree(HARNESSES / name, tmp_path / name)
    _edit(tmp_path / name, 'image = ""', f'image = "{DIGEST}"')
    with pytest.raises(ConfigError, match="disabled"):
        parse_module(str(tmp_path / name / "module.toml"))


def test_an_enabled_module_loads_in_the_runner(folder):
    module = parse_module(str(folder / "module.toml"))
    assert (module.image, module.account_field) == (DIGEST, "tokens.account_id")


@pytest.mark.parametrize("image", ["", "veta-codex:latest", "veta-codex", "sha256:abcd"])
def test_an_unlocked_image_is_refused(folder, image):
    _edit(folder, f'image = "{DIGEST}"', f'image = "{image}"')
    with pytest.raises(ConfigError, match="image"):
        validate_folder(folder)


def test_a_disabled_module_may_not_name_an_unlocked_image_or_hide_its_reason(tmp_path):
    shutil.copytree(HARNESSES / "codex", tmp_path / "codex")
    _edit(tmp_path / "codex", 'image = ""', 'image = "veta-codex:latest"')
    with pytest.raises(ConfigError, match="image"):
        validate_folder(tmp_path / "codex")
    _edit(tmp_path / "codex", 'image = "veta-codex:latest"', 'image = ""')
    _edit(tmp_path / "codex", "disabled_reason", "reason")
    with pytest.raises(ConfigError, match="disabled_reason"):
        validate_folder(tmp_path / "codex")


@pytest.mark.parametrize("new", [
    "FROM node:24-bookworm-slim\n#",
    "FROM --platform=linux/amd64 node:24\n#",
    "COPY --from=alpine:latest /x /x\nFROM ",
])
def test_an_unlocked_base_image_is_refused(folder, new):
    _edit(folder, "FROM ", new, "Dockerfile")
    with pytest.raises(ConfigError, match="Dockerfile"):
        validate_folder(folder)


@pytest.mark.parametrize("line", [
    "version =", "vendor =", "enabled =", "image =", "command =", "external_write =", "memory =", "credential_file =",
    "hosts =", "supported =", "harmless_edit =",
])
def test_a_missing_field_is_refused(folder, line):
    _edit(folder, "\n" + line, "\nother =")
    with pytest.raises(ConfigError, match=line.split()[0].replace("harmless_edit", "features")):
        validate_folder(folder)


def test_a_missing_sign_in_command_lock_or_dockerfile_is_refused(folder):
    _edit(folder, 'command = ["codex", "login", "--device-auth"]', "command = []")
    with pytest.raises(ConfigError, match="login.command"):
        validate_folder(folder)
    _edit(folder, "command = []", 'command = ["codex", "login"]')
    (folder / "package-lock.json").unlink()
    with pytest.raises(ConfigError, match="package-lock"):
        validate_folder(folder)
    (folder / "package-lock.json").write_text("{}")
    (folder / "Dockerfile").unlink()
    with pytest.raises(ConfigError, match="Dockerfile"):
        validate_folder(folder)


def test_a_feature_is_on_only_with_its_saved_test(folder):
    _edit(folder, "stop_halfway = false", "stop_halfway = true")
    with pytest.raises(ConfigError, match="stop_halfway"):
        validate_folder(folder)
    (folder / "proof").mkdir()
    (folder / "proof" / "stop_halfway.xml").write_text("<testsuites/>")
    validate_folder(folder)


@pytest.mark.parametrize("host", [
    "*", "*.openai.com", ".openai.com", "openai", "10.0.0.1", "[::1]", "chatgpt.com:443", "https://chatgpt.com",
    "chatgpt.com/x", "ChatGPT.com", "chatgpt.com.", "a,b.com", "chatgpt.com\\n",
    "github.com", "api.github.com", "uploads.github.com", "api.githubcopilot.com", "gitlab.com",
    "gmail.googleapis.com", "smtp.example.test", "mail.example.test", "graph.microsoft.com", "api.sendgrid.com",
    "slack.com", "hooks.slack.com", "discord.com", "x.com", "api.twitter.com", "www.linkedin.com",
    "mcp-proxy.anthropic.com",
])
def test_wildcards_and_write_sites_are_refused_by_the_validator_and_the_runner(folder, host):
    _edit(folder, '"auth.openai.com"', f'"{host}"')
    with pytest.raises(ConfigError, match="network host"):
        validate_folder(folder)
    with pytest.raises(ConfigError, match="network host"):
        parse_module(str(folder / "module.toml"))


def test_a_name_that_only_ends_like_a_write_site_is_allowed(folder):
    _edit(folder, '"auth.openai.com"', '"netflix.com"')
    validate_folder(folder)
