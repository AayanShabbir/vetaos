//! Claim loop, per-run container lifecycle, heartbeat, recovery and reporting.
//! Mirrors runner/veta_runner/lifecycle.py.
use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};
use std::ffi::OsString;
use std::fmt;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::path::{Component, Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use rustix::fs::{FlockOperation, Gid, Uid, flock};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tokio::io::{AsyncBufReadExt, AsyncReadExt, BufReader};
use tokio::process::Command;
use tokio::sync::{Mutex, mpsc, watch};

use crate::check::{self, CheckConfig, CheckError};
use crate::config::{Config, ConfigError, DEFAULT_LIMIT_BYTES, Module, load_module};
use crate::docker_cli::{DockerError, ProcOut, docker_bin, docker_ok_bin, inspect_field_bin, log};
use crate::engine::{
    EngineApi, EngineClient, MAX_BODY_BYTES, NetworkError, encode_body, split_event_data,
};
use crate::hostproof;
use crate::memory::{YoungRun, claim_allowance, read_mem_available_bytes, young_limit_bytes};
use crate::scope::{
    ScopeError, Snapshot, build_patch, change_holds_value, changed_file_over, check_scope,
    git_capture, snapshot_tree,
};

// Built on the host from runner/proxy/Dockerfile (CI or the Rig), like the Python runner's.
pub const PROXY_IMAGE: &str = "veta-proxy:local";
pub const PROXY_PORT: u16 = 3128;
pub const MAX_PATCH_BYTES: usize = 200 * 1024;
pub const MAX_EVIDENCE_PATCH_BYTES: usize = 1024 * 1024;
pub const MAX_EVIDENCE_LOG_BYTES: usize = 1024 * 1024;
pub const MAX_CREDENTIAL_BYTES: usize = 1024 * 1024;
pub const MAX_CHANGED_FILE_BYTES: u64 = 16 * 1024 * 1024;
pub const MAX_QUEUED_EVENT_CHUNKS: usize = 2048;
const LOG_CUT: &str = "[log cut here: the rest is not saved]\n";
const OUTPUT_WITHHELD: &str = "[output withheld: a login file could not be read]";
const LOGIN_RETRY: std::time::Duration = std::time::Duration::from_secs(5);
pub const NOT_VERIFIED: &str = "not verified";
pub const STOP_MARKER: &str = "STOP";

#[derive(Debug)]
pub enum RunnerError {
    Docker(DockerError),
    Check(CheckError),
    Scope(ScopeError),
    Config(ConfigError),
    Other(String),
}

impl RunnerError {
    pub fn kind(&self) -> &'static str {
        match self {
            RunnerError::Docker(_) => "DockerError",
            RunnerError::Check(_) => "CheckError",
            RunnerError::Scope(_) => "ScopeError",
            RunnerError::Config(_) => "ConfigError",
            RunnerError::Other(_) => "Error",
        }
    }
}

impl fmt::Display for RunnerError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            RunnerError::Docker(exc) => write!(f, "{exc}"),
            RunnerError::Check(exc) => write!(f, "{exc}"),
            RunnerError::Scope(exc) => write!(f, "{exc}"),
            RunnerError::Config(exc) => write!(f, "{exc}"),
            RunnerError::Other(exc) => write!(f, "{exc}"),
        }
    }
}

impl std::error::Error for RunnerError {}

impl From<DockerError> for RunnerError {
    fn from(exc: DockerError) -> Self {
        RunnerError::Docker(exc)
    }
}
impl From<CheckError> for RunnerError {
    fn from(exc: CheckError) -> Self {
        RunnerError::Check(exc)
    }
}
impl From<ScopeError> for RunnerError {
    fn from(exc: ScopeError) -> Self {
        RunnerError::Scope(exc)
    }
}
impl From<ConfigError> for RunnerError {
    fn from(exc: ConfigError) -> Self {
        RunnerError::Config(exc)
    }
}
impl From<std::io::Error> for RunnerError {
    fn from(exc: std::io::Error) -> Self {
        RunnerError::Other(exc.to_string())
    }
}
impl From<String> for RunnerError {
    fn from(exc: String) -> Self {
        RunnerError::Other(exc)
    }
}

fn now_epoch() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0)
}

fn sha256_hex(data: &[u8]) -> String {
    Sha256::digest(data)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn sanitize_name(text: &str) -> String {
    let cleaned: String = text
        .chars()
        .map(|ch| {
            if ch.is_alphanumeric() || matches!(ch, '-' | '_' | '.') {
                ch
            } else {
                '_'
            }
        })
        .collect();
    let short: String = cleaned.chars().take(40).collect();
    if short.is_empty() {
        "run".into()
    } else {
        short
    }
}

fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = if month > 2 { month - 3 } else { month + 9 };
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

/// Parse the ISO 8601 deadline the engine sends ("...Z", offset, or naive UTC) to epoch seconds.
fn parse_deadline(value: &Value) -> Result<f64, String> {
    let text = match value {
        Value::String(text) => text.clone(),
        other => other.to_string(),
    };
    let bytes = text.as_bytes();
    let mut index = 0usize;
    let take_digits = |index: &mut usize, count: usize| -> Result<i64, String> {
        if *index + count > bytes.len()
            || !bytes[*index..*index + count].iter().all(u8::is_ascii_digit)
        {
            return Err(format!("invalid isoformat string: {text:?}"));
        }
        let part = &text[*index..*index + count];
        *index += count;
        part.parse::<i64>()
            .map_err(|_| format!("invalid isoformat string: {text:?}"))
    };
    let year = take_digits(&mut index, 4)?;
    if index >= bytes.len() || bytes[index] != b'-' {
        return Err(format!("invalid isoformat string: {text:?}"));
    }
    index += 1;
    let month = take_digits(&mut index, 2)?;
    if index >= bytes.len() || bytes[index] != b'-' {
        return Err(format!("invalid isoformat string: {text:?}"));
    }
    index += 1;
    let day = take_digits(&mut index, 2)?;
    let mut hour = 0i64;
    let mut minute = 0i64;
    let mut second = 0i64;
    let mut fraction = 0f64;
    if index < bytes.len() && matches!(bytes[index], b'T' | b't' | b' ') {
        index += 1;
        hour = take_digits(&mut index, 2)?;
        if index >= bytes.len() || bytes[index] != b':' {
            return Err(format!("invalid isoformat string: {text:?}"));
        }
        index += 1;
        minute = take_digits(&mut index, 2)?;
        if index < bytes.len() && bytes[index] == b':' {
            index += 1;
            second = take_digits(&mut index, 2)?;
            if index < bytes.len() && bytes[index] == b'.' {
                index += 1;
                let start = index;
                while index < bytes.len() && bytes[index].is_ascii_digit() {
                    index += 1;
                }
                if index == start {
                    return Err(format!("invalid isoformat string: {text:?}"));
                }
                let frac_text = format!("0.{}", &text[start..index]);
                fraction = frac_text
                    .parse::<f64>()
                    .map_err(|_| format!("invalid isoformat string: {text:?}"))?;
            }
        }
    }
    let mut offset = 0i64;
    if index < bytes.len() && matches!(bytes[index], b'Z' | b'z') {
        index += 1;
    } else if index < bytes.len() && matches!(bytes[index], b'+' | b'-') {
        let sign = if bytes[index] == b'-' { -1 } else { 1 };
        index += 1;
        let oh = take_digits(&mut index, 2)?;
        if index < bytes.len() && bytes[index] == b':' {
            index += 1;
        }
        let om = take_digits(&mut index, 2)?;
        offset = sign * (oh * 3600 + om * 60);
    }
    if index != bytes.len() {
        return Err(format!("invalid isoformat string: {text:?}"));
    }
    let days = days_from_civil(year, month, day);
    Ok(
        days as f64 * 86400.0 + (hour * 3600 + minute * 60 + second) as f64 + fraction
            - offset as f64,
    )
}

fn resolve_lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                if !out.pop() {
                    out.push("..");
                }
            }
            other => out.push(other.as_os_str()),
        }
    }
    if out.as_os_str().is_empty() {
        out.push(".");
    }
    out
}

/// Path.resolve(strict=False): follow links for what exists, keep the rest.
fn resolve_path(path: &Path) -> PathBuf {
    if let Ok(real) = fs::canonicalize(path) {
        return real;
    }
    let absolute = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir()
            .map(|cwd| cwd.join(path))
            .unwrap_or_else(|_| path.to_path_buf())
    };
    let mut suffix: Vec<OsString> = Vec::new();
    let mut cursor = absolute.as_path();
    while let Some(name) = cursor.file_name() {
        suffix.push(name.to_os_string());
        match cursor.parent() {
            Some(parent) if parent != cursor => {
                cursor = parent;
                if let Ok(real) = fs::canonicalize(cursor) {
                    let mut resolved = real;
                    for part in suffix.iter().rev() {
                        resolved.push(part);
                    }
                    return resolve_lexical(&resolved);
                }
            }
            _ => break,
        }
    }
    resolve_lexical(&absolute)
}

/// The label on everything one runner creates: the same after a restart, new for a new state folder.
pub fn owner_label(state_dir: &Path) -> String {
    let resolved = resolve_path(state_dir);
    let digest = sha256_hex(resolved.as_os_str().to_string_lossy().as_bytes());
    format!("vetaos.runner={}", &digest[..16])
}

fn read_random(path: &Path, count: usize) -> std::io::Result<Vec<u8>> {
    let mut data = vec![0u8; count];
    let mut file = File::open(path)?;
    file.read_exact(&mut data)?;
    Ok(data)
}

fn random_bytes(count: usize) -> Vec<u8> {
    read_random(Path::new("/dev/urandom"), count)
        .expect("cannot read random bytes from /dev/urandom")
}

pub fn random_hex(chars: usize) -> String {
    let bytes = random_bytes(chars.div_ceil(2));
    let mut hex: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    hex.truncate(chars);
    hex
}

fn random_token_urlsafe(bytes: usize) -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    let data = random_bytes(bytes);
    let mut out = String::new();
    let mut index = 0usize;
    while index + 3 <= data.len() {
        let triple =
            ((data[index] as u32) << 16) | ((data[index + 1] as u32) << 8) | data[index + 2] as u32;
        for shift in [18, 12, 6, 0] {
            out.push(ALPHABET[((triple >> shift) & 0x3f) as usize] as char);
        }
        index += 3;
    }
    let remaining = data.len() - index;
    if remaining == 1 {
        let value = (data[index] as u32) << 16;
        out.push(ALPHABET[((value >> 18) & 0x3f) as usize] as char);
        out.push(ALPHABET[((value >> 12) & 0x3f) as usize] as char);
    } else if remaining == 2 {
        let value = ((data[index] as u32) << 16) | ((data[index + 1] as u32) << 8);
        out.push(ALPHABET[((value >> 18) & 0x3f) as usize] as char);
        out.push(ALPHABET[((value >> 12) & 0x3f) as usize] as char);
        out.push(ALPHABET[((value >> 6) & 0x3f) as usize] as char);
    }
    out
}

fn hostname() -> String {
    if let Ok(text) = fs::read_to_string("/proc/sys/kernel/hostname") {
        let trimmed = text.trim();
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    std::env::var("HOSTNAME").unwrap_or_else(|_| "runner".into())
}

fn truncate_chars(text: &str, limit: usize) -> String {
    text.chars().take(limit).collect()
}

fn last_line(text: &str) -> &str {
    text.lines().last().unwrap_or("").trim()
}

/// Python's `_file_sha256` for one path reached below its parent.
pub fn file_sha256(path: Option<&Path>) -> Option<String> {
    let path = path?;
    let parent = path.parent()?;
    let name = path.file_name()?.to_string_lossy().into_owned();
    match check::read_regular_file(parent, &name, MAX_CREDENTIAL_BYTES) {
        Ok(data) => Some(sha256_hex(&data)),
        Err(_) => None,
    }
}

fn read_account_from(root: &Path, relative: &str, account_field: Option<&str>) -> String {
    let raw = match check::read_regular_file(root, relative, MAX_CREDENTIAL_BYTES) {
        Ok(raw) => raw,
        Err(_) => return NOT_VERIFIED.into(),
    };
    let data: Value = match serde_json::from_slice(&raw) {
        Ok(value) => value,
        Err(_) => return NOT_VERIFIED.into(),
    };
    let Some(field) = account_field.filter(|field| !field.is_empty()) else {
        return NOT_VERIFIED.into();
    };
    if !data.is_object() {
        return NOT_VERIFIED.into();
    }
    let mut value = &data;
    for part in field.split('.') {
        let Some(next) = value.get(part) else {
            return NOT_VERIFIED.into();
        };
        value = next;
    }
    match value {
        Value::String(text) => text.clone(),
        _ => NOT_VERIFIED.into(),
    }
}

const NON_SECRET_KEYS: &[&str] = &[
    "token_type",
    "type",
    "scope",
    "scopes",
    "account",
    "account_field",
    "email",
    "username",
    "name",
    "subscriptiontype",
    "ratelimittier",
];

/// Python's str.isspace: four separators more than Rust's.
fn is_space(c: char) -> bool {
    c.is_whitespace() || ('\u{1c}'..='\u{1f}').contains(&c)
}

/// Python's str.splitlines, without the empty lines.
fn split_lines(text: &str) -> impl Iterator<Item = &str> {
    text.split(
        |c| matches!(c, '\n'..='\r' | '\u{1c}'..='\u{1e}' | '\u{85}' | '\u{2028}' | '\u{2029}'),
    )
    .filter(|line| !line.is_empty())
}

const AUTH_PREFIXES: &[&str] = &[
    "bearer",
    "basic",
    "token",
    "api-key",
    "api_key",
    "apikey",
    "digest",
    "oauth",
    "oauth2",
    "jwt",
    "negotiate",
    "bot",
    "mutual",
    "hoba",
];
const SPACE_SECRET_KEYS: &[&str] = &[
    "passwd",
    "pass",
    "secret",
    "token",
    "access_token",
    "refresh_token",
    "oauth_token",
    "api_key",
    "apikey",
    "api-key",
    "login",
];

fn is_secret_key(name: &str) -> bool {
    let lower = name.to_lowercase();
    if NON_SECRET_KEYS.contains(&lower.as_str()) {
        return false;
    }
    SPACE_SECRET_KEYS.contains(&lower.as_str())
        || lower.starts_with("auth")
        || [
            "token",
            "key",
            "secret",
            "password",
            "passwd",
            "credential",
            "auth",
            "login",
        ]
        .iter()
        .any(|suffix| lower.ends_with(suffix))
}

/// Every credential inside a string: key/value pairs, auth prefixes and the login of an address.
fn secret_parts(text: &str, out: &mut Vec<String>) {
    let mut found: Vec<String> = Vec::new();
    let chars: Vec<char> = text.chars().collect();
    let length = chars.len();
    for index in 0..length {
        let sep = chars[index];
        if sep != '=' && sep != ':' {
            continue;
        }
        if sep == ':' && index + 2 < length && chars[index + 1] == '/' && chars[index + 2] == '/' {
            continue;
        }
        let mut left = index as isize - 1;
        while left >= 0 && is_space(chars[left as usize]) {
            left -= 1;
        }
        let end = left + 1;
        while left >= 0
            && (chars[left as usize].is_alphanumeric()
                || matches!(chars[left as usize], '_' | '.' | '-'))
        {
            left -= 1;
        }
        let name: String = chars[(left + 1) as usize..end as usize].iter().collect();
        let lower_name = name.to_lowercase();
        let allowed = if sep == '=' {
            !name.is_empty() && !NON_SECRET_KEYS.contains(&lower_name.as_str())
        } else {
            is_secret_key(&name)
        };
        if !allowed {
            continue;
        }
        let mut right = index + 1;
        while right < length && is_space(chars[right]) {
            right += 1;
        }
        if right >= length {
            continue;
        }
        let value: String = if matches!(chars[right], '"' | '\'') {
            let quote = chars[right];
            let mut close = right + 1;
            while close < length && chars[close] != quote {
                close += 1;
            }
            if close == length {
                String::new()
            } else {
                chars[right + 1..close].iter().collect()
            }
        } else {
            let mut stop = right;
            while stop < length && !is_space(chars[stop]) && !matches!(chars[stop], ',' | ';') {
                stop += 1;
            }
            chars[right..stop].iter().collect()
        };
        if !value.is_empty() {
            found.push(value);
        }
    }
    let words: Vec<&str> = text.split(is_space).filter(|w| !w.is_empty()).collect();
    for pair in words.windows(2) {
        let previous = pair[0]
            .trim_matches(|c| matches!(c, '"' | '\'' | ',' | ':' | ';'))
            .to_lowercase();
        if AUTH_PREFIXES
            .iter()
            .any(|prefix| previous.ends_with(prefix))
            || is_secret_key(&previous)
        {
            found.push(pair[1].to_string());
        }
    }
    for rest in text.split("://").skip(1) {
        let host = rest.split(|c| matches!(c, '/' | '?' | '#') || is_space(c));
        let login = host.map(|part| part.rsplit_once('@')).next().flatten();
        let login = login.map_or("", |(login, _)| login);
        match login.split_once(':') {
            Some((user, password)) => {
                found.push(user.to_string());
                found.push(password.to_string());
            }
            None => found.push(login.to_string()),
        }
    }
    out.extend(
        found
            .into_iter()
            .map(|part| part.trim_matches(['"', '\'', ',', ';']).to_string())
            .filter(|part| part.chars().count() >= 16),
    );
}

fn login_strings(value: &Value, out: &mut Vec<String>) {
    match value {
        Value::Object(map) => {
            for (key, item) in map {
                if !NON_SECRET_KEYS.contains(&key.to_lowercase().as_str()) {
                    login_strings(item, out);
                    continue;
                }
                // an "account" that is an object can hold a token; a plain name or a list of scopes cannot
                for part in item
                    .as_array()
                    .map_or(std::slice::from_ref(item), Vec::as_slice)
                {
                    if part.is_object() {
                        login_strings(part, out);
                    }
                }
            }
        }
        Value::Array(items) => {
            for item in items {
                login_strings(item, out);
            }
        }
        Value::String(text) => {
            if text.chars().count() >= 16 && !text.contains('@') && !text.chars().any(is_space) {
                out.push(text.clone());
            }
            secret_parts(text, out);
        }
        _ => {}
    }
}

fn login_tokens(data: &[u8]) -> Vec<String> {
    let text = String::from_utf8_lossy(data);
    let mut found = Vec::new();
    match serde_json::from_str::<Value>(&text) {
        Ok(value) => login_strings(&value, &mut found),
        Err(_) => {
            for line in split_lines(&text) {
                secret_parts(line, &mut found);
                let line = line.trim_matches(is_space);
                if line.chars().count() >= 16 {
                    found.push(line.to_string());
                }
            }
        }
    }
    found
}

fn login_error_name(exc: &check::UnsafeFileError) -> &'static str {
    if exc.0.contains("os error 13") {
        "PermissionError"
    } else if exc.0.contains("not found") || exc.0.contains("No such") {
        "FileNotFoundError"
    } else {
        "UnsafeFileError"
    }
}

fn read_login_file(root: &Path, relative: &str) -> Result<Vec<String>, check::UnsafeFileError> {
    check::read_regular_file(root, relative, MAX_CREDENTIAL_BYTES).map(|data| login_tokens(&data))
}

fn run_credential_locations(
    home_cred_path: Option<&Path>,
    home: Option<&Path>,
    stored_cred_path: Option<&Path>,
) -> Vec<(&'static str, PathBuf, String)> {
    let mut found = Vec::new();
    if let Some(path) = home_cred_path {
        let root = home
            .map(Path::to_path_buf)
            .or_else(|| path.parent().map(Path::to_path_buf))
            .unwrap_or_default();
        if let Ok(relative) = path.strip_prefix(&root) {
            found.push(("home", root, relative.to_string_lossy().into_owned()));
        }
    }
    if let Some(path) = stored_cred_path {
        let root = path.parent().map(Path::to_path_buf).unwrap_or_default();
        let relative = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        found.push(("stored", root, relative));
    }
    found
}

/// Longest first, so that a value is not torn by a shorter one inside it.
fn sort_secrets(secrets: &mut Vec<String>) {
    secrets.sort();
    secrets.dedup();
    secrets.sort_by_key(|secret| std::cmp::Reverse(secret.chars().count()));
}

fn is_missing(path: &Path) -> bool {
    fs::symlink_metadata(path).is_err_and(|exc| exc.kind() == std::io::ErrorKind::NotFound)
}

fn collect_stored_rels(
    stored_root: &Path,
    folder: &Path,
    home: &Path,
    rels: &mut BTreeSet<PathBuf>,
) {
    let Ok(children) = fs::read_dir(folder) else {
        return;
    };
    for entry in children.flatten() {
        let path = entry.path();
        let Ok(info) = fs::symlink_metadata(&path) else {
            continue;
        };
        if info.file_type().is_dir() && !info.file_type().is_symlink() {
            collect_stored_rels(stored_root, &path, home, rels);
        } else if let Ok(relative) = path.strip_prefix(stored_root)
            && !is_missing(&home.join(relative))
        {
            rels.insert(relative.to_path_buf());
        }
    }
}

/// The home login copy and every stored login that matches it or the recorded path, and a note when that
/// path is recorded but cannot be read.
fn scratch_login_locations(
    scratch: &Path,
    state_dir: &Path,
) -> (Vec<(&'static str, PathBuf, PathBuf)>, Option<String>) {
    let home = scratch.join("home");
    if !home.is_dir() {
        return (Vec::new(), None);
    }
    let mut rels: BTreeSet<PathBuf> = BTreeSet::new();
    let mut note = None;
    match fs::read_to_string(scratch.join("credential_path")) {
        Ok(text) => {
            let relative = PathBuf::from(text.trim());
            if !relative.as_os_str().is_empty()
                && relative.is_relative()
                && !relative
                    .components()
                    .any(|part| matches!(part, Component::ParentDir))
            {
                rels.insert(relative);
            }
        }
        Err(exc) if exc.kind() == std::io::ErrorKind::NotFound => {}
        Err(exc) => {
            log(&format!("evidence: credential_path not read: {exc}"));
            note = Some("login file not read: its recorded path is unreadable".to_string());
        }
    }
    let mut stored_roots: Vec<PathBuf> = Vec::new();
    let creds = state_dir.join("creds");
    if creds.is_dir() {
        match fs::read_dir(&creds) {
            Ok(children) => {
                for entry in children.flatten() {
                    let path = entry.path();
                    let Ok(info) = fs::symlink_metadata(&path) else {
                        continue;
                    };
                    if info.file_type().is_symlink() || !info.file_type().is_dir() {
                        continue;
                    }
                    stored_roots.push(path.clone());
                    collect_stored_rels(&path, &path, &home, &mut rels);
                }
            }
            Err(exc) => log(&format!("evidence: cannot list stored logins: {exc}")),
        }
    }
    let mut locations = Vec::new();
    for relative in rels {
        locations.push(("home", home.clone(), relative.clone()));
        for stored in &stored_roots {
            locations.push(("stored", stored.clone(), relative.clone()));
        }
    }
    (locations, note)
}

fn redact(text: &str, secrets: &[String]) -> String {
    let mut out = text.to_string();
    for secret in secrets {
        if !secret.is_empty() {
            out = out.replace(secret, "[secret]");
        }
    }
    out
}

fn webgate_line(run_id: &str, pass_text: &str) -> String {
    format!("{run_id} {}\n", sha256_hex(pass_text.as_bytes()))
}

fn webgate_line_matches(line: &str, run_id: &str) -> bool {
    line.split_whitespace().next() == Some(run_id)
}

fn write_webgate_passes(
    path: &Path,
    lines: &[String],
    stat: Option<&fs::Metadata>,
) -> Result<(), String> {
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    let name = path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let mut temp = tempfile::Builder::new()
        .prefix(&format!(".{name}."))
        .tempfile_in(parent)
        .map_err(|exc| exc.to_string())?;
    temp.write_all(lines.concat().as_bytes())
        .map_err(|exc| exc.to_string())?;
    temp.flush().map_err(|exc| exc.to_string())?;
    temp.as_file().sync_all().map_err(|exc| exc.to_string())?;
    let temp_path = temp.path().to_path_buf();
    if let Some(stat) = stat {
        let _ = fs::set_permissions(&temp_path, fs::Permissions::from_mode(stat.mode() & 0o777));
        let _ = rustix::fs::chown(
            &temp_path,
            Some(Uid::from_raw(stat.uid())),
            Some(Gid::from_raw(stat.gid())),
        );
    } else {
        let _ = fs::set_permissions(&temp_path, fs::Permissions::from_mode(0o600));
    }
    temp.persist(path).map_err(|exc| exc.error.to_string())?;
    Ok(())
}

/// Add (line) or remove (None) one run's line in the gate's passes file, under a sidecar lock.
fn change_webgate_passes(path: &Path, run_id: &str, line: Option<&str>) -> Result<bool, String> {
    let lock_name = format!(
        "{}.lock",
        path.file_name().unwrap_or_default().to_string_lossy()
    );
    let lock_path = path.with_file_name(lock_name);
    let lock_file = OpenOptions::new()
        .create(true)
        .read(true)
        .append(true)
        .open(&lock_path)
        .map_err(|exc| exc.to_string())?;
    flock(&lock_file, FlockOperation::LockExclusive).map_err(|exc| exc.to_string())?;
    let outcome = (|| -> Result<bool, String> {
        let (stat, lines): (Option<fs::Metadata>, Vec<String>) =
            match (fs::metadata(path), fs::read_to_string(path)) {
                (Ok(stat), Ok(text)) => (
                    Some(stat),
                    text.split_inclusive('\n').map(str::to_string).collect(),
                ),
                (Err(exc), _) if exc.kind() == std::io::ErrorKind::NotFound => (None, Vec::new()),
                (_, Err(exc)) => return Err(exc.to_string()),
                (Err(exc), _) => return Err(exc.to_string()),
            };
        let mut kept: Vec<String> = lines
            .iter()
            .filter(|item| !webgate_line_matches(item, run_id))
            .cloned()
            .collect();
        if let Some(line) = line {
            if let Some(last) = kept.last_mut()
                && !last.ends_with('\n')
            {
                last.push('\n');
            }
            kept.push(line.to_string());
        }
        if kept == lines {
            return Ok(false);
        }
        write_webgate_passes(path, &kept, stat.as_ref())?;
        Ok(true)
    })();
    let _ = flock(&lock_file, FlockOperation::Unlock);
    outcome
}

// ------------------------------------------------------------------ events

#[derive(Debug)]
enum EventMsg {
    Data(String, String),
    End,
}

#[derive(Default)]
pub struct RunFields {
    webgate_pass: Option<String>,
    webgate_active: bool,
    limit_bytes: u64,
    module: Option<Module>,
    scratch: Option<PathBuf>,
    work: Option<PathBuf>,
    home: Option<PathBuf>,
    veta: Option<PathBuf>,
    out: Option<PathBuf>,
    snapshot_before: Option<Snapshot>,
    home_cred_path: Option<PathBuf>,
    stored_cred_path: Option<PathBuf>,
    cred_before: Option<String>,
    secrets: Option<Vec<String>>,
    login_retry_at: Option<tokio::time::Instant>,
    network_name: Option<String>,
    proxy_id: Option<String>,
    container_id: Option<String>,
    container_state: String,
    container_started_at: Option<f64>,
    check_containers: Vec<String>,
    logs_child: Option<tokio::process::Child>,
    logs_tasks: Vec<tokio::task::JoinHandle<()>>,
}

pub struct Run {
    pub run_id: String,
    pub harness: String,
    pub request_kind: Option<String>,
    pub paths: Vec<String>,
    pub task: String,
    pub repo: String,
    pub base_sha: String,
    pub deadline: f64,
    pub pass_text: String,
    pub account: Option<String>,
    pub patch: Option<String>,
    pub fields: Mutex<RunFields>,
    events_tx: mpsc::UnboundedSender<EventMsg>,
    events_rx: Mutex<Option<mpsc::UnboundedReceiver<EventMsg>>>,
    events_done_tx: watch::Sender<bool>,
    events_done_rx: watch::Receiver<bool>,
    queued_chunks: AtomicUsize,
    pub events_stale: AtomicBool,
    pub events_dropped: AtomicBool,
    pub terminal_handled: AtomicBool,
    pub forgotten: AtomicBool,
    pub teardown_done: AtomicBool,
}

impl Run {
    pub fn new(meta: &Value) -> Result<Arc<Run>, String> {
        let required = |name: &str| -> Result<String, String> {
            meta.get(name)
                .and_then(Value::as_str)
                .map(str::to_string)
                .ok_or_else(|| format!("KeyError: {name}"))
        };
        let run_id = required("run_id")?;
        let harness = required("harness")?;
        let repo = required("repo")?;
        let base_sha = required("base_sha")?;
        let deadline_value = meta
            .get("deadline_at")
            .ok_or_else(|| "KeyError: deadline_at".to_string())?;
        let deadline = parse_deadline(deadline_value)?;
        let paths = meta
            .get("paths")
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter_map(Value::as_str)
                    .map(str::to_string)
                    .collect()
            })
            .unwrap_or_default();
        let request_kind = meta
            .get("request_kind")
            .and_then(Value::as_str)
            .map(str::to_string);
        let task = meta
            .get("task")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let pass_text = meta
            .get("pass")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_string();
        let account = meta
            .get("account")
            .and_then(Value::as_str)
            .map(str::to_string);
        let patch = meta
            .get("patch")
            .and_then(Value::as_str)
            .map(str::to_string);
        let (events_tx, events_rx) = mpsc::unbounded_channel();
        let (events_done_tx, events_done_rx) = watch::channel(false);
        Ok(Arc::new(Run {
            run_id,
            harness,
            request_kind,
            paths,
            task,
            repo,
            base_sha,
            deadline,
            pass_text,
            account,
            patch,
            fields: Mutex::new(RunFields {
                limit_bytes: DEFAULT_LIMIT_BYTES,
                container_state: "missing".into(),
                ..Default::default()
            }),
            events_tx,
            events_rx: Mutex::new(Some(events_rx)),
            events_done_tx,
            events_done_rx,
            queued_chunks: AtomicUsize::new(0),
            events_stale: AtomicBool::new(false),
            events_dropped: AtomicBool::new(false),
            terminal_handled: AtomicBool::new(false),
            forgotten: AtomicBool::new(false),
            teardown_done: AtomicBool::new(false),
        }))
    }

    fn set_done(&self) {
        self.events_done_tx.send_replace(true);
    }

    fn note_popped(&self, kind: &str, data: &str) {
        if kind == "stdout" || kind == "stderr" {
            let chunks = split_event_data(data, 8192).len();
            self.queued_chunks
                .fetch_update(Ordering::SeqCst, Ordering::SeqCst, |n| {
                    Some(n.saturating_sub(chunks))
                })
                .ok();
        }
    }
}

// ------------------------------------------------------------------ runner

pub struct Runner {
    pub cfg: Config,
    pub client: Arc<dyn EngineApi>,
    pub runner_id: String,
    pub runs: Mutex<HashMap<String, Arc<Run>>>,
    pub check_cache: Mutex<HashMap<(String, String, String), Vec<String>>>,
    stop_tx: watch::Sender<bool>,
    stop_rx: watch::Receiver<bool>,
    pub state_dir: PathBuf,
    pub owner_label: String,
    pub runs_dir: PathBuf,
    pub evidence_dir: PathBuf,
    pub docker_program: String,
    pub mem_available_override: Option<u64>,
}

impl Runner {
    pub fn new(config: Config) -> Result<Runner, ConfigError> {
        let client: Arc<dyn EngineApi> =
            Arc::new(EngineClient::new(&config.engine_url, &config.token, 5.0));
        let runner_id = format!("{}-{}", hostname(), random_hex(8));
        let state_dir = PathBuf::from(&config.state_dir);
        let owner_label = owner_label(&state_dir);
        let runs_dir = state_dir.join("runs");
        let evidence_dir = state_dir.join("evidence");
        for directory in [&state_dir, &runs_dir, &evidence_dir] {
            fs::create_dir_all(directory).map_err(|exc| {
                ConfigError(format!("cannot create {}: {exc}", directory.display()))
            })?;
        }
        if let Err(exc) = fs::set_permissions(&runs_dir, fs::Permissions::from_mode(0o777)) {
            log(&format!(
                "cannot make {} world-writable for cleanup helper: {exc}",
                runs_dir.display()
            ));
        }
        let (stop_tx, stop_rx) = watch::channel(false);
        Ok(Runner {
            cfg: config,
            client,
            runner_id,
            runs: Mutex::new(HashMap::new()),
            check_cache: Mutex::new(HashMap::new()),
            stop_tx,
            stop_rx,
            state_dir,
            owner_label,
            runs_dir,
            evidence_dir,
            docker_program: "docker".into(),
            mem_available_override: None,
        })
    }

    fn docker_program(&self) -> String {
        self.docker_program.clone()
    }

    async fn docker(
        &self,
        args: &[String],
        timeout_s: f64,
        quiet: bool,
    ) -> Result<ProcOut, DockerError> {
        let program = self.docker_program.clone();
        let args = args.to_vec();
        tokio::task::spawn_blocking(move || docker_bin(&program, &args, timeout_s, quiet))
            .await
            .unwrap_or_else(|exc| Err(DockerError(format!("docker call failed: {exc}"))))
    }

    async fn docker_ok(
        &self,
        args: &[String],
        timeout_s: f64,
        quiet: bool,
    ) -> Result<String, DockerError> {
        let program = self.docker_program.clone();
        let args = args.to_vec();
        tokio::task::spawn_blocking(move || docker_ok_bin(&program, &args, timeout_s, quiet))
            .await
            .unwrap_or_else(|exc| Err(DockerError(format!("docker call failed: {exc}"))))
    }

    async fn inspect_field(&self, container_id: &str, template: &str, quiet: bool) -> String {
        let program = self.docker_program.clone();
        let container_id = container_id.to_string();
        let template = template.to_string();
        tokio::task::spawn_blocking(move || {
            inspect_field_bin(&program, &container_id, &template, quiet)
        })
        .await
        .unwrap_or_default()
    }

    /// Run a blocking ureq engine call off the tokio workers.
    async fn engine<T: Send + 'static>(
        &self,
        call: impl FnOnce(&dyn EngineApi) -> T + Send + 'static,
    ) -> Result<T, String> {
        let client = Arc::clone(&self.client);
        tokio::task::spawn_blocking(move || call(client.as_ref()))
            .await
            .map_err(|exc| format!("engine call failed: {exc}"))
    }

    pub fn stopped(&self) -> bool {
        *self.stop_rx.borrow()
    }

    fn request_stop(&self) {
        let _ = self.stop_tx.send(true);
    }

    pub async fn stop_wait(&self, seconds: f64) -> bool {
        if self.stopped() {
            return true;
        }
        let mut rx = self.stop_rx.clone();
        let changed = rx.changed();
        tokio::pin!(changed);
        tokio::select! {
            _ = &mut changed => self.stopped(),
            _ = tokio::time::sleep(std::time::Duration::from_secs_f64(seconds.max(0.0))) => self.stopped(),
        }
    }

    // ------------------------------------------------------------ web gate
    fn uses_webgate(&self, run: &Run) -> bool {
        let configured = self
            .cfg
            .webgate_url
            .as_deref()
            .is_some_and(|value| !value.is_empty())
            && self
                .cfg
                .webgate_passes
                .as_deref()
                .is_some_and(|value| !value.is_empty());
        configured && run.request_kind.as_deref() == Some("report") && run.harness != "check"
    }

    fn add_webgate_line(&self, run: &Run, pass_text: &str) -> Result<(), DockerError> {
        let Some(passes) = self.cfg.webgate_passes.as_deref() else {
            return Ok(());
        };
        change_webgate_passes(
            Path::new(passes),
            &run.run_id,
            Some(&webgate_line(&run.run_id, pass_text)),
        )
        .map_err(|exc| {
            DockerError(format!(
                "cannot add the web gate pass for run {}: {exc}",
                run.run_id
            ))
        })?;
        Ok(())
    }

    fn remove_webgate_line(&self, run_id: &str) {
        let Some(passes) = self.cfg.webgate_passes.as_deref() else {
            return;
        };
        if let Err(exc) = change_webgate_passes(Path::new(passes), run_id, None) {
            log(&format!(
                "run {run_id}: could not remove the web gate pass: {exc}"
            ));
        }
    }

    // ------------------------------------------------------------ startup
    pub async fn run(self: Arc<Self>) {
        self.recover_startup().await;
        let heartbeat = tokio::spawn({
            let runner = Arc::clone(&self);
            async move { runner.heartbeat_loop().await }
        });
        self.claim_loop().await;
        self.request_stop();
        let _ = heartbeat.await;
    }

    pub async fn recover_startup(&self) {
        let args: Vec<String> = vec![
            "ps".into(),
            "-a".into(),
            "--filter".into(),
            format!("label={}", self.owner_label),
            "--format".into(),
            "{{.ID}}|{{.Label \"vetaos.run_id\"}}|{{.Label \"vetaos.role\"}}|{{.Label \"vetaos.deadline\"}}|{{.State}}".into(),
        ];
        let proc = match self.docker(&args, 60.0, false).await {
            Ok(proc) => proc,
            Err(exc) => {
                log(&format!(
                    "startup recovery: could not list labelled containers ({exc})"
                ));
                return;
            }
        };
        if proc.code != 0 {
            log("startup recovery: could not list labelled containers");
            return;
        }
        struct Entry {
            run_id: String,
            harness: Vec<(String, String)>,
            proxy: Vec<String>,
            check: Vec<String>,
            state: String,
        }
        let mut entries: Vec<Entry> = Vec::new();
        for line in proc.stdout.lines() {
            let parts: Vec<&str> = line.splitn(5, '|').collect();
            if parts.len() != 5 {
                continue;
            }
            let (cid, run_id, role, deadline_text, state) = (
                parts[0].to_string(),
                parts[1].to_string(),
                parts[2],
                parts[3].to_string(),
                parts[4],
            );
            if run_id.is_empty() {
                // a sign-in or scratch helper that outlived the runner that started it
                let args = vec!["rm".to_string(), "-f".to_string(), cid];
                let _ = self.docker(&args, 60.0, true).await;
                continue;
            }
            let position = match entries.iter().position(|entry| entry.run_id == run_id) {
                Some(position) => position,
                None => {
                    entries.push(Entry {
                        run_id: run_id.clone(),
                        harness: Vec::new(),
                        proxy: Vec::new(),
                        check: Vec::new(),
                        state: if state.is_empty() {
                            "missing".into()
                        } else {
                            state.to_string()
                        },
                    });
                    entries.len() - 1
                }
            };
            let entry = &mut entries[position];
            match role {
                "harness" => {
                    entry.harness.push((cid, deadline_text));
                    entry.state = if state.is_empty() {
                        "missing".into()
                    } else {
                        state.to_string()
                    };
                }
                "proxy" => entry.proxy.push(cid),
                "check" => entry.check.push(cid),
                _ => {}
            }
        }
        let now = now_epoch();
        for entry in &mut entries {
            for (cid, deadline_text) in &entry.harness {
                let Ok(deadline) = deadline_text.trim().parse::<i64>() else {
                    continue;
                };
                if deadline as f64 <= now {
                    log(&format!(
                        "startup recovery: killing expired harness container for {}",
                        entry.run_id
                    ));
                    let args = vec!["kill".to_string(), cid.clone()];
                    let _ = self.docker(&args, 30.0, false).await;
                }
            }
            if let Some((first_cid, _)) = entry.harness.first() {
                let probe = self
                    .inspect_field(first_cid, "{{.State.Running}} {{.State.Status}}", true)
                    .await;
                let parts: Vec<&str> = probe.split_whitespace().collect();
                if parts.len() >= 2 {
                    entry.state = if parts[0] == "true" {
                        "running".into()
                    } else {
                        parts[1].to_string()
                    };
                }
            }
        }
        if entries.is_empty() {
            self.remove_leftover_runs(&[]).await;
            self.remove_labelled_networks(None).await;
            return;
        }
        let runs_payload: Vec<(String, String)> = entries
            .iter()
            .map(|entry| (entry.run_id.clone(), entry.state.clone()))
            .collect();
        let gone: Vec<String> = loop {
            let runner_id = self.runner_id.clone();
            let runs_payload = runs_payload.clone();
            let answer = self
                .engine(move |client| client.heartbeat(&runner_id, &runs_payload, None))
                .await
                .unwrap_or_else(|exc| Err(NetworkError(exc)));
            match answer {
                Ok((200, Value::Object(body))) => {
                    let gone = body
                        .get("gone")
                        .and_then(Value::as_array)
                        .map(|items| {
                            items
                                .iter()
                                .filter_map(Value::as_str)
                                .map(str::to_string)
                                .collect()
                        })
                        .unwrap_or_default();
                    break gone;
                }
                Ok((status, _)) => {
                    log(&format!("startup recovery: heartbeat answered {status}"));
                    if self.stop_wait(self.cfg.heartbeat_s).await {
                        return;
                    }
                }
                Err(exc) => {
                    log(&format!("startup recovery: engine unreachable: {exc}"));
                    if self.stop_wait(self.cfg.heartbeat_s).await {
                        return;
                    }
                }
            }
        };
        for entry in &entries {
            let reason = if gone.contains(&entry.run_id) {
                "gone"
            } else {
                "runner_restarted"
            };
            log(&format!(
                "startup recovery: cleaning up {} ({reason})",
                entry.run_id
            ));
            let harness_cid = entry
                .harness
                .first()
                .map(|(cid, _)| cid.clone())
                .or_else(|| entry.check.first().cloned());
            for (cid, _) in &entry.harness {
                let args = vec!["kill".to_string(), cid.clone()];
                let _ = self.docker(&args, 30.0, true).await;
            }
            for cid in &entry.proxy {
                let args = vec!["kill".to_string(), cid.clone()];
                let _ = self.docker(&args, 30.0, true).await;
            }
            for cid in &entry.check {
                let args = vec!["kill".to_string(), cid.clone()];
                let _ = self.docker(&args, 30.0, true).await;
            }
            let scratch = self.runs_dir.join(&entry.run_id);
            self.save_evidence(&entry.run_id, harness_cid.as_deref(), Some(&scratch), &[])
                .await;
            for (cid, _) in &entry.harness {
                let args = vec!["rm".into(), "-f".into(), cid.clone()];
                let _ = self.docker(&args, 60.0, true).await;
            }
            for cid in &entry.proxy {
                let args = vec!["rm".into(), "-f".into(), cid.clone()];
                let _ = self.docker(&args, 60.0, true).await;
            }
            for cid in &entry.check {
                let args = vec!["rm".into(), "-f".into(), cid.clone()];
                let _ = self.docker(&args, 60.0, true).await;
            }
            self.remove_labelled_networks(Some(&entry.run_id)).await;
            self.remove_webgate_line(&entry.run_id);
            self.remove_scratch(Some(&scratch)).await;
        }
        let active: Vec<String> = entries.iter().map(|entry| entry.run_id.clone()).collect();
        self.remove_leftover_runs(&active).await;
        // A crash between "network create" and the first container leaves a network with no run to find.
        // No run is live yet, so every network with our label is left over.
        self.remove_labelled_networks(None).await;
    }

    async fn remove_leftover_runs(&self, active_ids: &[String]) {
        let children = match fs::read_dir(&self.runs_dir) {
            Ok(children) => children,
            Err(exc) => {
                log(&format!("startup recovery: cannot list runs folder: {exc}"));
                return;
            }
        };
        let mut names: Vec<String> = children
            .flatten()
            .filter_map(|entry| entry.file_name().to_str().map(str::to_string))
            .collect();
        names.sort();
        for name in names {
            if active_ids.contains(&name) {
                continue;
            }
            let path = self.runs_dir.join(&name);
            let info = match fs::symlink_metadata(&path) {
                Ok(info) => info,
                Err(_) => continue,
            };
            if info.file_type().is_symlink() || !info.file_type().is_dir() {
                continue;
            }
            log(&format!(
                "startup recovery: removing leftover run folder {name}"
            ));
            self.remove_webgate_line(&name);
            self.remove_scratch(Some(&path)).await;
        }
    }

    async fn remove_labelled_networks(&self, run_id: Option<&str>) {
        let wanted = run_id.unwrap_or("recovery");
        let args: Vec<String> = vec![
            "network".into(),
            "ls".into(),
            "--filter".into(),
            format!("label={}", self.owner_label),
            "--format".into(),
            "{{.ID}}|{{.Label \"vetaos.run_id\"}}".into(),
        ];
        let proc = match self.docker(&args, 60.0, true).await {
            Ok(proc) => proc,
            Err(_) => {
                log(&format!("network lookup failed for run {wanted}"));
                return;
            }
        };
        if proc.code != 0 {
            log(&format!("network lookup failed for run {wanted}"));
            return;
        }
        for line in proc.stdout.lines() {
            let trimmed = line.trim();
            let (network_id, network_run) = match trimmed.split_once('|') {
                Some((id, rest)) => (id, rest),
                None => (trimmed, ""),
            };
            if run_id.is_some_and(|id| id != network_run) {
                continue;
            }
            let args = vec![
                "network".to_string(),
                "rm".to_string(),
                network_id.to_string(),
            ];
            match self.docker(&args, 60.0, false).await {
                Ok(result) if result.code == 0 => {}
                _ => log(&format!(
                    "could not remove network {network_id} for run {network_run}"
                )),
            }
        }
    }

    // ------------------------------------------------------------ heartbeat
    async fn heartbeat_loop(&self) {
        while !self.stopped() {
            if self.stop_wait(self.cfg.heartbeat_s).await {
                return;
            }
            self.heartbeat_once().await;
        }
    }

    fn accounts_snapshot(&self) -> BTreeMap<String, String> {
        let mut accounts = BTreeMap::new();
        let modules_dir = Path::new(&self.cfg.modules_dir);
        let mut folders: Vec<PathBuf> = match fs::read_dir(modules_dir) {
            Ok(entries) => entries
                .filter_map(Result::ok)
                .map(|entry| entry.path())
                .filter(|path| fs::metadata(path).is_ok_and(|info| info.is_dir()))
                .collect(),
            Err(_) => return accounts,
        };
        folders.sort_by(|left, right| left.file_name().cmp(&right.file_name()));
        for folder in folders {
            let Some(name) = folder.file_name().map(|n| n.to_string_lossy().into_owned()) else {
                continue;
            };
            let module = match load_module(modules_dir, &name) {
                Ok(module) => module,
                Err(_) => continue,
            };
            let Some(credential_file) = module.credential_file.as_deref().filter(|f| !f.is_empty())
            else {
                continue;
            };
            let relative = Path::new(credential_file);
            if relative.is_absolute()
                || relative
                    .components()
                    .any(|part| matches!(part, Component::ParentDir))
            {
                accounts.insert(name, NOT_VERIFIED.into());
                continue;
            }
            let stored_root = self.state_dir.join("creds").join(&name);
            let value = read_account_from(
                &stored_root,
                credential_file,
                module.account_field.as_deref(),
            );
            accounts.insert(name, value);
        }
        accounts
    }

    async fn heartbeat_once(&self) {
        let runs: Vec<Arc<Run>> = {
            let map = self.runs.lock().await;
            map.values().cloned().collect()
        };
        let mut payload: Vec<(String, String)> = Vec::new();
        for run in runs {
            let fields = run.fields.lock().await;
            payload.push((run.run_id.clone(), fields.container_state.clone()));
        }
        let accounts = self.accounts_snapshot();
        let runner_id = self.runner_id.clone();
        let answer = self
            .engine(move |client| client.heartbeat(&runner_id, &payload, Some(&accounts)))
            .await
            .unwrap_or_else(|exc| Err(NetworkError(exc)));
        let (status, body) = match answer {
            Ok(answer) => answer,
            Err(exc) => {
                log(&format!("heartbeat unreachable: {exc}"));
                return;
            }
        };
        if status != 200 || !body.is_object() {
            log(&format!(
                "heartbeat answered {status}: {}",
                crate::engine::json_preview(&body, 200)
            ));
            return;
        }
        let stops: Vec<String> = string_list(body.get("stop"));
        for run_id in stops {
            self.handle_stop(&run_id).await;
        }
        let gone: Vec<String> = string_list(body.get("gone"));
        for run_id in gone {
            self.handle_gone(&run_id).await;
        }
    }

    pub async fn handle_stop(&self, run_id: &str) {
        let run = {
            let map = self.runs.lock().await;
            map.get(run_id).cloned()
        };
        let Some(run) = run else {
            return;
        };
        let cid = {
            let fields = run.fields.lock().await;
            if run.terminal_handled.load(Ordering::SeqCst) {
                return;
            }
            run.terminal_handled.store(true, Ordering::SeqCst);
            fields.container_id.clone()
        };
        log(&format!("stop run {run_id}: killing harness container"));
        let mut proven = true;
        if let Some(cid) = cid.as_deref() {
            let args = vec!["kill".to_string(), cid.to_string()];
            let _ = self.docker(&args, 30.0, false).await;
            proven = false;
            let limit = now_epoch() + 30.0;
            while now_epoch() < limit {
                let state = self.inspect_field(cid, "{{.State.Running}}", true).await;
                if state == "false" || state.is_empty() {
                    proven = true;
                    break;
                }
                tokio::time::sleep(std::time::Duration::from_millis(200)).await;
            }
        }
        if !proven {
            log(&format!(
                "stop run {run_id}: could not prove the container dead within 30s"
            ));
            self.pop_run(run_id).await;
            run.forgotten.store(true, Ordering::SeqCst);
            self.kill_proxy(&run).await;
            self.teardown(&run).await;
            return;
        }
        let exit_code = match cid.as_deref() {
            Some(cid) => {
                let text = self.inspect_field(cid, "{{.State.ExitCode}}", true).await;
                text.trim().parse::<i64>().ok()
            }
            None => None,
        };
        self.copy_back_credential_safe(&run).await;
        self.kill_proxy(&run).await;
        self.teardown(&run).await;
        let _ = self
            .finish_until_done(
                &run,
                "cancelled",
                None,
                exit_code,
                None,
                None,
                true,
                None,
                None,
            )
            .await;
        self.pop_run(run_id).await;
        run.forgotten.store(true, Ordering::SeqCst);
    }

    pub async fn handle_gone(&self, run_id: &str) {
        let run = {
            let map = self.runs.lock().await;
            map.get(run_id).cloned()
        };
        let Some(run) = run else {
            return;
        };
        let (cid, scratch) = {
            let fields = run.fields.lock().await;
            if run.terminal_handled.load(Ordering::SeqCst) {
                return;
            }
            run.terminal_handled.store(true, Ordering::SeqCst);
            run.forgotten.store(true, Ordering::SeqCst);
            (fields.container_id.clone(), fields.scratch.clone())
        };
        self.pop_run(run_id).await;
        log(&format!(
            "gone run {run_id}: killing containers and saving evidence"
        ));
        if let Some(cid) = cid.as_deref() {
            let args = vec!["kill".to_string(), cid.to_string()];
            let _ = self.docker(&args, 30.0, false).await;
        }
        self.kill_proxy(&run).await;
        let secrets = self.run_secrets(&run).await;
        self.save_evidence(run_id, cid.as_deref(), scratch.as_deref(), &secrets)
            .await;
        self.teardown(&run).await;
    }

    async fn kill_proxy(&self, run: &Run) {
        let proxy_id = {
            let fields = run.fields.lock().await;
            fields.proxy_id.clone()
        };
        if let Some(proxy_id) = proxy_id {
            let args = vec!["kill".to_string(), proxy_id];
            let _ = self.docker(&args, 30.0, false).await;
        }
    }

    // ------------------------------------------------------------ teardown/evidence
    pub async fn teardown(&self, run: &Run) {
        let (cid, proxy_id, check_ids, network_name, scratch, webgate_active) = {
            let mut fields = run.fields.lock().await;
            if run.teardown_done.load(Ordering::SeqCst) {
                return;
            }
            run.teardown_done.store(true, Ordering::SeqCst);
            let active = fields.webgate_active;
            fields.webgate_active = false;
            (
                fields.container_id.clone(),
                fields.proxy_id.clone(),
                fields.check_containers.clone(),
                fields.network_name.clone(),
                fields.scratch.clone(),
                active,
            )
        };
        if webgate_active {
            self.remove_webgate_line(&run.run_id);
        }
        let mut items: Vec<String> = Vec::new();
        if let Some(cid) = cid {
            items.push(cid);
        }
        for cid in check_ids {
            if !items.contains(&cid) {
                items.push(cid);
            }
        }
        for item in items {
            let args = vec!["rm".to_string(), "-f".to_string(), item];
            let _ = self.docker(&args, 60.0, false).await;
        }
        if let Some(proxy_id) = proxy_id {
            let args = vec!["rm".to_string(), "-f".to_string(), proxy_id];
            let _ = self.docker(&args, 60.0, false).await;
        }
        if let Some(network_name) = network_name {
            let args = vec!["network".to_string(), "rm".to_string(), network_name];
            let _ = self.docker(&args, 60.0, false).await;
        }
        if let Some(scratch) = scratch {
            self.remove_scratch(Some(&scratch)).await;
        }
    }

    async fn remove_scratch(&self, scratch: Option<&Path>) {
        let Some(scratch) = scratch else {
            return;
        };
        if !scratch.exists() {
            return;
        }
        let parent = scratch
            .parent()
            .unwrap_or_else(|| Path::new("."))
            .to_path_buf();
        let name = scratch
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let remove_result = fs::remove_dir_all(scratch);
        if remove_result.is_ok() {
            return;
        }
        log(&format!(
            "scratch {}: host removal failed ({}); trying helper container",
            scratch.display(),
            remove_result.unwrap_err()
        ));
        let args: Vec<String> = vec![
            "run".into(),
            "--rm".into(),
            "--label".into(),
            self.owner_label.clone(),
            "--network".into(),
            "none".into(),
            "--user".into(),
            "10001:10001".into(),
            "--entrypoint".into(),
            "/usr/bin/rm".into(),
            "-v".into(),
            format!("{}:/runs", parent.display()),
            PROXY_IMAGE.into(),
            "-rf".into(),
            format!("/runs/{name}"),
        ];
        let removed = match self.docker(&args, 120.0, false).await {
            Ok(proc) => proc.code == 0,
            Err(_) => false,
        };
        if !removed && scratch.exists() {
            log(&format!(
                "scratch {}: helper container could not remove it",
                scratch.display()
            ));
            match fs::remove_dir_all(scratch) {
                Ok(()) => log(&format!(
                    "scratch {}: removed by the host's second try",
                    scratch.display()
                )),
                Err(exc) => log(&format!(
                    "scratch {}: still present: {exc}",
                    scratch.display()
                )),
            }
        }
    }

    pub async fn save_evidence(
        &self,
        run_id: &str,
        harness_id: Option<&str>,
        scratch: Option<&Path>,
        secrets: &[String],
    ) {
        self.save_evidence_reason(run_id, harness_id, scratch, "gone", secrets)
            .await;
    }

    pub(crate) async fn save_evidence_reason(
        &self,
        run_id: &str,
        harness_id: Option<&str>,
        scratch: Option<&Path>,
        reason_label: &str,
        secrets: &[String],
    ) {
        let evidence = self.evidence_dir.join(run_id);
        if let Err(exc) = fs::create_dir_all(&evidence) {
            log(&format!("evidence {run_id}: cannot write reason: {exc}"));
            return;
        }
        let mut container_log = String::new();
        if let Some(harness_id) = harness_id {
            container_log =
                docker_logs_capped(&self.docker_program(), harness_id, MAX_EVIDENCE_LOG_BYTES)
                    .await;
        }
        let mut redact_words: Vec<String> = secrets.to_vec();
        let mut notes: Vec<String> = Vec::new();
        if let Some(scratch) = scratch {
            for name in ["pass", "webgate_pass"] {
                let veta_file = scratch.join("veta").join(name);
                if name == "webgate_pass" && fs::symlink_metadata(&veta_file).is_err() {
                    continue;
                }
                match check::read_regular_file(scratch, &format!("veta/{name}"), 4096) {
                    Ok(saved) => {
                        if saved.len() >= 16 {
                            redact_words.push(String::from_utf8_lossy(&saved).into_owned());
                        }
                    }
                    Err(exc) => {
                        log(&format!(
                            "evidence {run_id}: {name} file not read: {}",
                            login_error_name(&exc)
                        ));
                    }
                }
            }
            let (locations, path_note) = scratch_login_locations(scratch, &self.state_dir);
            notes.extend(path_note);
            for (label, root, relative) in locations {
                let (tokens, note) = self
                    .read_login_tokens(&root, &relative, label, run_id, label == "home")
                    .await;
                redact_words.extend(tokens);
                if let Some(note) = note
                    && !notes.contains(&note)
                {
                    notes.push(note);
                }
            }
        }
        sort_secrets(&mut redact_words);
        if !notes.is_empty() {
            container_log =
                String::from("container.log not saved: a login file could not be read\n");
        } else if !redact_words.is_empty() {
            container_log = redact(&container_log, &redact_words);
        }
        let mut reason = format!("{reason_label}\n");
        for note in &notes {
            reason.push_str(note);
            reason.push('\n');
        }
        if !redact_words.is_empty() {
            reason = redact(&reason, &redact_words);
        }
        if let Err(exc) = fs::write(evidence.join("reason.txt"), reason) {
            log(&format!("evidence {run_id}: cannot write reason: {exc}"));
        }
        if let Err(exc) = fs::write(evidence.join("container.log"), &container_log) {
            log(&format!(
                "evidence {run_id}: cannot write container.log: {exc}"
            ));
        }
        if let Some(scratch) = scratch {
            let work = scratch.join("work");
            let git_host = scratch.join("git-host");
            let git_ok = fs::symlink_metadata(&git_host)
                .map(|info| info.file_type().is_dir() && !info.file_type().is_symlink())
                .unwrap_or(false);
            if !notes.is_empty() {
                if let Err(exc) = fs::write(
                    evidence.join("work.patch"),
                    b"work.patch not saved: a login file could not be read\n",
                ) {
                    log(&format!("evidence {run_id}: work.patch failed: {exc}"));
                }
            } else if git_ok {
                let work_clone = work.clone();
                let host_clone = git_host.clone();
                let index = scratch.join("evidence.index");
                let outcome = tokio::task::spawn_blocking(move || {
                    let git_dir = Some(host_clone.as_path());
                    let patch = build_patch(&work_clone, &index, git_dir)?;
                    change_holds_value(&work_clone, &index, &patch, &redact_words, git_dir)
                        .map(|holds_secret| (patch, holds_secret))
                })
                .await;
                match outcome {
                    Ok(Ok((patch, holds_secret))) => {
                        if !patch.is_empty() {
                            let write = if holds_secret {
                                log(&format!(
                                    "evidence {run_id}: work.patch not saved: secret value found"
                                ));
                                fs::write(
                                    evidence.join("work.patch"),
                                    b"work.patch not saved: it contained a secret value\n",
                                )
                            } else {
                                fs::write(
                                    evidence.join("work.patch"),
                                    &patch[..patch.len().min(MAX_EVIDENCE_PATCH_BYTES)],
                                )
                            };
                            if let Err(exc) = write {
                                log(&format!("evidence {run_id}: work.patch failed: {exc}"));
                            }
                        }
                    }
                    Ok(Err(exc)) => {
                        log(&format!("evidence {run_id}: work.patch failed: {exc}"));
                    }
                    Err(exc) => {
                        log(&format!("evidence {run_id}: work.patch failed: {exc}"));
                    }
                }
            }
        }
    }

    // ------------------------------------------------------------ claim loop
    pub async fn claim_loop(self: &Arc<Self>) {
        while !self.stopped() {
            if let Err(exc) = self.maybe_claim().await {
                log(&format!("claim loop error: Error: {exc}"));
            }
            if self.stop_wait(self.cfg.claim_s).await {
                return;
            }
        }
    }

    fn stop_marked(&self) -> bool {
        match fs::symlink_metadata(self.state_dir.join(STOP_MARKER)) {
            Ok(_) => true,
            Err(exc) if exc.kind() == std::io::ErrorKind::NotFound => false,
            Err(exc) => {
                log(&format!(
                    "stop marker cannot be read, so nothing starts: {exc}"
                ));
                true
            }
        }
    }

    async fn refuse_when_stopped(&self, started: Option<&str>) -> Result<(), DockerError> {
        if self.stop_marked() {
            if let Some(started) = started {
                let args = vec!["rm".to_string(), "-f".to_string(), started.to_string()];
                let _ = self.docker(&args, 60.0, false).await;
            }
            return Err(DockerError("stop marker is set; the run ends here".into()));
        }
        Ok(())
    }

    pub async fn maybe_claim(self: &Arc<Self>) -> Result<(), String> {
        if self.stop_marked() {
            log(&format!(
                "claim skipped: remove {} to start runs again",
                self.state_dir.join(STOP_MARKER).display()
            ));
            return Ok(());
        }
        let active: Vec<Arc<Run>> = {
            let map = self.runs.lock().await;
            map.values().cloned().collect()
        };
        let available = match self.mem_available_override {
            Some(value) => value,
            None => match read_mem_available_bytes("/proc/meminfo") {
                Ok(value) => value,
                Err(exc) => {
                    log(&format!("claim skipped: cannot read /proc/meminfo: {exc}"));
                    return Ok(());
                }
            },
        };
        let mut young_runs = Vec::new();
        for run in &active {
            let fields = run.fields.lock().await;
            young_runs.push(YoungRun {
                started: fields.container_started_at,
                limit_bytes: fields.limit_bytes,
            });
        }
        let young = young_limit_bytes(&young_runs, now_epoch());
        let (allow_child, allow_lead) = claim_allowance(available, DEFAULT_LIMIT_BYTES, young);
        let runner_id = self.runner_id.clone();
        let answer = self
            .engine(move |client| client.claim(&runner_id, allow_child, allow_lead))
            .await
            .unwrap_or_else(|exc| Err(NetworkError(exc)));
        let (status, body) = match answer {
            Ok(answer) => answer,
            Err(exc) => {
                log(&format!("claim unreachable: {exc}"));
                return Ok(());
            }
        };
        if status != 200 || !body.is_object() {
            log(&format!(
                "claim answered {status}: {}",
                crate::engine::json_preview(&body, 200)
            ));
            return Ok(());
        }
        let meta = match body.get("run") {
            Some(value) if value.is_object() => value.clone(),
            _ => return Ok(()),
        };
        let run = Run::new(&meta)?;
        {
            let mut map = self.runs.lock().await;
            if map.contains_key(&run.run_id) {
                return Ok(());
            }
            map.insert(run.run_id.clone(), Arc::clone(&run));
        }
        let runner = Arc::clone(self);
        tokio::spawn(async move {
            runner.run_worker(run).await;
        });
        Ok(())
    }

    async fn pop_run(&self, run_id: &str) {
        let mut map = self.runs.lock().await;
        map.remove(run_id);
    }
}

// ------------------------------------------------------------------ worker

impl Runner {
    async fn run_worker(self: &Arc<Self>, run: Arc<Run>) {
        match self.execute(&run).await {
            Ok(()) => {}
            Err(exc) => {
                if run.terminal_handled.load(Ordering::SeqCst)
                    || run.forgotten.load(Ordering::SeqCst)
                {
                    log(&format!(
                        "run {}: worker ended after terminal handling: {exc}",
                        run.run_id
                    ));
                    return;
                }
                log(&format!(
                    "run {}: runner error: {}: {exc}",
                    run.run_id,
                    exc.kind()
                ));
                self.copy_back_credential_safe(&run).await;
                let mut patch_sha = None;
                if run.harness == "check"
                    && let Some(patch) = run.patch.as_deref()
                {
                    patch_sha = Some(sha256_hex(patch.as_bytes()));
                }
                if let Err(report_exc) = self
                    .report(
                        &run,
                        "failed",
                        Some("runner_error"),
                        None,
                        None,
                        patch_sha.as_deref(),
                        None,
                        None,
                    )
                    .await
                {
                    log(&format!(
                        "run {}: failed to report runner error: {report_exc}",
                        run.run_id
                    ));
                    self.pop_run(&run.run_id).await;
                    self.teardown(&run).await;
                }
            }
        }
    }

    async fn execute(self: &Arc<Self>, run: &Arc<Run>) -> Result<(), RunnerError> {
        if run.harness == "check" {
            return self.execute_check(run).await;
        }
        let module = load_module(Path::new(&self.cfg.modules_dir), &run.harness)?;
        {
            let mut fields = run.fields.lock().await;
            fields.limit_bytes = module.memory_bytes;
            fields.module = Some(module.clone());
        }
        self.prepare_scratch(run, &module).await?;
        if run.terminal_handled.load(Ordering::SeqCst) {
            return Ok(());
        }
        if !self.account_matches(run, &module).await {
            self.report(
                run,
                "failed",
                Some("account_changed"),
                None,
                None,
                None,
                None,
                None,
            )
            .await?;
            return Ok(());
        }
        let cid = self.start_containers(run, &module).await?;
        if cid.is_empty() || run.terminal_handled.load(Ordering::SeqCst) {
            return Ok(());
        }
        let Some(exit_code) = self.wait_for_exit(run, &cid).await? else {
            return Ok(());
        };
        if run.terminal_handled.load(Ordering::SeqCst) {
            return Ok(());
        }
        self.refuse_when_stopped(None).await?;
        if !self.wait_events(run).await {
            if run.events_stale.load(Ordering::SeqCst)
                && !run.terminal_handled.load(Ordering::SeqCst)
            {
                self.drop_stale(run).await;
            }
            return Ok(());
        }
        self.copy_back_credential_safe(run).await;
        if run.terminal_handled.load(Ordering::SeqCst) {
            return Ok(());
        }
        let (outcome, code, reported_exit, patch, mut patch_sha) =
            self.evaluate(run, exit_code).await?;
        if run.terminal_handled.load(Ordering::SeqCst) {
            return Ok(());
        }
        if run.patch.is_some() && patch_sha.is_none() {
            patch_sha = run.patch.as_deref().map(|text| sha256_hex(text.as_bytes()));
        }
        let out = run.fields.lock().await.out.clone();
        let report_text = if outcome == "succeeded" {
            out.as_deref().and_then(check::read_report_text)
        } else {
            None
        };
        let usage = out.as_deref().and_then(check::read_usage);
        self.report(
            run,
            &outcome,
            code.as_deref(),
            Some(reported_exit),
            patch.as_deref(),
            patch_sha.as_deref(),
            report_text.as_deref(),
            usage.as_ref(),
        )
        .await?;
        Ok(())
    }

    // ------------------------------------------------------------ scratch
    fn repo_source(&self, repo: &str) -> String {
        let base = &self.cfg.repo_base;
        if base.contains("://") {
            format!("{}/{}", base.trim_end_matches('/'), repo)
        } else {
            Path::new(base).join(repo).to_string_lossy().into_owned()
        }
    }

    async fn clone_checkout(
        &self,
        repo: &str,
        base_sha: &str,
        dest: &Path,
    ) -> Result<(), RunnerError> {
        let source = self.repo_source(repo);
        let dest_string = dest.to_string_lossy().into_owned();
        let args: Vec<String> = vec![
            "clone".into(),
            "--no-hardlinks".into(),
            "--quiet".into(),
            source,
            dest_string,
        ];
        let (code, stdout, stderr) = run_git_capture(args, None, None, None, 300).await?;
        if code != 0 {
            let detail = git_detail(&stderr, &stdout);
            return Err(CheckError(format!("git clone failed: {detail}")).into());
        }
        let work = dest.to_path_buf();
        let git_dir = dest.join(".git");
        let args: Vec<String> = vec![
            "checkout".into(),
            "--detach".into(),
            "--quiet".into(),
            base_sha.into(),
        ];
        let (code, stdout, stderr) =
            run_git_capture(args, Some(work), Some(git_dir), None, 120).await?;
        if code != 0 {
            let detail = git_detail(&stderr, &stdout);
            return Err(CheckError(format!("git checkout failed: {detail}")).into());
        }
        let hooks = dest.join(".git").join("hooks");
        if hooks.is_dir()
            && let Ok(entries) = fs::read_dir(&hooks)
        {
            for entry in entries.flatten() {
                let path = entry.path();
                let info = fs::symlink_metadata(&path);
                match info {
                    Ok(meta) if meta.file_type().is_dir() && !meta.file_type().is_symlink() => {
                        let _ = fs::remove_dir_all(&path);
                    }
                    _ => {
                        let _ = fs::remove_file(&path);
                    }
                }
            }
        }
        Ok(())
    }

    async fn prepare_scratch(&self, run: &Arc<Run>, module: &Module) -> Result<(), RunnerError> {
        fs::create_dir_all(&self.runs_dir)?;
        let scratch = self.runs_dir.join(&run.run_id);
        if scratch.exists() {
            self.remove_scratch(Some(&scratch)).await;
        }
        fs::create_dir_all(&scratch)?;
        fs::set_permissions(&scratch, fs::Permissions::from_mode(0o777))?;
        let work = scratch.join("work");
        let home = scratch.join("home");
        let veta = scratch.join("veta");
        let empty_hooks = scratch.join("empty-hooks");
        let out = scratch.join("out");
        fs::create_dir_all(&work)?;
        fs::create_dir_all(&home)?;
        fs::create_dir_all(&veta)?;
        fs::create_dir_all(&empty_hooks)?;
        fs::create_dir_all(&out)?;
        {
            let mut fields = run.fields.lock().await;
            fields.scratch = Some(scratch.clone());
            fields.work = Some(work.clone());
            fields.home = Some(home.clone());
            fields.veta = Some(veta.clone());
            fields.out = Some(out.clone());
        }

        let source = self.repo_source(&run.repo);
        let work_string = work.to_string_lossy().into_owned();
        let clone_args: Vec<String> = vec![
            "clone".into(),
            "--no-hardlinks".into(),
            "--quiet".into(),
            source,
            work_string,
        ];
        let (code, stdout, stderr) = run_git_capture(clone_args, None, None, None, 300).await?;
        if code != 0 {
            let detail = git_detail(&stderr, &stdout);
            log(&format!("run {}: git clone failed: {detail}", run.run_id));
            return Err(ScopeError::Git(format!("git clone failed: {detail}")).into());
        }
        let git_dir = work.join(".git");
        let checkout_args: Vec<String> = vec![
            "checkout".into(),
            "--detach".into(),
            "--quiet".into(),
            run.base_sha.clone(),
        ];
        let (code, stdout, stderr) = run_git_capture(
            checkout_args,
            Some(work.clone()),
            Some(git_dir.clone()),
            None,
            120,
        )
        .await?;
        if code != 0 {
            let detail = git_detail(&stderr, &stdout);
            log(&format!(
                "run {}: git checkout failed: {detail}",
                run.run_id
            ));
            return Err(ScopeError::Git(format!("git checkout failed: {detail}")).into());
        }
        let hooks = git_dir.join("hooks");
        if hooks.is_dir()
            && let Ok(entries) = fs::read_dir(&hooks)
        {
            for entry in entries.flatten() {
                let path = entry.path();
                match fs::symlink_metadata(&path) {
                    Ok(meta) if meta.file_type().is_dir() && !meta.file_type().is_symlink() => {
                        let _ = fs::remove_dir_all(&path);
                    }
                    _ => {
                        let _ = fs::remove_file(&path);
                    }
                }
            }
        }
        let git_host = scratch.join("git-host");
        copy_dir(&git_dir, &git_host)?;
        fs::set_permissions(&git_host, fs::Permissions::from_mode(0o700))?;
        let config_args: Vec<String> = vec![
            "config".into(),
            "core.hooksPath".into(),
            empty_hooks.to_string_lossy().into_owned(),
        ];
        let (code, _stdout, stderr) = run_git_capture(
            config_args,
            Some(work.clone()),
            Some(git_dir.clone()),
            None,
            60,
        )
        .await?;
        if code != 0 {
            let detail: String = String::from_utf8_lossy(&stderr)
                .trim()
                .chars()
                .take(400)
                .collect();
            log(&format!(
                "run {}: setting core.hooksPath failed: {detail}",
                run.run_id
            ));
            return Err(ScopeError::Git(format!("setting core.hooksPath failed: {detail}")).into());
        }

        if let Some(credential_file) = module.credential_file.as_deref().filter(|f| !f.is_empty()) {
            let relative = Path::new(credential_file);
            if relative.is_absolute()
                || relative
                    .components()
                    .any(|part| matches!(part, Component::ParentDir))
            {
                return Err(ConfigError(format!(
                    "invalid credential_file {}",
                    crate::config::py_repr(credential_file)
                ))
                .into());
            }
            let stored = self
                .state_dir
                .join("creds")
                .join(&run.harness)
                .join(relative);
            let home_cred = home.join(relative);
            {
                let mut fields = run.fields.lock().await;
                fields.stored_cred_path = Some(stored);
                fields.home_cred_path = Some(home_cred.clone());
            }
            let relative_string = relative.to_string_lossy().into_owned();
            fs::write(scratch.join("credential_path"), &relative_string)?;
            let stored_relative = format!("creds/{}/{}", run.harness, relative_string);
            match check::read_regular_file(&self.state_dir, &stored_relative, MAX_CREDENTIAL_BYTES)
            {
                Ok(bytes) => {
                    if let Some(parent) = home_cred.parent() {
                        fs::create_dir_all(parent)?;
                    }
                    fs::write(&home_cred, &bytes)?;
                    run.fields.lock().await.cred_before = Some(sha256_hex(&bytes));
                }
                Err(exc) => {
                    log(&format!(
                        "run {}: stored credential not copied: {exc}",
                        run.run_id
                    ));
                }
            }
        }
        if self.uses_webgate(run) {
            run.fields.lock().await.webgate_pass = Some(random_token_urlsafe(32));
        }
        self.run_secrets(run).await;

        fs::write(veta.join("task"), &run.task)?;
        fs::write(veta.join("pass"), &run.pass_text)?;
        let mut protected = vec![veta.join("task"), veta.join("pass")];
        let webgate_pass = run.fields.lock().await.webgate_pass.clone();
        if let Some(pass) = webgate_pass.as_deref() {
            let url_path = veta.join("webgate_url");
            let pass_path = veta.join("webgate_pass");
            fs::write(&url_path, self.cfg.webgate_url.as_deref().unwrap_or(""))?;
            fs::write(&pass_path, pass)?;
            protected.push(url_path);
            protected.push(pass_path);
        }
        for secret_path in protected {
            if chown_ok(&secret_path, 10001, 10001) {
                let _ = fs::set_permissions(&secret_path, fs::Permissions::from_mode(0o400));
            } else {
                let _ = fs::set_permissions(&secret_path, fs::Permissions::from_mode(0o444));
            }
        }
        if let Some(patch) = run.patch.as_deref() {
            let patch_path = veta.join("patch");
            fs::write(&patch_path, patch)?;
            let _ = chown_ok(&patch_path, 10001, 10001);
            fs::set_permissions(&patch_path, fs::Permissions::from_mode(0o444))?;
        }
        fs::set_permissions(&veta, fs::Permissions::from_mode(0o777))?;
        let _ = chown_ok(&out, 10001, 10001);
        chmod_writable_tree(&work);
        chmod_writable_tree(&home);
        chmod_writable_tree(&out);
        let git_dir_for_snapshot = work.join(".git");
        let snapshot = tokio::task::spawn_blocking(move || snapshot_tree(&git_dir_for_snapshot))
            .await
            .map_err(|exc| RunnerError::Other(exc.to_string()))?;
        run.fields.lock().await.snapshot_before =
            Some(snapshot.map_err(|exc| RunnerError::Scope(ScopeError::Violation(exc)))?);
        Ok(())
    }

    pub async fn run_secrets(&self, run: &Arc<Run>) -> Vec<String> {
        let (home_cred_path, home, stored_cred_path, cached, webgate_pass) = {
            let fields = run.fields.lock().await;
            (
                fields.home_cred_path.clone(),
                fields.home.clone(),
                fields.stored_cred_path.clone(),
                fields.secrets.clone(),
                fields.webgate_pass.clone(),
            )
        };
        if let Some(secrets) = cached {
            return secrets;
        }
        let mut found: Vec<String> = Vec::new();
        if run.pass_text.chars().count() >= 16 {
            found.push(run.pass_text.clone());
        }
        if let Some(pass) = &webgate_pass
            && pass.chars().count() >= 16
        {
            found.push(pass.clone());
        }
        for (label, root, relative) in run_credential_locations(
            home_cred_path.as_deref(),
            home.as_deref(),
            stored_cred_path.as_deref(),
        ) {
            match read_login_file(&root, &relative) {
                Ok(tokens) => found.extend(tokens),
                Err(exc) => log(&format!(
                    "run {}: {label} login file not read for redaction: {}",
                    run.run_id,
                    login_error_name(&exc)
                )),
            }
        }
        sort_secrets(&mut found);
        run.fields.lock().await.secrets = Some(found.clone());
        found
    }

    /// Run secrets plus the login tokens the home and stored files hold now, and a note when one of the
    /// files exists and could not be read.
    async fn fresh_run_secrets(&self, run: &Arc<Run>) -> (Vec<String>, Option<String>) {
        self.run_secrets(run).await;
        let mut found = Vec::new();
        let mut unread = None;
        let (home_cred_path, home, stored_cred_path) = {
            let fields = run.fields.lock().await;
            (
                fields.home_cred_path.clone(),
                fields.home.clone(),
                fields.stored_cred_path.clone(),
            )
        };
        for (label, root, relative) in run_credential_locations(
            home_cred_path.as_deref(),
            home.as_deref(),
            stored_cred_path.as_deref(),
        ) {
            let (tokens, note) = self
                .read_login_tokens(
                    &root,
                    Path::new(&relative),
                    label,
                    &run.run_id,
                    label == "home",
                )
                .await;
            found.extend(tokens);
            unread = unread.or(note);
        }
        // a value seen once stays: the log pumps and the sender share this list
        let mut fields = run.fields.lock().await;
        let secrets = fields.secrets.get_or_insert_default();
        secrets.extend(found);
        sort_secrets(secrets);
        (secrets.clone(), unread)
    }

    /// The texts without any login value the files hold now; nothing of them while a file cannot be read.
    async fn live_texts(&self, run: &Arc<Run>, texts: Vec<String>) -> Vec<String> {
        let retry_at = run.fields.lock().await.login_retry_at;
        if retry_at.is_none_or(|at| tokio::time::Instant::now() >= at) {
            let (secrets, unread) = self.fresh_run_secrets(run).await;
            if unread.is_none() {
                return texts.iter().map(|text| redact(text, &secrets)).collect();
            }
            // not one helper container per line
            run.fields.lock().await.login_retry_at =
                Some(tokio::time::Instant::now() + LOGIN_RETRY);
        }
        vec![OUTPUT_WITHHELD.to_string(); texts.len()]
    }

    async fn account_matches(&self, run: &Arc<Run>, module: &Module) -> bool {
        let relative = module.credential_file.as_deref().filter(|f| !f.is_empty());
        let home = run.fields.lock().await.home.clone();
        let read = match (relative, home) {
            (Some(relative), Some(home)) => {
                read_account_from(&home, relative, module.account_field.as_deref())
            }
            _ => NOT_VERIFIED.to_string(),
        };
        if run.account.as_deref() == Some(read.as_str()) {
            return true;
        }
        log(&format!(
            "run {}: account_changed; not starting the container",
            run.run_id
        ));
        false
    }

    async fn start_containers(
        self: &Arc<Self>,
        run: &Arc<Run>,
        module: &Module,
    ) -> Result<String, RunnerError> {
        if run.terminal_handled.load(Ordering::SeqCst) {
            return Ok(String::new());
        }
        self.refuse_when_stopped(None).await?;
        let webgate_pass = {
            let mut fields = run.fields.lock().await;
            let pass = fields.webgate_pass.clone();
            if let Some(pass) = pass.as_deref() {
                if run.terminal_handled.load(Ordering::SeqCst)
                    || run.teardown_done.load(Ordering::SeqCst)
                {
                    return Ok(String::new());
                }
                self.add_webgate_line(run, pass)?;
                fields.webgate_active = true;
            }
            pass
        };
        let net_name = format!("veta-{}-{}", sanitize_name(&run.run_id), random_hex(6));
        let args: Vec<String> = vec![
            "network".into(),
            "create".into(),
            "--internal".into(),
            "-o".into(),
            "com.docker.network.bridge.inhibit_ipv4=true".into(),
            "--label".into(),
            format!("vetaos.run_id={}", run.run_id),
            "--label".into(),
            self.owner_label.clone(),
            net_name.clone(),
        ];
        self.docker_ok(&args, 60.0, false).await?;
        run.fields.lock().await.network_name = Some(net_name.clone());
        let inspect_args: Vec<String> = vec!["network".into(), "inspect".into(), net_name.clone()];
        let inspect = self.docker(&inspect_args, 60.0, false).await?;
        let mut host_net_ok = false;
        if inspect.code == 0
            && let Ok(value) = serde_json::from_str::<Value>(&inspect.stdout)
            && let Some(info) = value.as_array().and_then(|items| items.first())
        {
            let internal = info.get("Internal").and_then(Value::as_bool) == Some(true);
            let inhibited = info
                .get("Options")
                .and_then(|options| options.get("com.docker.network.bridge.inhibit_ipv4"))
                .and_then(Value::as_str)
                == Some("true");
            host_net_ok = internal && inhibited;
        }
        if !host_net_ok {
            let args = vec!["network".into(), "rm".into(), net_name.clone()];
            let _ = self.docker(&args, 60.0, false).await;
            run.fields.lock().await.network_name = None;
            return Err(DockerError(
                "network without a host address is not supported by this Docker".into(),
            )
            .into());
        }
        let proxy_name = format!("veta-proxy-{}", random_hex(10));
        let mut proxy_args: Vec<String> = vec![
            "run".into(),
            "-d".into(),
            "--name".into(),
            proxy_name,
            "--label".into(),
            format!("vetaos.run_id={}", run.run_id),
            "--label".into(),
            self.owner_label.clone(),
            "--label".into(),
            "vetaos.role=proxy".into(),
            "--cap-drop".into(),
            "ALL".into(),
            "--security-opt".into(),
            "no-new-privileges".into(),
            "--pids-limit".into(),
            "128".into(),
            "--memory".into(),
            "128m".into(),
            "--memory-swap".into(),
            "128m".into(),
            "--cpus".into(),
            "1".into(),
            "--user".into(),
            "10001:10001".into(),
            "--network".into(),
            "bridge".into(),
            "-e".into(),
            format!("PROXY_ALLOWED_HOSTS={}", module.hosts.join(",")),
            "-e".into(),
            format!("PROXY_PORT={PROXY_PORT}"),
            "-e".into(),
            format!(
                "PROXY_ENGINE_URL={}",
                self.cfg
                    .proxy_engine_url
                    .as_deref()
                    .unwrap_or(&self.cfg.engine_url)
            ),
        ];
        if webgate_pass.is_some() {
            let url = self.cfg.webgate_url.as_deref().unwrap_or("");
            proxy_args.extend(["-e".to_string(), format!("PROXY_WEBGATE_URL={url}")]);
        }
        proxy_args.push(PROXY_IMAGE.into());
        let proxy_id = last_line(&self.docker_ok(&proxy_args, 120.0, false).await?).to_string();
        run.fields.lock().await.proxy_id = Some(proxy_id.clone());
        self.refuse_when_stopped(Some(&proxy_id)).await?;
        let connect_args: Vec<String> = vec![
            "network".into(),
            "connect".into(),
            "--alias".into(),
            "proxy".into(),
            net_name.clone(),
            proxy_id.clone(),
        ];
        self.docker_ok(&connect_args, 60.0, false).await?;
        let mut ready = false;
        for _attempt in 0..100 {
            let probe_args: Vec<String> = vec![
                "exec".into(),
                proxy_id.clone(),
                "python".into(),
                "-c".into(),
                "import socket;socket.create_connection(('127.0.0.1',3128),1).close()".into(),
            ];
            if let Ok(probe) = self.docker(&probe_args, 10.0, true).await
                && probe.code == 0
            {
                ready = true;
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(100)).await;
        }
        if !ready {
            log(&format!(
                "run {}: proxy container did not become ready",
                run.run_id
            ));
            return Err(DockerError("proxy did not become ready".into()).into());
        }
        let proof_program = self.docker_program.clone();
        let proof_network = net_name.clone();
        let proof_proxy = proxy_id.clone();
        tokio::task::spawn_blocking(move || {
            hostproof::check_network_bin(&proof_program, &proof_network, &proof_proxy)
        })
        .await
        .map_err(|exc| RunnerError::Other(exc.to_string()))??;
        if run.terminal_handled.load(Ordering::SeqCst) {
            let rm_args = vec!["rm".into(), "-f".into(), proxy_id];
            let _ = self.docker(&rm_args, 60.0, true).await;
            let net_args = vec!["network".into(), "rm".into(), net_name];
            let _ = self.docker(&net_args, 60.0, true).await;
            return Ok(String::new());
        }
        self.refuse_when_stopped(None).await?;
        let seconds = (run.deadline - now_epoch()).ceil().max(1.0) as i64;
        let harness_name = format!("veta-harness-{}", random_hex(10));
        let work = run.fields.lock().await.work.clone().unwrap_or_default();
        let home = run.fields.lock().await.home.clone().unwrap_or_default();
        let veta = run.fields.lock().await.veta.clone().unwrap_or_default();
        let out = run.fields.lock().await.out.clone().unwrap_or_default();
        let proxy_env = format!("http://proxy:{PROXY_PORT}");
        let mut args: Vec<String> = vec![
            "run".into(),
            "-d".into(),
            "--name".into(),
            harness_name,
            "--label".into(),
            format!("vetaos.run_id={}", run.run_id),
            "--label".into(),
            self.owner_label.clone(),
            "--label".into(),
            "vetaos.role=harness".into(),
            "--label".into(),
            format!("vetaos.deadline={}", run.deadline.trunc() as i64),
            "--cap-drop".into(),
            "ALL".into(),
            "--security-opt".into(),
            "no-new-privileges".into(),
            "--pids-limit".into(),
            "512".into(),
            "--memory".into(),
            module.memory.clone(),
            "--memory-swap".into(),
            module.memory.clone(),
            "--cpus".into(),
            "2".into(),
            "--user".into(),
            "10001:10001".into(),
            "--network".into(),
            net_name,
            "--entrypoint".into(),
            "timeout".into(),
            "-v".into(),
            format!("{}:/work", work.display()),
            "-v".into(),
            format!("{}:/home/agent", home.display()),
            "-v".into(),
            format!("{}:/run/veta:ro", veta.display()),
            "-v".into(),
            format!("{}:/out", out.display()),
            "--workdir".into(),
            "/work".into(),
            "-e".into(),
            "HOME=/home/agent".into(),
            "-e".into(),
            "GIT_OPTIONAL_LOCKS=0".into(),
            "-e".into(),
            format!("HTTPS_PROXY={proxy_env}"),
            "-e".into(),
            format!("https_proxy={proxy_env}"),
            "-e".into(),
            format!("HTTP_PROXY={proxy_env}"),
            "-e".into(),
            format!("http_proxy={proxy_env}"),
            module.image.clone(),
            "-s".into(),
            "KILL".into(),
            seconds.to_string(),
        ];
        args.extend(module.command.iter().cloned());
        let cid = last_line(&self.docker_ok(&args, 120.0, false).await?).to_string();
        {
            let mut fields = run.fields.lock().await;
            fields.container_id = Some(cid.clone());
            fields.container_state = "running".into();
            fields.container_started_at = Some(now_epoch());
        }
        if run.terminal_handled.load(Ordering::SeqCst) {
            log(&format!(
                "run {}: stop arrived while starting container",
                run.run_id
            ));
            let rm_args = vec!["rm".into(), "-f".into(), cid];
            let _ = self.docker(&rm_args, 60.0, true).await;
            return Ok(String::new());
        }
        self.refuse_when_stopped(Some(&cid)).await?;
        let runner = Arc::clone(self);
        let run_clone = Arc::clone(run);
        tokio::spawn(async move {
            runner.event_sender(run_clone).await;
        });
        let _ = run
            .events_tx
            .send(EventMsg::Data("container_started".into(), cid.clone()));
        self.start_logs(run, &cid).await?;
        Ok(cid)
    }

    async fn start_logs(self: &Arc<Self>, run: &Arc<Run>, cid: &str) -> Result<(), RunnerError> {
        let mut command = Command::new(&self.docker_program);
        command
            .args(["logs", "--follow", cid])
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        let mut child = command
            .spawn()
            .map_err(|exc| RunnerError::Other(exc.to_string()))?;
        let stdout = child.stdout.take();
        let stderr = child.stderr.take();
        run.fields.lock().await.logs_child = Some(child);
        self.run_secrets(run).await;
        let mut tasks = Vec::new();
        if let Some(stdout) = stdout {
            let (runner, run) = (Arc::clone(self), Arc::clone(run));
            tasks.push(tokio::spawn(pump_logs(runner, run, stdout, "stdout")));
        }
        if let Some(stderr) = stderr {
            let (runner, run) = (Arc::clone(self), Arc::clone(run));
            tasks.push(tokio::spawn(pump_logs(runner, run, stderr, "stderr")));
        }
        run.fields.lock().await.logs_tasks = tasks;
        Ok(())
    }

    async fn finish_logs(&self, run: &Arc<Run>) {
        let child = run.fields.lock().await.logs_child.take();
        if let Some(mut child) = child {
            match tokio::time::timeout(std::time::Duration::from_secs(15), child.wait()).await {
                Ok(_) => {}
                Err(_) => {
                    let _ = child.kill().await;
                    if tokio::time::timeout(std::time::Duration::from_secs(5), child.wait())
                        .await
                        .is_err()
                    {
                        log(&format!(
                            "run {}: docker logs process did not exit",
                            run.run_id
                        ));
                    }
                }
            }
        }
        let tasks = {
            let mut fields = run.fields.lock().await;
            std::mem::take(&mut fields.logs_tasks)
        };
        for task in tasks {
            if tokio::time::timeout(std::time::Duration::from_secs(5), task)
                .await
                .is_err()
            {
                // a daemon thread in Python is left running; the task is aborted by the timeout drop
            }
        }
        run.fields.lock().await.logs_tasks = Vec::new();
    }

    async fn wait_for_exit(&self, run: &Arc<Run>, cid: &str) -> Result<Option<i64>, RunnerError> {
        let wait_timeout = (run.deadline - now_epoch() + 120.0).max(60.0);
        let args = vec!["wait".to_string(), cid.to_string()];
        let proc = self.docker(&args, wait_timeout, false).await?;
        if proc.code != 0 {
            if run.terminal_handled.load(Ordering::SeqCst) {
                return Ok(None);
            }
            return Err(DockerError(format!("docker wait failed for run {}", run.run_id)).into());
        }
        let exit_code: i64 = last_line(&proc.stdout).parse().map_err(|_| {
            DockerError(format!(
                "docker wait answered no exit code for run {}",
                run.run_id
            ))
        })?;
        run.fields.lock().await.container_state = "exited".into();
        self.finish_logs(run).await;
        if run.terminal_handled.load(Ordering::SeqCst) {
            return Ok(None);
        }
        let _ = run.events_tx.send(EventMsg::Data(
            "container_exited".into(),
            exit_code.to_string(),
        ));
        let _ = run.events_tx.send(EventMsg::End);
        Ok(Some(exit_code))
    }

    // ------------------------------------------------------------ events
    async fn event_sender(self: &Arc<Self>, run: Arc<Run>) {
        let receiver = run.events_rx.lock().await.take();
        let Some(mut receiver) = receiver else {
            return;
        };
        let mut buffer: VecDeque<(String, String)> = VecDeque::new();
        let mut seen_end = false;
        loop {
            let item: Option<(String, String)> = if let Some(item) = buffer.pop_front() {
                Some(item)
            } else if seen_end {
                run.set_done();
                return;
            } else {
                match receiver.recv().await {
                    Some(EventMsg::End) => {
                        seen_end = true;
                        continue;
                    }
                    Some(EventMsg::Data(kind, data)) => {
                        run.note_popped(&kind, &data);
                        Some((kind, data))
                    }
                    None => {
                        run.set_done();
                        return;
                    }
                }
            };
            let mut batch: Vec<(String, String)> = Vec::new();
            if let Some((kind, data)) = item {
                let mut size = data.len() + 64;
                batch.push((kind, data));
                while batch.len() < 100 {
                    let next = if let Some(next) = buffer.pop_front() {
                        Some(next)
                    } else {
                        match receiver.try_recv() {
                            Ok(EventMsg::Data(kind, data)) => {
                                run.note_popped(&kind, &data);
                                Some((kind, data))
                            }
                            Ok(EventMsg::End) => {
                                seen_end = true;
                                break;
                            }
                            Err(tokio::sync::mpsc::error::TryRecvError::Empty) => break,
                            Err(tokio::sync::mpsc::error::TryRecvError::Disconnected) => {
                                seen_end = true;
                                break;
                            }
                        }
                    };
                    let Some((kind, data)) = next else {
                        break;
                    };
                    let next_size = data.len() + 64;
                    if size + next_size > 180 * 1024 {
                        buffer.push_front((kind, data));
                        break;
                    }
                    size += next_size;
                    batch.push((kind, data));
                }
            }
            loop {
                if run.terminal_handled.load(Ordering::SeqCst)
                    || run.forgotten.load(Ordering::SeqCst)
                {
                    run.set_done();
                    return;
                }
                // again, because the login can be renewed while an event waits in the queue
                let texts: Vec<String> = batch.iter().map(|(_, data)| data.clone()).collect();
                let cleaned: Vec<(String, String)> = batch
                    .iter()
                    .cloned()
                    .zip(self.live_texts(&run, texts).await)
                    .map(|((kind, data), text)| {
                        let data = if kind == "stdout" || kind == "stderr" {
                            text
                        } else {
                            data
                        };
                        (kind, data)
                    })
                    .collect();
                // split after redaction, so that no login value lies across two events
                let payloads = event_payloads(cleaned);
                let mut retry = false;
                for payload in payloads {
                    let run_id = run.run_id.clone();
                    let runner_id = self.runner_id.clone();
                    let owned = payload;
                    let answer = self
                        .engine(move |client| {
                            let refs: Vec<(&str, &str)> = owned
                                .iter()
                                .map(|(kind, data)| (kind.as_str(), data.as_str()))
                                .collect();
                            client.events(&run_id, &runner_id, &refs)
                        })
                        .await
                        .unwrap_or_else(|exc| Err(NetworkError(exc)));
                    match answer {
                        Err(exc) => {
                            log(&format!(
                                "events {} unreachable: {exc}; retrying",
                                run.run_id
                            ));
                            if self.stop_wait(self.cfg.heartbeat_s).await {
                                run.set_done();
                                return;
                            }
                            retry = true;
                            break;
                        }
                        Ok((200, _)) => {}
                        Ok((status @ (403 | 404 | 409), _)) => {
                            log(&format!(
                                "events {} refused with {status}; stopping stream",
                                run.run_id
                            ));
                            run.events_stale.store(true, Ordering::SeqCst);
                            run.set_done();
                            return;
                        }
                        Ok((413, _)) => {
                            log(&format!(
                                "events {} answered 413; dropping batch",
                                run.run_id
                            ));
                            break;
                        }
                        Ok((status, _)) => {
                            log(&format!(
                                "events {} answered {status}; retrying",
                                run.run_id
                            ));
                            if self.stop_wait(self.cfg.heartbeat_s).await {
                                run.set_done();
                                return;
                            }
                            retry = true;
                            break;
                        }
                    }
                }
                if !retry {
                    break;
                }
            }
        }
    }

    pub async fn wait_events(&self, run: &Arc<Run>) -> bool {
        while !run.terminal_handled.load(Ordering::SeqCst) && !run.forgotten.load(Ordering::SeqCst)
        {
            {
                let done = *run.events_done_rx.borrow();
                if done {
                    return !run.events_stale.load(Ordering::SeqCst);
                }
            }
            let mut rx = run.events_done_rx.clone();
            let changed = rx.changed();
            tokio::pin!(changed);
            tokio::select! {
                _ = &mut changed => {}
                _ = tokio::time::sleep(std::time::Duration::from_millis(200)) => {}
            }
        }
        false
    }

    // ------------------------------------------------------------ credential copy-back
    pub async fn copy_back_credential_safe(&self, run: &Arc<Run>) {
        if let Err(exc) = self.copy_back_credential(run).await {
            log(&format!(
                "run {}: credential copy-back failed: {exc}",
                run.run_id
            ));
        }
    }

    async fn read_login_tokens(
        &self,
        root: &Path,
        relative: &Path,
        label: &str,
        run_id: &str,
        open_private: bool,
    ) -> (Vec<String>, Option<String>) {
        let relative_text = relative.to_string_lossy().into_owned();
        for attempt in 0..2 {
            match read_login_file(root, &relative_text) {
                Ok(tokens) => return (tokens, None),
                // only "no such file" (os error 2) means that there is no login file
                Err(exc) if exc.0.ends_with("(os error 2)") => return (Vec::new(), None),
                Err(exc) => {
                    if attempt == 0 && open_private {
                        if let Err(open_exc) = self
                            .open_login_to_runner(run_id, root, &relative_text)
                            .await
                        {
                            log(&format!("run {run_id}: sign-in helper failed: {open_exc}"));
                        }
                        continue;
                    }
                    let kind = login_error_name(&exc);
                    log(&format!(
                        "run {run_id}: {label} login file not read for redaction: {kind}"
                    ));
                    return (
                        Vec::new(),
                        Some(format!("{label} login file not read: {kind}")),
                    );
                }
            }
        }
        (Vec::new(), None)
    }

    /// The tool replaced the file and kept it private: only the container's user can open it to us.
    async fn open_login_to_runner(
        &self,
        run_id: &str,
        home: &Path,
        relative: &str,
    ) -> Result<(), RunnerError> {
        let mut args: Vec<String> = vec![
            "run".into(),
            "--rm".into(),
            "--label".into(),
            self.owner_label.clone(),
            "--network".into(),
            "none".into(),
            "--user".into(),
            "10001:10001".into(),
            "--entrypoint".into(),
            "/usr/bin/chmod".into(),
            "-v".into(),
            format!("{}:/run-home", home.display()),
            PROXY_IMAGE.into(),
            "a+rX".into(),
        ];
        // the file and each folder above it, for a tool that made its folder anew
        let mut path = String::from("/run-home");
        for part in Path::new(relative).components() {
            path = format!("{path}/{}", part.as_os_str().to_string_lossy());
            args.push(path.clone());
        }
        let proc = self.docker(&args, 60.0, false).await?;
        if proc.code != 0 {
            // chmod also fails on a folder the runner made itself; the read after this decides.
            log(&format!(
                "run {run_id}: sign-in helper exited {}",
                proc.code
            ));
        }
        Ok(())
    }

    pub async fn copy_back_credential(&self, run: &Arc<Run>) -> Result<(), RunnerError> {
        let (home_cred_path, stored_cred_path, cred_before, home) = {
            let fields = run.fields.lock().await;
            (
                fields.home_cred_path.clone(),
                fields.stored_cred_path.clone(),
                fields.cred_before.clone(),
                fields.home.clone(),
            )
        };
        let (Some(home_cred_path), Some(stored_cred_path)) = (home_cred_path, stored_cred_path)
        else {
            return Ok(());
        };
        let Some(home) = home else {
            log(&format!(
                "run {}: credential copy-back skipped: no home folder",
                run.run_id
            ));
            return Ok(());
        };
        let relative = match home_cred_path.strip_prefix(&home) {
            Ok(relative) => relative.to_string_lossy().into_owned(),
            Err(exc) => {
                log(&format!(
                    "run {}: credential copy-back skipped: {exc}",
                    run.run_id
                ));
                return Ok(());
            }
        };
        let mut read = check::read_regular_file(&home, &relative, MAX_CREDENTIAL_BYTES);
        // os error 13 is EACCES
        if read
            .as_ref()
            .is_err_and(|exc| exc.0.contains("os error 13"))
        {
            self.open_login_to_runner(&run.run_id, &home, &relative)
                .await?;
            read = check::read_regular_file(&home, &relative, MAX_CREDENTIAL_BYTES);
        }
        let data = match read {
            Ok(data) => data,
            Err(exc) => {
                log(&format!(
                    "run {}: credential copy-back skipped: {exc}",
                    run.run_id
                ));
                return Ok(());
            }
        };
        if Some(sha256_hex(&data)) == cred_before {
            return Ok(());
        }
        if let Some(parent) = stored_cred_path.parent() {
            fs::create_dir_all(parent)?;
        }
        let lock_name = format!(
            "{}.lock",
            stored_cred_path
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default()
        );
        let lock_path = stored_cred_path.with_file_name(lock_name);
        let lock_file = OpenOptions::new()
            .create(true)
            .read(true)
            .append(true)
            .open(&lock_path)?;
        flock(&lock_file, FlockOperation::LockExclusive)
            .map_err(|exc| RunnerError::Other(exc.to_string()))?;
        let outcome = (|| -> Result<(), RunnerError> {
            let current = if stored_cred_path.exists() {
                Some(sha256_hex(&fs::read(&stored_cred_path)?))
            } else {
                None
            };
            if current != cred_before {
                log(&format!(
                    "run {}: credential copy-back skipped: the stored login changed meanwhile",
                    run.run_id
                ));
                return Ok(());
            }
            let parent = stored_cred_path
                .parent()
                .map(Path::to_path_buf)
                .unwrap_or_else(|| PathBuf::from("."));
            let name = stored_cred_path
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default();
            let mut temp = tempfile::Builder::new()
                .prefix(&format!(".{name}."))
                .tempfile_in(&parent)?;
            temp.write_all(&data)?;
            temp.as_file_mut().flush()?;
            temp.as_file().sync_all()?;
            temp.persist(&stored_cred_path)
                .map_err(|exc| RunnerError::Other(exc.error.to_string()))?;
            Ok(())
        })();
        let _ = flock(&lock_file, FlockOperation::Unlock);
        outcome
    }

    // ------------------------------------------------------------ result
    async fn evaluate(
        &self,
        run: &Arc<Run>,
        exit_code: i64,
    ) -> Result<(String, Option<String>, i64, Option<String>, Option<String>), RunnerError> {
        let (work, paths, snapshot, scratch) = {
            let fields = run.fields.lock().await;
            (
                fields.work.clone(),
                run.paths.clone(),
                fields.snapshot_before.clone().unwrap_or_default(),
                fields.scratch.clone(),
            )
        };
        let Some(work) = work else {
            return Ok((
                "failed".into(),
                Some("runner_error".into()),
                exit_code,
                None,
                None,
            ));
        };
        let Some(scratch) = scratch else {
            return Ok((
                "failed".into(),
                Some("runner_error".into()),
                exit_code,
                None,
                None,
            ));
        };
        let git_host = scratch.join("git-host");
        let work_clone = work.clone();
        let host_clone = git_host.clone();
        let paths_clone = paths.clone();
        let snapshot_clone = snapshot.clone();
        let scope_result = tokio::task::spawn_blocking(move || {
            check_scope(
                &work_clone,
                &paths_clone,
                &snapshot_clone,
                Some(&host_clone),
            )
        })
        .await
        .map_err(|exc| RunnerError::Other(exc.to_string()))?;
        match scope_result {
            Ok(()) => {}
            Err(ScopeError::Violation(violation)) => {
                log(&format!("run {}: out_of_scope: {violation}", run.run_id));
                let container_id = {
                    let fields = run.fields.lock().await;
                    fields.container_id.clone()
                };
                let secrets = self.run_secrets(run).await;
                self.save_evidence_reason(
                    &run.run_id,
                    container_id.as_deref(),
                    Some(&scratch),
                    "out_of_scope",
                    &secrets,
                )
                .await;
                return Ok((
                    "failed".into(),
                    Some("out_of_scope".into()),
                    exit_code,
                    None,
                    None,
                ));
            }
            Err(ScopeError::Git(message)) => {
                log(&format!(
                    "run {}: scope check failed: {message}",
                    run.run_id
                ));
                return Ok((
                    "failed".into(),
                    Some("runner_error".into()),
                    exit_code,
                    None,
                    None,
                ));
            }
        }
        if exit_code != 0 {
            let code = if exit_code == 137 && now_epoch() >= run.deadline - 2.0 {
                "deadline_exceeded"
            } else {
                "harness_exit"
            };
            return Ok(("failed".into(), Some(code.into()), exit_code, None, None));
        }
        let work_clone = work.clone();
        let host_clone = git_host.clone();
        let oversized = tokio::task::spawn_blocking(move || {
            changed_file_over(&work_clone, MAX_CHANGED_FILE_BYTES, Some(&host_clone))
        })
        .await
        .map_err(|exc| RunnerError::Other(exc.to_string()))?;
        match oversized {
            Ok(Some(_)) => {
                log(&format!(
                    "run {}: patch_too_large (changed file over 16 MiB)",
                    run.run_id
                ));
                return Ok((
                    "failed".into(),
                    Some("patch_too_large".into()),
                    exit_code,
                    None,
                    None,
                ));
            }
            Ok(None) => {}
            Err(exc) => {
                log(&format!(
                    "run {}: changed file scan failed: {exc}",
                    run.run_id
                ));
                return Ok((
                    "failed".into(),
                    Some("runner_error".into()),
                    exit_code,
                    None,
                    None,
                ));
            }
        }
        let (secrets, unread) = self.fresh_run_secrets(run).await;
        if let Some(note) = unread {
            log(&format!("run {}: login_unreadable: {note}", run.run_id));
            return Ok((
                "failed".into(),
                Some("login_unreadable".into()),
                exit_code,
                None,
                None,
            ));
        }
        let work_clone = work.clone();
        let host_clone = git_host.clone();
        let index = scratch.join("patch.index");
        let index_clone = index.clone();
        let patch_result = tokio::task::spawn_blocking(move || {
            build_patch(&work_clone, &index_clone, Some(&host_clone))
        })
        .await
        .map_err(|exc| RunnerError::Other(exc.to_string()))?;
        let patch_bytes = match patch_result {
            Ok(bytes) => bytes,
            Err(exc) => {
                log(&format!("run {}: patch build failed: {exc}", run.run_id));
                return Ok((
                    "failed".into(),
                    Some("runner_error".into()),
                    exit_code,
                    None,
                    None,
                ));
            }
        };
        if patch_bytes.is_empty() {
            return Ok(("succeeded".into(), None, exit_code, None, None));
        }
        if patch_bytes.len() > MAX_PATCH_BYTES {
            log(&format!(
                "run {}: patch_too_large ({} bytes)",
                run.run_id,
                patch_bytes.len()
            ));
            return Ok((
                "failed".into(),
                Some("patch_too_large".into()),
                exit_code,
                None,
                None,
            ));
        }
        let patch_text = match String::from_utf8(patch_bytes) {
            Ok(text) => text,
            Err(_) => {
                log(&format!("run {}: patch_not_utf8", run.run_id));
                return Ok((
                    "failed".into(),
                    Some("patch_not_utf8".into()),
                    exit_code,
                    None,
                    None,
                ));
            }
        };
        let patch_clone = patch_text.clone();
        let searched = tokio::task::spawn_blocking(move || {
            let patch = patch_clone.as_bytes();
            change_holds_value(&work, &index, patch, &secrets, Some(&git_host))
        })
        .await
        .map_err(|exc| RunnerError::Other(exc.to_string()))?;
        let holds_secret = match searched {
            Ok(holds_secret) => holds_secret,
            Err(exc) => {
                log(&format!(
                    "run {}: changed files not searched for login values: {exc}",
                    run.run_id
                ));
                return Ok((
                    "failed".into(),
                    Some("runner_error".into()),
                    exit_code,
                    None,
                    None,
                ));
            }
        };
        if holds_secret {
            log(&format!("run {}: secret_in_patch", run.run_id));
            return Ok((
                "failed".into(),
                Some("secret_in_patch".into()),
                exit_code,
                None,
                None,
            ));
        }
        let patch_sha = sha256_hex(patch_text.as_bytes());
        Ok((
            "succeeded".into(),
            None,
            exit_code,
            Some(patch_text),
            Some(patch_sha),
        ))
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn finish_until_done(
        &self,
        run: &Arc<Run>,
        outcome: &str,
        code: Option<&str>,
        exit_code: Option<i64>,
        patch: Option<&str>,
        patch_sha256: Option<&str>,
        ignore_terminal: bool,
        report: Option<&str>,
        usage: Option<&serde_json::Map<String, Value>>,
    ) -> Option<bool> {
        let (mut outcome, mut code) = (outcome, code);
        let (mut patch, mut patch_sha256) = (patch, patch_sha256);
        let mut clean_report = None;
        if let Some(report) = report {
            let (secrets, unread) = self.fresh_run_secrets(run).await;
            if let Some(note) = unread {
                log(&format!("run {}: login_unreadable: {note}", run.run_id));
                (outcome, code) = ("failed", Some("login_unreadable"));
                (patch, patch_sha256) = (None, None);
            } else {
                clean_report = Some(redact(report, &secrets));
            }
        }
        let mut payload = serde_json::Map::new();
        payload.insert("runner_id".into(), Value::String(self.runner_id.clone()));
        payload.insert("outcome".into(), Value::String(outcome.into()));
        payload.insert(
            "code".into(),
            code.map(|v| Value::String(v.into())).unwrap_or(Value::Null),
        );
        payload.insert(
            "exit_code".into(),
            exit_code.map(Value::from).unwrap_or(Value::Null),
        );
        payload.insert(
            "patch".into(),
            patch
                .map(|v| Value::String(v.into()))
                .unwrap_or(Value::Null),
        );
        payload.insert(
            "patch_sha256".into(),
            patch_sha256
                .map(|v| Value::String(v.into()))
                .unwrap_or(Value::Null),
        );
        if let Some(report) = clean_report {
            payload.insert("report".into(), Value::String(report));
        }
        if let Some(usage) = usage {
            payload.insert("usage".into(), Value::Object(usage.clone()));
        }
        let mut payload = Value::Object(payload);
        if encode_body(&payload).len() > MAX_BODY_BYTES {
            let mut without_report = payload.clone();
            if let Some(map) = without_report.as_object_mut() {
                map.remove("report");
            }
            let too_big = if encode_body(&without_report).len() > MAX_BODY_BYTES {
                "patch_too_large"
            } else {
                "report_too_large"
            };
            log(&format!(
                "finish {}: body over {MAX_BODY_BYTES} bytes; sending {too_big}",
                run.run_id
            ));
            let mut replacement = serde_json::Map::new();
            replacement.insert("runner_id".into(), Value::String(self.runner_id.clone()));
            replacement.insert("outcome".into(), Value::String("failed".into()));
            replacement.insert("code".into(), Value::String(too_big.into()));
            replacement.insert(
                "exit_code".into(),
                exit_code.map(Value::from).unwrap_or(Value::Null),
            );
            replacement.insert("patch".into(), Value::Null);
            replacement.insert("patch_sha256".into(), Value::Null);
            if let Some(usage) = usage {
                replacement.insert("usage".into(), Value::Object(usage.clone()));
            }
            payload = Value::Object(replacement);
        }
        loop {
            if run.forgotten.load(Ordering::SeqCst) {
                return None;
            }
            if !ignore_terminal && run.terminal_handled.load(Ordering::SeqCst) {
                return None;
            }
            let run_id = run.run_id.clone();
            let payload = payload.clone();
            let answer = self
                .engine(move |client| client.finish(&run_id, &payload))
                .await
                .unwrap_or_else(|exc| Err(NetworkError(exc)));
            match answer {
                Err(exc) => {
                    log(&format!(
                        "finish {} unreachable: {exc}; retrying",
                        run.run_id
                    ));
                    if self.stop_wait(self.cfg.heartbeat_s).await {
                        return None;
                    }
                }
                Ok((200, _)) => {
                    let suffix = code.map(|c| format!(" {c}")).unwrap_or_default();
                    log(&format!("run {}: {outcome}{suffix}", run.run_id));
                    return Some(true);
                }
                Ok((status @ (400 | 413 | 422), _)) => {
                    log(&format!(
                        "finish {} refused with {status}; sending runner_error once",
                        run.run_id
                    ));
                    let retry_payload = json!({
                        "runner_id": self.runner_id,
                        "outcome": "failed",
                        "code": "runner_error",
                        "exit_code": null,
                        "patch": null,
                        "patch_sha256": null,
                    });
                    let run_id = run.run_id.clone();
                    if let Err(exc) = self
                        .engine(move |client| client.finish(&run_id, &retry_payload))
                        .await
                        .unwrap_or_else(|exc| Err(NetworkError(exc)))
                    {
                        log(&format!(
                            "finish {} retry unreachable: {exc}; dropping run",
                            run.run_id
                        ));
                    }
                    return Some(false);
                }
                Ok((status @ (401 | 403 | 404 | 409), _)) => {
                    log(&format!(
                        "finish {} refused with {status}; dropping run",
                        run.run_id
                    ));
                    return Some(false);
                }
                Ok((status, body)) => {
                    log(&format!(
                        "finish {} answered {status}: {}; retrying",
                        run.run_id,
                        crate::engine::json_preview(&body, 200)
                    ));
                    if self.stop_wait(self.cfg.heartbeat_s).await {
                        return None;
                    }
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub async fn report(
        &self,
        run: &Arc<Run>,
        outcome: &str,
        code: Option<&str>,
        exit_code: Option<i64>,
        patch: Option<&str>,
        patch_sha256: Option<&str>,
        report: Option<&str>,
        usage: Option<&serde_json::Map<String, Value>>,
    ) -> Result<(), RunnerError> {
        let result = self
            .finish_until_done(
                run,
                outcome,
                code,
                exit_code,
                patch,
                patch_sha256,
                false,
                report,
                usage,
            )
            .await;
        let Some(result) = result else {
            return Ok(());
        };
        let claimed = {
            let fields = run.fields.lock().await;
            let _ = &fields;
            let was = !run.terminal_handled.load(Ordering::SeqCst);
            run.terminal_handled.store(true, Ordering::SeqCst);
            was
        };
        self.pop_run(&run.run_id).await;
        run.forgotten.store(true, Ordering::SeqCst);
        if !result && claimed {
            let (container_id, scratch) = {
                let fields = run.fields.lock().await;
                (fields.container_id.clone(), fields.scratch.clone())
            };
            let secrets = self.run_secrets(run).await;
            self.save_evidence(
                &run.run_id,
                container_id.as_deref(),
                scratch.as_deref(),
                &secrets,
            )
            .await;
        }
        if run.teardown_done.load(Ordering::SeqCst) {
            return Ok(());
        }
        self.teardown(run).await;
        Ok(())
    }

    async fn drop_stale(&self, run: &Arc<Run>) {
        {
            let fields = run.fields.lock().await;
            let _ = &fields;
            if run.terminal_handled.load(Ordering::SeqCst) {
                return;
            }
            run.terminal_handled.store(true, Ordering::SeqCst);
            run.forgotten.store(true, Ordering::SeqCst);
        }
        self.pop_run(&run.run_id).await;
        log(&format!(
            "run {}: engine no longer owns the run; keeping evidence",
            run.run_id
        ));
        let (container_id, scratch) = {
            let fields = run.fields.lock().await;
            (fields.container_id.clone(), fields.scratch.clone())
        };
        let secrets = self.run_secrets(run).await;
        self.save_evidence(
            &run.run_id,
            container_id.as_deref(),
            scratch.as_deref(),
            &secrets,
        )
        .await;
        self.teardown(run).await;
    }
}

fn chown_ok(path: &Path, uid: u32, gid: u32) -> bool {
    rustix::fs::chown(path, Some(Uid::from_raw(uid)), Some(Gid::from_raw(gid))).is_ok()
}

fn git_detail(stderr: &[u8], stdout: &[u8]) -> String {
    let stderr_text = String::from_utf8_lossy(stderr);
    let stdout_text = String::from_utf8_lossy(stdout);
    let chosen = if !stderr_text.trim().is_empty() {
        stderr_text.trim()
    } else {
        stdout_text.trim()
    };
    truncate_chars(chosen, 400)
}

async fn run_git_capture(
    args: Vec<String>,
    work_dir: Option<PathBuf>,
    git_dir: Option<PathBuf>,
    cwd: Option<PathBuf>,
    timeout_s: u64,
) -> Result<(i32, Vec<u8>, Vec<u8>), RunnerError> {
    tokio::task::spawn_blocking(move || {
        let arg_refs: Vec<&str> = args.iter().map(String::as_str).collect();
        git_capture(
            &arg_refs,
            work_dir.as_deref(),
            git_dir.as_deref(),
            cwd.as_deref(),
            &[],
            None,
            timeout_s,
        )
    })
    .await
    .map_err(|exc| RunnerError::Other(exc.to_string()))?
    .map_err(RunnerError::Other)
}

fn copy_dir(src: &Path, dst: &Path) -> Result<(), RunnerError> {
    let info = fs::symlink_metadata(src)?;
    if info.file_type().is_symlink() {
        let target = fs::read_link(src)?;
        std::os::unix::fs::symlink(target, dst)?;
        return Ok(());
    }
    if info.is_dir() {
        fs::create_dir_all(dst)?;
        for entry in fs::read_dir(src)?.flatten() {
            copy_dir(&entry.path(), &dst.join(entry.file_name()))?;
        }
        let _ = fs::set_permissions(dst, fs::Permissions::from_mode(info.mode() & 0o7777));
        return Ok(());
    }
    if info.is_file() {
        fs::copy(src, dst)?;
        let _ = fs::set_permissions(dst, fs::Permissions::from_mode(info.mode() & 0o7777));
        return Ok(());
    }
    Ok(())
}

fn chmod_writable_tree(root: &Path) {
    let _ = fs::set_permissions(root, fs::Permissions::from_mode(0o777));
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(info) = fs::symlink_metadata(&path) else {
            continue;
        };
        if info.file_type().is_symlink() {
            continue;
        }
        if info.is_dir() {
            chmod_writable_tree(&path);
        } else {
            let mode = if info.mode() & 0o111 != 0 {
                0o777
            } else {
                0o666
            };
            let _ = fs::set_permissions(&path, fs::Permissions::from_mode(mode));
        }
    }
}

/// Splits redacted log lines into event chunks and packs them into request bodies.
fn event_payloads(items: Vec<(String, String)>) -> Vec<Vec<(String, String)>> {
    let mut payloads = Vec::new();
    let mut current: Vec<(String, String)> = Vec::new();
    let mut size = 0usize;
    for (kind, data) in items {
        let parts = if kind == "stdout" || kind == "stderr" {
            split_event_data(&data, 8192)
        } else {
            vec![data]
        };
        for part in parts {
            let part_size = part.len() + 64;
            if !current.is_empty() && (current.len() >= 100 || size + part_size > 180 * 1024) {
                payloads.push(std::mem::take(&mut current));
                size = 0;
            }
            size += part_size;
            current.push((kind.clone(), part));
        }
    }
    if !current.is_empty() {
        payloads.push(current);
    }
    payloads
}

async fn pump_logs<R: tokio::io::AsyncRead + Unpin>(
    runner: Arc<Runner>,
    run: Arc<Run>,
    reader: R,
    event_type: &'static str,
) {
    let mut reader = BufReader::new(reader);
    let mut buffer: Vec<u8> = Vec::new();
    loop {
        buffer.clear();
        match reader.read_until(b'\n', &mut buffer).await {
            Ok(0) => break,
            Ok(_) => {}
            Err(exc) => {
                log(&format!(
                    "logs {event_type} for run {} stopped: {exc}",
                    run.run_id
                ));
                break;
            }
        }
        if buffer.ends_with(b"\n") {
            buffer.pop();
            if buffer.ends_with(b"\r") {
                buffer.pop();
            }
        }
        let text = String::from_utf8_lossy(&buffer).into_owned();
        // the whole line stays together: the sender splits it after redaction
        let text = runner.live_texts(&run, vec![text]).await.concat();
        let chunks = split_event_data(&text, 8192).len();
        let reserved = run
            .queued_chunks
            .fetch_update(Ordering::SeqCst, Ordering::SeqCst, |count| {
                if count + chunks > MAX_QUEUED_EVENT_CHUNKS {
                    None
                } else {
                    Some(count + chunks)
                }
            })
            .is_ok();
        if !reserved {
            if !run.events_dropped.swap(true, Ordering::SeqCst) {
                log(&format!(
                    "logs {event_type} for run {}: event queue is full; dropping output",
                    run.run_id
                ));
            }
            continue;
        }
        let _ = run
            .events_tx
            .send(EventMsg::Data(event_type.to_string(), text));
    }
}

/// Hands on whole lines only, so that no output of the other stream lands inside a login value. More than
/// `limit` bytes are not read; the extra byte tells the caller that there was more.
fn read_log_lines<R: tokio::io::AsyncRead + Unpin + Send + 'static>(
    stream: R,
    limit: usize,
    tx: mpsc::UnboundedSender<Vec<u8>>,
) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        let mut reader = BufReader::new(stream.take(limit as u64 + 1));
        let mut line = Vec::new();
        while matches!(reader.read_until(b'\n', &mut line).await, Ok(read) if read > 0) {
            if tx.send(std::mem::take(&mut line)).is_err() {
                break;
            }
        }
    })
}

async fn docker_logs_capped(program: &str, container_id: &str, limit: usize) -> String {
    let mut command = Command::new(program);
    command
        .args(["logs", container_id])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(exc) => {
            log(&format!("docker logs failed to start: {exc}"));
            return String::new();
        }
    };
    let (tx, mut rx) = mpsc::unbounded_channel::<Vec<u8>>();
    let mut readers = Vec::new();
    if let Some(stdout) = child.stdout.take() {
        readers.push(read_log_lines(stdout, limit, tx.clone()));
    }
    if let Some(stderr) = child.stderr.take() {
        readers.push(read_log_lines(stderr, limit, tx.clone()));
    }
    drop(tx);
    let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(60);
    let mut data: Vec<u8> = Vec::new();
    let ended = loop {
        match tokio::time::timeout_at(deadline, rx.recv()).await {
            Ok(Some(line)) if data.len() + line.len() <= limit => data.extend(line),
            Ok(None) => break true,
            // A cut can lie inside a login value, and half a value is not recognised: no part of that line.
            Ok(Some(_)) | Err(_) => break false,
        }
    };
    let _ = child.kill().await;
    let _ = child.wait().await;
    for reader in readers {
        reader.abort();
    }
    let mut text = String::from_utf8_lossy(&data).into_owned();
    if !ended {
        text.push_str(LOG_CUT);
    }
    text
}

fn string_list(value: Option<&Value>) -> Vec<String> {
    value
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

// ------------------------------------------------------------------ check runs

impl Runner {
    async fn prepare_check_scratch(&self, run: &Arc<Run>) -> Result<(), RunnerError> {
        fs::create_dir_all(&self.runs_dir)?;
        let scratch = self.runs_dir.join(&run.run_id);
        if scratch.exists() {
            self.remove_scratch(Some(&scratch)).await;
        }
        fs::create_dir_all(&scratch)?;
        fs::set_permissions(&scratch, fs::Permissions::from_mode(0o777))?;
        run.fields.lock().await.scratch = Some(scratch.clone());
        let work1 = scratch.join("check-1").join("work");
        if let Some(parent) = work1.parent() {
            fs::create_dir_all(parent)?;
        }
        self.clone_checkout(&run.repo, &run.base_sha, &work1)
            .await?;
        let git_host = scratch.join("git-host");
        copy_dir(&work1.join(".git"), &git_host)?;
        fs::set_permissions(&git_host, fs::Permissions::from_mode(0o700))?;
        fs::remove_dir_all(work1.join(".git"))?;
        Ok(())
    }

    async fn prepare_check_workspace(
        &self,
        run: &Arc<Run>,
        index: u32,
        patch_text: Option<&str>,
    ) -> Result<(PathBuf, PathBuf, PathBuf), RunnerError> {
        let scratch = run
            .fields
            .lock()
            .await
            .scratch
            .clone()
            .ok_or_else(|| RunnerError::Other("no scratch folder".into()))?;
        let base = scratch.join(format!("check-{index}"));
        fs::create_dir_all(&base)?;
        let work = base.join("work");
        if index != 1 {
            self.clone_checkout(&run.repo, &run.base_sha, &work).await?;
            fs::remove_dir_all(work.join(".git"))?;
        }
        if let Some(patch_text) = patch_text.filter(|text| !text.is_empty()) {
            let work_clone = work.clone();
            let patch_owned = patch_text.to_string();
            tokio::task::spawn_blocking(move || check::apply_patch(&work_clone, &patch_owned))
                .await
                .map_err(|exc| RunnerError::Other(exc.to_string()))??;
        }
        let results = base.join("results");
        let home = base.join("home");
        fs::create_dir(&results)?;
        fs::create_dir(&home)?;
        fs::set_permissions(&base, fs::Permissions::from_mode(0o777))?;
        Ok((work, results, home))
    }

    fn open_check_workspace(work: &Path, results: &Path, home: &Path) {
        chmod_writable_tree(work);
        chmod_writable_tree(results);
        chmod_writable_tree(home);
    }

    async fn run_check_container(
        self: &Arc<Self>,
        run: &Arc<Run>,
        config: &CheckConfig,
        pass_label: &str,
        work: &Path,
        results: &Path,
        home: &Path,
    ) -> Result<Option<(i64, check::JUnitSummary, bool)>, RunnerError> {
        self.refuse_when_stopped(None).await?;
        log(&format!(
            "run {}: check pass {pass_label} start",
            run.run_id
        ));
        let seconds = (run.deadline - now_epoch()).ceil().max(1.0) as i64;
        let name = format!("veta-check-{}", random_hex(10));
        let args: Vec<String> = vec![
            "run".into(),
            "-d".into(),
            "--name".into(),
            name,
            "--label".into(),
            format!("vetaos.run_id={}", run.run_id),
            "--label".into(),
            self.owner_label.clone(),
            "--label".into(),
            "vetaos.role=check".into(),
            "--label".into(),
            format!("vetaos.deadline={}", run.deadline.trunc() as i64),
            "--network".into(),
            "none".into(),
            "--cap-drop".into(),
            "ALL".into(),
            "--security-opt".into(),
            "no-new-privileges".into(),
            "--pids-limit".into(),
            "512".into(),
            "--memory".into(),
            "1536m".into(),
            "--memory-swap".into(),
            "1536m".into(),
            "--cpus".into(),
            "2".into(),
            "--user".into(),
            "10001:10001".into(),
            "--entrypoint".into(),
            "timeout".into(),
            "-v".into(),
            format!("{}:/work", work.display()),
            "-v".into(),
            format!("{}:/results", results.display()),
            "-v".into(),
            format!("{}:/home/agent", home.display()),
            "--workdir".into(),
            "/work".into(),
            "-e".into(),
            "HOME=/home/agent".into(),
            config.image.clone(),
            "-s".into(),
            "KILL".into(),
            seconds.to_string(),
            "sh".into(),
            "-c".into(),
            check::join_commands(&config.commands),
        ];
        let cid = last_line(&self.docker_ok(&args, 120.0, false).await?).to_string();
        let started_at = now_epoch();
        {
            let mut fields = run.fields.lock().await;
            fields.container_id = Some(cid.clone());
            fields.container_state = "running".into();
            fields.container_started_at = Some(started_at);
            fields.check_containers.push(cid.clone());
        }
        if run.terminal_handled.load(Ordering::SeqCst) {
            let rm_args = vec!["rm".into(), "-f".into(), cid];
            let _ = self.docker(&rm_args, 60.0, true).await;
            return Ok(None);
        }
        self.refuse_when_stopped(Some(&cid)).await?;
        let _ = run
            .events_tx
            .send(EventMsg::Data("container_started".into(), cid.clone()));
        self.start_logs(run, &cid).await?;
        let Some(exit_code) = self.wait_check_container(run, &cid).await? else {
            return Ok(None);
        };
        let ended_at = now_epoch();
        if run.terminal_handled.load(Ordering::SeqCst) {
            return Ok(None);
        }
        self.refuse_when_stopped(None).await?;
        log(&format!(
            "run {}: check pass {pass_label} end exit {exit_code} seconds {:.1}",
            run.run_id,
            (ended_at - started_at).max(0.0)
        ));
        for (index, seconds) in check::read_command_times(results) {
            log(&format!(
                "run {}: check pass {pass_label} command {index} seconds {seconds}",
                run.run_id
            ));
        }
        let results_dir = results.to_path_buf();
        let result_paths = config.results.clone();
        let summary = tokio::task::spawn_blocking(move || {
            check::read_junit_results(&results_dir, &result_paths)
        })
        .await
        .map_err(|exc| RunnerError::Other(exc.to_string()))?;
        let deadline_killed = check::killed_at_deadline(exit_code, ended_at, run.deadline);
        Ok(Some((exit_code, summary, deadline_killed)))
    }

    async fn wait_check_container(
        &self,
        run: &Arc<Run>,
        cid: &str,
    ) -> Result<Option<i64>, RunnerError> {
        let wait_timeout = (run.deadline - now_epoch() + 120.0).max(60.0);
        let args = vec!["wait".to_string(), cid.to_string()];
        let proc = self.docker(&args, wait_timeout, false).await?;
        if proc.code != 0 {
            if run.terminal_handled.load(Ordering::SeqCst) {
                return Ok(None);
            }
            return Err(DockerError(format!("docker wait failed for run {}", run.run_id)).into());
        }
        let exit_code: i64 = last_line(&proc.stdout).parse().map_err(|_| {
            DockerError(format!(
                "docker wait answered no exit code for run {}",
                run.run_id
            ))
        })?;
        run.fields.lock().await.container_state = "exited".into();
        self.finish_logs(run).await;
        if run.terminal_handled.load(Ordering::SeqCst) {
            return Ok(None);
        }
        let _ = run.events_tx.send(EventMsg::Data(
            "container_exited".into(),
            exit_code.to_string(),
        ));
        Ok(Some(exit_code))
    }

    async fn run_check_stages(
        self: &Arc<Self>,
        run: &Arc<Run>,
        config: &CheckConfig,
        config_sha: &str,
        git_host: &Path,
        patch_text: &str,
    ) -> Result<Option<(String, Option<String>, Option<i64>, Option<String>)>, RunnerError> {
        let key = (
            run.repo.clone(),
            run.base_sha.clone(),
            config_sha.to_string(),
        );
        let cached = match self.check_cache.lock().await.get(&key).cloned() {
            Some(names) => Some(names),
            None => check::load_check_base(&self.state_dir, &run.repo, &run.base_sha, config_sha),
        };
        let scratch = run
            .fields
            .lock()
            .await
            .scratch
            .clone()
            .ok_or_else(|| RunnerError::Other("no scratch folder".into()))?;
        let pristine = scratch.join("pristine");
        let base_names: Vec<String> = if cached.is_none() {
            let (work1, results1, home1) = self.prepare_check_workspace(run, 1, None).await?;
            copy_dir(&work1, &pristine)?;
            Self::open_check_workspace(&work1, &results1, &home1);
            let Some((exit1, junit1, killed1)) = self
                .run_check_container(run, config, "1", &work1, &results1, &home1)
                .await?
            else {
                return Ok(None);
            };
            if run.terminal_handled.load(Ordering::SeqCst) {
                return Ok(None);
            }
            if killed1 {
                return Ok(Some((
                    "failed".into(),
                    Some("deadline_exceeded".into()),
                    Some(exit1),
                    None,
                )));
            }
            if junit1.passing.is_empty() {
                log(&format!(
                    "run {}: base SHA gives no passing test name",
                    run.run_id
                ));
                return Ok(Some((
                    "failed".into(),
                    Some("runner_error".into()),
                    None,
                    None,
                )));
            }
            if !junit1.missing.is_empty() || (exit1 != 0 && junit1.failing.is_empty()) {
                log(&format!(
                    "run {}: base run incomplete, exit {exit1}, no results from {:?}",
                    run.run_id, junit1.missing
                ));
                return Ok(Some((
                    "failed".into(),
                    Some("runner_error".into()),
                    None,
                    None,
                )));
            }
            let names: Vec<String> = junit1.passing.into_iter().collect();
            if let Err(exc) = check::save_check_base(
                &self.state_dir,
                &run.repo,
                &run.base_sha,
                config_sha,
                &names,
            ) {
                log(&format!(
                    "run {}: cannot save base names: {exc}",
                    run.run_id
                ));
            }
            self.check_cache.lock().await.insert(key, names.clone());
            names
        } else {
            self.clone_checkout(&run.repo, &run.base_sha, &pristine)
                .await?;
            fs::remove_dir_all(pristine.join(".git"))?;
            let names = cached.unwrap_or_default();
            self.check_cache.lock().await.insert(key, names.clone());
            names
        };
        if run.terminal_handled.load(Ordering::SeqCst) {
            return Ok(None);
        }
        let (work2, results2, home2) = self
            .prepare_check_workspace(run, 2, Some(patch_text))
            .await?;
        let pristine_clone = pristine.clone();
        let work2_clone = work2.clone();
        let changed = tokio::task::spawn_blocking(move || {
            check::changed_files(&pristine_clone, &work2_clone)
        })
        .await
        .map_err(|exc| RunnerError::Other(exc.to_string()))??;
        let changed_tests: Vec<String> = changed
            .iter()
            .filter(|rel| check::matches_tests(rel, &config.tests))
            .cloned()
            .collect();
        let refused = check::installed_package_paths(&changed);
        if !refused.is_empty() {
            let report = check::build_report("old_tests", &refused, &changed, &changed_tests);
            return Ok(Some((
                "failed".into(),
                Some("check_failed".into()),
                None,
                Some(report),
            )));
        }
        let untested: Vec<String> = changed
            .iter()
            .filter(|rel| check::matches_tests(rel, &config.untested))
            .cloned()
            .collect();
        if !untested.is_empty() {
            log(&format!(
                "run {}: no command of the check covers {:?}",
                run.run_id,
                &untested[..untested.len().min(5)]
            ));
            let report = check::build_report("untested", &untested, &changed, &changed_tests);
            return Ok(Some((
                "failed".into(),
                Some("untested_code".into()),
                None,
                Some(report),
            )));
        }
        let work2_clone = work2.clone();
        let host_clone = git_host.to_path_buf();
        let base_sha = run.base_sha.clone();
        let tests = config.tests.clone();
        let restored = tokio::task::spawn_blocking(move || {
            check::restore_tests(&work2_clone, &host_clone, &base_sha, &tests)
        })
        .await
        .map_err(|exc| RunnerError::Other(exc.to_string()))??;
        let tests_changed = !restored.modified.is_empty() || !restored.deleted.is_empty();
        let (work3, results3, home3) = self
            .prepare_check_workspace(run, 3, Some(patch_text))
            .await?;
        // Passes 2 and 3 share one run only when the two trees are proven equal, before either has run.
        let same_tree = changed_tests.is_empty()
            && restored.added.is_empty()
            && restored.modified.is_empty()
            && restored.deleted.is_empty()
            && {
                let (left, right) = (work2.clone(), work3.clone());
                tokio::task::spawn_blocking(move || check::changed_files(&left, &right))
                    .await
                    .map_err(|exc| RunnerError::Other(exc.to_string()))??
                    .is_empty()
            };
        Self::open_check_workspace(&work2, &results2, &home2);
        let Some((exit2, junit2, killed2)) = self
            .run_check_container(
                run,
                config,
                if same_tree { "2+3" } else { "2" },
                &work2,
                &results2,
                &home2,
            )
            .await?
        else {
            return Ok(None);
        };
        if run.terminal_handled.load(Ordering::SeqCst) {
            return Ok(None);
        }
        if killed2 {
            return Ok(Some((
                "failed".into(),
                Some("deadline_exceeded".into()),
                Some(exit2),
                None,
            )));
        }
        let (exit3, junit3) = if same_tree {
            log(&format!(
                "run {}: check pass 3 shares the pass 2 tree, not run again",
                run.run_id
            ));
            (exit2, junit2.clone())
        } else {
            Self::open_check_workspace(&work3, &results3, &home3);
            let Some((exit3, junit3, killed3)) = self
                .run_check_container(run, config, "3", &work3, &results3, &home3)
                .await?
            else {
                return Ok(None);
            };
            if run.terminal_handled.load(Ordering::SeqCst) {
                return Ok(None);
            }
            if killed3 {
                return Ok(Some((
                    "failed".into(),
                    Some("deadline_exceeded".into()),
                    Some(exit3),
                    None,
                )));
            }
            (exit3, junit3)
        };
        // A result file that is missing or not usable counts like a lost old test (pass 2) or a failed test (pass 3).
        let missing2: Vec<String> = base_names
            .iter()
            .filter(|name| !junit2.passing.contains(*name))
            .cloned()
            .collect();
        let failed2 = if missing2.is_empty() {
            junit2.missing.clone()
        } else {
            missing2
        };
        let failed3 = if junit3.failing.is_empty() {
            junit3.missing.clone()
        } else {
            junit3.failing.clone()
        };
        let (outcome, code, report) = check::outcome_for(
            &failed2,
            &junit2.passing,
            exit3 as i32,
            &failed3,
            junit3.total,
            tests_changed,
            &changed,
            &changed_tests,
        );
        Ok(Some((
            outcome.to_string(),
            code.map(str::to_string),
            Some(exit3),
            Some(report),
        )))
    }

    async fn execute_check(self: &Arc<Self>, run: &Arc<Run>) -> Result<(), RunnerError> {
        self.prepare_check_scratch(run).await?;
        if run.terminal_handled.load(Ordering::SeqCst) {
            return Ok(());
        }
        let scratch = run
            .fields
            .lock()
            .await
            .scratch
            .clone()
            .ok_or_else(|| RunnerError::Other("no scratch folder".into()))?;
        let git_host = scratch.join("git-host");
        let repo = run.repo.clone();
        let base_sha = run.base_sha.clone();
        let host_clone = git_host.clone();
        let scratch_clone = scratch.clone();
        let (config, config_sha) = tokio::task::spawn_blocking(move || {
            check::read_base_config(&repo, &base_sha, &host_clone, &scratch_clone)
        })
        .await
        .map_err(|exc| RunnerError::Other(exc.to_string()))??;
        let patch_text = run.patch.clone().unwrap_or_default();
        let patch_sha = sha256_hex(patch_text.as_bytes());
        let runner = Arc::clone(self);
        let run_clone = Arc::clone(run);
        tokio::spawn(async move {
            runner.event_sender(run_clone).await;
        });
        let mut closed = false;
        let result = self
            .run_check_stages(run, &config, &config_sha, &git_host, &patch_text)
            .await;
        let result = match result {
            Err(exc) => {
                if !closed {
                    let _ = run.events_tx.send(EventMsg::End);
                }
                return Err(exc);
            }
            Ok(result) => result,
        };
        if run.terminal_handled.load(Ordering::SeqCst) {
            if !closed {
                let _ = run.events_tx.send(EventMsg::End);
            }
            return Ok(());
        }
        let Some((outcome, code, exit_code, report)) = result else {
            if !closed {
                let _ = run.events_tx.send(EventMsg::End);
            }
            return Ok(());
        };
        let _ = run.events_tx.send(EventMsg::End);
        closed = true;
        let _ = closed;
        if !self.wait_events(run).await {
            if run.events_stale.load(Ordering::SeqCst)
                && !run.terminal_handled.load(Ordering::SeqCst)
            {
                self.drop_stale(run).await;
            }
            return Ok(());
        }
        if run.terminal_handled.load(Ordering::SeqCst) {
            return Ok(());
        }
        self.report(
            run,
            &outcome,
            code.as_deref(),
            exit_code,
            None,
            Some(&patch_sha),
            report.as_deref(),
            None,
        )
        .await?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_read_random_fails_instead_of_returning_zeros() {
        let tmp = tempfile::tempdir().unwrap();
        let missing = tmp.path().join("urandom");
        assert!(read_random(&missing, 32).is_err());
    }

    #[test]
    fn login_values_inside_other_strings_are_found() {
        let token = format!("{}-{}", ["made", "up"].join("-"), "v".repeat(20));
        for data in [
            format!("API_KEY={token}\n"),
            format!("export API_KEY = '{token}' # note\n"),
            format!("AUTH=\"Bearer {token}\"\n"),
            format!("Authorization: bearer {token}\n"),
            format!("https://user:{token}@example.invalid/x\n"),
            format!("{token}\r{}", "w".repeat(20)),
            json!({"auth": format!("Bearer {token}")}).to_string(),
            json!({"account": {"access_token": token}}).to_string(),
            json!({"account": [{"id": 1, "key": token}]}).to_string(),
            json!({"url": format!("https://user:{token}@example.invalid")}).to_string(),
        ] {
            assert!(login_tokens(data.as_bytes()).contains(&token), "{data}");
        }
        let plain = json!({
            "account": "someone.long@example.invalid",
            "scopes": ["repository:read:everything"],
            "name": "a".repeat(20),
        });
        assert!(login_tokens(plain.to_string().as_bytes()).is_empty());
        let mail = "email=a.b@example.invalid";
        assert_eq!(login_tokens(mail.as_bytes()), [mail]);
    }

    #[test]
    fn more_login_value_shapes_are_found() {
        let token = format!("{}-{}", ["more", "shapes"].join("-"), "s".repeat(20));
        let basic = "dXNlcjpzZWNyZXR0b2tlbjEyMzQ1";
        for data in [
            json!({"url": format!("https://{token}:x-oauth-basic@github.com/r")}).to_string(),
            json!({"auth": format!("Basic {basic}")}).to_string(),
            json!({"auth": format!("Token {token}")}).to_string(),
            format!("oauth_token: {token}\n"),
            format!("account=me token={token}\n"),
            format!("machine example.invalid login user password {token}\n"),
        ] {
            let expected = if data.contains("Basic") {
                basic
            } else {
                token.as_str()
            };
            assert!(
                login_tokens(data.as_bytes()).contains(&expected.to_string()),
                "{data}"
            );
        }
    }

    #[tokio::test]
    async fn a_login_renewed_after_a_long_line_was_queued_is_redacted_whole() {
        let tmp = tempfile::tempdir().unwrap();
        let (runner, sent, run) = run_with_login(tmp.path()).await;
        let token = format!("{}-{}", ["new", "login"].join("-"), "n".repeat(20));
        let line = format!("{}{}\n", "x".repeat(8180), token);
        pump_logs(
            Arc::clone(&runner),
            Arc::clone(&run),
            line.as_bytes(),
            "stdout",
        )
        .await;
        let login = json!({"access_token": token}).to_string();
        fs::write(tmp.path().join("creds.json"), login).unwrap();
        run.events_tx.send(EventMsg::End).unwrap();
        runner.event_sender(Arc::clone(&run)).await;
        let events = sent.events.lock().unwrap();
        let stdout: Vec<&str> = events
            .iter()
            .filter(|(kind, _)| kind == "stdout")
            .map(|(_, data)| data.as_str())
            .collect();
        let joined: String = stdout.concat();
        assert!(!joined.contains(&token), "{joined}");
        assert!(joined.contains("[secret]"), "{joined}");
        for chunk in &stdout {
            assert!(
                !chunk.contains(&token[..12]) && !chunk.contains(&token[12..]),
                "{chunk}"
            );
        }
    }

    #[tokio::test]
    async fn docker_logs_capped_keeps_stdout_and_stderr_lines_whole() {
        use std::os::unix::fs::PermissionsExt;
        let tmp = tempfile::tempdir().unwrap();
        let token = format!("{}-{}", ["split", "login"].join("-"), "s".repeat(20));
        let half = token.len() / 2;
        let program = tmp.path().join("docker-logs");
        fs::write(
            &program,
            format!(
                "#!/bin/sh\nprintf 'pre %s' '{}'\nprintf 'warn\\n' >&2\nprintf '%s\\n' '{}'\n",
                &token[..half],
                &token[half..]
            ),
        )
        .unwrap();
        fs::set_permissions(&program, fs::Permissions::from_mode(0o755)).unwrap();
        let text =
            docker_logs_capped(&program.to_string_lossy(), "cid", MAX_EVIDENCE_LOG_BYTES).await;
        assert!(text.contains(&token) && text.contains("warn\n"), "{text}");
    }

    #[derive(Default)]
    struct Sent {
        events: std::sync::Mutex<Vec<(String, String)>>,
        finish: std::sync::Mutex<Vec<Value>>,
    }

    impl EngineApi for Sent {
        fn claim(&self, _: &str, _: bool, _: bool) -> Result<(u16, Value), NetworkError> {
            unreachable!()
        }
        fn heartbeat(
            &self,
            _: &str,
            _: &[(String, String)],
            _: Option<&BTreeMap<String, String>>,
        ) -> Result<(u16, Value), NetworkError> {
            unreachable!()
        }
        fn events(
            &self,
            _: &str,
            _: &str,
            batch: &[(&str, &str)],
        ) -> Result<(u16, Value), NetworkError> {
            let batch = batch.iter().map(|(k, d)| (k.to_string(), d.to_string()));
            self.events.lock().unwrap().extend(batch);
            Ok((200, Value::Null))
        }
        fn finish(&self, _: &str, payload: &Value) -> Result<(u16, Value), NetworkError> {
            self.finish.lock().unwrap().push(payload.clone());
            Ok((200, Value::Null))
        }
    }

    /// A run whose secrets were read before its login file `creds.json` in `root` got a value.
    async fn run_with_login(root: &Path) -> (Arc<Runner>, Arc<Sent>, Arc<Run>) {
        let folder = |name: &str| root.join(name).to_string_lossy().into_owned();
        let mut runner = Runner::new(Config {
            engine_url: "http://127.0.0.1:1".into(),
            token: "t".into(),
            modules_dir: folder("modules"),
            state_dir: folder("state"),
            repo_base: folder("repos"),
            heartbeat_s: 0.05,
            claim_s: 0.05,
            proxy_engine_url: None,
            webgate_url: None,
            webgate_passes: None,
        })
        .unwrap();
        runner.docker_program = "false".into();
        let sent = Arc::new(Sent::default());
        runner.client = sent.clone();
        let run = Run::new(&json!({
            "run_id": "r", "harness": "fake", "repo": "r", "base_sha": "a",
            "deadline_at": "2099-01-01T00:00:00Z",
        }))
        .unwrap();
        fs::write(root.join("creds.json"), "{}").unwrap();
        {
            let mut fields = run.fields.lock().await;
            fields.home = Some(root.to_path_buf());
            fields.home_cred_path = Some(root.join("creds.json"));
        }
        runner.run_secrets(&run).await;
        (Arc::new(runner), sent, run)
    }

    #[tokio::test]
    async fn evidence_keeps_tokens_the_run_saw_earlier() {
        use std::os::unix::fs::PermissionsExt;
        let tmp = tempfile::tempdir().unwrap();
        let (runner, _sent, run) = run_with_login(tmp.path()).await;
        let token = format!("{}-{}", ["middle", "login"].join("-"), "m".repeat(20));
        fs::write(
            tmp.path().join("creds.json"),
            json!({"access_token": token}).to_string(),
        )
        .unwrap();
        runner.fresh_run_secrets(&run).await;
        fs::write(tmp.path().join("creds.json"), "{}").unwrap();
        let script = tmp.path().join("docker-evidence");
        fs::write(&script, format!("#!/bin/sh\nprintf 'log {token}\\n'\n")).unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o755)).unwrap();
        let runner = Arc::try_unwrap(runner).ok().expect("runner is not shared");
        let mut runner = runner;
        runner.docker_program = script.to_string_lossy().into_owned();
        let scratch = tmp.path().join("scratch");
        fs::create_dir_all(&scratch).unwrap();
        {
            let mut fields = run.fields.lock().await;
            fields.container_id = Some("cid".into());
            fields.scratch = Some(scratch);
        }
        runner
            .runs
            .lock()
            .await
            .insert(run.run_id.clone(), Arc::clone(&run));
        runner.handle_gone(&run.run_id).await;
        let log = fs::read_to_string(runner.evidence_dir.join(&run.run_id).join("container.log"))
            .unwrap();
        assert!(!log.contains(&token) && log.contains("[secret]"), "{log}");
    }

    #[tokio::test]
    async fn an_event_that_waited_is_cleaned_with_the_login_valid_when_it_is_sent() {
        let tmp = tempfile::tempdir().unwrap();
        let (runner, sent, run) = run_with_login(tmp.path()).await;
        let token = format!("{}-{}", ["new", "login"].join("-"), "n".repeat(20));
        for (kind, data) in [
            ("container_started", "cid".to_string()),
            ("stdout", format!("key {token}")),
        ] {
            run.events_tx
                .send(EventMsg::Data(kind.into(), data))
                .unwrap();
        }
        run.events_tx.send(EventMsg::End).unwrap();
        let login = json!({"access_token": token}).to_string();
        fs::write(tmp.path().join("creds.json"), login).unwrap();
        runner.event_sender(run).await;
        let events = sent.events.lock().unwrap();
        assert_eq!(events[0], ("container_started".into(), "cid".into()));
        assert_eq!(events[1], ("stdout".into(), "key [secret]".into()));
    }

    #[tokio::test]
    async fn a_report_is_not_sent_when_the_login_cannot_be_read_at_the_finish() {
        let tmp = tempfile::tempdir().unwrap();
        let (runner, sent, run) = run_with_login(tmp.path()).await;
        fs::remove_file(tmp.path().join("creds.json")).unwrap();
        fs::create_dir(tmp.path().join("creds.json")).unwrap();
        let (patch, sha, report) = (Some("patch"), Some("sha"), Some("report"));
        runner
            .finish_until_done(
                &run,
                "succeeded",
                None,
                Some(0),
                patch,
                sha,
                false,
                report,
                None,
            )
            .await;
        let payload = &sent.finish.lock().unwrap()[0];
        assert_eq!(payload["outcome"], "failed", "{payload}");
        assert_eq!(payload["code"], "login_unreadable");
        assert!(payload["patch"].is_null() && payload["patch_sha256"].is_null());
        assert!(payload.get("report").is_none());
    }

    #[test]
    fn webgate_line_is_not_joined_to_a_last_line_without_newline() {
        let tmp = tempfile::tempdir().unwrap();
        let passes = tmp.path().join("passes");
        let other = format!("other-run {}", "a".repeat(64));
        std::fs::write(&passes, &other).unwrap();
        let line = webgate_line("wg-new", "secret-pass");
        assert!(change_webgate_passes(&passes, "wg-new", Some(&line)).unwrap());
        assert_eq!(
            std::fs::read_to_string(&passes).unwrap(),
            format!("{other}\n{line}")
        );
        assert!(change_webgate_passes(&passes, "wg-new", None).unwrap());
        assert_eq!(
            std::fs::read_to_string(&passes)
                .unwrap()
                .lines()
                .collect::<Vec<_>>(),
            vec![other.as_str()]
        );
    }
}
