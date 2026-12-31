//! Runs read-only review agents on one git change and trusts none of their claims.
//!
//! The repo is only read. Commands and agents work in throwaway copies of head, and every finding is
//! checked against the commit itself. This crate has no network code.
mod answer;
mod config;
mod git;
mod process;
mod report;

use std::collections::{BTreeMap, BTreeSet};
use std::ffi::OsString;
use std::fmt;
use std::fs;
use std::io;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use serde_json::json;

pub use answer::{Finding, Severity, Verdict};
pub use config::{AgentConfig, CommandConfig, Config, DEFAULT as DEFAULT_CONFIG};
pub use git::Changed;
pub use report::{
    AgentResult, CommandResult, CommandState, Dropped, Evidence, Kept, Overall, Place, Report,
};

use git::{Git, State};
use process::{End, Job, Ran, run};

const FRAME: &str = include_str!("../prompts/frame.md");

#[derive(Debug)]
pub enum Error {
    Config(String),
    Request(&'static str),
    /// The diff, a list or a file is over its limit.
    TooLarge,
    Git(String),
    Io(io::Error),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Config(why) => write!(f, "bad config: {why}"),
            Self::Request(why) => f.write_str(why),
            Self::TooLarge => f.write_str("the change is too large to review as one"),
            Self::Git(why) => write!(f, "git: {}", why.escape_debug()),
            Self::Io(err) => write!(f, "system error: {err}"),
        }
    }
}

impl std::error::Error for Error {}

impl From<io::Error> for Error {
    fn from(err: io::Error) -> Self {
        Self::Io(err)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Agent {
    Design,
    Security,
    Performance,
    Correctness,
    Accessibility,
    Truth,
}

impl Agent {
    pub const ALL: [Self; 6] = [
        Self::Design,
        Self::Security,
        Self::Performance,
        Self::Correctness,
        Self::Accessibility,
        Self::Truth,
    ];

    pub fn name(self) -> &'static str {
        match self {
            Self::Design => "design",
            Self::Security => "security",
            Self::Performance => "performance",
            Self::Correctness => "correctness",
            Self::Accessibility => "accessibility",
            Self::Truth => "truth",
        }
    }

    pub fn from_name(name: &str) -> Option<Self> {
        Self::ALL.into_iter().find(|agent| agent.name() == name)
    }

    fn task(self) -> &'static str {
        match self {
            Self::Design => include_str!("../prompts/design.md"),
            Self::Security => include_str!("../prompts/security.md"),
            Self::Performance => include_str!("../prompts/performance.md"),
            Self::Correctness => include_str!("../prompts/correctness.md"),
            Self::Accessibility => include_str!("../prompts/accessibility.md"),
            Self::Truth => include_str!("../prompts/truth.md"),
        }
    }

    /// Holds no text of the repo, not even a file name: that all stays in files.
    fn prompt(self, base: &str, head: &str) -> String {
        FRAME
            .replace("{agent}", self.name())
            .replace("{base}", base)
            .replace("{head}", head)
            .replace("{task}", self.task().trim_end())
    }
}

#[derive(Debug)]
pub struct Request {
    pub repo: PathBuf,
    /// Full commit hashes. The change is the difference between exactly these two.
    pub base: String,
    pub head: String,
    pub agents: Vec<Agent>,
    /// New or empty, and outside the repo.
    pub out: PathBuf,
}

/// What a program printed, as files: name and content.
type Files = Vec<(String, Vec<u8>)>;

/// Dropping the future kills everything it started.
/// `out/result.json` is written last: without it there is no result.
pub async fn review(request: &Request, config: &Config) -> Result<Report, Error> {
    let agents = &request.agents;
    if agents.is_empty() || (1..agents.len()).any(|i| agents[..i].contains(&agents[i])) {
        return Err(Error::Request("name each agent once, and at least one"));
    }
    let git = Git::open(&request.repo, &request.base, &request.head).await?;
    let out = check_out(&request.out, &git)?;
    let temp = fs::canonicalize(std::env::temp_dir())?;
    if git.owns(&temp) {
        return Err(Error::Request("the temp folder must be outside the repo"));
    }
    let changed = git.changed().await?;
    if changed.is_empty() {
        return Err(Error::Request("there is no change between base and head"));
    }
    let mut files = vec![(
        "diff.patch".to_string(),
        git.diff(config.max_diff_bytes).await?,
    )];
    let state = git.state().await?;
    // Nothing is created for a request that is refused.
    fs::create_dir_all(&out)?;
    let work = tempfile::Builder::new()
        .prefix("veta-review-")
        .tempdir_in(temp)?;

    let commands = run_commands(&git, config, work.path(), &mut files).await?;
    let evidence = Evidence { changed, commands };
    let about = json!({
        "base": request.base,
        "head": request.head,
        "changed": evidence.changed,
        "commands": evidence.commands,
    });
    files.push(("evidence.json".to_string(), pretty(&about)?));

    let asked = Asked {
        request,
        config,
        git: &git,
        work: work.path(),
        evidence: &files,
        changed: &evidence.changed,
        head_files: git.files().await?,
        queue: Mutex::new(agents.iter().copied().enumerate().rev().collect()),
    };
    // Three workers, so at most three agents at once.
    let (a, b, c) = tokio::try_join!(asked.work(), asked.work(), asked.work())?;
    let mut done: Vec<_> = [a, b, c].into_iter().flatten().collect();
    done.sort_by_key(|answered| answered.position);

    let (mut results, mut kept, mut printed) = (Vec::new(), Vec::new(), Vec::new());
    for answered in done {
        results.push(answered.result);
        kept.extend(answered.kept);
        printed.extend(answered.printed);
    }
    let places = report::join(kept);
    let (overall, reasons) = report::decide(&results, &evidence.commands, &places);
    let not_asked = Agent::ALL.iter().filter(|agent| !agents.contains(agent));
    let report = Report {
        overall,
        reasons,
        base: request.base.clone(),
        head: request.head.clone(),
        not_asked: not_asked.map(|agent| agent.name()).collect(),
        evidence,
        agents: results,
        places,
        // A repo that can no longer be read has changed as a whole. The review is not lost for that.
        repo_changed: changed_files(&git, &state, &git.state().await.unwrap_or_default()),
    };
    // Two runs with the same folder both found it empty: the first one to finish owns it.
    if fs::read_dir(&out)?.next().is_some() {
        return Err(Error::Request("another run has used the same out folder"));
    }
    write_files(&out.join("evidence"), &files)?;
    write_files(&out.join("agents"), &printed)?;
    fs::write(out.join("result.md"), report.markdown())?;
    let mut last = tempfile::NamedTempFile::new_in(&out)?;
    io::Write::write_all(&mut last, &pretty(&report)?)?;
    last.persist(out.join("result.json"))
        .map_err(|err| err.error)?;
    Ok(report)
}

/// The full path, when it is new or empty and writing there does not write into the repo.
fn check_out(path: &Path, git: &Git) -> Result<PathBuf, Error> {
    let path = std::path::absolute(path)?;
    if path.components().any(|part| part == Component::ParentDir) {
        return Err(Error::Request("the out folder may not contain .."));
    }
    let is_there = |path: &&Path| path.symlink_metadata().is_ok();
    let existing = path.ancestors().find(is_there).unwrap_or(Path::new("/"));
    let real = fs::canonicalize(existing)?;
    if git.owns(&real) {
        return Err(Error::Request("the out folder must be outside the repo"));
    }
    if existing == path && fs::read_dir(&path)?.next().is_some() {
        return Err(Error::Request("the out folder must be new or empty"));
    }
    let rest = path.strip_prefix(existing).unwrap_or(Path::new(""));
    Ok(real.join(rest))
}

fn changed_files(git: &Git, before: &State, after: &State) -> Vec<String> {
    let paths: BTreeSet<&PathBuf> = before.keys().chain(after.keys()).collect();
    paths
        .into_iter()
        .filter(|path| before.get(*path) != after.get(*path))
        .map(|path| git.short(path))
        .collect()
}

fn write_files(folder: &Path, files: &Files) -> Result<(), Error> {
    fs::create_dir(folder)?;
    for (name, data) in files {
        fs::write(folder.join(name), data)?;
    }
    Ok(())
}

fn pretty(value: &impl serde::Serialize) -> Result<Vec<u8>, Error> {
    let mut data = serde_json::to_vec_pretty(value).map_err(io::Error::from)?;
    data.push(b'\n');
    Ok(data)
}

fn exit_of(end: &End) -> (Option<i32>, Option<i32>) {
    match end {
        End::Exit(code) => (Some(*code), None),
        End::Signal(signal) => (None, Some(*signal)),
        End::NotStarted(_) | End::TimedOut => (None, None),
    }
}

/// All commands share one copy, so that an install step helps the later ones.
/// The copy is gone before an agent starts.
async fn run_commands(
    git: &Git,
    config: &Config,
    work: &Path,
    files: &mut Files,
) -> Result<Vec<CommandResult>, Error> {
    let root = work.join("commands");
    git.lay_out(&root, true).await?;
    let mut results = Vec::new();
    for command in &config.command {
        let mut result = CommandResult {
            name: command.name.clone(),
            state: CommandState::NotRun,
            argv: command.argv.clone(),
            exit_code: None,
            signal: None,
            seconds: None,
            required: command.required,
            output_cut: false,
            reason: None,
        };
        // The change can turn a folder into a link that leads out of the copy.
        let dir = fs::canonicalize(root.join(&command.dir)).ok();
        let Some(dir) = dir.filter(|dir| dir.starts_with(&root) && dir.is_dir()) else {
            result.reason = Some("its folder is not in the copy".into());
            results.push(result);
            continue;
        };
        let place = root.to_string_lossy();
        let argv = command.argv.iter().map(|arg| arg.replace("{work}", &place));
        let argv: Vec<OsString> = argv.map(OsString::from).collect();
        let ran = run(&Job {
            argv: &argv,
            dir: &dir,
            env: &config::environment(&command.env),
            limit: Duration::from_secs(command.timeout_seconds),
            max_bytes: command.max_output_bytes,
        })
        .await;
        (result.exit_code, result.signal) = exit_of(&ran.end);
        result.seconds = ran.seconds;
        result.output_cut = ran.stdout.cut || ran.stderr.cut;
        result.state = match ran.end {
            End::Exit(0) => CommandState::Passed,
            End::Exit(_) | End::Signal(_) => CommandState::Failed,
            End::TimedOut => CommandState::TimedOut,
            End::NotStarted(why) => {
                result.reason = Some(format!("it could not be started: {why}"));
                CommandState::NotRun
            }
        };
        if result.state != CommandState::NotRun {
            files.extend(printed(&command.name, ran));
        }
        results.push(result);
    }
    for name in config::EXPECTED_COMMANDS {
        if !results.iter().any(|result| result.name == name) {
            results.push(CommandResult {
                name: name.into(),
                state: CommandState::NotRun,
                argv: Vec::new(),
                exit_code: None,
                signal: None,
                seconds: None,
                // Whoever wrote the config left it out on purpose. It is shown, it does not decide.
                required: false,
                output_cut: false,
                reason: Some("no command is configured".into()),
            });
        }
    }
    // What cannot be deleted now goes with the whole work folder, or stays in the temp folder.
    let _ = fs::remove_dir_all(&root);
    Ok(results)
}

/// Whether a line like `head/src/main.rs: read in full` names this path. `core/Cargo.toml` does not
/// name `Cargo.toml`: the name must start a word, with only quotes or brackets before it.
/// shortcut: `my a.rs` still names `a.rs`, until agents answer with paths alone.
fn names_path(entry: &str, path: &str) -> bool {
    let opens = |c: char| "`'\"*([<".contains(c);
    let closes = |c: char| c.is_whitespace() || "`'\"*,;)]>:#!?".contains(c);
    entry.match_indices(path).any(|(at, _)| {
        let before = &entry[..at];
        // The agent sees the files below head/.
        let before = before.strip_suffix("head/").unwrap_or(before);
        let before = before.strip_suffix("./").unwrap_or(before);
        let before = before.trim_end_matches(opens);
        // A dot can also end a sentence.
        let after = entry[at + path.len()..].trim_start_matches('.');
        (before.is_empty() || before.ends_with(char::is_whitespace))
            && (after.is_empty() || after.starts_with(closes))
    })
}

fn printed(name: &str, ran: Ran) -> Files {
    vec![
        (format!("{name}.stdout.txt"), ran.stdout.bytes),
        (format!("{name}.stderr.txt"), ran.stderr.bytes),
    ]
}

struct Asked<'a> {
    request: &'a Request,
    config: &'a Config,
    git: &'a Git,
    work: &'a Path,
    evidence: &'a Files,
    changed: &'a [Changed],
    head_files: BTreeMap<String, String>,
    queue: Mutex<Vec<(usize, Agent)>>,
}

struct Answered {
    position: usize,
    result: AgentResult,
    kept: Vec<Kept>,
    printed: Files,
}

impl Asked<'_> {
    fn next(&self) -> Option<(usize, Agent)> {
        self.queue.lock().ok()?.pop()
    }

    async fn work(&self) -> Result<Vec<Answered>, Error> {
        let mut done = Vec::new();
        while let Some((position, agent)) = self.next() {
            done.push(self.ask(position, agent).await?);
        }
        Ok(done)
    }

    async fn ask(&self, position: usize, agent: Agent) -> Result<Answered, Error> {
        let Request { base, head, .. } = self.request;
        // The agent starts above the files of the change, not among them: agent tools take rules, hooks
        // and settings from the folder they start in, and the change could bring its own.
        let home = self.work.join(agent.name());
        fs::create_dir(&home)?;
        self.git.lay_out(&home.join("head"), false).await?;
        write_files(&home.join("evidence"), self.evidence)?;
        let schema = home.join("schema.json");
        fs::write(&schema, pretty(&answer::schema(agent, head))?)?;

        let config = &self.config.agent;
        let fill = |arg: &String| -> OsString {
            if arg == "{prompt}" {
                agent.prompt(base, head).into()
            } else {
                arg.replace("{schema}", &schema.to_string_lossy())
                    .replace("{work}", &home.to_string_lossy())
                    .into()
            }
        };
        let argv: Vec<OsString> = config.argv.iter().map(fill).collect();
        let ran = run(&Job {
            argv: &argv,
            dir: &home,
            env: &config::environment(&config.env),
            limit: Duration::from_secs(config.timeout_seconds),
            max_bytes: config.max_output_bytes,
        })
        .await;
        let _ = fs::remove_dir_all(&home);

        let answer = match &ran.end {
            End::Exit(0) if ran.stdout.cut => Err("the answer is too long".to_string()),
            End::Exit(0) => {
                answer::parse(&ran.stdout.bytes, agent, head).map_err(ToString::to_string)
            }
            End::Exit(code) => Err(format!("ended with exit code {code}")),
            End::Signal(signal) => Err(format!("was ended by signal {signal}")),
            End::TimedOut => Err(format!("no end after {} seconds", config.timeout_seconds)),
            End::NotStarted(why) => Err(format!("could not be started: {why}")),
        };
        let mut result = AgentResult {
            agent: agent.name(),
            reviewed: answer.is_ok(),
            reason: None,
            claimed: None,
            kept: 0,
            dropped: Vec::new(),
            checked: Vec::new(),
            not_checked: Vec::new(),
            not_named: Vec::new(),
            exit_code: exit_of(&ran.end).0,
            seconds: ran.seconds,
        };
        let mut kept = Vec::new();
        match answer {
            Err(reason) => result.reason = Some(reason),
            Ok(answer) => {
                let says_block = answer
                    .findings
                    .iter()
                    .any(|f| f.severity == Severity::Block);
                let names = |list: &[String], file: &Changed| {
                    list.iter().any(|entry| names_path(entry, &file.path))
                };
                let checked_one = self.changed.iter().any(|f| names(&answer.checked, f));
                let not_named = self.changed.iter().filter(|file| {
                    !names(&answer.checked, file) && !names(&answer.not_checked, file)
                });
                result.not_named = not_named.map(|file| file.path.clone()).collect();
                (kept, result.dropped) = self.check(agent, answer.findings).await?;
                result.kept = kept.len();
                // The form is right, but an answer like this proves no review.
                let blocks = result.dropped.iter().filter(|d| d.is_block()).count();
                result.reason = if blocks > 0 {
                    Some(format!("{blocks} of its blocks have no real place"))
                } else if answer.verdict == Verdict::Fail && !says_block {
                    Some("it said fail but named no block".into())
                } else if !checked_one {
                    Some("it named no changed file that it checked".into())
                } else {
                    None
                };
                result.reviewed = result.reason.is_none();
                result.claimed = Some(answer.verdict);
                result.checked = answer.checked;
                result.not_checked = answer.not_checked;
            }
        }
        Ok(Answered {
            position,
            result,
            kept,
            printed: printed(agent.name(), ran),
        })
    }

    /// Looks up every place in the commit. A path of an agent is only compared with the list of
    /// files, never opened.
    async fn check(
        &self,
        agent: Agent,
        findings: Vec<Finding>,
    ) -> Result<(Vec<Kept>, Vec<Dropped>), Error> {
        let (mut kept, mut dropped) = (Vec::new(), Vec::new());
        let mut texts: BTreeMap<String, Option<String>> = BTreeMap::new();
        for mut finding in findings {
            // The agent sees the files below head/.
            let names = [
                Some(finding.file.as_str()),
                finding.file.strip_prefix("head/"),
            ];
            let known = names
                .into_iter()
                .flatten()
                .find_map(|name| self.head_files.get_key_value(name));
            let Some((path, id)) = known else {
                let why = "the file does not exist at head";
                dropped.push(Dropped { why, finding });
                continue;
            };
            if !texts.contains_key(path) {
                let text = match self.git.file(id).await {
                    Ok(text) => Some(text),
                    Err(Error::TooLarge) => None,
                    Err(err) => return Err(err),
                };
                texts.insert(path.clone(), text);
            }
            let place = match texts.get(path) {
                Some(Some(text)) => answer::locate(text, finding.line, &finding.quote),
                _ => Err("the file is too large to check"),
            };
            match place {
                Err(why) => dropped.push(Dropped { why, finding }),
                Ok((first, last)) => {
                    let line = u32::try_from(first).unwrap_or(u32::MAX);
                    let claimed_line = (line != finding.line).then_some(finding.line);
                    finding.file.clone_from(path);
                    finding.line = line;
                    kept.push(Kept {
                        agent: agent.name(),
                        first,
                        last,
                        finding,
                        claimed_line,
                    });
                }
            }
        }
        Ok((kept, dropped))
    }
}
