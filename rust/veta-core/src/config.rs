use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde::Deserialize;

use crate::actions::is_id;
use crate::handover::Handover;
use crate::wire::UsageUnit;

/// Ports of other programs on the same machine. The gateway never takes one of them.
const REFUSED_PORTS: [u16; 6] = [4740, 7811, 7815, 8090, 3100, 8768];

/// See `config.example.toml`.
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Config {
    #[serde(default = "default_listen")]
    pub listen: SocketAddr,
    pub engine_url: String,
    /// Read again for every engine call, so a new token needs no restart.
    pub engine_token_file: PathBuf,
    pub workspace_id: String,
    pub audit_file: PathBuf,
    pub handover: Handover,
    /// Web origins that may call. Empty means: no browser page at all.
    #[serde(default)]
    pub allowed_origins: Vec<String>,
    #[serde(default = "default_poll_ms")]
    pub poll_ms: u64,
    /// The parts next door. One that is not set up says so, and the others work.
    #[serde(default)]
    pub health: Option<Health>,
    #[serde(default)]
    pub fit: Option<Fit>,
    #[serde(default)]
    pub github: Option<Github>,
    #[serde(default)]
    pub veta: Option<Veta>,
    /// What each tool may use before its limit, for its forecast.
    #[serde(default)]
    pub usage_limits: Vec<UsageLimit>,
    // The rest is fixed. Only tests change it, to not wait for minutes.
    #[serde(skip, default = "default_ring")]
    pub ring: usize,
    #[serde(skip, default = "default_confirm_life")]
    pub confirm_life: Duration,
    #[serde(skip, default = "default_call_time")]
    pub call_time: Duration,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Health {
    pub db: PathBuf,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Fit {
    pub sets: PathBuf,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Github {
    pub repos: Vec<String>,
    /// Ask api.github.com without sign-in, and not through `gh`.
    #[serde(default)]
    pub public: bool,
    #[serde(default = "default_gh")]
    pub gh: PathBuf,
    pub cache: Option<PathBuf>,
    #[serde(default)]
    pub agents: Vec<String>,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Veta {
    /// A model that Ollama has already. Nothing is ever loaded from the network.
    pub model: String,
    #[serde(default = "default_ollama")]
    pub ollama: SocketAddr,
    pub report: Option<Report>,
}

/// The terms of every report that Veta may offer. Only its goal is added.
#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Report {
    pub repo: String,
    pub base_sha: String,
    pub lead_harness: String,
    pub harnesses: Vec<String>,
    pub paths: Vec<String>,
    pub max_runs: u64,
    pub max_minutes: u64,
}

#[derive(Clone, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct UsageLimit {
    pub tool: String,
    #[serde(default)]
    pub unit: UsageUnit,
    pub limit: f64,
    /// Any reset, as a UTC time such as `2026-12-21T00:00:00Z`, and the days from one to the next.
    pub reset: String,
    pub every_days: u32,
}

fn default_gh() -> PathBuf {
    "gh".into()
}

fn default_ollama() -> SocketAddr {
    SocketAddr::from(([127, 0, 0, 1], 11434))
}

fn default_listen() -> SocketAddr {
    SocketAddr::from(([127, 0, 0, 1], 7820))
}

fn default_poll_ms() -> u64 {
    2000
}

fn default_ring() -> usize {
    10_000
}

fn default_confirm_life() -> Duration {
    Duration::from_secs(120)
}

fn default_call_time() -> Duration {
    Duration::from_secs(15)
}

impl Config {
    /// The errors name the setting, never its value.
    pub fn read(path: &Path) -> Result<Self, String> {
        let text = std::fs::read_to_string(path)
            .map_err(|err| format!("cannot read the config file: {}", err.kind()))?;
        Self::parse(&text)
    }

    pub fn parse(text: &str) -> Result<Self, String> {
        let mut config: Self =
            toml::from_str(text).map_err(|err| format!("bad config file: {}", err.message()))?;
        check_address(config.listen)?;
        config.engine_url = engine_origin(&config.engine_url)?;
        let workspace = config.workspace_id.as_bytes();
        if workspace.is_empty() || !workspace.iter().all(u8::is_ascii_graphic) {
            return Err("bad workspace_id: use visible ASCII without spaces".into());
        }
        if !config.allowed_origins.iter().all(|o| is_origin(o)) {
            return Err("bad allowed_origins: write scheme://host:port, nothing more".into());
        }
        if !(250..=60_000).contains(&config.poll_ms) {
            return Err("bad poll_ms: use 250 to 60000".into());
        }
        config.check_parts()?;
        Ok(config)
    }

    fn check_parts(&self) -> Result<(), String> {
        let ensure = |ok: bool, why: &str| ok.then_some(()).ok_or_else(|| why.to_owned());
        if let Some(health) = &self.health {
            ensure(
                health.db.is_absolute(),
                "bad health.db: write the full path",
            )?;
        }
        if let Some(fit) = &self.fit {
            ensure(fit.sets.is_absolute(), "bad fit.sets: write the full path")?;
            let other = self.health.as_ref().map(|health| &health.db);
            ensure(
                other != Some(&fit.sets),
                "bad fit.sets: it needs its own file",
            )?;
        }
        if let Some(github) = &self.github {
            let bare = github.gh.components().count() == 1;
            let cache = github
                .cache
                .as_ref()
                .is_none_or(|cache| cache.is_absolute());
            let count = (1..=20).contains(&github.repos.len()) && github.agents.len() <= 50;
            ensure(
                github.repos.iter().all(|repo| is_repo(repo)),
                "bad github.repos: write owner/name",
            )?;
            ensure(count, "bad github: use 1 to 20 repos and at most 50 agents")?;
            ensure(
                (bare || github.gh.is_absolute()) && cache,
                "bad github.gh or github.cache: write the full path",
            )?;
        }
        if let Some(veta) = &self.veta {
            let near = veta.ollama.ip() == IpAddr::V4(Ipv4Addr::LOCALHOST);
            ensure(near, "bad veta.ollama: only 127.0.0.1 is allowed")?;
            if let Some(report) = &veta.report {
                let hex = |b: u8| matches!(b, b'0'..=b'9' | b'a'..=b'f');
                let sha = report.base_sha.len() == 40 && report.base_sha.bytes().all(hex);
                ensure(sha, "bad veta.report.base_sha: write all 40 digits")?;
                let names = report.harnesses.iter().chain([&report.repo]);
                let lead = report.harnesses.contains(&report.lead_harness);
                ensure(
                    names.into_iter().all(|name| is_id(name)) && lead && !report.paths.is_empty(),
                    "bad veta.report: check repo, harnesses, lead_harness and paths",
                )?;
                ensure(
                    (1..=20).contains(&report.max_runs) && (5..=480).contains(&report.max_minutes),
                    "bad veta.report: use 1 to 20 runs and 5 to 480 minutes",
                )?;
            }
        }
        for limit in &self.usage_limits {
            let reset = humantime::parse_rfc3339(&limit.reset).is_ok();
            ensure(
                is_id(&limit.tool)
                    && limit.limit.is_finite()
                    && limit.limit > 0.0
                    && reset
                    && (1..=366).contains(&limit.every_days),
                "bad usage_limits: check tool, limit, reset and every_days",
            )?;
        }
        Ok(())
    }
}

/// The one rule for the address: this machine only, and nobody else's port. Returns the port.
pub fn check_address(address: SocketAddr) -> Result<u16, String> {
    if address.ip() != IpAddr::V4(Ipv4Addr::LOCALHOST) {
        return Err("refused listen address: only 127.0.0.1 is allowed".into());
    }
    if REFUSED_PORTS.contains(&address.port()) {
        return Err(format!(
            "refused port {}: another program owns it",
            address.port()
        ));
    }
    Ok(address.port())
}

/// Same rule as `parseEngineUrl` in the desktop app: http, and loopback or a Tailscale address.
/// A name is never looked up, so no DNS answer can move the target.
fn engine_origin(raw: &str) -> Result<String, String> {
    let bad = || "bad engine_url: use http://ADDRESS:PORT on loopback or Tailscale".to_owned();
    let rest = raw.strip_prefix("http://").ok_or_else(bad)?;
    let rest = rest.strip_suffix('/').unwrap_or(rest);
    let rest = rest.replacen("localhost", "127.0.0.1", 1);
    let address: SocketAddr = rest.parse().map_err(|_| bad())?;
    let IpAddr::V4(ip) = address.ip() else {
        return Err(bad());
    };
    let [a, b, ..] = ip.octets();
    if !ip.is_loopback() && !(a == 100 && (64..128).contains(&b)) {
        return Err(bad());
    }
    Ok(format!("http://{address}"))
}

/// The same rule as in veta-github.
fn is_repo(text: &str) -> bool {
    let plain = |b: u8| b.is_ascii_alphanumeric() || b"-_.".contains(&b);
    let good = |part: &str, most: usize| {
        (1..=most).contains(&part.len())
            && !part.starts_with('-')
            && !matches!(part, "." | "..")
            && part.bytes().all(plain)
    };
    text.split_once('/')
        .is_some_and(|(owner, name)| good(owner, 60) && good(name, 100))
}

fn is_origin(text: &str) -> bool {
    text.split_once("://").is_some_and(|(scheme, host)| {
        !scheme.is_empty()
            && !host.is_empty()
            && scheme.bytes().all(|b| b.is_ascii_lowercase())
            && host
                .bytes()
                .all(|b| matches!(b, b'a'..=b'z' | b'0'..=b'9' | b'.' | b'-' | b':' | b'[' | b']'))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with(line: &str) -> Result<Config, String> {
        let base = [
            ("engine_url", "\"http://127.0.0.1:8000\""),
            ("engine_token_file", "\"token\""),
            ("workspace_id", "\"space\""),
            ("audit_file", "\"audit\""),
            ("handover", "{ fd = 3 }"),
        ];
        let name = line.split(" = ").next().unwrap();
        let mut text = format!("{line}\n");
        for (key, value) in base.iter().filter(|(key, _)| *key != name) {
            text += &format!("{key} = {value}\n");
        }
        Config::parse(&text)
    }

    #[test]
    fn the_example_is_valid_and_the_default_address_is_fixed() {
        let example = Config::parse(include_str!("../config.example.toml")).unwrap();
        assert_eq!(example.listen.to_string(), "127.0.0.1:7820");
        assert_eq!(
            with("").unwrap().listen,
            "127.0.0.1:7820".parse().unwrap(),
            "without a listen line"
        );
        assert_eq!(with("").unwrap().ring, 10_000);
        assert_eq!(with("").unwrap().confirm_life, Duration::from_secs(120));
    }

    #[test]
    fn foreign_addresses_and_ports_are_refused() {
        for address in [
            "127.0.0.1:4740",
            "127.0.0.1:7811",
            "127.0.0.1:7815",
            "127.0.0.1:8090",
            "127.0.0.1:3100",
            "127.0.0.1:8768",
            "0.0.0.0:7820",
            "192.168.1.5:7820",
            "100.64.0.1:7820",
            "[::]:7820",
            "[::1]:7820",
            "[::ffff:127.0.0.1]:7820",
            "127.0.0.2:7820",
            "localhost:7820",
        ] {
            assert!(
                with(&format!("listen = \"{address}\"")).is_err(),
                "{address}"
            );
        }
        assert!(with("listen = \"127.0.0.1:7821\"").is_ok());
    }

    #[test]
    fn the_engine_is_on_loopback_or_tailscale() {
        for url in [
            "https://127.0.0.1:8000",
            "http://example.com:8000",
            "http://localhost.example.com:80",
            "http://10.0.0.1:8000",
            "http://100.128.0.1:8000",
            "http://user@127.0.0.1:8000",
            "http://127.0.0.1:8000/path",
            "http://127.0.0.1",
        ] {
            assert!(with(&format!("engine_url = \"{url}\"")).is_err(), "{url}");
        }
        let config = with("engine_url = \"http://localhost:8000/\"").unwrap();
        assert_eq!(config.engine_url, "http://127.0.0.1:8000");
        assert!(with("engine_url = \"http://100.64.0.9:8000\"").is_ok());
    }

    #[test]
    fn the_parts_are_checked() {
        let good = [
            "health = { db = \"/h/health.db\" }",
            "fit = { sets = \"/f/sets.db\" }",
            "github = { repos = [\"o/n\"] }",
            "github = { repos = [\"o/n\"], gh = \"/usr/bin/gh\", public = true }",
            "veta = { model = \"small:4b\" }",
            "usage_limits = [{ tool = \"codex\", limit = 5, reset = \"2026-12-21T00:00:00Z\", every_days = 7 }]",
        ];
        for line in good {
            assert!(with(line).is_ok(), "{line}: {:?}", with(line).err());
        }
        let report = |change: (&str, &str)| {
            let line = format!(
                "veta = {{ model = \"m\", report = {{ repo = \"demo\", base_sha = \"{}\", lead_harness = \"a\", \
                 harnesses = [\"a\", \"b\"], paths = [\"docs/\"], max_runs = 4, max_minutes = 30 }} }}",
                "ab".repeat(20)
            );
            with(&line.replace(change.0, change.1))
        };
        assert!(report(("", "")).is_ok(), "{:?}", report(("", "")).err());
        for change in [
            ("abab", "ABab"),
            ("\"a\", \"b\"", "\"b\""),
            ("max_runs = 4", "max_runs = 21"),
            ("max_minutes = 30", "max_minutes = 1"),
            ("[\"docs/\"]", "[]"),
        ] {
            assert!(report(change).is_err(), "{change:?}");
        }
        for line in [
            "health = { db = \"health.db\" }",
            "fit = { sets = \"sets.db\" }",
            "github = { repos = [] }",
            "github = { repos = [\"o\"] }",
            "github = { repos = [\"o/..\"] }",
            "github = { repos = [\"o/n\"], gh = \"./gh\" }",
            "veta = { model = \"m\", ollama = \"192.0.2.1:11434\" }",
            "veta = { model = \"m\", key = \"x\" }",
            "usage_limits = [{ tool = \"codex\", limit = -1, reset = \"2026-12-21T00:00:00Z\", every_days = 7 }]",
            "usage_limits = [{ tool = \"codex\", limit = 1, reset = \"monday\", every_days = 7 }]",
        ] {
            assert!(with(line).is_err(), "{line}");
        }
    }

    #[test]
    fn other_settings_are_checked() {
        assert!(with("typo = 1").is_err());
        assert!(with("ring = 5").is_err(), "not a setting");
        assert!(with("workspace_id = \"a b\"").is_err());
        assert!(with("allowed_origins = [\"*\"]").is_err());
        assert!(with("allowed_origins = [\"null\"]").is_err());
        assert!(with("allowed_origins = [\"http://127.0.0.1:5173/\"]").is_err());
        assert!(with("allowed_origins = [\"http://127.0.0.1:5173\"]").is_ok());
        assert!(with("poll_ms = 1").is_err());
        assert!(with("handover = { fd = 1 }").is_ok(), "checked at start");
    }
}
