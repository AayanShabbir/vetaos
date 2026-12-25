//! Configuration, logging and module.toml parsing. Mirrors runner/veta_runner/config.py.
use std::collections::HashMap;
use std::fmt;
use std::fs;
use std::path::Path;

pub const MIB: u64 = 1024 * 1024;
pub const GIB: u64 = 1024 * MIB;
pub const DEFAULT_LIMIT_BYTES: u64 = 1536 * MIB;
pub const DEFAULT_LIMIT_TEXT: &str = "1536m";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConfigError(pub String);

impl fmt::Display for ConfigError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for ConfigError {}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValueError(pub String);

impl fmt::Display for ValueError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for ValueError {}

#[derive(Debug, Clone, PartialEq)]
pub struct Config {
    pub engine_url: String,
    pub token: String,
    pub modules_dir: String,
    pub state_dir: String,
    pub repo_base: String,
    pub heartbeat_s: f64,
    pub claim_s: f64,
    pub proxy_engine_url: Option<String>,
    pub webgate_url: Option<String>,
    pub webgate_passes: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Module {
    pub image: String,
    pub command: Vec<String>,
    pub memory: String,
    pub memory_bytes: u64,
    pub hosts: Vec<String>,
    pub credential_file: Option<String>,
    pub account_field: Option<String>,
    pub version: String,
}

pub const REQUIRED: [&str; 5] = [
    "VETA_ENGINE_URL",
    "VETA_RUNNER_TOKEN",
    "VETA_RUNNER_MODULES_DIR",
    "VETA_RUNNER_STATE_DIR",
    "VETA_RUNNER_REPO_BASE",
];

/// A Python repr for a string, so error messages read like the Python runner's.
pub(crate) fn py_repr(text: &str) -> String {
    let quote = if text.contains('\'') && !text.contains('"') {
        '"'
    } else {
        '\''
    };
    let mut out = String::new();
    out.push(quote);
    for ch in text.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if c == quote => {
                out.push('\\');
                out.push(c);
            }
            c if (c as u32) < 0x20 || c as u32 == 0x7f => {
                out.push_str(&format!("\\x{:02x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out.push(quote);
    out
}

/// Python's str() for the TOML values that can appear in module fields.
pub(crate) fn py_str(value: &toml::Value) -> String {
    match value {
        toml::Value::String(s) => s.clone(),
        toml::Value::Integer(i) => i.to_string(),
        toml::Value::Float(f) => {
            let text = f.to_string();
            if text.contains('.') || text.contains('e') || text.contains('E') {
                text
            } else {
                format!("{text}.0")
            }
        }
        toml::Value::Boolean(true) => "True".into(),
        toml::Value::Boolean(false) => "False".into(),
        toml::Value::Datetime(d) => d.to_string(),
        toml::Value::Array(a) => {
            let parts: Vec<String> = a
                .iter()
                .map(|v| match v {
                    toml::Value::String(s) => py_repr(s),
                    other => py_str(other),
                })
                .collect();
            format!("[{}]", parts.join(", "))
        }
        toml::Value::Table(_) => "{...}".into(),
    }
}

fn seconds(env: &HashMap<String, String>, name: &str, default: &str) -> Result<f64, ConfigError> {
    let raw = env.get(name).map(String::as_str).unwrap_or(default);
    let value: f64 = raw
        .parse()
        .map_err(|_| ConfigError(format!("{name} must be a number, got {}", py_repr(raw))))?;
    if value <= 0.0 {
        return Err(ConfigError(format!(
            "{name} must be positive, got {}",
            py_repr(raw)
        )));
    }
    Ok(value)
}

struct UrlParts {
    scheme: String,
    netloc: String,
    hostname: String,
    path: String,
    query: String,
    fragment: String,
}

fn parse_url(url: &str) -> Result<UrlParts, String> {
    let mut scheme = String::new();
    let mut rest = url;
    if let Some(colon) = url.find(':') {
        let candidate = &url[..colon];
        let valid = candidate
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_alphabetic())
            && candidate
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.'));
        if valid && !candidate.contains(['/', '?', '#']) {
            scheme = candidate.to_ascii_lowercase();
            rest = &url[colon + 1..];
        }
    }
    let (netloc, after_netloc) = if let Some(after) = rest.strip_prefix("//") {
        let end = after.find(['/', '?', '#']).unwrap_or(after.len());
        (after[..end].to_string(), &after[end..])
    } else {
        (String::new(), rest)
    };
    let (before_fragment, fragment) = match after_netloc.find('#') {
        Some(i) => (&after_netloc[..i], &after_netloc[i + 1..]),
        None => (after_netloc, ""),
    };
    let (path, query) = match before_fragment.find('?') {
        Some(i) => (&before_fragment[..i], &before_fragment[i + 1..]),
        None => (before_fragment, ""),
    };
    let hostinfo = netloc.rsplit('@').next().unwrap_or("");
    let (hostname, port) = if let Some(open) = hostinfo.find('[') {
        let after_open = &hostinfo[open + 1..];
        let Some(close) = after_open.find(']') else {
            return Err("Invalid IPv6 URL".into());
        };
        let hostname = &after_open[..close];
        let tail = &after_open[close + 1..];
        let port = if tail.is_empty() {
            None
        } else if let Some(p) = tail.strip_prefix(':') {
            Some(p)
        } else {
            return Err("Invalid IPv6 URL".into());
        };
        (hostname.to_ascii_lowercase(), port)
    } else {
        match hostinfo.split_once(':') {
            Some((host, port)) => (host.to_ascii_lowercase(), Some(port)),
            None => (hostinfo.to_ascii_lowercase(), None),
        }
    };
    if let Some(port) = port
        && !port.is_empty()
    {
        let number: i64 = port.parse().map_err(|_| {
            format!(
                "Port could not be cast to integer value as {}",
                py_repr(port)
            )
        })?;
        if !(0..=65535).contains(&number) {
            return Err("Port out of range 0-65535".into());
        }
    }
    Ok(UrlParts {
        scheme,
        netloc,
        hostname,
        path: path.to_string(),
        query: query.to_string(),
        fragment: fragment.to_string(),
    })
}

/// A plain http(s) base address: the proxy of a run forwards to it and to nothing else.
fn engine_address(url: &str) -> Result<String, ConfigError> {
    let parts = parse_url(url).map_err(|exc| {
        ConfigError(format!(
            "the engine address for the proxy is invalid: {exc}"
        ))
    })?;
    if !matches!(parts.scheme.as_str(), "http" | "https")
        || parts.hostname.is_empty()
        || parts.netloc.contains('@')
        || !parts.query.is_empty()
        || !parts.fragment.is_empty()
        || !url.chars().all(|c| ('\x21'..='\x7e').contains(&c))
    {
        return Err(ConfigError(
            "the engine address for the proxy must be http(s)://host[:port][/path] \
             (VETA_RUNNER_PROXY_ENGINE_URL, or VETA_ENGINE_URL)"
                .into(),
        ));
    }
    Ok(url.trim_end_matches('/').to_string())
}

fn webgate_address(url: &str) -> Result<String, ConfigError> {
    let parts = parse_url(url)
        .map_err(|exc| ConfigError(format!("the web gate address is invalid: {exc}")))?;
    if parts.scheme != "http"
        || parts.hostname.is_empty()
        || parts.netloc.contains('@')
        || !matches!(parts.path.as_str(), "" | "/")
        || !parts.query.is_empty()
        || !parts.fragment.is_empty()
        || !url.chars().all(|c| ('\x21'..='\x7e').contains(&c))
    {
        return Err(ConfigError(
            "the web gate address must be http://host[:port] \
             (VETA_RUNNER_WEBGATE_URL, with VETA_RUNNER_WEBGATE_PASSES)"
                .into(),
        ));
    }
    Ok(url.trim_end_matches('/').to_string())
}

pub fn load_config(env: &HashMap<String, String>) -> Result<Config, ConfigError> {
    for name in REQUIRED {
        if env.get(name).is_none_or(String::is_empty) {
            return Err(ConfigError(format!(
                "missing required environment variable {name}"
            )));
        }
    }
    let engine_url = env["VETA_ENGINE_URL"].trim_end_matches('/').to_string();
    let webgate_url = env
        .get("VETA_RUNNER_WEBGATE_URL")
        .map(|value| value.trim().to_string())
        .unwrap_or_default();
    let webgate_passes = env
        .get("VETA_RUNNER_WEBGATE_PASSES")
        .map(|value| value.trim().to_string())
        .unwrap_or_default();
    if webgate_url.is_empty() != webgate_passes.is_empty() {
        return Err(ConfigError(
            "VETA_RUNNER_WEBGATE_URL and VETA_RUNNER_WEBGATE_PASSES must be set together".into(),
        ));
    }
    let heartbeat_s = seconds(env, "VETA_RUNNER_HEARTBEAT_S", "2")?;
    let claim_s = seconds(env, "VETA_RUNNER_CLAIM_S", "1")?;
    let proxy_source = env
        .get("VETA_RUNNER_PROXY_ENGINE_URL")
        .filter(|value| !value.is_empty())
        .map(String::as_str)
        .unwrap_or(&env["VETA_ENGINE_URL"]);
    let proxy_engine_url = Some(engine_address(proxy_source)?);
    Ok(Config {
        engine_url,
        token: env["VETA_RUNNER_TOKEN"].clone(),
        modules_dir: env["VETA_RUNNER_MODULES_DIR"].clone(),
        state_dir: env["VETA_RUNNER_STATE_DIR"].clone(),
        repo_base: env["VETA_RUNNER_REPO_BASE"].clone(),
        heartbeat_s,
        claim_s,
        proxy_engine_url,
        webgate_url: if webgate_url.is_empty() {
            None
        } else {
            Some(webgate_address(&webgate_url)?)
        },
        webgate_passes: if webgate_passes.is_empty() {
            None
        } else {
            Some(webgate_passes)
        },
    })
}

pub fn parse_memory(text: &str) -> Result<u64, ValueError> {
    let invalid = || ValueError(format!("invalid memory limit {}", py_repr(text)));
    let chars: Vec<char> = text.chars().collect();
    let mut index = 0;
    while index < chars.len() && chars[index].is_whitespace() {
        index += 1;
    }
    let start = index;
    while index < chars.len() && chars[index].is_ascii_digit() {
        index += 1;
    }
    if index == start {
        return Err(invalid());
    }
    let number: u64 = chars[start..index]
        .iter()
        .collect::<String>()
        .parse()
        .map_err(|_| invalid())?;
    while index < chars.len() && chars[index].is_whitespace() {
        index += 1;
    }
    let suffix = if index < chars.len() && matches!(chars[index], 'm' | 'M' | 'g' | 'G') {
        let c = chars[index].to_ascii_lowercase();
        index += 1;
        Some(c)
    } else {
        None
    };
    while index < chars.len() && chars[index].is_whitespace() {
        index += 1;
    }
    if index != chars.len() {
        return Err(invalid());
    }
    let factor = match suffix {
        Some('m') => MIB,
        Some('g') => GIB,
        _ => 1,
    };
    number.checked_mul(factor).ok_or_else(invalid)
}

pub fn has_digest(image: &str) -> bool {
    let is_hex64 =
        |hex: &str| hex.len() == 64 && hex.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'));
    if let Some(rest) = image.strip_prefix("sha256:") {
        return is_hex64(rest);
    }
    let Some((name, rest)) = image.split_once('@') else {
        return false;
    };
    !name.is_empty()
        && !name.chars().any(|c| c == '@' || c.is_whitespace())
        && rest.strip_prefix("sha256:").is_some_and(is_hex64)
}

/// Every host a run may reach, on port 443. A new tool adds its host here, in review.
pub const ALLOWED_HOSTS: [&str; 6] = [
    "api.anthropic.com",
    "platform.claude.com",
    "chatgpt.com",
    "auth.openai.com",
    "api.deepseek.com",
    "registry.example.test", // reserved name, used by the runner's own tests
];

pub fn check_host(host: &str) -> Result<(), ConfigError> {
    if !ALLOWED_HOSTS.contains(&host) {
        return Err(ConfigError(format!(
            "network host {} is not on the allow list ALLOWED_HOSTS",
            py_repr(host)
        )));
    }
    Ok(())
}

fn toml_table(path: &Path) -> Result<toml::Table, ConfigError> {
    let text = fs::read_to_string(path).map_err(|exc| {
        ConfigError(format!(
            "cannot read module config {}: {exc}",
            path.display()
        ))
    })?;
    toml::from_str::<toml::Table>(&text).map_err(|exc| {
        ConfigError(format!(
            "cannot read module config {}: {exc}",
            path.display()
        ))
    })
}

pub fn parse_module(path: &Path) -> Result<Module, ConfigError> {
    let data = toml_table(path)?;
    let enabled = match data.get("enabled") {
        None => true,
        Some(toml::Value::Boolean(value)) => *value,
        Some(_) => false,
    };
    if !enabled {
        let reason = data
            .get("disabled_reason")
            .map(py_str)
            .unwrap_or_else(|| "None".into());
        return Err(ConfigError(format!(
            "module config {}: module is disabled: {reason}",
            path.display()
        )));
    }
    let image = match data.get("image") {
        Some(toml::Value::String(value)) if !value.is_empty() => value.clone(),
        _ => {
            return Err(ConfigError(format!(
                "module config {}: image is required",
                path.display()
            )));
        }
    };
    if !has_digest(&image) {
        return Err(ConfigError(format!(
            "module config {}: image must be a digest (sha256:<64 hex>)",
            path.display()
        )));
    }
    let command: Vec<String> = match data.get("command") {
        Some(toml::Value::Array(items))
            if !items.is_empty()
                && items
                    .iter()
                    .all(|item| matches!(item, toml::Value::String(_))) =>
        {
            items
                .iter()
                .filter_map(|item| item.as_str().map(str::to_owned))
                .collect()
        }
        _ => {
            return Err(ConfigError(format!(
                "module config {}: command must be a non-empty string array",
                path.display()
            )));
        }
    };
    let memory_text = match data.get("limits") {
        Some(toml::Value::Table(limits)) => limits
            .get("memory")
            .map(py_str)
            .unwrap_or_else(|| DEFAULT_LIMIT_TEXT.to_string()),
        _ => DEFAULT_LIMIT_TEXT.to_string(),
    };
    let memory_bytes = parse_memory(&memory_text)
        .map_err(|exc| ConfigError(format!("module config {}: {exc}", path.display())))?;
    let login = data.get("login").and_then(toml::Value::as_table);
    let network = data.get("network").and_then(toml::Value::as_table);
    let hosts: Vec<String> = match network.and_then(|table| table.get("hosts")) {
        None => Vec::new(),
        Some(toml::Value::Array(items))
            if items
                .iter()
                .all(|item| matches!(item, toml::Value::String(_))) =>
        {
            items
                .iter()
                .filter_map(|item| item.as_str().map(str::to_owned))
                .collect()
        }
        Some(_) => {
            return Err(ConfigError(format!(
                "module config {}: network.hosts must be a string array",
                path.display()
            )));
        }
    };
    for host in &hosts {
        check_host(host)
            .map_err(|exc| ConfigError(format!("module config {}: {exc}", path.display())))?;
    }
    let string_field = |name: &str| {
        login
            .and_then(|table| table.get(name))
            .and_then(toml::Value::as_str)
            .map(str::to_owned)
    };
    Ok(Module {
        image,
        command,
        memory: memory_text,
        memory_bytes,
        hosts,
        credential_file: string_field("credential_file"),
        account_field: string_field("account_field"),
        version: data.get("version").map(py_str).unwrap_or_else(String::new),
    })
}

pub fn load_module(modules_dir: &Path, harness: &str) -> Result<Module, ConfigError> {
    parse_module(&modules_dir.join(harness).join("module.toml"))
}
