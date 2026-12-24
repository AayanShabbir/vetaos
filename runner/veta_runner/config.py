"""Configuration, logging and module.toml parsing."""
import os
import re
import sys
import tomllib
from dataclasses import dataclass, field
from typing import List, Optional
from urllib.parse import urlsplit

MIB = 1024 * 1024
GIB = 1024 * MIB
DEFAULT_LIMIT_BYTES = 1536 * MIB
DEFAULT_LIMIT_TEXT = "1536m"


def log(message: str) -> None:
    print(message, file=sys.stderr, flush=True)


class ConfigError(Exception):
    pass


@dataclass
class Config:
    engine_url: str
    token: str
    modules_dir: str
    state_dir: str
    repo_base: str
    heartbeat_s: float = 2.0
    claim_s: float = 1.0
    # the engine as the proxy container of a run reaches it; None means engine_url
    proxy_engine_url: Optional[str] = None
    # the web gate address the container reaches through its proxy, and its passes file
    webgate_url: Optional[str] = None
    webgate_passes: Optional[str] = None


REQUIRED = (
    "VETA_ENGINE_URL",
    "VETA_RUNNER_TOKEN",
    "VETA_RUNNER_MODULES_DIR",
    "VETA_RUNNER_STATE_DIR",
    "VETA_RUNNER_REPO_BASE",
)


def _seconds(env, name: str, default: str) -> float:
    raw = env.get(name, default)
    try:
        value = float(raw)
    except (TypeError, ValueError) as exc:
        raise ConfigError(f"{name} must be a number, got {raw!r}") from exc
    if value <= 0:
        raise ConfigError(f"{name} must be positive, got {raw!r}")
    return value


def _engine_address(url: str) -> str:
    """A plain http(s) base address: the proxy of a run forwards to it and to nothing else."""
    try:
        parts = urlsplit(url)
        parts.port  # raises on a port that is not a number
    except ValueError as exc:
        raise ConfigError(f"the engine address for the proxy is invalid: {exc}") from exc
    if (
        parts.scheme not in ("http", "https")
        or not parts.hostname
        or "@" in parts.netloc
        or parts.query
        or parts.fragment
        or not re.fullmatch(r"[\x21-\x7e]+", url)
    ):
        raise ConfigError(
            "the engine address for the proxy must be http(s)://host[:port][/path] "
            "(VETA_RUNNER_PROXY_ENGINE_URL, or VETA_ENGINE_URL)"
        )
    return url.rstrip("/")


def _webgate_address(url: str) -> str:
    try:
        parts = urlsplit(url)
        parts.port  # raises on a port that is not a number
    except ValueError as exc:
        raise ConfigError(f"the web gate address is invalid: {exc}") from exc
    if (
        parts.scheme != "http"
        or not parts.hostname
        or "@" in parts.netloc
        or parts.path not in ("", "/")
        or parts.query
        or parts.fragment
        or not re.fullmatch(r"[\x21-\x7e]+", url)
    ):
        raise ConfigError(
            "the web gate address must be http://host[:port] "
            "(VETA_RUNNER_WEBGATE_URL, with VETA_RUNNER_WEBGATE_PASSES)"
        )
    return url.rstrip("/")


def load_config(env) -> Config:
    for name in REQUIRED:
        if not env.get(name):
            raise ConfigError(f"missing required environment variable {name}")
    webgate_url = (env.get("VETA_RUNNER_WEBGATE_URL") or "").strip()
    webgate_passes = (env.get("VETA_RUNNER_WEBGATE_PASSES") or "").strip()
    if bool(webgate_url) != bool(webgate_passes):
        raise ConfigError(
            "VETA_RUNNER_WEBGATE_URL and VETA_RUNNER_WEBGATE_PASSES must be set together"
        )
    return Config(
        engine_url=env["VETA_ENGINE_URL"].rstrip("/"),
        token=env["VETA_RUNNER_TOKEN"],
        modules_dir=env["VETA_RUNNER_MODULES_DIR"],
        state_dir=env["VETA_RUNNER_STATE_DIR"],
        repo_base=env["VETA_RUNNER_REPO_BASE"],
        heartbeat_s=_seconds(env, "VETA_RUNNER_HEARTBEAT_S", "2"),
        claim_s=_seconds(env, "VETA_RUNNER_CLAIM_S", "1"),
        proxy_engine_url=_engine_address(
            env.get("VETA_RUNNER_PROXY_ENGINE_URL") or env["VETA_ENGINE_URL"]
        ),
        webgate_url=_webgate_address(webgate_url) if webgate_url else None,
        webgate_passes=webgate_passes or None,
    )


@dataclass
class Module:
    image: str
    command: List[str]
    memory: str = DEFAULT_LIMIT_TEXT
    memory_bytes: int = DEFAULT_LIMIT_BYTES
    hosts: List[str] = field(default_factory=list)
    credential_file: Optional[str] = None
    account_field: Optional[str] = None
    version: str = ""


def parse_memory(text: str) -> int:
    match = re.fullmatch(r"\s*(\d+)\s*([mMgG]?)\s*", str(text))
    if not match:
        raise ValueError(f"invalid memory limit {text!r}")
    number = int(match.group(1))
    suffix = match.group(2).lower()
    if suffix == "m":
        return number * MIB
    if suffix == "g":
        return number * GIB
    return number


def has_digest(image: str) -> bool:
    if image.startswith("sha256:"):
        return re.fullmatch(r"sha256:[0-9a-f]{64}", image) is not None
    return re.fullmatch(r"[^@\s]+@sha256:[0-9a-f]{64}", image) is not None


# Every host a run may reach, on port 443. A new tool adds its host here, in review. Never a host for mail,
# posting or code writes, and never mcp-proxy.anthropic.com: it carries the connectors of a Claude account.
ALLOWED_HOSTS = {
    "api.anthropic.com", "platform.claude.com", "chatgpt.com", "auth.openai.com", "api.deepseek.com",
    "registry.example.test",  # reserved name that never resolves, used by the runner's own tests
}


def check_host(host: str) -> None:
    if host not in ALLOWED_HOSTS:
        raise ConfigError(f"network host {host!r} is not on the allow list ALLOWED_HOSTS")


def parse_module(path: str) -> Module:
    try:
        with open(path, "rb") as handle:
            data = tomllib.load(handle)
    except (OSError, tomllib.TOMLDecodeError) as exc:
        raise ConfigError(f"cannot read module config {path}: {exc}") from exc
    if data.get("enabled", True) is not True:
        raise ConfigError(f"module config {path}: module is disabled: {data.get('disabled_reason')}")
    image = data.get("image")
    command = data.get("command")
    if not isinstance(image, str) or not image:
        raise ConfigError(f"module config {path}: image is required")
    if not has_digest(image):
        raise ConfigError(f"module config {path}: image must be a digest (sha256:<64 hex>)")
    if (
        not isinstance(command, list)
        or not command
        or not all(isinstance(part, str) for part in command)
    ):
        raise ConfigError(f"module config {path}: command must be a non-empty string array")
    limits = data.get("limits") or {}
    memory = limits.get("memory", DEFAULT_LIMIT_TEXT) if isinstance(limits, dict) else DEFAULT_LIMIT_TEXT
    try:
        memory_bytes = parse_memory(memory)
    except ValueError as exc:
        raise ConfigError(f"module config {path}: {exc}") from exc
    login = data.get("login") or {}
    network = data.get("network") or {}
    hosts = network.get("hosts", []) if isinstance(network, dict) else []
    if not isinstance(hosts, list) or not all(isinstance(host, str) for host in hosts):
        raise ConfigError(f"module config {path}: network.hosts must be a string array")
    try:
        for host in hosts:
            check_host(host)
    except ConfigError as exc:
        raise ConfigError(f"module config {path}: {exc}") from exc
    return Module(
        image=image,
        command=list(command),
        memory=str(memory),
        memory_bytes=memory_bytes,
        hosts=list(hosts),
        credential_file=login.get("credential_file") if isinstance(login, dict) else None,
        account_field=login.get("account_field") if isinstance(login, dict) else None,
        version=str(data.get("version", "")),
    )


def load_module(modules_dir: str, harness: str) -> Module:
    return parse_module(os.path.join(modules_dir, harness, "module.toml"))
