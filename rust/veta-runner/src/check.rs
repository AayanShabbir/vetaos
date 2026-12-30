//! Check-run helpers: base config, tests restore, JUnit results, report and outcome mapping.
//! Mirrors runner/veta_runner/check.py.
use std::collections::{BTreeMap, BTreeSet};
use std::ffi::CString;
use std::fmt;
use std::fs::{self, File};
use std::io::{ErrorKind, Read, Write};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::{MetadataExt, PermissionsExt};
use std::path::{Path, PathBuf};

use rustix::fd::OwnedFd;
use rustix::fs::{Mode, OFlags, open, openat};
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::config::{has_digest, py_repr};
use crate::scope::git_capture;

pub const MAX_JUNIT_BYTES: usize = 1024 * 1024;
const MAX_XML_DEPTH: usize = 64;
pub const MAX_REPORT_BYTES: usize = 262144;
pub const REPORT_NAME: &str = "report.json";
pub const USAGE_NAME: &str = "usage.json";
pub const MAX_USAGE_BYTES: usize = 4096;
pub const CHECK_BASE_DIR: &str = "check-base";
pub const MAX_CHECK_BASE_BYTES: usize = 1024 * 1024;
pub const COMMAND_TIMES_NAME: &str = "veta-command-times";
pub const MAX_COMMAND_TIMES_BYTES: usize = 4096;
const MAX_COMMAND_TIMES: usize = 1024;
pub const MAX_REPORT_NAMES: usize = 200;
pub const MAX_REPORT_NAME_CHARS: usize = 300;
pub const COMPARE_CHUNK: usize = 65536;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CheckError(pub String);

impl fmt::Display for CheckError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for CheckError {}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UnsafeFileError(pub String);

impl fmt::Display for UnsafeFileError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for UnsafeFileError {}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CheckConfig {
    pub image: String,
    pub commands: Vec<String>,
    pub results: Vec<String>,
    pub tests: Vec<String>,
    pub untested: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct JUnitSummary {
    pub passing: BTreeSet<String>,
    pub failing: Vec<String>,
    pub total: usize,
    pub missing: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RestoreDiff {
    pub added: Vec<String>,
    pub modified: Vec<String>,
    pub deleted: Vec<String>,
}

fn sha256_hex(bytes: &[u8]) -> String {
    Sha256::digest(bytes)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

// ------------------------------------------------------------------ config

fn valid_result_path(value: &str) -> bool {
    if !value.starts_with("/results/") || value.contains('\0') || value.contains("//") {
        return false;
    }
    let raw: Vec<&str> = value.split('/').skip(1).collect();
    if raw.len() < 2 || raw[0] != "results" {
        return false;
    }
    !raw.iter()
        .any(|part| part.is_empty() || *part == "." || *part == "..")
}

fn valid_tests_entry(value: &str) -> bool {
    if value.is_empty() || value.starts_with('/') || value.contains('\0') {
        return false;
    }
    if value.contains(['*', '?', '[']) {
        let Some(name) = value.strip_prefix("**/") else {
            return false;
        };
        return !name.is_empty()
            && !name.contains('/')
            && !name.contains(['*', '?', '['])
            && name != "."
            && name != "..";
    }
    let trimmed = value.trim_end_matches('/');
    !trimmed.is_empty()
        && !trimmed
            .split('/')
            .any(|part| part.is_empty() || part == "." || part == "..")
}

pub fn parse_check_config(raw: &[u8]) -> Result<CheckConfig, CheckError> {
    let text = std::str::from_utf8(raw)
        .map_err(|exc| CheckError(format!("invalid check config: {exc}")))?;
    let data = toml::from_str::<toml::Table>(text)
        .map_err(|exc| CheckError(format!("invalid check config: {exc}")))?;
    let check = data
        .get("check")
        .and_then(toml::Value::as_table)
        .ok_or_else(|| CheckError("check config has no [check] table".into()))?;
    let image = match check.get("image") {
        Some(toml::Value::String(image)) if has_digest(image) => image.clone(),
        _ => {
            return Err(CheckError(
                "check config image must be a digest (sha256:<64 hex>)".into(),
            ));
        }
    };
    let commands = match check.get("commands") {
        Some(toml::Value::Array(items))
            if !items.is_empty()
                && items.iter().all(
                    |item| matches!(item, toml::Value::String(text) if !text.trim().is_empty()),
                ) =>
        {
            items
                .iter()
                .filter_map(|item| item.as_str().map(str::to_owned))
                .collect()
        }
        _ => {
            return Err(CheckError(
                "check config commands must be a non-empty list of strings".into(),
            ));
        }
    };
    let results = match check.get("results") {
        Some(toml::Value::Array(items))
            if !items.is_empty()
                && items.iter().all(
                    |item| matches!(item, toml::Value::String(text) if valid_result_path(text)),
                ) =>
        {
            items
                .iter()
                .filter_map(|item| item.as_str().map(str::to_owned))
                .collect()
        }
        _ => {
            return Err(CheckError(
                "check config results must be a non-empty list of paths under /results".into(),
            ));
        }
    };
    let tests = match check.get("tests") {
        Some(toml::Value::Array(items))
            if items.iter().all(
                |item| matches!(item, toml::Value::String(text) if valid_tests_entry(text)),
            ) =>
        {
            items
                .iter()
                .filter_map(|item| item.as_str().map(str::to_owned))
                .collect()
        }
        _ => {
            return Err(CheckError(
                "check config tests must be a list of relative paths".into(),
            ));
        }
    };
    let untested = match check.get("untested") {
        None => Vec::new(),
        Some(toml::Value::Array(items))
            if items.iter().all(
                |item| matches!(item, toml::Value::String(text) if valid_tests_entry(text)),
            ) =>
        {
            items
                .iter()
                .filter_map(|item| item.as_str().map(str::to_owned))
                .collect()
        }
        Some(_) => {
            return Err(CheckError(
                "check config untested must be a list of relative paths".into(),
            ));
        }
    };
    Ok(CheckConfig {
        image,
        commands,
        results,
        tests,
        untested,
    })
}

pub fn join_commands(commands: &[String]) -> String {
    let mut script = String::from("rc=0\n");
    for (index, command) in commands.iter().enumerate() {
        script.push_str(&format!(
            "start=$(date +%s)\n(\n{command}\n) || rc=1\nend=$(date +%s)\n\
             {{ printf '%s %s\\n' {} $((end-start)) >> /results/{COMMAND_TIMES_NAME}; }} 2>/dev/null || :\n",
            index + 1
        ));
    }
    script.push_str("exit $rc");
    script
}

/// Command seconds written by the untrusted check shell: one `index seconds` line per finished command.
pub fn parse_command_times(data: &[u8]) -> Vec<(usize, i64)> {
    let Ok(text) = std::str::from_utf8(data) else {
        return Vec::new();
    };
    if text.is_empty() {
        return Vec::new();
    }
    let number = |text: &str, digits: usize| {
        let plain = text.len() <= digits && text.bytes().all(|byte| byte.is_ascii_digit());
        plain.then(|| text.parse::<i64>().ok()).flatten()
    };
    // One bad line makes the whole file untrusted, as in the Python runner.
    text.strip_suffix('\n')
        .unwrap_or(text)
        .split('\n')
        .map(|line| {
            let (index, seconds) = line.split_once(' ')?;
            let index = number(index, 4)? as usize;
            let seconds = number(seconds, 18)?;
            (1..=MAX_COMMAND_TIMES)
                .contains(&index)
                .then_some((index, seconds))
        })
        .collect::<Option<Vec<_>>>()
        .unwrap_or_default()
}

pub fn read_command_times(results_dir: &Path) -> Vec<(usize, i64)> {
    match read_regular_file(results_dir, COMMAND_TIMES_NAME, MAX_COMMAND_TIMES_BYTES) {
        Ok(data) => parse_command_times(&data),
        Err(_) => Vec::new(),
    }
}

pub fn read_base_config(
    repo: &str,
    base_sha: &str,
    git_host: &Path,
    work_dir: &Path,
) -> Result<(CheckConfig, String), CheckError> {
    if repo.is_empty() || repo.contains(['/', '\\']) || repo == "." || repo == ".." {
        return Err(CheckError(format!("invalid repo name {}", py_repr(repo))));
    }
    let spec = format!("{base_sha}:modules/repos/{repo}.toml");
    let (code, stdout, stderr) = git_capture(
        &["show", &spec],
        Some(work_dir),
        Some(git_host),
        None,
        &[],
        None,
        60,
    )
    .map_err(|why| {
        CheckError(format!(
            "cannot read modules/repos/{repo}.toml at {base_sha}: {why}"
        ))
    })?;
    if code != 0 {
        let detail: String = String::from_utf8_lossy(&stderr)
            .trim()
            .chars()
            .take(400)
            .collect();
        return Err(CheckError(format!(
            "cannot read modules/repos/{repo}.toml at {base_sha}: {detail}"
        )));
    }
    let config = parse_check_config(&stdout)?;
    let sha = sha256_hex(&stdout);
    Ok((config, sha))
}

// ------------------------------------------------------------------ tests matching and restore

pub fn matches_tests(rel: &str, tests: &[String]) -> bool {
    for entry in tests {
        if entry.ends_with('/') {
            if rel.starts_with(entry.as_str()) {
                return true;
            }
        } else if let Some(name) = entry.strip_prefix("**/") {
            if rel == name || rel.ends_with(&format!("/{name}")) {
                return true;
            }
        } else if rel == entry {
            return true;
        }
    }
    false
}

/// Changed paths in a node_modules folder at any depth.
pub fn installed_package_paths(changed: &[String]) -> Vec<String> {
    changed
        .iter()
        .filter(|rel| rel.split('/').any(|part| part == "node_modules"))
        .cloned()
        .collect()
}

fn safe_parts(rel: &str) -> Result<Vec<&str>, CheckError> {
    if rel.is_empty() || rel.contains('\0') || rel.starts_with('/') {
        return Err(CheckError(format!(
            "unsafe path in patch: {}",
            py_repr(rel)
        )));
    }
    let raw: Vec<&str> = rel.split('/').collect();
    if raw
        .iter()
        .any(|part| part.is_empty() || *part == "." || *part == "..")
    {
        return Err(CheckError(format!(
            "unsafe path in patch: {}",
            py_repr(rel)
        )));
    }
    Ok(raw)
}

pub fn apply_patch(work: &Path, patch_text: &str) -> Result<(), CheckError> {
    if patch_text.is_empty() {
        return Ok(());
    }
    let resolved = fs::canonicalize(work)
        .unwrap_or_else(|_| std::path::absolute(work).unwrap_or_else(|_| work.to_path_buf()));
    let ceiling = resolved
        .parent()
        .map(|parent| parent.as_os_str().to_os_string())
        .unwrap_or_default();
    let (code, _stdout, stderr) = git_capture(
        &["--literal-pathspecs", "apply"],
        None,
        None,
        Some(work),
        &[("GIT_CEILING_DIRECTORIES", ceiling.as_os_str())],
        Some(patch_text.as_bytes()),
        120,
    )
    .map_err(|why| CheckError(format!("git apply failed: {why}")))?;
    if code != 0 {
        let detail: String = String::from_utf8_lossy(&stderr)
            .trim()
            .chars()
            .take(400)
            .collect();
        return Err(CheckError(format!("git apply failed: {detail}")));
    }
    Ok(())
}

fn ls_tree_paths(work: &Path, git_host: &Path, base_sha: &str) -> Result<Vec<String>, CheckError> {
    let (code, stdout, stderr) = git_capture(
        &[
            "--literal-pathspecs",
            "ls-tree",
            "-r",
            "-z",
            "--name-only",
            base_sha,
        ],
        Some(work),
        Some(git_host),
        None,
        &[],
        None,
        60,
    )
    .map_err(|why| CheckError(format!("git ls-tree failed: {why}")))?;
    if code != 0 {
        let detail: String = String::from_utf8_lossy(&stderr)
            .trim()
            .chars()
            .take(400)
            .collect();
        return Err(CheckError(format!("git ls-tree failed: {detail}")));
    }
    let mut paths = Vec::new();
    for raw in stdout.split(|byte| *byte == 0) {
        if !raw.is_empty() {
            paths.push(String::from_utf8_lossy(raw).into_owned());
        }
    }
    Ok(paths)
}

fn archive_base(
    work: &Path,
    git_host: &Path,
    base_sha: &str,
    paths: &[String],
) -> Result<Vec<u8>, CheckError> {
    if paths.is_empty() {
        return Ok(Vec::new());
    }
    let mut args = vec![
        "--literal-pathspecs",
        "archive",
        "--format=tar",
        base_sha,
        "--",
    ];
    args.extend(paths.iter().map(String::as_str));
    let (code, stdout, stderr) =
        git_capture(&args, Some(work), Some(git_host), None, &[], None, 120)
            .map_err(|why| CheckError(format!("git archive failed: {why}")))?;
    if code != 0 {
        let detail: String = String::from_utf8_lossy(&stderr)
            .trim()
            .chars()
            .take(400)
            .collect();
        return Err(CheckError(format!("git archive failed: {detail}")));
    }
    Ok(stdout)
}

fn walk_tree(root: &Path) -> Result<BTreeMap<String, PathBuf>, CheckError> {
    let mut files = BTreeMap::new();
    if root.exists() {
        visit_tree(root, "", &mut files)?;
    }
    Ok(files)
}

fn visit_tree(
    directory: &Path,
    prefix: &str,
    files: &mut BTreeMap<String, PathBuf>,
) -> Result<(), CheckError> {
    let label = if prefix.is_empty() { "." } else { prefix };
    let iterator =
        fs::read_dir(directory).map_err(|exc| CheckError(format!("cannot list {label}: {exc}")))?;
    let mut entries: Vec<(std::ffi::OsString, PathBuf)> = iterator
        .map(|entry| {
            entry
                .map(|entry| (entry.file_name(), entry.path()))
                .map_err(|exc| CheckError(format!("cannot list {label}: {exc}")))
        })
        .collect::<Result<_, _>>()?;
    entries.sort_by(|left, right| left.0.cmp(&right.0));
    for (name, path) in entries {
        let name_text = name.to_string_lossy();
        let rel = if prefix.is_empty() {
            name_text.into_owned()
        } else {
            format!("{prefix}/{name_text}")
        };
        let info = fs::symlink_metadata(&path)
            .map_err(|exc| CheckError(format!("cannot lstat {rel}: {exc}")))?;
        if info.file_type().is_dir() {
            visit_tree(&path, &rel, files)?;
        } else {
            files.insert(rel, path);
        }
    }
    Ok(())
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Signature {
    Link(Vec<u8>),
    File {
        size: u64,
        digest: String,
        executable: bool,
    },
    Other(u32),
}

fn entry_signature(path: &Path) -> Result<Signature, CheckError> {
    let info = fs::symlink_metadata(path)
        .map_err(|exc| CheckError(format!("cannot lstat {}: {exc}", path.display())))?;
    if info.file_type().is_symlink() {
        let target = fs::read_link(path)
            .map_err(|exc| CheckError(format!("cannot read link {}: {exc}", path.display())))?;
        return Ok(Signature::Link(target.as_os_str().as_bytes().to_vec()));
    }
    if info.file_type().is_file() {
        let mut file = File::open(path)
            .map_err(|exc| CheckError(format!("cannot read {}: {exc}", path.display())))?;
        let mut digest = Sha256::new();
        let mut buffer = [0u8; COMPARE_CHUNK];
        loop {
            let read = match file.read(&mut buffer) {
                Ok(read) => read,
                Err(exc) if exc.kind() == ErrorKind::Interrupted => continue,
                Err(exc) => {
                    return Err(CheckError(format!("cannot read {}: {exc}", path.display())));
                }
            };
            if read == 0 {
                break;
            }
            digest.update(&buffer[..read]);
        }
        let hex: String = digest
            .finalize()
            .iter()
            .map(|byte| format!("{byte:02x}"))
            .collect();
        return Ok(Signature::File {
            size: info.len(),
            digest: hex,
            executable: info.mode() & 0o111 != 0,
        });
    }
    Ok(Signature::Other(info.mode() & 0o170000))
}

pub fn changed_files(base_dir: &Path, patched_dir: &Path) -> Result<Vec<String>, CheckError> {
    let base = walk_tree(base_dir)?;
    let patched = walk_tree(patched_dir)?;
    let keys: BTreeSet<&String> = base.keys().chain(patched.keys()).collect();
    let mut changed = BTreeSet::new();
    for rel in keys {
        match (base.get(rel), patched.get(rel)) {
            (Some(base_path), Some(patched_path)) => {
                if entry_signature(base_path)? != entry_signature(patched_path)? {
                    changed.insert(rel.clone());
                }
            }
            _ => {
                changed.insert(rel.clone());
            }
        }
    }
    Ok(changed.into_iter().collect())
}

fn tar_field(field: &[u8]) -> String {
    let end = field
        .iter()
        .position(|byte| *byte == 0)
        .unwrap_or(field.len());
    String::from_utf8_lossy(&field[..end]).into_owned()
}

fn tar_number(field: &[u8]) -> Result<u64, CheckError> {
    if field.first().is_some_and(|byte| byte & 0x80 != 0) {
        let mut value: u64 = 0;
        for byte in &field[1..] {
            value = value
                .checked_shl(8)
                .and_then(|shifted| shifted.checked_add(*byte as u64))
                .ok_or_else(|| CheckError("invalid tar header".into()))?;
        }
        return Ok(value);
    }
    let text = field.split(|byte| *byte == 0).next().unwrap_or(&[]);
    let trimmed = std::str::from_utf8(text)
        .map_err(|_| CheckError("invalid tar header".into()))?
        .trim();
    if trimmed.is_empty() {
        return Ok(0);
    }
    u64::from_str_radix(trimmed, 8).map_err(|_| CheckError("invalid tar header".into()))
}

fn parse_pax(
    content: &[u8],
    path: &mut Option<String>,
    link: &mut Option<String>,
) -> Result<(), CheckError> {
    let mut index = 0usize;
    while index < content.len() {
        let Some(offset) = content[index..].iter().position(|byte| *byte == b' ') else {
            break;
        };
        let space = index + offset;
        let length_text = std::str::from_utf8(&content[index..space])
            .map_err(|_| CheckError("invalid pax header".into()))?;
        let length: usize = length_text
            .parse()
            .map_err(|_| CheckError("invalid pax header".into()))?;
        if length == 0 || index + length > content.len() {
            return Err(CheckError("invalid pax header".into()));
        }
        let record = &content[space + 1..index + length];
        let record = record.strip_suffix(b"\n").unwrap_or(record);
        if let Some(eq) = record.iter().position(|byte| *byte == b'=') {
            let value = String::from_utf8_lossy(&record[eq + 1..]).into_owned();
            match &record[..eq] {
                b"path" => *path = Some(value),
                b"linkpath" => *link = Some(value),
                _ => {}
            }
        }
        index += length;
    }
    Ok(())
}

fn extract_tar(data: &[u8], work: &Path) -> Result<(), CheckError> {
    let mut offset = 0usize;
    let mut pax_path: Option<String> = None;
    let mut pax_link: Option<String> = None;
    let mut gnu_longname: Option<String> = None;
    let mut gnu_longlink: Option<String> = None;
    while offset + 512 <= data.len() {
        let header = &data[offset..offset + 512];
        if header.iter().all(|byte| *byte == 0) {
            break;
        }
        let size = tar_number(&header[124..136])?;
        let mode = tar_number(&header[100..108])? as u32;
        let typeflag = header[156];
        let content_start = offset + 512;
        let content_end = content_start + size as usize;
        if content_end > data.len() {
            return Err(CheckError("truncated archive".into()));
        }
        let content = &data[content_start..content_end];
        offset = content_start + ((size as usize).div_ceil(512)) * 512;
        match typeflag {
            b'x' => {
                parse_pax(content, &mut pax_path, &mut pax_link)?;
                continue;
            }
            b'g' => continue,
            b'L' => {
                let text = tar_field(content);
                gnu_longname = Some(text);
                continue;
            }
            b'K' => {
                let text = tar_field(content);
                gnu_longlink = Some(text);
                continue;
            }
            _ => {}
        }
        let raw_name = if let Some(long) = gnu_longname.take() {
            long
        } else {
            let name = tar_field(&header[0..100]);
            let prefix = if header[257..262] == *b"ustar" {
                tar_field(&header[345..500])
            } else {
                String::new()
            };
            if prefix.is_empty() {
                name
            } else {
                format!("{prefix}/{name}")
            }
        };
        let mut name = pax_path.take().unwrap_or(raw_name);
        if typeflag == b'5' {
            name = name.trim_end_matches('/').to_string();
        }
        let link = if let Some(long) = gnu_longlink.take() {
            long
        } else {
            pax_link
                .take()
                .unwrap_or_else(|| tar_field(&header[157..257]))
        };
        if name.is_empty() || name == "." {
            continue;
        }
        let parts = safe_parts(&name)?;
        let mut current = work.to_path_buf();
        for part in &parts[..parts.len() - 1] {
            current.push(part);
            let is_link = fs::symlink_metadata(&current)
                .map(|info| info.file_type().is_symlink())
                .unwrap_or(false);
            if is_link {
                return Err(CheckError(format!(
                    "archive path goes through a link: {name}"
                )));
            }
            if !current.exists() {
                fs::create_dir(&current)
                    .map_err(|exc| CheckError(format!("cannot create folder: {exc}")))?;
            } else {
                let is_dir = fs::metadata(&current)
                    .map(|info| info.is_dir())
                    .unwrap_or(false);
                if !is_dir {
                    return Err(CheckError(format!(
                        "archive path goes through a non-folder: {name}"
                    )));
                }
            }
        }
        let target = current.join(parts[parts.len() - 1]);
        match typeflag {
            b'5' => {
                let is_link = fs::symlink_metadata(&target)
                    .map(|info| info.file_type().is_symlink())
                    .unwrap_or(false);
                if is_link {
                    return Err(CheckError(format!("archive path replaces a link: {name}")));
                }
                fs::create_dir_all(&target)
                    .map_err(|exc| CheckError(format!("cannot create folder: {exc}")))?;
            }
            b'0' | b'\0' | b'7' => {
                let info = fs::symlink_metadata(&target).ok();
                if info
                    .as_ref()
                    .is_some_and(|info| info.file_type().is_symlink() || info.file_type().is_file())
                {
                    fs::remove_file(&target)
                        .map_err(|exc| CheckError(format!("cannot remove {name}: {exc}")))?;
                } else if info.as_ref().is_some_and(|info| info.file_type().is_dir()) {
                    fs::remove_dir_all(&target)
                        .map_err(|exc| CheckError(format!("cannot remove {name}: {exc}")))?;
                }
                fs::write(&target, content)
                    .map_err(|exc| CheckError(format!("cannot write {name}: {exc}")))?;
                fs::set_permissions(&target, fs::Permissions::from_mode(mode & 0o777))
                    .map_err(|exc| CheckError(format!("cannot set mode {name}: {exc}")))?;
            }
            b'2' => {
                let exists = fs::symlink_metadata(&target).is_ok();
                if exists {
                    fs::remove_file(&target)
                        .map_err(|exc| CheckError(format!("cannot remove {name}: {exc}")))?;
                }
                std::os::unix::fs::symlink(&link, &target)
                    .map_err(|exc| CheckError(format!("cannot symlink {name}: {exc}")))?;
            }
            _ => {
                return Err(CheckError(format!("unsupported archive entry: {name}")));
            }
        }
    }
    Ok(())
}

pub fn restore_tests(
    work: &Path,
    git_host: &Path,
    base_sha: &str,
    tests: &[String],
) -> Result<RestoreDiff, CheckError> {
    let mut base_paths: Vec<String> = ls_tree_paths(work, git_host, base_sha)?
        .into_iter()
        .filter(|rel| matches_tests(rel, tests))
        .collect();
    base_paths.sort();
    let archive_bytes = archive_base(work, git_host, base_sha, &base_paths)?;
    let parent = work.parent().unwrap_or_else(|| Path::new("."));
    let temp = tempfile::Builder::new()
        .prefix("veta-base-")
        .tempdir_in(parent)
        .map_err(|exc| CheckError(format!("cannot make temp folder: {exc}")))?;
    let base_dir = temp.path();
    if !archive_bytes.is_empty() {
        extract_tar(&archive_bytes, base_dir)?;
    }
    let base_files = walk_tree(base_dir)?;
    let work_files = walk_tree(work)?;
    let matched_work: BTreeMap<String, PathBuf> = work_files
        .iter()
        .filter(|(rel, _)| matches_tests(rel, tests))
        .map(|(rel, path)| (rel.clone(), path.clone()))
        .collect();
    let folder_roots: BTreeSet<String> = tests
        .iter()
        .filter(|entry| entry.ends_with('/'))
        .map(|entry| entry.trim_end_matches('/').to_string())
        .collect();
    let mut barriers: BTreeSet<String> = BTreeSet::new();
    for rel in work_files.keys() {
        if matched_work.contains_key(rel) {
            continue;
        }
        let child_prefix = format!("{rel}/");
        let is_ancestor = base_paths
            .iter()
            .any(|base_rel| base_rel.starts_with(&child_prefix))
            || folder_roots
                .iter()
                .any(|root| root == rel || root.starts_with(&child_prefix));
        if is_ancestor {
            barriers.insert(rel.clone());
        }
    }
    for rel in &barriers {
        let path = &work_files[rel];
        let info = match fs::symlink_metadata(path) {
            Ok(info) => info,
            Err(exc) if exc.kind() == ErrorKind::NotFound => continue,
            Err(exc) => return Err(CheckError(format!("cannot lstat {rel}: {exc}"))),
        };
        if !info.file_type().is_dir() || info.file_type().is_symlink() {
            fs::remove_file(path)
                .map_err(|exc| CheckError(format!("cannot remove {rel}: {exc}")))?;
        }
    }
    let mut added = Vec::new();
    let mut modified = Vec::new();
    let mut deleted = Vec::new();
    let keys: BTreeSet<&String> = base_files.keys().chain(matched_work.keys()).collect();
    for rel in keys {
        let in_base = base_files.contains_key(rel);
        let in_work = matched_work.contains_key(rel);
        if in_work && !in_base {
            added.push(rel.clone());
        } else if in_base && !in_work {
            deleted.push(rel.clone());
        } else if entry_signature(&base_files[rel])? != entry_signature(&matched_work[rel])? {
            modified.push(rel.clone());
        }
    }
    for path in matched_work.values() {
        match fs::remove_file(path) {
            Ok(()) => {}
            Err(exc) if exc.kind() == ErrorKind::NotFound => {}
            Err(exc) => {
                return Err(CheckError(format!(
                    "cannot remove {}: {exc}",
                    path.display()
                )));
            }
        }
    }
    drop(temp);
    if !archive_bytes.is_empty() {
        extract_tar(&archive_bytes, work)?;
    }
    Ok(RestoreDiff {
        added,
        modified,
        deleted,
    })
}

// ------------------------------------------------------------------ base names cache

fn check_base_relative(repo: &str, base_sha: &str, config_sha: &str) -> String {
    let key = format!("{repo}\0{base_sha}\0{config_sha}");
    let name = sha256_hex(key.as_bytes());
    format!("{CHECK_BASE_DIR}/{name}.json")
}

/// The passing test names of the base pass, kept in the runner state folder across restarts.
pub fn load_check_base(
    state_dir: &Path,
    repo: &str,
    base_sha: &str,
    config_sha: &str,
) -> Option<Vec<String>> {
    let relative = check_base_relative(repo, base_sha, config_sha);
    let data = read_regular_file(state_dir, &relative, MAX_CHECK_BASE_BYTES).ok()?;
    let value: Value = serde_json::from_slice(&data).ok()?;
    let object = value.as_object()?;
    for (field, expected) in [
        ("repo", repo),
        ("base_sha", base_sha),
        ("config_sha", config_sha),
    ] {
        if object.get(field)?.as_str()? != expected {
            return None;
        }
    }
    let items = object.get("names")?.as_array()?;
    if items.is_empty() {
        return None;
    }
    let mut names = Vec::with_capacity(items.len());
    for item in items {
        names.push(item.as_str().filter(|name| !name.is_empty())?.to_string());
    }
    names.sort();
    Some(names)
}

pub fn save_check_base(
    state_dir: &Path,
    repo: &str,
    base_sha: &str,
    config_sha: &str,
    names: &[String],
) -> Result<(), CheckError> {
    let dir = state_dir.join(CHECK_BASE_DIR);
    fs::create_dir_all(&dir)
        .map_err(|exc| CheckError(format!("cannot create {:?}: {exc}", CHECK_BASE_DIR)))?;
    fs::set_permissions(&dir, fs::Permissions::from_mode(0o700))
        .map_err(|exc| CheckError(format!("cannot set mode on {:?}: {exc}", CHECK_BASE_DIR)))?;
    let relative = check_base_relative(repo, base_sha, config_sha);
    let file_name = relative.rsplit('/').next().unwrap_or_default();
    let mut names = names.to_vec();
    names.sort();
    let body = serde_json::json!({
        "repo": repo,
        "base_sha": base_sha,
        "config_sha": config_sha,
        "names": names,
    })
    .to_string();
    let mut temp = tempfile::Builder::new()
        .prefix(".tmp-")
        .tempfile_in(&dir)
        .map_err(|exc| CheckError(format!("cannot make temp file: {exc}")))?;
    temp.as_file()
        .set_permissions(fs::Permissions::from_mode(0o600))
        .map_err(|exc| CheckError(format!("cannot set temp file mode: {exc}")))?;
    temp.write_all(body.as_bytes())
        .and_then(|()| temp.as_file().sync_all())
        .map_err(|exc| CheckError(format!("cannot write base names: {exc}")))?;
    temp.persist(dir.join(file_name))
        .map_err(|exc| CheckError(format!("cannot save base names: {}", exc.error)))?;
    Ok(())
}

// ------------------------------------------------------------------ results

fn relative_parts(relative: &str) -> Result<Vec<&str>, UnsafeFileError> {
    if relative.is_empty() || relative.starts_with('/') {
        return Err(UnsafeFileError("path is not below the root folder".into()));
    }
    let mut parts = Vec::new();
    for part in relative.split('/') {
        if part.is_empty() || part == "." {
            continue;
        }
        if part == ".." {
            return Err(UnsafeFileError("path is not below the root folder".into()));
        }
        parts.push(part);
    }
    if parts.is_empty() {
        return Err(UnsafeFileError("path is not below the root folder".into()));
    }
    Ok(parts)
}

fn c_string(value: &[u8]) -> Result<CString, UnsafeFileError> {
    CString::new(value).map_err(|_| UnsafeFileError("path has a NUL byte".into()))
}

/// Read one regular file below `root` with no link on the way, at most `max_bytes` bytes.
pub fn read_regular_file(
    root: &Path,
    relative: &str,
    max_bytes: usize,
) -> Result<Vec<u8>, UnsafeFileError> {
    let parts = relative_parts(relative)?;
    let flags_dir = OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC;
    let root_c = c_string(root.as_os_str().as_bytes())?;
    let mut dir_fd: OwnedFd = open(root_c.as_c_str(), flags_dir, Mode::empty()).map_err(|exc| {
        UnsafeFileError(format!(
            "root folder cannot be opened as a plain folder: {exc}"
        ))
    })?;
    for part in &parts[..parts.len() - 1] {
        let part_c = c_string(part.as_bytes())?;
        let next_fd = openat(&dir_fd, part_c.as_c_str(), flags_dir, Mode::empty())
            .map_err(|exc| UnsafeFileError(format!("{part}: not a plain folder: {exc}")))?;
        dir_fd = next_fd;
    }
    let last = parts[parts.len() - 1];
    let last_c = c_string(last.as_bytes())?;
    let flags_file = OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC;
    let file_fd = openat(&dir_fd, last_c.as_c_str(), flags_file, Mode::empty())
        .map_err(|exc| UnsafeFileError(format!("{last}: not a plain file: {exc}")))?;
    drop(dir_fd);
    let mut file = File::from(file_fd);
    let info = file
        .metadata()
        .map_err(|exc| UnsafeFileError(format!("cannot stat {last}: {exc}")))?;
    if !info.file_type().is_file() {
        return Err(UnsafeFileError("not a regular file".into()));
    }
    let mut data = Vec::new();
    let mut remaining = (max_bytes as u64) + 1;
    let mut buffer = [0u8; 65536];
    while remaining > 0 {
        let want = (remaining.min(65536)) as usize;
        let read = match file.read(&mut buffer[..want]) {
            Ok(read) => read,
            Err(exc) if exc.kind() == ErrorKind::Interrupted => continue,
            Err(exc) => return Err(UnsafeFileError(format!("cannot read {last}: {exc}"))),
        };
        if read == 0 {
            break;
        }
        data.extend_from_slice(&buffer[..read]);
        remaining -= read as u64;
    }
    if data.len() > max_bytes {
        return Err(UnsafeFileError(format!("larger than {max_bytes} bytes")));
    }
    Ok(data)
}

// ------------------------------------------------------------------ JUnit XML

struct XmlElement {
    tag: String,
    attrs: Vec<(String, String)>,
    children: Vec<XmlElement>,
}

fn decode_entities(raw: &str) -> Result<String, ()> {
    let mut out = String::with_capacity(raw.len());
    let mut index = 0usize;
    while index < raw.len() {
        let byte = raw.as_bytes()[index];
        if byte == b'&' {
            let rest = &raw[index + 1..];
            let semi = rest.find(';').ok_or(())?;
            let entity = &rest[..semi];
            match entity {
                "amp" => out.push('&'),
                "lt" => out.push('<'),
                "gt" => out.push('>'),
                "quot" => out.push('"'),
                "apos" => out.push('\''),
                _ if entity.starts_with("#x") || entity.starts_with("#X") => {
                    let code = u32::from_str_radix(&entity[2..], 16).map_err(|_| ())?;
                    let ch = char::from_u32(code).filter(|ch| *ch != '\0').ok_or(())?;
                    out.push(ch);
                }
                _ if entity.starts_with('#') => {
                    let code: u32 = entity[1..].parse().map_err(|_| ())?;
                    let ch = char::from_u32(code).filter(|ch| *ch != '\0').ok_or(())?;
                    out.push(ch);
                }
                _ => return Err(()),
            }
            index += 1 + semi + 1;
        } else {
            let ch = raw[index..].chars().next().ok_or(())?;
            out.push(ch);
            index += ch.len_utf8();
        }
    }
    Ok(out)
}

struct XmlParser<'a> {
    text: &'a str,
    pos: usize,
}

impl<'a> XmlParser<'a> {
    fn eof(&self) -> bool {
        self.pos >= self.text.len()
    }

    fn starts(&self, needle: &str) -> bool {
        self.text[self.pos..].starts_with(needle)
    }

    fn skip_ws(&mut self) {
        let bytes = self.text.as_bytes();
        while self.pos < bytes.len() && bytes[self.pos].is_ascii_whitespace() {
            self.pos += 1;
        }
    }

    fn skip_until(&mut self, needle: &str) -> Result<(), ()> {
        let offset = self.text[self.pos..].find(needle).ok_or(())?;
        self.pos += offset + needle.len();
        Ok(())
    }

    fn read_name(&mut self) -> Result<String, ()> {
        let bytes = self.text.as_bytes();
        let start = self.pos;
        if start >= bytes.len() {
            return Err(());
        }
        let first = bytes[start];
        let valid_first =
            first.is_ascii_alphabetic() || first == b'_' || first == b':' || first >= 0x80;
        if !valid_first {
            return Err(());
        }
        self.pos += 1;
        while self.pos < bytes.len() {
            let byte = bytes[self.pos];
            let valid = byte.is_ascii_alphanumeric()
                || matches!(byte, b'_' | b':' | b'-' | b'.')
                || byte >= 0x80;
            if !valid {
                break;
            }
            self.pos += 1;
        }
        Ok(self.text[start..self.pos].to_owned())
    }

    fn parse_element(&mut self, inherited_ns: &str, depth: usize) -> Result<XmlElement, ()> {
        if depth >= MAX_XML_DEPTH || !self.starts("<") {
            return Err(());
        }
        self.pos += 1;
        let name = self.read_name()?;
        let mut attrs: Vec<(String, String)> = Vec::new();
        let mut default_ns = inherited_ns.to_owned();
        let self_closing;
        loop {
            self.skip_ws();
            if self.eof() {
                return Err(());
            }
            if self.starts("/>") {
                self.pos += 2;
                self_closing = true;
                break;
            }
            if self.starts(">") {
                self.pos += 1;
                self_closing = false;
                break;
            }
            let attr_name = self.read_name()?;
            self.skip_ws();
            if !self.starts("=") {
                return Err(());
            }
            self.pos += 1;
            self.skip_ws();
            if self.eof() {
                return Err(());
            }
            let quote = self.text.as_bytes()[self.pos];
            if quote != b'"' && quote != b'\'' {
                return Err(());
            }
            self.pos += 1;
            let start = self.pos;
            let bytes = self.text.as_bytes();
            while self.pos < bytes.len() && bytes[self.pos] != quote {
                if bytes[self.pos] == b'<' {
                    return Err(());
                }
                self.pos += 1;
            }
            if self.eof() {
                return Err(());
            }
            let raw = self.text[start..self.pos].to_owned();
            self.pos += 1;
            let value = decode_entities(&raw)?;
            if attrs.iter().any(|(existing, _)| *existing == attr_name) {
                return Err(());
            }
            if attr_name == "xmlns" {
                default_ns = value.clone();
            }
            attrs.push((attr_name, value));
        }
        let tag = if !name.contains(':') && !default_ns.is_empty() {
            format!("{{{default_ns}}}{name}")
        } else {
            name.clone()
        };
        let mut children = Vec::new();
        if !self_closing {
            loop {
                if self.eof() {
                    return Err(());
                }
                if self.starts("</") {
                    self.pos += 2;
                    let close = self.read_name()?;
                    self.skip_ws();
                    if !self.starts(">") {
                        return Err(());
                    }
                    self.pos += 1;
                    if close != name {
                        return Err(());
                    }
                    break;
                } else if self.starts("<!--") {
                    self.skip_until("-->")?;
                } else if self.starts("<![CDATA[") {
                    self.pos += 9;
                    self.skip_until("]]>")?;
                } else if self.starts("<?") {
                    self.skip_until("?>")?;
                } else if self.starts("<!") {
                    return Err(());
                } else if self.starts("<") {
                    let child = self.parse_element(&default_ns, depth + 1)?;
                    children.push(child);
                } else {
                    let start = self.pos;
                    let bytes = self.text.as_bytes();
                    while self.pos < bytes.len() && bytes[self.pos] != b'<' {
                        self.pos += 1;
                    }
                    let raw = self.text[start..self.pos].to_owned();
                    decode_entities(&raw)?;
                }
            }
        }
        Ok(XmlElement {
            tag,
            attrs,
            children,
        })
    }
}

fn parse_xml(text: &str) -> Result<XmlElement, ()> {
    let mut parser = XmlParser { text, pos: 0 };
    loop {
        parser.skip_ws();
        if parser.eof() {
            return Err(());
        }
        if parser.starts("<?") {
            parser.skip_until("?>")?;
            continue;
        }
        if parser.starts("<!--") {
            parser.skip_until("-->")?;
            continue;
        }
        if parser.starts("<!") {
            return Err(());
        }
        break;
    }
    if !parser.starts("<") {
        return Err(());
    }
    let root = parser.parse_element("", 0)?;
    loop {
        parser.skip_ws();
        if parser.eof() {
            break;
        }
        if parser.starts("<!--") {
            parser.skip_until("-->")?;
            continue;
        }
        if parser.starts("<?") {
            parser.skip_until("?>")?;
            continue;
        }
        return Err(());
    }
    Ok(root)
}

fn visit_cases(element: &XmlElement, summary: &mut JUnitSummary) {
    if element.tag == "testcase" {
        summary.total += 1;
        let classname = element
            .attrs
            .iter()
            .find(|(name, _)| name == "classname")
            .map(|(_, value)| value.as_str())
            .unwrap_or("");
        let name = element
            .attrs
            .iter()
            .find(|(name, _)| name == "name")
            .map(|(_, value)| value.as_str())
            .unwrap_or("");
        let full = format!("{classname}::{name}");
        let failed = element
            .children
            .iter()
            .any(|child| matches!(child.tag.as_str(), "failure" | "error" | "skipped"));
        if failed {
            summary.failing.push(full);
        } else {
            summary.passing.insert(full);
        }
    }
    for child in &element.children {
        visit_cases(child, summary);
    }
}

pub fn parse_junit_document(data: &[u8]) -> Option<JUnitSummary> {
    if data.is_empty() || data.contains(&0) {
        return None;
    }
    if data.starts_with(&[0xff, 0xfe])
        || data.starts_with(&[0xfe, 0xff])
        || data.starts_with(&[0x00, 0x00, 0xfe, 0xff])
    {
        return None;
    }
    let text = std::str::from_utf8(data).ok()?;
    let upper = text.to_uppercase();
    if upper.contains("<!DOCTYPE") || upper.contains("<!ENTITY") {
        return None;
    }
    let root = parse_xml(text).ok()?;
    let mut summary = JUnitSummary::default();
    visit_cases(&root, &mut summary);
    Some(summary)
}

pub fn read_junit_results(results_dir: &Path, result_paths: &[String]) -> JUnitSummary {
    let mut summary = JUnitSummary::default();
    for result_path in result_paths {
        if !valid_result_path(result_path) {
            continue;
        }
        let relative = result_path.strip_prefix("/results/").unwrap_or(result_path);
        let data = match read_regular_file(results_dir, relative, MAX_JUNIT_BYTES) {
            Ok(data) => data,
            Err(exc) => {
                eprintln!("result {result_path} not read: {exc}");
                summary.missing.push(result_path.clone());
                continue;
            }
        };
        let Some(parsed) = parse_junit_document(&data) else {
            eprintln!("result {result_path} is empty or not usable");
            summary.missing.push(result_path.clone());
            continue;
        };
        summary.passing.extend(parsed.passing);
        summary.failing.extend(parsed.failing);
        summary.total += parsed.total;
    }
    let failed: BTreeSet<&String> = summary.failing.iter().collect();
    summary.passing.retain(|name| !failed.contains(name));
    summary
}

// ------------------------------------------------------------------ report

pub fn read_report_text(root: &Path) -> Option<String> {
    let data = match read_regular_file(root, REPORT_NAME, MAX_REPORT_BYTES) {
        Ok(data) => data,
        Err(exc) => {
            eprintln!("report file not used: {exc}");
            return None;
        }
    };
    match String::from_utf8(data) {
        Ok(text) => Some(text),
        Err(_) => {
            eprintln!("report file not used: not UTF-8");
            None
        }
    }
}

fn valid_cost_source(text: &str) -> bool {
    !text.is_empty()
        && text.len() <= 32
        && text.chars().all(|ch| ch.is_ascii_lowercase() || ch == '_')
}

pub fn read_usage(root: &Path) -> Option<serde_json::Map<String, Value>> {
    let data = match read_regular_file(root, USAGE_NAME, MAX_USAGE_BYTES) {
        Ok(data) => data,
        Err(exc) => {
            eprintln!("usage file not used: {exc}");
            return None;
        }
    };
    let text = match std::str::from_utf8(&data) {
        Ok(text) => text,
        Err(_) => {
            eprintln!("usage file not used: UnicodeDecodeError");
            return None;
        }
    };
    let value: Value = match serde_json::from_str(text) {
        Ok(value) => value,
        Err(_) => {
            eprintln!("usage file not used: ValueError");
            return None;
        }
    };
    let object = value.as_object()?;
    let mut usage = serde_json::Map::new();
    for name in ["tokens_in", "tokens_out", "tokens_cached"] {
        if let Some(Value::Number(number)) = object.get(name)
            && let Some(int) = number.as_i64()
            && (0..=1_000_000_000_000).contains(&int)
        {
            usage.insert(name.to_string(), Value::from(int));
        }
    }
    if let (Some(Value::Number(number)), Some(Value::String(source))) =
        (object.get("cost_usd"), object.get("cost_source"))
        && let Some(cost) = number.as_f64()
        && (0.0..=1_000_000.0).contains(&cost)
        && valid_cost_source(source)
    {
        usage.insert("cost_usd".into(), Value::Number(number.clone()));
        usage.insert("cost_source".into(), Value::String(source.clone()));
    }
    if usage.is_empty() { None } else { Some(usage) }
}

// ------------------------------------------------------------------ outcome

fn py_json_str(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 2);
    out.push('"');
    for ch in text.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{08}' => out.push_str("\\b"),
            '\u{0c}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            ch if (ch as u32) < 0x20 || (ch as u32) >= 0x7f => {
                let code = ch as u32;
                if code > 0xffff {
                    let adjusted = code - 0x10000;
                    let high = 0xd800 + (adjusted >> 10);
                    let low = 0xdc00 + (adjusted & 0x3ff);
                    out.push_str(&format!("\\u{high:04x}\\u{low:04x}"));
                } else {
                    out.push_str(&format!("\\u{code:04x}"));
                }
            }
            ch => out.push(ch),
        }
    }
    out.push('"');
    out
}

fn py_json_list(items: &[String]) -> String {
    let parts: Vec<String> = items.iter().map(|item| py_json_str(item)).collect();
    format!("[{}]", parts.join(", "))
}

pub fn fingerprint(stage: &str, failed: &[String]) -> String {
    let sorted = {
        let mut sorted = failed.to_vec();
        sorted.sort();
        sorted
    };
    let canonical = format!(
        "{{\"failed\": {}, \"stage\": {}}}",
        py_json_list(&sorted),
        py_json_str(stage)
    );
    sha256_hex(canonical.as_bytes())
}

fn capped_list(items: &[String]) -> (Vec<String>, usize) {
    let mut full = items.to_vec();
    full.sort();
    let capped = full
        .iter()
        .take(MAX_REPORT_NAMES)
        .map(|item| item.chars().take(MAX_REPORT_NAME_CHARS).collect())
        .collect();
    (capped, full.len())
}

pub fn build_report(
    stage: &str,
    failed: &[String],
    changed_files: &[String],
    changed_test_files: &[String],
) -> String {
    let failed_sorted = {
        let mut sorted = failed.to_vec();
        sorted.sort();
        sorted
    };
    let failed_capped: Vec<String> = failed_sorted
        .iter()
        .take(MAX_REPORT_NAMES)
        .map(|item| item.chars().take(MAX_REPORT_NAME_CHARS).collect())
        .collect();
    let (changed_capped, changed_total) = capped_list(changed_files);
    let (test_capped, test_total) = capped_list(changed_test_files);
    format!(
        "{{\"stage\": {}, \"failed\": {}, \"failed_total\": {}, \"fingerprint\": {}, \
         \"changed_files\": {}, \"changed_files_total\": {}, \
         \"changed_test_files\": {}, \"changed_test_files_total\": {}}}",
        py_json_str(stage),
        py_json_list(&failed_capped),
        failed_sorted.len(),
        py_json_str(&fingerprint(stage, &failed_sorted)),
        py_json_list(&changed_capped),
        changed_total,
        py_json_list(&test_capped),
        test_total
    )
}

/// A container the deadline timer killed (SIGKILL, exit 137) close to the run deadline.
pub fn killed_at_deadline(exit_code: i64, ended_at: f64, deadline: f64) -> bool {
    exit_code == 137 && ended_at >= deadline - 2.0
}

#[allow(clippy::too_many_arguments)]
pub fn outcome_for(
    base_names: &[String],
    pass2: &BTreeSet<String>,
    exit3: i32,
    fail3: &[String],
    total3: usize,
    tests_changed: bool,
    changed_files: &[String],
    changed_test_files: &[String],
) -> (&'static str, Option<&'static str>, String) {
    let mut missing: Vec<String> = base_names
        .iter()
        .filter(|name| !pass2.contains(*name))
        .cloned()
        .collect();
    missing.sort();
    missing.dedup();
    let run3_failed = exit3 != 0 || total3 == 0 || !fail3.is_empty();
    if !missing.is_empty() {
        let code = if !run3_failed && tests_changed {
            "tests_changed"
        } else {
            "check_failed"
        };
        return (
            "failed",
            Some(code),
            build_report("old_tests", &missing, changed_files, changed_test_files),
        );
    }
    if run3_failed {
        return (
            "failed",
            Some("check_failed"),
            build_report("delivered", fail3, changed_files, changed_test_files),
        );
    }
    (
        "succeeded",
        None,
        build_report("delivered", &[], changed_files, changed_test_files),
    )
}
