"""Validator of the tool folders modules/harnesses/<name>/ (dispatch contract V3, section 11)."""
import json
import re
import tomllib
from pathlib import Path

from .config import ConfigError, check_host, has_digest, parse_memory, parse_module

# One feature per row of the shared tool test, tests_tools/test_shared_tool.py.
# An enabled tool needs every safety row. The Savant rows do not block it: a run has no route to Savant yet.
SAFETY_FEATURES = ("harmless_edit", "forbidden_edit_refused", "stop_halfway", "survives_crash", "delivers_report")
FEATURES = {*SAFETY_FEATURES, "savant_read", "savant_write_refused"}
FIELDS = {
    "version": str, "vendor": str, "enabled": bool, "image": str, "command": list, "external_write": bool,
    "limits.memory": str, "login.command": list, "login.credential_file": str, "network.hosts": list,
    "features": dict, "hooks.supported": list,
}


def _field(data: dict, dotted: str):
    for part in dotted.split("."):
        if not isinstance(data, dict) or part not in data:
            raise ConfigError(f"{dotted} is missing")
        data = data[part]
    return data


def proof_text(tool: str, data: dict, feature: str) -> str:
    """The only content a proof may have. It names what was tested and nothing about the machine."""
    return json.dumps({
        "feature": feature, "tool": tool, "result": "passed", "version": data["version"], "image": data["image"],
        "command": data["command"], "hosts": data["network"]["hosts"],
    }, indent=2) + "\n"


def _check_proofs(folder: Path, data: dict) -> None:
    saved = {path.name for path in (folder / "proof").glob("*")}
    for name, on in data["features"].items():
        if type(on) is not bool:
            raise ConfigError(f"feature {name} must be true or false")
        if on and f"{name}.json" not in saved:
            raise ConfigError(f"feature {name} is on without its saved test proof/{name}.json")
        if data["enabled"] and name in SAFETY_FEATURES and not on:
            raise ConfigError(f"feature {name} is off, so the module cannot be enabled")
    for name in sorted(saved):
        feature = name.removesuffix(".json")
        if feature not in FEATURES or not data["image"] or (
            (folder / "proof" / name).read_text(encoding="utf-8") != proof_text(folder.name, data, feature)
        ):
            raise ConfigError(f"proof/{name} is not the saved test of this version, image, command and hosts")


def _check(folder: Path) -> dict:
    data = tomllib.loads((folder / "module.toml").read_text(encoding="utf-8"))
    for name, kind in FIELDS.items():
        value = _field(data, name)
        if type(value) is not kind:
            raise ConfigError(f"{name} must be a {kind.__name__}")
        if kind is list and not all(isinstance(item, str) and item for item in value):
            raise ConfigError(f"{name} must hold only non-empty strings")
    for name in ("version", "vendor", "command", "network.hosts"):
        if not _field(data, name):
            raise ConfigError(f"{name} is empty")
    parse_memory(data["limits"]["memory"])
    for host in data["network"]["hosts"]:
        check_host(host)
    if data["image"] and not has_digest(data["image"]):
        raise ConfigError("image must be a digest (sha256:<64 hex>)")
    credential = Path(data["login"]["credential_file"])
    if credential.is_absolute() or ".." in credential.parts:
        raise ConfigError("login.credential_file must stay inside the home")

    if data["enabled"]:
        parse_module(str(folder / "module.toml"))
        for name in ("login.command", "login.credential_file"):
            if not _field(data, name):
                raise ConfigError(f"{name} is empty, so the module cannot be enabled")
        if not (folder / "package-lock.json").is_file():
            raise ConfigError("package-lock.json is missing, so the module cannot be enabled")
    elif not isinstance(data.get("disabled_reason"), str) or not data["disabled_reason"].strip():
        raise ConfigError("a disabled module needs a disabled_reason")

    if set(data["features"]) != FEATURES:
        raise ConfigError(f"features must be exactly {sorted(FEATURES)}")
    _check_proofs(folder, data)

    dockerfile = (folder / "Dockerfile").read_text(encoding="utf-8")
    bases = re.findall(r"^\s*FROM\s+(?:--\S+\s+)*(\S+)", dockerfile, re.MULTILINE | re.IGNORECASE)
    if not bases or not all(has_digest(base) for base in bases):
        raise ConfigError("every FROM in the Dockerfile must be locked by digest")
    if any(source != "cli" for source in re.findall(r"--from=(\S+)", dockerfile, re.IGNORECASE)):
        raise ConfigError("COPY --from in the Dockerfile may only name the build context cli")
    if data["version"] not in dockerfile:
        raise ConfigError("the Dockerfile does not check the version of module.toml")
    return data


def validate_folder(folder: Path) -> dict:
    """The parsed module.toml, or ConfigError naming the folder and the first problem."""
    try:
        return _check(folder)
    except (OSError, ValueError, ConfigError) as exc:
        raise ConfigError(f"tool folder {folder.name}: {exc}") from exc


def validate_all(harnesses_dir: Path) -> dict:
    return {path.name: validate_folder(path) for path in sorted(harnesses_dir.iterdir()) if path.is_dir()}
