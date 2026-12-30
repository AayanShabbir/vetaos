//! Scope checks, .git snapshot and host-side patch building.
//!
//! Host git only ever reads a git folder the container never could write, with system and user config off.
use std::ffi::{OsStr, OsString};
use std::fmt;
use std::fs::{self, File};
use std::io::{ErrorKind, Read, Write};
use std::os::unix::ffi::OsStrExt;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use rustix::fs::{Mode, OFlags, open};
use sha2::{Digest, Sha256};

pub const GIT_SAFE_OPTIONS: [&str; 4] = [
    "-c",
    "core.fsmonitor=false",
    "-c",
    "core.hooksPath=/dev/null",
];
pub const MAX_SNAPSHOT_BYTES: u64 = 2 * 1024 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ScopeViolation(pub String);

impl fmt::Display for ScopeViolation {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for ScopeViolation {}

/// A failed git command (Python: ScopeError) or a refused tree or path (Python: ScopeViolation).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ScopeError {
    Violation(ScopeViolation),
    Git(String),
}

impl fmt::Display for ScopeError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ScopeError::Violation(violation) => violation.fmt(f),
            ScopeError::Git(message) => f.write_str(message),
        }
    }
}

impl std::error::Error for ScopeError {}

impl From<ScopeViolation> for ScopeError {
    fn from(violation: ScopeViolation) -> Self {
        ScopeError::Violation(violation)
    }
}

fn violation(message: impl Into<String>) -> ScopeError {
    ScopeError::Violation(ScopeViolation(message.into()))
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Entry {
    rel: Vec<u8>,
    kind: u8,
    payload: Vec<u8>,
}

/// Digest of a tree plus its per-path entries, so a changed tree can name its entries.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct Snapshot {
    digest: String,
    entries: Vec<Entry>,
}

fn hash_entries(entries: &mut [Entry]) -> String {
    entries.sort_by(|a, b| a.rel.cmp(&b.rel));
    let mut digest = Sha256::new();
    for entry in entries {
        digest.update(&entry.rel);
        digest.update(b"\0");
        digest.update([entry.kind]);
        digest.update(b"\0");
        digest.update(&entry.payload);
        digest.update(b"\0");
    }
    digest
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

fn changed_entries(before: &Snapshot, after: &Snapshot) -> Vec<String> {
    let mut names = Vec::new();
    let (mut left, mut right) = (0, 0);
    while left < before.entries.len() || right < after.entries.len() {
        let order = match (before.entries.get(left), after.entries.get(right)) {
            (Some(a), Some(b)) => a.rel.cmp(&b.rel),
            (Some(_), None) => std::cmp::Ordering::Less,
            (None, Some(_)) => std::cmp::Ordering::Greater,
            (None, None) => break,
        };
        match order {
            std::cmp::Ordering::Less => {
                names.push(String::from_utf8_lossy(&before.entries[left].rel).into_owned());
                left += 1;
            }
            std::cmp::Ordering::Greater => {
                names.push(String::from_utf8_lossy(&after.entries[right].rel).into_owned());
                right += 1;
            }
            std::cmp::Ordering::Equal => {
                let a = &before.entries[left];
                let b = &after.entries[right];
                if a.kind != b.kind || a.payload != b.payload {
                    names.push(String::from_utf8_lossy(&a.rel).into_owned());
                }
                left += 1;
                right += 1;
            }
        }
    }
    names
}

fn tree_changed_message(before: &Snapshot, after: &Snapshot) -> String {
    let names = changed_entries(before, after);
    let shown: Vec<&str> = names.iter().take(20).map(String::as_str).collect();
    if shown.is_empty() {
        return "git tree changed".into();
    }
    let mut message = format!("git tree changed: {}", shown.join(", "));
    if names.len() > 20 {
        message.push_str(&format!(" (+{} more)", names.len() - 20));
    }
    message
}

fn os_message(error: &std::io::Error) -> String {
    let text = error.to_string();
    text.split(" (os error ")
        .next()
        .unwrap_or(&text)
        .to_string()
}

fn walk_snapshot(
    directory: &Path,
    rel_dir: &[u8],
    entries: &mut Vec<Entry>,
    total: &mut u64,
) -> Result<(), ScopeViolation> {
    let iterator = fs::read_dir(directory).map_err(|exc| {
        ScopeViolation(format!("cannot list snapshot folder: {}", os_message(&exc)))
    })?;
    let mut names: Vec<OsString> = iterator
        .map(|entry| {
            entry.map(|entry| entry.file_name()).map_err(|exc| {
                ScopeViolation(format!("cannot list snapshot folder: {}", os_message(&exc)))
            })
        })
        .collect::<Result<Vec<_>, _>>()?;
    names.sort();
    for name in names {
        let path = directory.join(&name);
        let mut rel = rel_dir.to_vec();
        if !rel.is_empty() {
            rel.push(b'/');
        }
        rel.extend_from_slice(name.as_bytes());
        let rel_text = String::from_utf8_lossy(&rel);
        let info = fs::symlink_metadata(&path).map_err(|exc| {
            ScopeViolation(format!("cannot lstat {rel_text}: {}", os_message(&exc)))
        })?;
        let file_type = info.file_type();
        // git status refreshes this index after the work tree is made writable; host git reads git-host only.
        if rel_dir.is_empty() && name == OsStr::new("index") && file_type.is_file() {
            continue;
        }
        if file_type.is_symlink() {
            let target = fs::read_link(&path).map_err(|exc| {
                ScopeViolation(format!("cannot read link {rel_text}: {}", os_message(&exc)))
            })?;
            entries.push(Entry {
                rel,
                kind: b'l',
                payload: target.as_os_str().as_bytes().to_vec(),
            });
        } else if file_type.is_dir() {
            entries.push(Entry {
                rel: rel.clone(),
                kind: b'd',
                payload: Vec::new(),
            });
            walk_snapshot(&path, &rel, entries, total)?;
        } else if file_type.is_file() {
            let flags = OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC;
            let fd = open(&path, flags, Mode::empty())
                .map_err(|exc| ScopeViolation(format!("cannot open {rel_text}: {exc}")))?;
            let mut file = File::from(fd);
            let meta = file.metadata().map_err(|exc| {
                ScopeViolation(format!("cannot open {rel_text}: {}", os_message(&exc)))
            })?;
            if !meta.is_file() {
                return Err(ScopeViolation(format!("not a regular file: {rel_text}")));
            }
            let mut digest = Sha256::new();
            let mut buffer = [0u8; 65536];
            loop {
                let read = file.read(&mut buffer).map_err(|exc| {
                    ScopeViolation(format!("cannot read {rel_text}: {}", os_message(&exc)))
                })?;
                if read == 0 {
                    break;
                }
                *total += read as u64;
                if *total > MAX_SNAPSHOT_BYTES {
                    return Err(ScopeViolation("snapshot exceeds its size limit".into()));
                }
                digest.update(&buffer[..read]);
            }
            entries.push(Entry {
                rel,
                kind: b'f',
                payload: digest.finalize().to_vec(),
            });
        }
    }
    Ok(())
}

/// sha256 over the sorted relative paths and contents of a directory tree.
/// Uses lstat only, reads regular files with O_NOFOLLOW|O_NONBLOCK and bounds the total read.
pub fn snapshot_tree(root: &Path) -> Result<Snapshot, ScopeViolation> {
    let info = fs::symlink_metadata(root).map_err(|exc| {
        ScopeViolation(format!("cannot stat snapshot root: {}", os_message(&exc)))
    })?;
    if !info.file_type().is_dir() {
        return Err(ScopeViolation("snapshot root is not a folder".into()));
    }
    let mut entries = Vec::new();
    let mut total = 0u64;
    walk_snapshot(root, &[], &mut entries, &mut total)?;
    let digest = hash_entries(&mut entries);
    Ok(Snapshot { digest, entries })
}

/// Refuse special files and .git entries below the top-level .git folder, by lstat only.
pub fn precheck_tree(work_dir: &Path) -> Result<(), ScopeViolation> {
    let root = std::path::absolute(work_dir)
        .map_err(|exc| ScopeViolation(format!("cannot resolve work tree: {}", os_message(&exc))))?;
    let top_git = root.join(".git");
    let mut stack: Vec<(PathBuf, Vec<u8>)> = vec![(root.clone(), Vec::new())];
    while let Some((directory, rel_dir)) = stack.pop() {
        let iterator = fs::read_dir(&directory).map_err(|exc| {
            ScopeViolation(format!("cannot list work tree: {}", os_message(&exc)))
        })?;
        let mut names: Vec<OsString> = iterator
            .map(|entry| {
                entry.map(|entry| entry.file_name()).map_err(|exc| {
                    ScopeViolation(format!("cannot list work tree: {}", os_message(&exc)))
                })
            })
            .collect::<Result<Vec<_>, _>>()?;
        names.sort();
        for name in names {
            let path = directory.join(&name);
            let mut rel = rel_dir.clone();
            if !rel.is_empty() {
                rel.push(b'/');
            }
            rel.extend_from_slice(name.as_bytes());
            let rel_text = String::from_utf8_lossy(&rel);
            // Paths are compared as text from here on. A lossy name would miss the size check and
            // collide with others in the test restore, so such a tree is refused.
            if name.to_str().is_none() {
                return Err(ScopeViolation(format!(
                    "file name is not UTF-8: {rel_text}"
                )));
            }
            let info = fs::symlink_metadata(&path).map_err(|exc| {
                ScopeViolation(format!("cannot lstat {rel_text}: {}", os_message(&exc)))
            })?;
            let file_type = info.file_type();
            if name == OsStr::new(".git") && (path != top_git || !file_type.is_dir()) {
                return Err(ScopeViolation(format!(
                    ".git entry below the top level: {rel_text}"
                )));
            }
            if file_type.is_dir() {
                stack.push((path, rel));
            } else if !(file_type.is_file() || file_type.is_symlink()) {
                return Err(ScopeViolation(format!(
                    "special file in work tree: {rel_text}"
                )));
            }
        }
    }
    Ok(())
}

pub fn path_in_scope<S: AsRef<str>>(path: &str, paths: &[S]) -> bool {
    for entry in paths {
        let entry = entry.as_ref();
        if entry.ends_with('/') {
            if path.starts_with(entry) {
                return true;
            }
        } else if path == entry {
            return true;
        }
    }
    false
}

pub fn parse_porcelain_z(raw: &[u8]) -> Vec<String> {
    let tokens: Vec<&[u8]> = raw.split(|byte| *byte == 0).collect();
    let mut paths = Vec::new();
    let mut index = 0;
    while index < tokens.len() {
        let token = tokens[index];
        index += 1;
        if token.is_empty() {
            continue;
        }
        let status = &token[..token.len().min(2)];
        let path = if token.len() > 3 {
            String::from_utf8_lossy(&token[3..]).into_owned()
        } else {
            String::new()
        };
        if !path.is_empty() {
            paths.push(path);
        }
        if (status.contains(&b'R') || status.contains(&b'C')) && index < tokens.len() {
            let other = tokens[index];
            index += 1;
            if !other.is_empty() {
                paths.push(String::from_utf8_lossy(other).into_owned());
            }
        }
    }
    paths
}

fn normalize_lexical(path: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for component in path.components() {
        match component {
            Component::CurDir => {}
            Component::ParentDir => {
                out.pop();
            }
            other => out.push(other.as_os_str()),
        }
    }
    out
}

const MAX_SYMLINK_HOPS: usize = 40;

/// os.path.realpath with a hop bound: follow every link in a dangling chain.
fn real_path(path: &Path) -> PathBuf {
    real_path_bounded(path, MAX_SYMLINK_HOPS)
}

fn real_path_bounded(path: &Path, budget: usize) -> PathBuf {
    if let Ok(real) = fs::canonicalize(path) {
        return real;
    }
    if budget == 0 {
        return normalize_lexical(path);
    }
    if let Ok(target) = fs::read_link(path) {
        let base = match path.parent() {
            Some(parent) if !parent.as_os_str().is_empty() => real_path_bounded(parent, budget - 1),
            _ => PathBuf::new(),
        };
        let joined = if target.is_absolute() {
            target
        } else {
            base.join(target)
        };
        return real_path_bounded(&joined, budget - 1);
    }
    match (path.parent(), path.file_name()) {
        (Some(parent), Some(name)) if !parent.as_os_str().is_empty() => {
            real_path_bounded(parent, budget).join(name)
        }
        _ => normalize_lexical(path),
    }
}

fn walk_links(directory: &Path, work_real: &Path, escaping: &mut Vec<String>) {
    let Ok(iterator) = fs::read_dir(directory) else {
        return;
    };
    let mut paths: Vec<PathBuf> = iterator.flatten().map(|entry| entry.path()).collect();
    paths.sort();
    for path in paths {
        let name = path.file_name();
        if directory == work_real && name == Some(OsStr::new(".git")) {
            continue;
        }
        let Ok(info) = fs::symlink_metadata(&path) else {
            continue;
        };
        let file_type = info.file_type();
        if file_type.is_symlink() {
            let target = real_path(&path);
            if target != work_real
                && !target.starts_with(work_real)
                && let Ok(rel) = path.strip_prefix(work_real)
            {
                escaping.push(rel.to_string_lossy().into_owned());
            }
        } else if file_type.is_dir() {
            walk_links(&path, work_real, escaping);
        }
    }
}

pub fn find_escaping_symlinks(work_dir: &Path) -> Vec<String> {
    let work_real = fs::canonicalize(work_dir).unwrap_or_else(|_| {
        std::path::absolute(work_dir).unwrap_or_else(|_| work_dir.to_path_buf())
    });
    let mut escaping = Vec::new();
    walk_links(&work_real, &work_real, &mut escaping);
    escaping.sort();
    escaping
}

struct GitEnv {
    empty: tempfile::TempDir,
}

impl GitEnv {
    fn new() -> Result<Self, ScopeError> {
        tempfile::Builder::new()
            .prefix("veta-git-empty-")
            .tempdir()
            .map(|empty| GitEnv { empty })
            .map_err(|exc| ScopeError::Git(format!("cannot make a git environment: {exc}")))
    }

    fn apply(&self, command: &mut Command, extra: &[(&str, &OsStr)]) {
        for name in [
            "GIT_DIR",
            "GIT_WORK_TREE",
            "GIT_INDEX_FILE",
            "GIT_CONFIG_SYSTEM",
        ] {
            command.env_remove(name);
        }
        command
            .env("GIT_CONFIG_NOSYSTEM", "1")
            .env("GIT_CONFIG_GLOBAL", "/dev/null")
            .env("HOME", self.empty.path())
            .env("XDG_CONFIG_HOME", self.empty.path())
            .env("GIT_OPTIONAL_LOCKS", "0")
            .env("GIT_TERMINAL_PROMPT", "0");
        for (name, value) in extra {
            command.env(name, value);
        }
    }
}

pub fn git_safe_command(
    args: &[&str],
    work_dir: Option<&Path>,
    git_dir: Option<&Path>,
) -> Vec<OsString> {
    let mut command: Vec<OsString> = Vec::new();
    command.push("git".into());
    for option in GIT_SAFE_OPTIONS {
        command.push(option.into());
    }
    if let Some(work) = work_dir {
        let tree = git_dir
            .map(Path::to_path_buf)
            .unwrap_or_else(|| work.join(".git"));
        let mut git_arg = OsString::from("--git-dir=");
        git_arg.push(tree);
        command.push(git_arg);
        let mut work_arg = OsString::from("--work-tree=");
        work_arg.push(work);
        command.push(work_arg);
    }
    for arg in args {
        command.push(OsString::from(arg));
    }
    command
}

fn spawn_drain<R: Read + Send + 'static>(stream: Option<R>) -> std::thread::JoinHandle<Vec<u8>> {
    std::thread::spawn(move || {
        let mut buffer = Vec::new();
        if let Some(mut stream) = stream {
            let _ = stream.read_to_end(&mut buffer);
        }
        buffer
    })
}

fn spawn_feed(
    mut stream: Option<std::process::ChildStdin>,
    data: Vec<u8>,
) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        if let Some(stream) = stream.as_mut() {
            let _ = stream.write_all(&data);
        }
    })
}

fn run_captured(
    command: &[OsString],
    env: &GitEnv,
    cwd: Option<&Path>,
    extra: &[(&str, &OsStr)],
    stdin_data: Option<&[u8]>,
    timeout_s: u64,
) -> Result<(i32, Vec<u8>, Vec<u8>), String> {
    let mut child_command = Command::new(&command[0]);
    child_command.args(&command[1..]);
    if let Some(directory) = cwd {
        child_command.current_dir(directory);
    }
    env.apply(&mut child_command, extra);
    child_command
        .stdin(if stdin_data.is_some() {
            Stdio::piped()
        } else {
            Stdio::null()
        })
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    let mut child = child_command
        .spawn()
        .map_err(|exc| format!("cannot start git: {exc}"))?;
    let stdin = child.stdin.take();
    let feed_thread = stdin_data.map(|data| spawn_feed(stdin, data.to_vec()));
    let stdout = child.stdout.take();
    let stderr = child.stderr.take();
    let out_thread = spawn_drain(stdout);
    let err_thread = spawn_drain(stderr);
    let deadline = Instant::now() + Duration::from_secs(timeout_s);
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status,
            Ok(None) => {
                if Instant::now() >= deadline {
                    let _ = child.kill();
                    let _ = child.wait();
                    if let Some(thread) = feed_thread {
                        let _ = thread.join();
                    }
                    let _ = out_thread.join();
                    let _ = err_thread.join();
                    return Err(format!("timed out after {timeout_s}s"));
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            Err(exc) => {
                let _ = child.kill();
                let _ = child.wait();
                if let Some(thread) = feed_thread {
                    let _ = thread.join();
                }
                return Err(format!("cannot wait for git: {exc}"));
            }
        }
    };
    if let Some(thread) = feed_thread {
        let _ = thread.join();
    }
    let stdout = out_thread.join().unwrap_or_default();
    let stderr = err_thread.join().unwrap_or_default();
    Ok((status.code().unwrap_or(-1), stdout, stderr))
}

pub(crate) fn git_capture(
    args: &[&str],
    work_dir: Option<&Path>,
    git_dir: Option<&Path>,
    cwd: Option<&Path>,
    extra: &[(&str, &OsStr)],
    stdin_data: Option<&[u8]>,
    timeout_s: u64,
) -> Result<(i32, Vec<u8>, Vec<u8>), String> {
    let env = GitEnv::new().map_err(|exc| exc.to_string())?;
    let command = git_safe_command(args, work_dir, git_dir);
    run_captured(&command, &env, cwd, extra, stdin_data, timeout_s)
}

fn detail(bytes: &[u8]) -> String {
    String::from_utf8_lossy(bytes)
        .trim()
        .chars()
        .take(400)
        .collect()
}

pub fn git_status_paths(
    work_dir: &Path,
    git_dir: Option<&Path>,
) -> Result<Vec<String>, ScopeError> {
    let command = git_safe_command(
        &["status", "--porcelain", "-z", "--untracked-files=all"],
        Some(work_dir),
        git_dir,
    );
    let env = GitEnv::new()?;
    let (code, stdout, stderr) = run_captured(&command, &env, None, &[], None, 60)
        .map_err(|why| ScopeError::Git(format!("git status failed: {why}")))?;
    if code != 0 {
        return Err(ScopeError::Git(format!(
            "git status failed: {}",
            detail(&stderr)
        )));
    }
    Ok(parse_porcelain_z(&stdout))
}

pub fn check_scope(
    work_dir: &Path,
    paths: &[String],
    snapshot_before: &Snapshot,
    git_dir: Option<&Path>,
) -> Result<(), ScopeError> {
    precheck_tree(work_dir)?;
    let after = snapshot_tree(&work_dir.join(".git"))?;
    if &after != snapshot_before {
        return Err(violation(tree_changed_message(snapshot_before, &after)));
    }
    let escaping = find_escaping_symlinks(work_dir);
    if let Some(first) = escaping.first() {
        return Err(violation(format!("symlink escapes the work dir: {first}")));
    }
    let git_tree = git_dir
        .map(Path::to_path_buf)
        .unwrap_or_else(|| work_dir.join(".git"));
    for changed in git_status_paths(work_dir, Some(&git_tree))? {
        if !path_in_scope(&changed, paths) {
            return Err(violation(format!("path outside scope: {changed}")));
        }
    }
    Ok(())
}

/// The first changed regular file in the work tree larger than `limit_bytes`.
pub fn changed_file_over(
    work_dir: &Path,
    limit_bytes: u64,
    git_dir: Option<&Path>,
) -> Result<Option<String>, ScopeError> {
    for changed in git_status_paths(work_dir, git_dir)? {
        let path = work_dir.join(&changed);
        let Ok(info) = fs::symlink_metadata(&path) else {
            continue;
        };
        if info.file_type().is_file() && info.len() > limit_bytes {
            return Ok(Some(changed));
        }
    }
    Ok(None)
}

fn git_with_index(
    args: &[&str],
    work_dir: &Path,
    index_path: &Path,
    git_dir: Option<&Path>,
) -> Result<Vec<u8>, ScopeError> {
    let extra = [("GIT_INDEX_FILE", index_path.as_os_str())];
    let (code, stdout, stderr) =
        git_capture(args, Some(work_dir), git_dir, None, &extra, None, 120)
            .map_err(|why| ScopeError::Git(format!("git {} failed: {why}", args.join(" "))))?;
    if code != 0 {
        return Err(ScopeError::Git(format!(
            "git {} failed: {}",
            args.join(" "),
            detail(&stderr)
        )));
    }
    Ok(stdout)
}

pub fn build_patch(
    work_dir: &Path,
    index_path: &Path,
    git_dir: Option<&Path>,
) -> Result<Vec<u8>, ScopeError> {
    precheck_tree(work_dir)?;
    match fs::remove_file(index_path) {
        Ok(()) => {}
        Err(exc) if exc.kind() == ErrorKind::NotFound => {}
        Err(exc) => {
            return Err(ScopeError::Git(format!(
                "cannot remove git index {}: {exc}",
                index_path.display()
            )));
        }
    }
    let commands: [&[&str]; 3] = [
        &["read-tree", "HEAD"],
        &["add", "-A"],
        &["diff", "--cached", "--binary", "--full-index", "HEAD"],
    ];
    let mut result = Vec::new();
    for command_args in commands {
        result = git_with_index(command_args, work_dir, index_path, git_dir)?;
    }
    Ok(result)
}

/// Whether a value is in the patch that build_patch just made at `index_path`, or in a file it changes.
///
/// A binary patch packs the bytes, so git also prints the old and the new side of each file, whole and as they are.
pub fn change_holds_value(
    work_dir: &Path,
    index_path: &Path,
    patch: &[u8],
    values: &[String],
    git_dir: Option<&Path>,
) -> Result<bool, ScopeError> {
    if patch.is_empty() || values.iter().all(String::is_empty) {
        return Ok(false);
    }
    let sides = git_with_index(
        &[
            "diff",
            "--cached",
            "--text",
            "--no-renames",
            "--unified=1000000000",
            "HEAD",
        ],
        work_dir,
        index_path,
        git_dir,
    )?;
    let holds = |data: &[u8], value: &str| data.windows(value.len()).any(|w| w == value.as_bytes());
    Ok(values
        .iter()
        .filter(|value| !value.is_empty())
        .any(|value| holds(patch, value) || holds(&sides, value)))
}
