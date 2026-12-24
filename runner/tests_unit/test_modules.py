"""The tool folders in modules/harnesses and their validator."""
import json
import re
import shutil
import tomllib
from pathlib import Path

import pytest

from tests_tools.tool_files import return_login, save_proof
from veta_runner.config import ConfigError, parse_module
from veta_runner.modules import SAFETY_FEATURES, proof_text, validate_all, validate_folder

HARNESSES = Path(__file__).resolve().parents[2] / "modules" / "harnesses"
DIGEST = "sha256:" + "ab" * 32


def _copy_unbuilt(name, path):
    """A copy of a tool folder without the image id that a host's build put in it."""
    shutil.copytree(HARNESSES / name, path)
    toml = path / "module.toml"
    toml.write_text(re.sub(r'^image = ".*"$', 'image = ""', toml.read_text(), flags=re.M))


@pytest.fixture
def folder(tmp_path):
    """A copy of the codex folder that is complete, proven and enabled."""
    path = tmp_path / "codex"
    _copy_unbuilt("codex", path)
    _edit(path, "enabled = false", "enabled = true")
    _edit(path, 'image = ""', f'image = "{DIGEST}"')
    for feature in SAFETY_FEATURES:
        _edit(path, f"{feature} = false", f"{feature} = true")
    _prove(path, *SAFETY_FEATURES)
    validate_folder(path)
    return path


def _prove(folder, *features):
    data = tomllib.loads((folder / "module.toml").read_text())
    for feature in features:
        save_proof(folder, data, feature, passed=True)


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
    assert all(data["external_write"] for data in modules.values()), "a run holds the login of its vendor"


@pytest.mark.parametrize("name", ["claude", "codex"])
def test_the_package_lock_holds_the_version_and_a_hash_for_every_package(name):
    version = validate_folder(HARNESSES / name)["version"]
    packages = json.loads((HARNESSES / name / "package-lock.json").read_text())["packages"]
    assert version in packages.pop("")["dependencies"].values()
    assert packages and all(p["integrity"].startswith("sha512-") for p in packages.values())


@pytest.mark.parametrize("name", ["claude", "codex", "deepseek"])
def test_the_runner_refuses_a_disabled_module_even_with_an_image(name, tmp_path):
    _copy_unbuilt(name, tmp_path / name)
    _edit(tmp_path / name, 'image = ""', f'image = "{DIGEST}"')
    toml = tmp_path / name / "module.toml"  # a tool that is switched on is switched off in the copy
    toml.write_text(toml.read_text().replace("\nenabled = true\n", '\nenabled = false\ndisabled_reason = "off"\n'))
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
    _copy_unbuilt("codex", tmp_path / "codex")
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
    _edit(folder, "savant_read = false", "savant_read = true")
    with pytest.raises(ConfigError, match="savant_read"):
        validate_folder(folder)
    _prove(folder, "savant_read")
    validate_folder(folder)


@pytest.mark.parametrize("feature", SAFETY_FEATURES)
def test_a_tool_is_enabled_only_with_every_safety_row(folder, feature):
    _edit(folder, f"{feature} = true", f"{feature} = false")
    with pytest.raises(ConfigError, match=feature):
        validate_folder(folder)
    _edit(folder, "enabled = true", "enabled = false")
    validate_folder(folder)


@pytest.mark.parametrize("old, new", [
    ('"passed"', '"failed"'), ('"passed"', '"skipped"'), ('"codex"', '"claude"'), ("stop_halfway", "harmless_edit"),
    ("ab" * 32, "cd" * 32), ("0.180.0", "0.179.0"), ("--disable apps ", ""), ("auth.openai.com", "api.openai.com"),
    ("{", '{"hostname": "some-laptop.local",'),
])
def test_a_proof_with_any_other_content_is_refused(folder, old, new):
    _edit(folder, old, new, "proof/stop_halfway.json")
    with pytest.raises(ConfigError, match="proof/stop_halfway.json"):
        validate_folder(folder)


@pytest.mark.parametrize("name, text", [
    ("stop_halfway.json", ""), ("stop_halfway.json", "{}"), ("junit.xml", '<testsuite hostname="some-laptop.local"/>'),
])
def test_an_empty_proof_and_raw_test_output_are_refused(folder, name, text):
    (folder / "proof" / name).write_text(text)
    with pytest.raises(ConfigError, match=f"proof/{name}"):
        validate_folder(folder)


@pytest.mark.parametrize("old, new", [("ab" * 32, "cd" * 32), ("--disable apps ", "")])
def test_a_proof_does_not_outlive_a_change_of_the_tool(folder, old, new):
    _edit(folder, old, new)
    with pytest.raises(ConfigError, match="proof/"):
        validate_folder(folder)


def test_a_failed_row_takes_the_older_proof_away(folder):
    data = validate_folder(folder)
    assert (folder / "proof" / "stop_halfway.json").read_text() == proof_text(folder.name, data, "stop_halfway")
    save_proof(folder, data, "stop_halfway", passed=False)
    with pytest.raises(ConfigError, match="stop_halfway"):
        validate_folder(folder)


def test_a_login_the_tool_renewed_goes_back_to_its_file(tmp_path):
    login, stored = tmp_path / "login.json", tmp_path / "stored.json"
    login.write_text("old")
    login.chmod(0o644)
    stored.write_text("old")
    before = login.stat().st_ino
    return_login(stored, login)
    assert login.stat().st_ino == before, "an unchanged login is not written"
    stored.write_text("new")
    return_login(stored, login)
    assert login.read_text() == "new" and login.stat().st_mode & 0o777 == 0o600
    assert sorted(path.name for path in tmp_path.iterdir()) == ["login.json", "stored.json"]


@pytest.mark.parametrize("host", [
    "*", "*.openai.com", ".openai.com", "openai", "10.0.0.1", "[::1]", "chatgpt.com:443", "https://chatgpt.com",
    "chatgpt.com/x", "ChatGPT.com", "chatgpt.com.", "a,b.com", "chatgpt.com\\n",
    "github.com", "api.github.com", "uploads.github.com", "api.githubcopilot.com", "gitlab.com",
    "gmail.googleapis.com", "smtp.example.test", "mail.example.test", "graph.microsoft.com", "api.sendgrid.com",
    "slack.com", "hooks.slack.com", "discord.com", "x.com", "api.twitter.com", "www.linkedin.com",
    "mcp-proxy.anthropic.com", "email-smtp.us-east-1.amazonaws.com", "api.mailgun.com", "chat.googleapis.com",
    "mastodon.social", "acme.ghe.com", "dev.azure.com", "codeberg.org", "ghcr.io", "hooks.zapier.com", "webhook.site",
    "netflix.com", "evil.chatgpt.com",
])
def test_every_host_off_the_allow_list_is_refused_by_the_validator_and_the_runner(folder, host):
    _edit(folder, '"auth.openai.com"', f'"{host}"')
    with pytest.raises(ConfigError, match="network host"):
        validate_folder(folder)
    with pytest.raises(ConfigError, match="network host"):
        parse_module(str(folder / "module.toml"))
