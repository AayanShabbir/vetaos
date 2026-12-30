//! The tool folders in modules/harnesses and their validator.
use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};

use veta_runner::config::{ConfigError, parse_module};
use veta_runner::modules::{SAFETY_FEATURES, proof_text, validate_all, validate_folder};

fn harnesses() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../../modules/harnesses")
}

fn digest() -> String {
    format!("sha256:{}", "ab".repeat(32))
}

fn copy_tree(from: &Path, to: &Path) {
    fs::create_dir_all(to).unwrap();
    for entry in fs::read_dir(from).unwrap() {
        let entry = entry.unwrap();
        let source = entry.path();
        let target = to.join(entry.file_name());
        if source.is_dir() {
            copy_tree(&source, &target);
        } else if entry.file_name() == "module.toml" {
            // Without the image id that a host's build put in it.
            let text = fs::read_to_string(&source).unwrap();
            let lines: Vec<&str> = text
                .split('\n')
                .map(|line| {
                    if line.starts_with("image = ") {
                        "image = \"\""
                    } else {
                        line
                    }
                })
                .collect();
            fs::write(&target, lines.join("\n")).unwrap();
        } else {
            fs::copy(&source, &target).unwrap();
        }
    }
}

fn edit(folder: &Path, old: &str, new: &str, name: &str) {
    let path = folder.join(name);
    let text = fs::read_to_string(&path).unwrap();
    assert!(text.contains(old), "{old:?} is not in {name}");
    fs::write(&path, text.replacen(old, new, 1)).unwrap();
}

fn read_module(folder: &Path) -> toml::Table {
    toml::from_str(&fs::read_to_string(folder.join("module.toml")).unwrap()).unwrap()
}

fn save_proof(folder: &Path, data: &toml::Table, feature: &str, passed: bool) {
    let path = folder.join("proof").join(format!("{feature}.json"));
    if !passed {
        let _ = fs::remove_file(path);
        return;
    }
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    let tool = folder.file_name().unwrap().to_str().unwrap();
    fs::write(path, proof_text(tool, data, feature)).unwrap();
}

fn prove(folder: &Path, features: &[&str]) {
    let data = read_module(folder);
    for feature in features {
        save_proof(folder, &data, feature, true);
    }
}

/// A copy of the codex folder that is complete, proven and enabled.
fn fixture_folder(base: &Path) -> PathBuf {
    let path = base.join("codex");
    copy_tree(&harnesses().join("codex"), &path);
    edit(&path, "enabled = false", "enabled = true", "module.toml");
    edit(
        &path,
        "image = \"\"",
        &format!("image = \"{}\"", digest()),
        "module.toml",
    );
    for feature in SAFETY_FEATURES {
        edit(
            &path,
            &format!("{feature} = false"),
            &format!("{feature} = true"),
            "module.toml",
        );
    }
    prove(&path, &SAFETY_FEATURES);
    validate_folder(&path).unwrap();
    path
}

fn err_of<T: std::fmt::Debug>(result: Result<T, ConfigError>) -> String {
    result.unwrap_err().to_string()
}

#[test]
fn test_every_folder_is_valid_and_reaches_only_its_own_vendor() {
    let modules = validate_all(&harnesses()).unwrap();
    let hosts: BTreeMap<String, Vec<String>> = modules
        .iter()
        .map(|(name, data)| {
            let list = data
                .get("network")
                .unwrap()
                .as_table()
                .unwrap()
                .get("hosts")
                .unwrap()
                .as_array()
                .unwrap()
                .iter()
                .map(|host| host.as_str().unwrap().to_string())
                .collect();
            (name.clone(), list)
        })
        .collect();
    let expected_hosts: BTreeMap<String, Vec<String>> = [
        ("claude", vec!["api.anthropic.com", "platform.claude.com"]),
        ("codex", vec!["chatgpt.com", "auth.openai.com"]),
        ("deepseek", vec!["api.deepseek.com"]),
    ]
    .into_iter()
    .map(|(name, list)| {
        (
            name.to_string(),
            list.into_iter().map(str::to_string).collect(),
        )
    })
    .collect();
    assert_eq!(hosts, expected_hosts);
    let vendors: BTreeSet<String> = modules
        .values()
        .map(|data| data.get("vendor").unwrap().as_str().unwrap().to_string())
        .collect();
    assert_eq!(
        vendors,
        ["anthropic", "openai", "deepseek"]
            .into_iter()
            .map(str::to_string)
            .collect()
    );
    assert!(
        modules
            .values()
            .all(|data| data.get("external_write").unwrap().as_bool().unwrap()),
        "a run holds the login of its vendor"
    );
}

#[test]
fn test_the_package_lock_holds_the_version_and_a_hash_for_every_package() {
    for name in ["claude", "codex"] {
        let folder = harnesses().join(name);
        let data = validate_folder(&folder).unwrap();
        let version = data.get("version").unwrap().as_str().unwrap().to_string();
        let lock: serde_json::Value =
            serde_json::from_str(&fs::read_to_string(folder.join("package-lock.json")).unwrap())
                .unwrap();
        let packages = lock.get("packages").unwrap().as_object().unwrap();
        let dependencies = packages
            .get("")
            .unwrap()
            .get("dependencies")
            .unwrap()
            .as_object()
            .unwrap();
        assert!(
            dependencies
                .values()
                .any(|value| value.as_str() == Some(version.as_str())),
            "{name}: version {version} is not a dependency in the lock root"
        );
        let others: Vec<&serde_json::Value> = packages
            .iter()
            .filter(|(key, _)| key.as_str() != "")
            .map(|(_, value)| value)
            .collect();
        assert!(!others.is_empty(), "{name}: no packages in the lock");
        for package in others {
            let integrity = package.get("integrity").and_then(|v| v.as_str());
            assert!(
                integrity.is_some_and(|value| value.starts_with("sha512-")),
                "{name}: a package has no sha512 integrity"
            );
        }
    }
}

#[test]
fn test_the_runner_refuses_a_disabled_module_even_with_an_image() {
    let tmp = tempfile::tempdir().unwrap();
    for name in ["claude", "codex", "deepseek"] {
        let folder = tmp.path().join(name);
        copy_tree(&harnesses().join(name), &folder);
        edit(
            &folder,
            "image = \"\"",
            &format!("image = \"{}\"", digest()),
            "module.toml",
        );
        // A tool that is switched on is switched off in the copy.
        let toml = folder.join("module.toml");
        let text = fs::read_to_string(&toml).unwrap();
        let off = "\nenabled = false\ndisabled_reason = \"off\"\n";
        fs::write(&toml, text.replace("\nenabled = true\n", off)).unwrap();
        let error = err_of(parse_module(&folder.join("module.toml")));
        assert!(error.contains("disabled"), "{name}: {error}");
    }
}

#[test]
fn test_an_enabled_module_loads_in_the_runner() {
    let tmp = tempfile::tempdir().unwrap();
    let folder = fixture_folder(tmp.path());
    let module = parse_module(&folder.join("module.toml")).unwrap();
    assert_eq!(module.image, digest());
    assert_eq!(module.account_field.as_deref(), Some("tokens.account_id"));
}

#[test]
fn test_an_unlocked_image_is_refused() {
    let tmp = tempfile::tempdir().unwrap();
    for (index, image) in ["", "veta-codex:latest", "veta-codex", "sha256:abcd"]
        .into_iter()
        .enumerate()
    {
        let folder = fixture_folder(&tmp.path().join(format!("case{index}")));
        edit(
            &folder,
            &format!("image = \"{}\"", digest()),
            &format!("image = \"{image}\""),
            "module.toml",
        );
        let error = err_of(validate_folder(&folder));
        assert!(error.contains("image"), "{image:?}: {error}");
    }
}

#[test]
fn test_a_disabled_module_may_not_name_an_unlocked_image_or_hide_its_reason() {
    let tmp = tempfile::tempdir().unwrap();
    let folder = tmp.path().join("codex");
    copy_tree(&harnesses().join("codex"), &folder);
    edit(
        &folder,
        "image = \"\"",
        "image = \"veta-codex:latest\"",
        "module.toml",
    );
    let error = err_of(validate_folder(&folder));
    assert!(error.contains("image"), "{error}");
    edit(
        &folder,
        "image = \"veta-codex:latest\"",
        "image = \"\"",
        "module.toml",
    );
    edit(&folder, "disabled_reason", "reason", "module.toml");
    let error = err_of(validate_folder(&folder));
    assert!(error.contains("disabled_reason"), "{error}");
}

#[test]
fn test_an_unlocked_base_image_is_refused() {
    let tmp = tempfile::tempdir().unwrap();
    for (index, new) in [
        "FROM node:24-bookworm-slim\n#",
        "FROM --platform=linux/amd64 node:24\n#",
        "COPY --from=alpine:latest /x /x\nFROM ",
    ]
    .into_iter()
    .enumerate()
    {
        let folder = fixture_folder(&tmp.path().join(format!("case{index}")));
        edit(&folder, "FROM ", new, "Dockerfile");
        let error = err_of(validate_folder(&folder));
        assert!(error.contains("Dockerfile"), "{new:?}: {error}");
    }
}

#[test]
fn test_a_missing_field_is_refused() {
    let tmp = tempfile::tempdir().unwrap();
    for (index, line) in [
        "version =",
        "vendor =",
        "enabled =",
        "image =",
        "command =",
        "external_write =",
        "memory =",
        "credential_file =",
        "hosts =",
        "supported =",
        "harmless_edit =",
    ]
    .into_iter()
    .enumerate()
    {
        let folder = fixture_folder(&tmp.path().join(format!("case{index}")));
        let old = format!("\n{line}");
        edit(&folder, &old, "\nother =", "module.toml");
        let field = line.split_whitespace().next().unwrap();
        let expected = if field == "harmless_edit" {
            "features"
        } else {
            field
        };
        let error = err_of(validate_folder(&folder));
        assert!(error.contains(expected), "{line}: {error}");
    }
}

#[test]
fn test_a_missing_sign_in_command_lock_or_dockerfile_is_refused() {
    let tmp = tempfile::tempdir().unwrap();
    let folder = fixture_folder(tmp.path());
    edit(
        &folder,
        "command = [\"codex\", \"login\", \"--device-auth\"]",
        "command = []",
        "module.toml",
    );
    let error = err_of(validate_folder(&folder));
    assert!(error.contains("login.command"), "{error}");
    edit(
        &folder,
        "command = []",
        "command = [\"codex\", \"login\"]",
        "module.toml",
    );
    fs::remove_file(folder.join("package-lock.json")).unwrap();
    let error = err_of(validate_folder(&folder));
    assert!(error.contains("package-lock"), "{error}");
    fs::write(folder.join("package-lock.json"), "{}").unwrap();
    fs::remove_file(folder.join("Dockerfile")).unwrap();
    let error = err_of(validate_folder(&folder));
    assert!(error.contains("Dockerfile"), "{error}");
}

#[test]
fn test_a_feature_is_on_only_with_its_saved_test() {
    let tmp = tempfile::tempdir().unwrap();
    let folder = fixture_folder(tmp.path());
    edit(
        &folder,
        "savant_read = false",
        "savant_read = true",
        "module.toml",
    );
    let error = err_of(validate_folder(&folder));
    assert!(error.contains("savant_read"), "{error}");
    prove(&folder, &["savant_read"]);
    validate_folder(&folder).unwrap();
}

#[test]
fn test_a_tool_is_enabled_only_with_every_safety_row() {
    let tmp = tempfile::tempdir().unwrap();
    for (index, feature) in SAFETY_FEATURES.into_iter().enumerate() {
        let folder = fixture_folder(&tmp.path().join(format!("case{index}")));
        edit(
            &folder,
            &format!("{feature} = true"),
            &format!("{feature} = false"),
            "module.toml",
        );
        let error = err_of(validate_folder(&folder));
        assert!(error.contains(feature), "{feature}: {error}");
        edit(&folder, "enabled = true", "enabled = false", "module.toml");
        validate_folder(&folder).unwrap();
    }
}

#[test]
fn test_a_proof_with_any_other_content_is_refused() {
    let tmp = tempfile::tempdir().unwrap();
    let cases = [
        ("\"passed\"".to_string(), "\"failed\"".to_string()),
        ("\"passed\"".to_string(), "\"skipped\"".to_string()),
        ("\"codex\"".to_string(), "\"claude\"".to_string()),
        ("stop_halfway".to_string(), "harmless_edit".to_string()),
        ("ab".repeat(32), "cd".repeat(32)),
        ("0.180.0".to_string(), "0.179.0".to_string()),
        ("--disable apps ".to_string(), String::new()),
        ("auth.openai.com".to_string(), "api.openai.com".to_string()),
        (
            "{".to_string(),
            "{\"hostname\": \"some-laptop.local\",".to_string(),
        ),
    ];
    for (index, (old, new)) in cases.into_iter().enumerate() {
        let folder = fixture_folder(&tmp.path().join(format!("case{index}")));
        edit(&folder, &old, &new, "proof/stop_halfway.json");
        let error = err_of(validate_folder(&folder));
        assert!(error.contains("proof/stop_halfway.json"), "{old}: {error}");
    }
}

#[test]
fn test_an_empty_proof_and_raw_test_output_are_refused() {
    let tmp = tempfile::tempdir().unwrap();
    let cases = [
        ("stop_halfway.json", ""),
        ("stop_halfway.json", "{}"),
        ("junit.xml", "<testsuite hostname=\"some-laptop.local\"/>"),
    ];
    for (index, (name, text)) in cases.into_iter().enumerate() {
        let folder = fixture_folder(&tmp.path().join(format!("case{index}")));
        fs::write(folder.join("proof").join(name), text).unwrap();
        let error = err_of(validate_folder(&folder));
        assert!(error.contains(&format!("proof/{name}")), "{name}: {error}");
    }
}

#[test]
fn test_a_proof_does_not_outlive_a_change_of_the_tool() {
    let tmp = tempfile::tempdir().unwrap();
    let cases = [
        ("ab".repeat(32), "cd".repeat(32)),
        ("--disable apps ".to_string(), String::new()),
    ];
    for (index, (old, new)) in cases.into_iter().enumerate() {
        let folder = fixture_folder(&tmp.path().join(format!("case{index}")));
        edit(&folder, &old, &new, "module.toml");
        let error = err_of(validate_folder(&folder));
        assert!(error.contains("proof/"), "{old}: {error}");
    }
}

#[test]
fn test_a_failed_row_takes_the_older_proof_away() {
    let tmp = tempfile::tempdir().unwrap();
    let folder = fixture_folder(tmp.path());
    let data = validate_folder(&folder).unwrap();
    assert_eq!(
        fs::read_to_string(folder.join("proof").join("stop_halfway.json")).unwrap(),
        proof_text("codex", &data, "stop_halfway")
    );
    save_proof(&folder, &data, "stop_halfway", false);
    let error = err_of(validate_folder(&folder));
    assert!(error.contains("stop_halfway"), "{error}");
}

#[test]
fn test_every_host_off_the_allow_list_is_refused_by_the_validator_and_the_runner() {
    let tmp = tempfile::tempdir().unwrap();
    let hosts = [
        "*",
        "*.openai.com",
        ".openai.com",
        "openai",
        "10.0.0.1",
        "[::1]",
        "chatgpt.com:443",
        "https://chatgpt.com",
        "chatgpt.com/x",
        "ChatGPT.com",
        "chatgpt.com.",
        "a,b.com",
        "chatgpt.com\\n",
        "github.com",
        "api.github.com",
        "uploads.github.com",
        "api.githubcopilot.com",
        "gitlab.com",
        "gmail.googleapis.com",
        "smtp.example.test",
        "mail.example.test",
        "graph.microsoft.com",
        "api.sendgrid.com",
        "slack.com",
        "hooks.slack.com",
        "discord.com",
        "x.com",
        "api.twitter.com",
        "www.linkedin.com",
        "mcp-proxy.anthropic.com",
        "email-smtp.us-east-1.amazonaws.com",
        "api.mailgun.com",
        "chat.googleapis.com",
        "mastodon.social",
        "acme.ghe.com",
        "dev.azure.com",
        "codeberg.org",
        "ghcr.io",
        "hooks.zapier.com",
        "webhook.site",
        "netflix.com",
        "evil.chatgpt.com",
    ];
    for (index, host) in hosts.into_iter().enumerate() {
        let folder = fixture_folder(&tmp.path().join(format!("case{index}")));
        edit(
            &folder,
            "\"auth.openai.com\"",
            &format!("\"{host}\""),
            "module.toml",
        );
        let error = err_of(validate_folder(&folder));
        assert!(error.contains("network host"), "{host:?}: {error}");
        let error = err_of(parse_module(&folder.join("module.toml")));
        assert!(error.contains("network host"), "{host:?}: {error}");
    }
}
