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

#[test]
fn test_webgate_settings_must_be_complete_and_plain_http() {
    let url = "http://127.0.0.1:7819";
    let mut wg_env = env();
    wg_env.insert("VETA_RUNNER_WEBGATE_URL".into(), format!("{url}/"));
    wg_env.insert("VETA_RUNNER_WEBGATE_PASSES".into(), "/tmp/passes".into());
    let cfg = load_config(&wg_env).unwrap();
    assert_eq!(cfg.webgate_url.as_deref(), Some(url));
    assert_eq!(cfg.webgate_passes.as_deref(), Some("/tmp/passes"));
    let plain = load_config(&env()).unwrap();
    assert!(plain.webgate_url.is_none() && plain.webgate_passes.is_none());
    let mut partial = wg_env.clone();
    partial.remove("VETA_RUNNER_WEBGATE_PASSES");
    assert!(load_config(&partial).is_err());
    let mut passes_only = env();
    passes_only.insert("VETA_RUNNER_WEBGATE_PASSES".into(), "/tmp/passes".into());
    assert!(load_config(&passes_only).is_err());
    for bad in [
        "https://127.0.0.1:7819",
        "ftp://x",
        "x",
        "http://",
        "http://u:p@x",
        "http://x/path",
        "http://x?a=1",
        "http://x#f",
        "http://x:notaport",
        "http://x y",
    ] {
        let bad_env = env_with(&env(), "VETA_RUNNER_WEBGATE_URL", bad);
        assert!(load_config(&bad_env).is_err(), "{bad}");
    }
}

fn env_with(base: &HashMap<String, String>, name: &str, value: &str) -> HashMap<String, String> {
    let mut copy = base.clone();
    copy.insert(name.into(), value.into());
    copy
}

#[test]
fn test_proxy_engine_address_setting() {
    let cfg = load_config(&env()).unwrap();
    assert_eq!(cfg.proxy_engine_url.as_deref(), Some("http://127.0.0.1:9"));
    let custom = env_with(
        &env(),
        "VETA_RUNNER_PROXY_ENGINE_URL",
        "http://172.17.0.1:8000/",
    );
    assert_eq!(
        load_config(&custom).unwrap().proxy_engine_url.as_deref(),
        Some("http://172.17.0.1:8000")
    );
    for bad in [
        "ftp://x",
        "engine:8000",
        "http://",
        "http://user:pw@engine",
        "http://engine/?a=1",
        "http://engine:notaport",
        "http://engine/#x",
        "http://eng ine",
    ] {
        let bad_env = env_with(&env(), "VETA_RUNNER_PROXY_ENGINE_URL", bad);
        assert!(load_config(&bad_env).is_err(), "{bad}");
    }
}
