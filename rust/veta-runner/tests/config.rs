use std::collections::HashMap;
use std::fs;

use veta_runner::config::{DEFAULT_LIMIT_BYTES, GIB, MIB, load_config, parse_memory, parse_module};

fn env() -> HashMap<String, String> {
    [
        ("VETA_ENGINE_URL", "http://127.0.0.1:9/"),
        ("VETA_RUNNER_TOKEN", "t"),
        ("VETA_RUNNER_MODULES_DIR", "/m"),
        ("VETA_RUNNER_STATE_DIR", "/s"),
        ("VETA_RUNNER_REPO_BASE", "/r"),
    ]
    .into_iter()
    .map(|(name, value)| (name.to_string(), value.to_string()))
    .collect()
}

#[test]
fn test_config_requires_each_variable_and_sets_defaults() {
    let cfg = load_config(&env()).unwrap();
    assert_eq!(cfg.engine_url, "http://127.0.0.1:9");
    assert_eq!((cfg.heartbeat_s, cfg.claim_s), (2.0, 1.0));
    for name in [
        "VETA_ENGINE_URL",
        "VETA_RUNNER_TOKEN",
        "VETA_RUNNER_MODULES_DIR",
        "VETA_RUNNER_STATE_DIR",
        "VETA_RUNNER_REPO_BASE",
    ] {
        let mut env = env();
        env.remove(name);
        let error = load_config(&env).unwrap_err();
        assert!(error.to_string().contains(name), "{error}");
    }
    let mut custom = env();
    custom.insert("VETA_RUNNER_HEARTBEAT_S".into(), "0.5".into());
    custom.insert("VETA_RUNNER_CLAIM_S".into(), "0.25".into());
    let loaded = load_config(&custom).unwrap();
    assert_eq!((loaded.heartbeat_s, loaded.claim_s), (0.5, 0.25));
}

#[test]
fn test_parse_memory_and_module() {
    assert_eq!(parse_memory("1536m").unwrap(), 1536 * MIB);
    assert_eq!(parse_memory("1g").unwrap(), GIB);
    assert!(parse_memory("lots").is_err());
    let tmp = tempfile::tempdir().unwrap();
    let digest = format!("sha256:{}", "ab".repeat(32));
    let path = tmp.path().join("module.toml");
    fs::write(
        &path,
        format!(
            "version = \"test-1\"\n\
             image = \"{digest}\"\n\
             command = [\"python\", \"/opt/fake/harness.py\"]\n\n\
             [limits]\n\
             memory = \"256m\"\n\n\
             [login]\n\
             credential_file = \".fake/creds.json\"\n\
             account_field = \"account\"\n\n\
             [network]\n\
             hosts = [\"registry.example.test\"]\n"
        ),
    )
    .unwrap();
    let module = parse_module(&path).unwrap();
    assert_eq!(module.image, digest);
    assert_eq!(
        module.command,
        vec!["python".to_string(), "/opt/fake/harness.py".to_string()]
    );
    assert_eq!(module.memory, "256m");
    assert_eq!(module.memory_bytes, 256 * MIB);
    assert_eq!(module.credential_file.as_deref(), Some(".fake/creds.json"));
    assert_eq!(module.hosts, vec!["registry.example.test".to_string()]);
    assert_eq!(module.version, "test-1");
    let defaults = tmp.path().join("defaults.toml");
    fs::write(
        &defaults,
        format!("image = \"{digest}\"\ncommand = [\"true\"]\n"),
    )
    .unwrap();
    let default_module = parse_module(&defaults).unwrap();
    assert_eq!(default_module.memory, "1536m");
    assert_eq!(default_module.memory_bytes, DEFAULT_LIMIT_BYTES);
    assert!(default_module.hosts.is_empty());
}
