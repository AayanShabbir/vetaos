//! Opens one draft pull request for one change request that passed the engine's checks.
//!
//! `veta-publisher CONFIG.toml REQUEST.json RESULT.json`, where the two JSON files are the unchanged
//! answers of `GET /engine/v1/requests/{id}` and `GET /engine/v1/requests/{id}/result`.
//! It pushes one new branch and opens a draft. It has no code that merges, approves, releases,
//! force-pushes or deletes.
use serde::Deserialize;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::ffi::OsStr;
use std::io::{Read, Write};
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitCode, Stdio};
use std::time::Duration;

/// Set only for the copy of this program that git starts to ask for a login. Holds a path, not the key.
const ASKPASS: &str = "VETA_PUBLISHER_ASKPASS_KEY_FILE";
/// Protected in every repository: a workflow file would run with the repository's rights on push.
const ALWAYS_PROTECTED: &str = ".github/";
/// Version and rules of the `secret-scan` job in .github/workflows/ci.yml. A test compares them.
const GITLEAKS_VERSION: &str = "8.30.1";
const GITLEAKS_RULES: &str = include_str!("../gitleaks.toml");

type Res<T> = Result<T, String>;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Config {
    /// Name of the repository in the engine (modules/repos/<repo>.toml).
    repo: String,
    /// "owner/name" on GitHub.
    slug: String,
    api: String,
    remote: String,
    base_branch: String,
    key_file: PathBuf,
    /// Absolute path of the gitleaks program.
    gitleaks: PathBuf,
    /// Files or folders. Each entry also covers everything below it, with or without a final slash.
    protected: Vec<String>,
}

#[derive(Deserialize)]
struct Request {
    request_id: String,
    kind: String,
    state: String,
    checked: bool,
    repo: String,
    base_sha: String,
    paths: Vec<String>,
    patch_sha256: Option<String>,
}

#[derive(Deserialize)]
struct Outcome {
    request_id: String,
    kind: String,
    state: String,
    checked: bool,
    patch: Option<String>,
    patch_sha256: Option<String>,
}

fn main() -> ExitCode {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let done = if let Some(key_file) = std::env::var_os(ASKPASS) {
        askpass(Path::new(&key_file), args.first().map(|a| a.as_os_str()))
    } else if let [config, request, result] = args.as_slice() {
        publish(config, request, result)
    } else {
        Err("usage: veta-publisher CONFIG.toml REQUEST.json RESULT.json".into())
    };
    match done {
        Ok(text) => {
            println!("{text}");
            ExitCode::SUCCESS
        }
        Err(why) => {
            eprintln!("veta-publisher: {why}");
            ExitCode::FAILURE
        }
    }
}

fn askpass(key_file: &Path, prompt: Option<&OsStr>) -> Res<String> {
    match prompt.and_then(OsStr::to_str) {
        Some(p) if p.starts_with("Username") => Ok("x-access-token".into()),
        Some(p) if p.starts_with("Password") => read_key(key_file),
        _ => Err("askpass: unknown question".into()),
    }
}

fn publish(config: &OsStr, request: &OsStr, result: &OsStr) -> Res<String> {
    let config: Config =
        toml::from_str(&read(config)?).map_err(|e| format!("bad_config: {}", e.message()))?;
    check_config(&config)?;
    let request: Request =
        serde_json::from_str(&read(request)?).map_err(|e| format!("bad_request: {e}"))?;
    let outcome: Outcome =
        serde_json::from_str(&read(result)?).map_err(|e| format!("bad_result: {e}"))?;
    let patch = check_request(&config, &request, &outcome)?;
    let key = read_key(&config.key_file)?;

    let git = Git::new(&config.key_file)?;
    let commit = build_commit(&git, &config, &request, patch)?;
    // the repository is public: after the push it is too late
    scan_for_secrets(&git, &config.gitleaks, &request.base_sha, &commit)?;
    let branch = format!("veta/{}", request.request_id);
    let api = Api::new(&config, &key);
    let pull = match api.find(&branch)? {
        Some(pull) => pull,
        None => {
            push_new_branch(&git, &config.remote, &branch, &commit)?;
            api.open_draft(&branch, &request)?
        }
    };
    check_pull(&pull, &commit, &config.base_branch)?;
    Ok(
        json!({"branch": branch, "number": pull["number"], "url": pull["html_url"],
        "state": pull["state"]})
        .to_string(),
    )
}

/// Every pull request passes here, found or new, so a retry cannot report what the first run refused.
fn check_pull(pull: &Value, commit: &str, base_branch: &str) -> Res<()> {
    let number = &pull["number"];
    if pull["head"]["sha"] != commit || pull["base"]["ref"] != base_branch {
        return Err(format!(
            "pull_differs: pull request {number} does not hold the checked commit on {base_branch}"
        ));
    }
    if pull["draft"] != true {
        return Err(format!(
            "not_a_draft: pull request {number} is not a draft (state {})",
            pull["state"]
        ));
    }
    Ok(())
}

fn read(path: &OsStr) -> Res<String> {
    std::fs::read_to_string(path)
        .map_err(|e| format!("cannot read {}: {e}", Path::new(path).display()))
}

fn check_config(config: &Config) -> Res<()> {
    let name = |s: &str| {
        !s.is_empty()
            && !s.starts_with(['.', '-'])
            && s.chars()
                .all(|c| c.is_ascii_alphanumeric() || "._-".contains(c))
    };
    if !config
        .slug
        .split_once('/')
        .is_some_and(|(owner, repo)| name(owner) && name(repo))
    {
        return Err("bad_config: slug must be owner/name".into());
    }
    if !name(&config.base_branch) {
        return Err("bad_config: base_branch is not a plain branch name".into());
    }
    if !safe_url(&config.api) {
        return Err(
            "bad_config: api must be https, or http on 127.0.0.1, with no login in it".into(),
        );
    }
    if !safe_url(&config.remote) && !config.remote.starts_with('/') {
        return Err("bad_config: remote must be https with no login in it, or a local path".into());
    }
    if !config.gitleaks.is_absolute() {
        return Err("bad_config: gitleaks must be an absolute path".into());
    }
    if config.protected.is_empty() {
        return Err("bad_config: protected must list at least one path".into());
    }
    if let Some(bad) = config.protected.iter().find(|e| !valid_path(e)) {
        return Err(format!(
            "bad_config: protected entry {bad:?} is not a plain relative path"
        ));
    }
    Ok(())
}

/// Same rule as `_valid_path` in engine/veta_engine/dispatch.py, and no `*`: entries are not patterns.
fn valid_path(entry: &str) -> bool {
    !entry.contains(['\\', '\0', '*'])
        && entry
            .strip_suffix('/')
            .unwrap_or(entry)
            .split('/')
            .all(|part| !matches!(part, "" | "." | ".."))
}

/// The key goes to this address, so it must be encrypted or stay on this machine.
fn safe_url(url: &str) -> bool {
    (url.starts_with("https://") || url.starts_with("http://127.0.0.1:"))
        && !url.contains(['@', '?', '#', '\\'])
        && url.chars().all(|c| c.is_ascii_graphic())
}

fn is_hex(text: &str, length: usize) -> bool {
    text.len() == length && text.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// Returns the patch when the two engine answers agree and describe a finished, checked change.
fn check_request<'a>(config: &Config, request: &Request, outcome: &'a Outcome) -> Res<&'a str> {
    if request.request_id != outcome.request_id {
        return Err("request_mismatch: the two files are about different requests".into());
    }
    if !request
        .request_id
        .strip_prefix("req-")
        .is_some_and(|id| is_hex(id, 16))
    {
        return Err("bad_request_id: not an engine request id".into());
    }
    for (kind, state, checked) in [
        (&request.kind, &request.state, request.checked),
        (&outcome.kind, &outcome.state, outcome.checked),
    ] {
        if kind != "change" || state != "done" || !checked {
            return Err("not_done: only a change that is done and checked is published".into());
        }
    }
    if request.repo != config.repo {
        return Err("wrong_repo: this publisher is set up for another repository".into());
    }
    if !is_hex(&request.base_sha, 40) {
        return Err("bad_base_sha: base_sha must be 40 lowercase hex".into());
    }
    let patch = outcome.patch.as_deref().unwrap_or_default();
    let hash = format!("{:x}", Sha256::digest(patch));
    if patch.is_empty()
        || request.patch_sha256.as_ref() != Some(&hash)
        || outcome.patch_sha256.as_ref() != Some(&hash)
    {
        return Err("patch_mismatch: the patch does not match its checked hash".into());
    }
    Ok(patch)
}

fn read_key(path: &Path) -> Res<String> {
    let fail = |why: &str| format!("key_file: {why}");
    let link = std::fs::symlink_metadata(path).map_err(|_| fail("cannot be read"))?;
    if !link.is_file() {
        return Err(fail("must be a regular file and not a link"));
    }
    let file = std::fs::File::open(path).map_err(|_| fail("cannot be read"))?;
    let open = file.metadata().map_err(|_| fail("cannot be read"))?;
    if (open.dev(), open.ino()) != (link.dev(), link.ino()) {
        return Err(fail("changed while it was opened"));
    }
    if open.mode() & 0o077 != 0 {
        return Err(fail(
            "must not be open to the group or others (use mode 0600 or 0400)",
        ));
    }
    let mut text = String::new();
    file.take(4096)
        .read_to_string(&mut text)
        .map_err(|_| fail("is not text"))?;
    let key = text.trim();
    if key.is_empty() || !key.chars().all(|c| c.is_ascii_graphic()) {
        return Err(fail("must hold one key and nothing else"));
    }
    Ok(key.to_string())
}

/// A new empty bare repository in a private temp folder. Files are never checked out.
struct Git {
    home: tempfile::TempDir,
    key_file: PathBuf,
}

impl Git {
    fn new(key_file: &Path) -> Res<Git> {
        let home = tempfile::tempdir().map_err(|e| format!("temp_dir: {e}"))?;
        // git starts the askpass program from another folder
        let key_file = std::path::absolute(key_file).map_err(|e| format!("key_file: {e}"))?;
        let git = Git { home, key_file };
        git.run(&["init", "--quiet", "--bare", "--template="], "")?;
        Ok(git)
    }

    fn run(&self, args: &[&str], input: &str) -> Res<String> {
        let fail = |why: String| format!("git_failed: git {}: {why}", args[0]);
        let me = std::env::current_exe().map_err(|e| fail(e.to_string()))?;
        let dir = self.home.path();
        let mut child = Command::new("git")
            .args(["-c", "core.hooksPath=/dev/null", "-c", "credential.helper="])
            // a redirect must not carry the login to another host
            .args([
                "-c",
                "http.followRedirects=false",
                "-c",
                "gc.auto=0",
                "-c",
                "maintenance.auto=false",
            ])
            .args([
                "-c",
                "http.lowSpeedLimit=1000",
                "-c",
                "http.lowSpeedTime=60",
            ])
            .args(args)
            .current_dir(dir)
            .env_clear()
            .env("PATH", std::env::var_os("PATH").unwrap_or_default())
            .env("HOME", dir)
            .env("LC_ALL", "C")
            .env("GIT_DIR", dir)
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("GIT_ATTR_NOSYSTEM", "1")
            .env("GIT_ALLOW_PROTOCOL", "https:http:file")
            .env("GIT_TERMINAL_PROMPT", "0")
            .env("GIT_ASKPASS", me)
            .env(ASKPASS, &self.key_file)
            .envs(["GIT_AUTHOR_NAME", "GIT_COMMITTER_NAME"].map(|k| (k, "VetaOS publisher")))
            .envs(
                ["GIT_AUTHOR_EMAIL", "GIT_COMMITTER_EMAIL"].map(|k| (k, "publisher@veta.invalid")),
            )
            // a fixed time makes the commit id the same on every run
            .envs(["GIT_AUTHOR_DATE", "GIT_COMMITTER_DATE"].map(|k| (k, "2026-01-01T00:00:00Z")))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| fail(e.to_string()))?;
        // only `apply` and `commit-tree` get input, and both read all of it before they write
        let written = child
            .stdin
            .take()
            .map(|mut pipe| pipe.write_all(input.as_bytes()));
        let out = child.wait_with_output().map_err(|e| fail(e.to_string()))?;
        if !out.status.success() {
            let said = String::from_utf8_lossy(&out.stderr);
            return Err(fail(said.trim().chars().take(400).collect()));
        }
        if let Some(Err(e)) = written {
            return Err(fail(e.to_string()));
        }
        String::from_utf8(out.stdout).map_err(|_| fail("the answer is not UTF-8".into()))
    }
}

/// Puts the patch on the exact base and returns the commit, after every changed path was checked.
fn build_commit(git: &Git, config: &Config, request: &Request, patch: &str) -> Res<String> {
    let base = request.base_sha.as_str();
    let branch = format!("+refs/heads/{}:refs/base", config.base_branch);
    git.run(
        &["fetch", "--quiet", "--no-tags", &config.remote, &branch],
        "",
    )?;
    // otherwise the pull request would also publish commits that were never on the base branch
    git.run(&["merge-base", "--is-ancestor", base, "refs/base"], "")
        .map_err(|_| {
            "base_not_on_branch: base_sha is not a commit of the base branch".to_string()
        })?;
    git.run(&["read-tree", base], "")?;
    git.run(&["apply", "--cached", "--whitespace=nowarn", "-"], patch)
        .map_err(|e| format!("patch_does_not_apply: {e}"))?;
    let tree = git.run(&["write-tree"], "")?;
    let tree = tree.trim();
    // names come from git's own comparison of the two trees, never from the patch text
    let changes = git.run(&["diff-tree", "-r", "-z", "--no-renames", base, tree], "")?;
    check_paths(&changes, &request.paths, &config.protected)?;
    // git shows no text for a binary file, so the scan below cannot see what is in it
    let sizes = git.run(
        &[
            "diff-tree",
            "-r",
            "-z",
            "--no-renames",
            "--numstat",
            "--diff-filter=d",
            base,
            tree,
        ],
        "",
    )?;
    if let Some(path) = sizes
        .split_terminator('\0')
        .find_map(|l| l.strip_prefix("-\t-\t"))
    {
        return Err(format!(
            "binary_file: {path:?} cannot be scanned for secrets"
        ));
    }
    // git looks for a NUL only in the first 8000 bytes, so a later one passes as text
    if patch
        .lines()
        .any(|l| l.starts_with('+') && l.contains('\0'))
    {
        return Err("binary_file: an added line holds a NUL byte".into());
    }
    let message = format!(
        "veta: {}\n\nPatch-SHA256: {:x}\n",
        request.request_id,
        Sha256::digest(patch)
    );
    let commit = git.run(&["commit-tree", tree, "-p", base], &message)?;
    Ok(commit.trim().to_string())
}

/// `changes` is `:oldmode newmode oldsha newsha status NUL path NUL`, repeated.
fn check_paths(changes: &str, approved: &[String], protected: &[String]) -> Res<()> {
    let mut parts = changes.split_terminator('\0');
    let mut any = false;
    while let Some(meta) = parts.next() {
        let path = parts
            .next()
            .ok_or("git_failed: diff-tree gave half an entry")?;
        any = true;
        if path.starts_with(ALWAYS_PROTECTED) || is_protected(path, protected) {
            return Err(format!("protected_path: {path:?}"));
        }
        if !in_paths(path, approved) {
            return Err(format!("out_of_scope: {path:?}"));
        }
        // shortcut: every new or changed link is refused, allow links inside the repo when one is needed
        if !matches!(meta.split(' ').nth(1), Some("000000" | "100644" | "100755")) {
            return Err(format!("bad_file_mode: {path:?} is a link or a submodule"));
        }
    }
    if any {
        Ok(())
    } else {
        Err("empty_change: the patch changes nothing".into())
    }
}

fn is_protected(path: &str, entries: &[String]) -> bool {
    entries.iter().any(|e| {
        path.strip_prefix(e.trim_end_matches('/'))
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
    })
}

/// Same rule as `path_in_scope` in runner/veta_runner/scope.py.
fn in_paths(path: &str, entries: &[String]) -> bool {
    entries.iter().any(|e| {
        if e.ends_with('/') {
            path.starts_with(e.as_str())
        } else {
            path == e
        }
    })
}

/// Runs the scan of CI on the one new commit. Anything but a clean, finished scan stops the push.
/// shortcut: `build_commit` refuses every new or changed binary file, allow named types when one is needed.
fn scan_for_secrets(git: &Git, gitleaks: &Path, base: &str, commit: &str) -> Res<()> {
    let dir = git.home.path();
    let rules = dir.join("gitleaks.toml");
    std::fs::write(&rules, GITLEAKS_RULES).map_err(|e| format!("secret_scan: {e}"))?;
    let run = |args: &[&OsStr]| {
        Command::new(gitleaks)
            .args(args)
            .current_dir(dir)
            .env_clear()
            .env("PATH", std::env::var_os("PATH").unwrap_or_default())
            .env("HOME", dir)
            .env("GIT_DIR", dir)
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .stdin(Stdio::null())
            .output()
            .map_err(|e| format!("secret_scan: cannot run gitleaks: {e}"))
    };
    let version = run(&["version".as_ref()])?;
    if !version.status.success() || version.stdout.trim_ascii() != GITLEAKS_VERSION.as_bytes() {
        return Err(format!(
            "secret_scan: gitleaks must be version {GITLEAKS_VERSION}"
        ));
    }
    let range = format!("--log-opts=-m {base}..{commit}");
    let scan = run(&[
        "git".as_ref(),
        range.as_ref(),
        "--config".as_ref(),
        rules.as_ref(),
        "--ignore-gitleaks-allow".as_ref(),
        "--redact".as_ref(),
        "--no-banner".as_ref(),
        "--exit-code".as_ref(),
        "1".as_ref(),
        ".".as_ref(),
    ])?;
    if !scan.status.success() {
        return Err(
            "secret_scan: gitleaks found a secret or could not finish, nothing was pushed".into(),
        );
    }
    Ok(())
}

fn push_new_branch(git: &Git, remote: &str, branch: &str, commit: &str) -> Res<()> {
    let name = format!("refs/heads/{branch}");
    let listed = git.run(&["ls-remote", remote, &name], "")?;
    let there = listed
        .lines()
        .filter_map(|l| l.split_once('\t'))
        .find(|(_, r)| *r == name);
    match there {
        Some((sha, _)) if sha == commit => Ok(()),
        Some(_) => Err(format!(
            "branch_differs: {branch} exists with other content"
        )),
        None => git
            .run(
                &["push", "--quiet", remote, &format!("{commit}:{name}")],
                "",
            )
            .map(drop),
    }
}

struct Api<'a> {
    agent: ureq::Agent,
    config: &'a Config,
    pulls: String,
    login: String,
}

impl<'a> Api<'a> {
    fn new(config: &'a Config, key: &str) -> Api<'a> {
        let agent = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(60)))
            .max_redirects(0)
            .http_status_as_error(false)
            .proxy(None)
            .user_agent("veta-publisher")
            .build()
            .into();
        let pulls = format!(
            "{}/repos/{}/pulls",
            config.api.trim_end_matches('/'),
            config.slug
        );
        Api {
            agent,
            config,
            pulls,
            login: format!("Bearer {key}"),
        }
    }

    /// The pull request of this branch in any state, so a closed one is not opened again.
    fn find(&self, branch: &str) -> Res<Option<Value>> {
        let owner = self.config.slug.split('/').next().unwrap_or_default();
        let answer = self
            .agent
            .get(&self.pulls)
            .query("state", "all")
            .query("head", format!("{owner}:{branch}"))
            .header("Authorization", &self.login)
            .header("Accept", "application/vnd.github+json")
            .call();
        let found = json_of(answer, 200)?;
        let list = found
            .as_array()
            .ok_or("github_refused: the list of pull requests is not a list")?;
        Ok(list.iter().find(|p| p["head"]["ref"] == branch).cloned())
    }

    /// The goal is left out on purpose: it is private text and the repository may be public.
    fn open_draft(&self, branch: &str, request: &Request) -> Res<Value> {
        let body = format!(
            "Request `{}` passed the engine's checks and review.\n\nBase: `{}`\nPatch SHA-256: `{}`\n\n\
             This is a draft. A person decides whether it is merged.",
            request.request_id,
            request.base_sha,
            request.patch_sha256.as_deref().unwrap_or_default()
        );
        let answer = self
            .agent
            .post(&self.pulls)
            .header("Authorization", &self.login)
            .header("Accept", "application/vnd.github+json")
            .send_json(
                json!({"title": format!("veta: {}", request.request_id), "head": branch,
                "base": self.config.base_branch, "body": body, "draft": true}),
            );
        match json_of(answer, 201) {
            Ok(pull) => Ok(pull),
            // another run may have opened it in the meantime
            Err(why) => self.find(branch)?.ok_or(why),
        }
    }
}

fn json_of(answer: Result<ureq::http::Response<ureq::Body>, ureq::Error>, want: u16) -> Res<Value> {
    let mut answer = answer.map_err(|e| format!("github_unreachable: {e}"))?;
    let status = answer.status().as_u16();
    if status != want {
        return Err(format!("github_refused: status {status}"));
    }
    answer
        .body_mut()
        .read_json()
        .map_err(|e| format!("github_refused: unreadable answer: {e}"))
}
