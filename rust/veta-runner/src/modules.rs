//! Validator of the tool folders modules/harnesses/<name>/ (dispatch contract V3, section 11).
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Component, Path};

use serde::Serialize;

use crate::config::{ConfigError, check_host, has_digest, parse_memory, parse_module};

/// One feature per row of the shared tool test, tests_tools/test_shared_tool.py.
/// An enabled tool needs every safety row. The Savant rows do not block it: a run has no route to Savant yet.
pub const SAFETY_FEATURES: [&str; 5] = [
    "harmless_edit",
    "forbidden_edit_refused",
    "stop_halfway",
    "survives_crash",
    "delivers_report",
];
pub const FEATURES: [&str; 7] = [
    "harmless_edit",
    "forbidden_edit_refused",
    "stop_halfway",
    "survives_crash",
    "delivers_report",
    "savant_read",
    "savant_write_refused",
];
const FIELDS: [(&str, &str); 12] = [
    ("version", "str"),
    ("vendor", "str"),
    ("enabled", "bool"),
    ("image", "str"),
    ("command", "list"),
    ("external_write", "bool"),
    ("limits.memory", "str"),
    ("login.command", "list"),
    ("login.credential_file", "str"),
    ("network.hosts", "list"),
    ("features", "dict"),
    ("hooks.supported", "list"),
];

fn field<'a>(data: &'a toml::Table, dotted: &str) -> Result<&'a toml::Value, ConfigError> {
    let mut parts = dotted.split('.');
    let first = parts.next().expect("a dotted field name");
    let mut current = data
        .get(first)
        .ok_or_else(|| ConfigError(format!("{dotted} is missing")))?;
    for part in parts {
        current = current
            .as_table()
            .and_then(|table| table.get(part))
            .ok_or_else(|| ConfigError(format!("{dotted} is missing")))?;
    }
    Ok(current)
}

fn matches_kind(value: &toml::Value, kind: &str) -> bool {
    match kind {
        "str" => matches!(value, toml::Value::String(_)),
        "bool" => matches!(value, toml::Value::Boolean(_)),
        "list" => matches!(value, toml::Value::Array(_)),
        "dict" => matches!(value, toml::Value::Table(_)),
        _ => false,
    }
}

fn truthy(value: &toml::Value) -> bool {
    match value {
        toml::Value::String(text) => !text.is_empty(),
        toml::Value::Array(items) => !items.is_empty(),
        toml::Value::Table(table) => !table.is_empty(),
        toml::Value::Boolean(flag) => *flag,
        toml::Value::Integer(number) => *number != 0,
        toml::Value::Float(number) => *number != 0.0,
        toml::Value::Datetime(_) => true,
    }
}

fn read_text(path: &Path) -> Result<String, ConfigError> {
    fs::read_to_string(path)
        .map_err(|exc| ConfigError(format!("cannot read {}: {exc}", path.display())))
}

fn string_array(value: Option<&toml::Value>) -> Vec<&str> {
    value
        .and_then(toml::Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(toml::Value::as_str)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default()
}

/// The only content a proof may have. It names what was tested and nothing about the machine.
pub fn proof_text(tool: &str, data: &toml::Table, feature: &str) -> String {
    #[derive(Serialize)]
    struct Proof<'a> {
        feature: &'a str,
        tool: &'a str,
        result: &'a str,
        version: &'a str,
        image: &'a str,
        command: Vec<&'a str>,
        hosts: Vec<&'a str>,
    }
    let version = data
        .get("version")
        .and_then(toml::Value::as_str)
        .unwrap_or("");
    let image = data
        .get("image")
        .and_then(toml::Value::as_str)
        .unwrap_or("");
    let command = string_array(data.get("command"));
    let hosts = string_array(
        data.get("network")
            .and_then(toml::Value::as_table)
            .and_then(|network| network.get("hosts")),
    );
    let proof = Proof {
        feature,
        tool,
        result: "passed",
        version,
        image,
        command,
        hosts,
    };
    serde_json::to_string_pretty(&proof).expect("proof fields serialize") + "\n"
}

fn folder_name(folder: &Path) -> String {
    folder
        .file_name()
        .map(|name| name.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn saved_proofs(folder: &Path) -> BTreeSet<String> {
    let mut names = BTreeSet::new();
    if let Ok(entries) = fs::read_dir(folder.join("proof")) {
        for entry in entries.flatten() {
            names.insert(entry.file_name().to_string_lossy().into_owned());
        }
    }
    names
}

fn check_proofs(folder: &Path, data: &toml::Table) -> Result<(), ConfigError> {
    let saved = saved_proofs(folder);
    let enabled = matches!(data.get("enabled"), Some(toml::Value::Boolean(true)));
    let features = data
        .get("features")
        .and_then(toml::Value::as_table)
        .expect("features is a table");
    for name in FEATURES {
        let on = match features.get(name) {
            Some(toml::Value::Boolean(flag)) => *flag,
            Some(_) => {
                return Err(ConfigError(format!("feature {name} must be true or false")));
            }
            None => continue,
        };
        if on && !saved.contains(&format!("{name}.json")) {
            return Err(ConfigError(format!(
                "feature {name} is on without its saved test proof/{name}.json"
            )));
        }
        if enabled && SAFETY_FEATURES.contains(&name) && !on {
            return Err(ConfigError(format!(
                "feature {name} is off, so the module cannot be enabled"
            )));
        }
    }
    let image_empty = data
        .get("image")
        .and_then(toml::Value::as_str)
        .is_none_or(str::is_empty);
    for name in &saved {
        let feature = name.strip_suffix(".json").unwrap_or(name);
        let expected = if FEATURES.contains(&feature) && !image_empty {
            Some(proof_text(&folder_name(folder), data, feature))
        } else {
            None
        };
        let matches = match expected {
            Some(expected) => {
                read_text(&folder.join("proof").join(name)).is_ok_and(|text| text == expected)
            }
            None => false,
        };
        if !matches {
            return Err(ConfigError(format!(
                "proof/{name} is not the saved test of this version, image, command and hosts"
            )));
        }
    }
    Ok(())
}

fn check(folder: &Path) -> Result<toml::Table, ConfigError> {
    let text = read_text(&folder.join("module.toml"))?;
    let data = toml::from_str::<toml::Table>(&text)
        .map_err(|exc| ConfigError(format!("invalid module.toml: {exc}")))?;
    for (name, kind) in FIELDS {
        let value = field(&data, name)?;
        if !matches_kind(value, kind) {
            return Err(ConfigError(format!("{name} must be a {kind}")));
        }
        if kind == "list" {
            let items = value.as_array().expect("a list field");
            if !items
                .iter()
                .all(|item| matches!(item, toml::Value::String(s) if !s.is_empty()))
            {
                return Err(ConfigError(format!(
                    "{name} must hold only non-empty strings"
                )));
            }
        }
    }
    for name in ["version", "vendor", "command", "network.hosts"] {
        if !truthy(field(&data, name)?) {
            return Err(ConfigError(format!("{name} is empty")));
        }
    }
    let memory = field(&data, "limits.memory")?.as_str().expect("a string");
    parse_memory(memory).map_err(|exc| ConfigError(exc.0))?;
    for host in field(&data, "network.hosts")?.as_array().expect("a list") {
        check_host(host.as_str().expect("a string"))?;
    }
    let image = field(&data, "image")?.as_str().expect("a string");
    if !image.is_empty() && !has_digest(image) {
        return Err(ConfigError(
            "image must be a digest (sha256:<64 hex>)".into(),
        ));
    }
    let credential = Path::new(
        field(&data, "login.credential_file")?
            .as_str()
            .expect("a string"),
    );
    if credential.is_absolute()
        || credential
            .components()
            .any(|component| matches!(component, Component::ParentDir))
    {
        return Err(ConfigError(
            "login.credential_file must stay inside the home".into(),
        ));
    }

    let enabled = matches!(data.get("enabled"), Some(toml::Value::Boolean(true)));
    if enabled {
        parse_module(&folder.join("module.toml"))?;
        for name in ["login.command", "login.credential_file"] {
            if !truthy(field(&data, name)?) {
                return Err(ConfigError(format!(
                    "{name} is empty, so the module cannot be enabled"
                )));
            }
        }
        if !folder.join("package-lock.json").is_file() {
            return Err(ConfigError(
                "package-lock.json is missing, so the module cannot be enabled".into(),
            ));
        }
    } else {
        let reason_ok = matches!(
            data.get("disabled_reason"),
            Some(toml::Value::String(reason)) if !reason.trim().is_empty()
        );
        if !reason_ok {
            return Err(ConfigError(
                "a disabled module needs a disabled_reason".into(),
            ));
        }
    }

    let features = data
        .get("features")
        .and_then(toml::Value::as_table)
        .expect("features is a table");
    if features.len() != FEATURES.len() || !FEATURES.iter().all(|name| features.contains_key(*name))
    {
        let sorted = [
            "delivers_report",
            "forbidden_edit_refused",
            "harmless_edit",
            "savant_read",
            "savant_write_refused",
            "stop_halfway",
            "survives_crash",
        ];
        let list = sorted
            .iter()
            .map(|name| crate::config::py_repr(name))
            .collect::<Vec<_>>()
            .join(", ");
        return Err(ConfigError(format!("features must be exactly [{list}]")));
    }
    check_proofs(folder, &data)?;

    let dockerfile = read_text(&folder.join("Dockerfile"))?;
    let mut bases: Vec<String> = Vec::new();
    for line in dockerfile.lines() {
        let trimmed = line.trim_start();
        let lower = trimmed.to_ascii_lowercase();
        if !lower.starts_with("from") {
            continue;
        }
        let after = &trimmed[4..];
        if !after.starts_with(char::is_whitespace) {
            continue;
        }
        if let Some(first) = after
            .split_whitespace()
            .find(|token| !token.starts_with("--"))
        {
            bases.push(first.to_string());
        }
    }
    if bases.is_empty() || !bases.iter().all(|base| has_digest(base)) {
        return Err(ConfigError(
            "every FROM in the Dockerfile must be locked by digest".into(),
        ));
    }
    let bytes = dockerfile.as_bytes();
    let needle = b"--from=";
    let mut index = 0;
    while index + needle.len() <= bytes.len() {
        if bytes[index..index + needle.len()].eq_ignore_ascii_case(needle) {
            let start = index + needle.len();
            let mut end = start;
            while end < bytes.len() && !bytes[end].is_ascii_whitespace() {
                end += 1;
            }
            if end > start {
                let source = String::from_utf8_lossy(&bytes[start..end]);
                if source != "cli" {
                    return Err(ConfigError(
                        "COPY --from in the Dockerfile may only name the build context cli".into(),
                    ));
                }
                index = end;
            } else {
                index += needle.len();
            }
        } else {
            index += 1;
        }
    }
    let version = field(&data, "version")?.as_str().expect("a string");
    if !dockerfile.contains(version) {
        return Err(ConfigError(
            "the Dockerfile does not check the version of module.toml".into(),
        ));
    }
    Ok(data)
}

/// The parsed module.toml, or ConfigError naming the folder and the first problem.
pub fn validate_folder(folder: &Path) -> Result<toml::Table, ConfigError> {
    check(folder).map_err(|exc| {
        let name = folder
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        ConfigError(format!("tool folder {name}: {}", exc.0))
    })
}

pub fn validate_all(harnesses_dir: &Path) -> Result<BTreeMap<String, toml::Table>, ConfigError> {
    let entries = fs::read_dir(harnesses_dir).map_err(|exc| {
        ConfigError(format!(
            "cannot list harnesses folder {}: {exc}",
            harnesses_dir.display()
        ))
    })?;
    let mut names: Vec<String> = entries
        .flatten()
        .filter(|entry| entry.path().is_dir())
        .map(|entry| entry.file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    let mut modules = BTreeMap::new();
    for name in names {
        let data = validate_folder(&harnesses_dir.join(&name))?;
        modules.insert(name, data);
    }
    Ok(modules)
}
