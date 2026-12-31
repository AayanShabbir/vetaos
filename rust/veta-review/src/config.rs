use std::collections::BTreeSet;
use std::ffi::OsString;
use std::path::{Component, Path};

use serde::Deserialize;

use crate::Error;

/// Used when no config is given.
pub const DEFAULT: &str = include_str!("../config.default.toml");
/// Always listed in the result, also when no command is configured for them.
pub const EXPECTED_COMMANDS: [&str; 5] = ["typecheck", "lint", "tests", "contrast", "sizes"];

/// Compared in lower case without any `-` or `_`: flag parsers also take one dash, `_` or `=true`.
const FORBIDDEN: &str = "dangerouslyskippermissions";
const MAX_BYTES: usize = 64 * 1024 * 1024;
const MAX_SECONDS: u64 = 24 * 60 * 60;

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    pub max_diff_bytes: usize,
    pub agent: AgentConfig,
    #[serde(default)]
    pub command: Vec<CommandConfig>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct AgentConfig {
    pub argv: Vec<String>,
    pub env: Vec<String>,
    pub timeout_seconds: u64,
    pub max_output_bytes: usize,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CommandConfig {
    pub name: String,
    pub argv: Vec<String>,
    /// Below the root of the copy.
    #[serde(default)]
    pub dir: String,
    pub env: Vec<String>,
    pub timeout_seconds: u64,
    pub max_output_bytes: usize,
    /// Without its success there is no pass.
    #[serde(default = "yes")]
    pub required: bool,
}

fn yes() -> bool {
    true
}

impl Config {
    pub fn read(path: &Path) -> Result<Self, Error> {
        let text = std::fs::read_to_string(path)
            .map_err(|err| Error::Config(format!("the file cannot be read: {err}")))?;
        Self::parse(&text)
    }

    pub fn parse(text: &str) -> Result<Self, Error> {
        let config: Self = toml::from_str(text).map_err(|err| Error::Config(err.to_string()))?;
        let bad = |why: &str| Err(Error::Config(why.to_string()));
        let agent = &config.agent;
        check_program(
            "agent",
            &agent.argv,
            &agent.env,
            agent.timeout_seconds,
            agent.max_output_bytes,
        )?;
        if agent.argv.iter().filter(|arg| *arg == "{prompt}").count() != 1 {
            return bad("agent: argv needs {prompt} as one whole argument, once");
        }
        if !(1..=MAX_BYTES).contains(&config.max_diff_bytes) {
            return bad("max_diff_bytes is out of range");
        }
        let mut names = BTreeSet::new();
        for command in &config.command {
            let name = &command.name;
            let plain = |b: u8| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'-');
            if name.is_empty() || name.len() > 40 || !name.bytes().all(plain) {
                return bad("a command name may only hold a-z, 0-9 and -");
            }
            if !names.insert(name) {
                return bad(&format!("{name}: this command is there twice"));
            }
            let below = |part| matches!(part, Component::Normal(_) | Component::CurDir);
            if !Path::new(&command.dir).components().all(below) {
                return bad(&format!("{name}: dir must be below the root of the repo"));
            }
            check_program(
                name,
                &command.argv,
                &command.env,
                command.timeout_seconds,
                command.max_output_bytes,
            )?;
        }
        Ok(config)
    }
}

fn check_program(
    name: &str,
    argv: &[String],
    env: &[String],
    seconds: u64,
    bytes: usize,
) -> Result<(), Error> {
    let bad = |why: &str| Err(Error::Config(format!("{name}: {why}")));
    if argv.first().is_none_or(String::is_empty) {
        return bad("argv is empty");
    }
    if argv.iter().any(|arg| arg.contains('\0')) {
        return bad("argv holds a zero byte");
    }
    if argv.iter().any(|arg| {
        arg.to_ascii_lowercase()
            .replace(['-', '_'], "")
            .contains(FORBIDDEN)
    }) {
        return bad("the flag that skips all permission questions is refused");
    }
    if env
        .iter()
        .any(|name| name.is_empty() || name.contains(['=', '\0']))
    {
        return bad("env must list names only, without values");
    }
    if !(1..=MAX_SECONDS).contains(&seconds) || !(1..=MAX_BYTES).contains(&bytes) {
        return bad("timeout_seconds or max_output_bytes is out of range");
    }
    Ok(())
}

/// The values of the listed names, and nothing else, from the environment of this process.
pub fn environment(names: &[String]) -> Vec<(OsString, OsString)> {
    names
        .iter()
        .filter_map(|name| Some((name.into(), std::env::var_os(name)?)))
        .collect()
}
