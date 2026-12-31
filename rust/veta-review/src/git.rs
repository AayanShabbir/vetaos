//! Reads one change from a repo. Nothing here writes to the repo or uses the network.
//!
//! Files come from the commit, never from the working tree. Attributes in the change are ignored:
//! `-diff` or `export-ignore` would hide a file from the reviewers.
use std::collections::BTreeMap;
use std::ffi::{OsStr, OsString};
use std::fs;
use std::io;
use std::os::unix::ffi::{OsStrExt, OsStringExt};
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use serde::Serialize;

use crate::Error;
use crate::process::{End, Job, run};

const LIMIT: Duration = Duration::from_secs(120);
const MAX_LIST_BYTES: usize = 64 * 1024 * 1024;
const MAX_FILE_BYTES: usize = 16 * 1024 * 1024;
const EMPTY_TREE_SHA1: &str = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const EMPTY_TREE_SHA256: &str = "6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321";

/// The whole environment of git. It gets no name from ours.
const ENV: [(&str, &str); 8] = [
    ("GIT_ATTR_NOSYSTEM", "1"),
    ("GIT_CONFIG_GLOBAL", "/dev/null"),
    ("GIT_CONFIG_NOSYSTEM", "1"),
    // a partial clone must fail here instead of fetching what is missing
    ("GIT_NO_LAZY_FETCH", "1"),
    ("GIT_NO_REPLACE_OBJECTS", "1"),
    ("GIT_TERMINAL_PROMPT", "0"),
    ("GIT_ALLOW_PROTOCOL", ""),
    ("LC_ALL", "C"),
];

const SETTINGS: [&str; 5] = [
    "core.attributesFile=/dev/null",
    "core.autocrlf=false",
    "core.fsmonitor=false",
    "core.hooksPath=/dev/null",
    "core.quotePath=false",
];

#[derive(Debug, Serialize)]
pub struct Changed {
    /// The letter git uses: A added, M modified, D deleted, R renamed, T type changed.
    pub status: String,
    pub path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from: Option<String>,
}

pub struct Git {
    program: PathBuf,
    git_dir: PathBuf,
    /// The git folder that all working trees of the repo share.
    common_dir: PathBuf,
    base: String,
    head: String,
    /// Every folder that belongs to the repo.
    folders: Vec<PathBuf>,
    /// The folder with the working files, unless the repo is bare.
    top: Option<PathBuf>,
}

/// Size and time of the files that a run must leave alone.
pub type State = BTreeMap<PathBuf, (u64, SystemTime)>;

impl Git {
    pub async fn open(repo: &Path, base: &str, head: &str) -> Result<Self, Error> {
        for sha in [base, head] {
            let hex = |b: u8| matches!(b, b'0'..=b'9' | b'a'..=b'f');
            if !matches!(sha.len(), 40 | 64) || !sha.bytes().all(hex) {
                return Err(Error::Request("base and head must be full commit hashes"));
            }
        }
        let repo = fs::canonicalize(repo).map_err(|_| Error::Request("the repo is not there"))?;
        let mut git = Self {
            program: find_git()?,
            git_dir: PathBuf::new(),
            common_dir: PathBuf::new(),
            base: base.into(),
            head: head.into(),
            folders: vec![repo.clone()],
            top: None,
        };
        let ask = |names: &[&str]| -> Vec<OsString> {
            let mut args = vec!["-C".into(), repo.clone().into()];
            args.extend(["rev-parse", "--path-format=absolute"].map(OsString::from));
            args.extend(names.iter().map(OsString::from));
            args
        };
        let folders = ask(&["--git-dir", "--git-common-dir"]);
        let found = git.call(&folders, &[], Path::new("/"), 64 * 1024).await?;
        let found = String::from_utf8(found)
            .map_err(|_| Error::Request("the repo path is not valid UTF-8"))?;
        let [git_dir, common] = found.lines().collect::<Vec<_>>()[..] else {
            return Err(Error::Git("rev-parse gave an unexpected answer".into()));
        };
        git.git_dir = git_dir.into();
        git.common_dir = common.into();
        git.folders.extend([git_dir.into(), common.into()]);
        // Fails in a bare repo.
        let top = git
            .call(&ask(&["--show-toplevel"]), &[], Path::new("/"), 64 * 1024)
            .await;
        git.top = top.ok().map(|mut top| {
            top.pop();
            OsString::from_vec(top).into()
        });
        let trees = git
            .read(&["worktree", "list", "--porcelain", "-z"], MAX_LIST_BYTES)
            .await?;
        for field in fields(&trees) {
            if let Some(path) = field.strip_prefix("worktree ") {
                git.folders
                    .push(fs::canonicalize(path).unwrap_or_else(|_| path.into()));
            }
        }
        for sha in [base, head] {
            let name = format!("{sha}^{{commit}}");
            let got = git.read(&["rev-parse", "--verify", &name], 1024).await;
            if got.is_ok_and(|got| got.trim_ascii() == sha.as_bytes()) {
                continue;
            }
            return Err(Error::Request("base or head is not a commit in this repo"));
        }
        Ok(git)
    }

    /// `path` must be resolved, without links.
    pub fn owns(&self, path: &Path) -> bool {
        self.folders.iter().any(|folder| path.starts_with(folder))
    }

    /// Working files that are not ignored, and the files in the git folder that decide what git
    /// does. The index is left out: a mere `git status` of somebody else rewrites it.
    pub async fn state(&self) -> Result<State, Error> {
        let mut paths: Vec<PathBuf> = ["HEAD", "config", "packed-refs", "hooks"]
            .iter()
            .flat_map(|name| [&self.git_dir, &self.common_dir].map(|dir| dir.join(name)))
            .collect();
        if let Ok(hooks) = fs::read_dir(self.common_dir.join("hooks")) {
            paths.extend(hooks.flatten().map(|hook| hook.path()));
        }
        if let Some(top) = &self.top {
            let mut args = self.common_args();
            let mut tree = OsString::from("--work-tree=");
            tree.push(top);
            args.push(tree);
            let list = [
                "ls-files",
                "-z",
                "--cached",
                "--others",
                "--exclude-standard",
            ];
            args.extend(list.map(OsString::from));
            let listing = self.call(&args, &[], top, MAX_LIST_BYTES).await?;
            let names = listing.split(|byte| *byte == 0).filter(|n| !n.is_empty());
            paths.extend(names.map(|name| top.join(OsStr::from_bytes(name))));
        }
        let look = |path: PathBuf| {
            let info = path.symlink_metadata().ok()?;
            Some((path, (info.len(), info.modified().ok()?)))
        };
        Ok(paths.into_iter().filter_map(look).collect())
    }

    /// Relative to the working files where possible.
    pub fn short(&self, path: &Path) -> String {
        let top = self.top.as_deref().unwrap_or(&self.git_dir);
        path.strip_prefix(top)
            .unwrap_or(path)
            .to_string_lossy()
            .into_owned()
    }

    pub async fn changed(&self) -> Result<Vec<Changed>, Error> {
        let args = [
            "diff-tree",
            "-r",
            "-z",
            "-M",
            "--name-status",
            &self.base,
            &self.head,
        ];
        let listing = self.read(&args, MAX_LIST_BYTES).await?;
        let mut parts = fields(&listing).into_iter();
        let mut changed = Vec::new();
        while let Some(status) = parts.next() {
            let bad = || Error::Git("diff-tree gave a list that cannot be read".into());
            let mut path = parts.next().ok_or_else(bad)?;
            let mut from = None;
            if status.starts_with(['R', 'C']) {
                from = Some(std::mem::replace(&mut path, parts.next().ok_or_else(bad)?));
            }
            let status = status.chars().take(1).collect();
            changed.push(Changed { status, path, from });
        }
        Ok(changed)
    }

    pub async fn diff(&self, max_bytes: usize) -> Result<Vec<u8>, Error> {
        let args = [
            "diff-tree",
            "-r",
            "-M",
            "-p",
            "-U5",
            "--no-color",
            "--no-ext-diff",
            "--no-textconv",
            &self.base,
            &self.head,
        ];
        self.read(&args, max_bytes).await
    }

    /// Path and object id of every file at head.
    pub async fn files(&self) -> Result<BTreeMap<String, String>, Error> {
        let args = ["ls-tree", "-r", "-z", "--full-tree", &self.head];
        let listing = self.read(&args, MAX_LIST_BYTES).await?;
        let mut files = BTreeMap::new();
        for entry in fields(&listing) {
            let Some((about, path)) = entry.split_once('\t') else {
                return Err(Error::Git("ls-tree gave a list that cannot be read".into()));
            };
            if let [_, "blob", id] = about.split(' ').collect::<Vec<_>>()[..] {
                files.insert(path.to_string(), id.to_string());
            }
        }
        Ok(files)
    }

    pub async fn file(&self, id: &str) -> Result<String, Error> {
        let data = self.read(&["cat-file", "blob", id], MAX_FILE_BYTES).await?;
        Ok(String::from_utf8_lossy(&data).into_owned())
    }

    /// Writes all files of head below `target`, which must not exist yet.
    /// Without `links`, a symbolic link becomes a small file that holds its target.
    pub async fn lay_out(&self, target: &Path, links: bool) -> Result<(), Error> {
        fs::create_dir(target)?;
        let index = target.with_extension("index");
        let env = [(OsStr::new("GIT_INDEX_FILE"), index.as_os_str())];
        let mut tree = OsString::from("--work-tree=");
        tree.push(target);
        let links = OsString::from(format!("core.symlinks={links}"));
        let steps: [&[&str]; 2] = [&["read-tree", &self.head], &["checkout-index", "-a", "-q"]];
        for step in steps {
            let mut args = self.common_args();
            args.extend([tree.clone(), "-c".into(), links.clone()]);
            args.extend(step.iter().map(OsString::from));
            self.call(&args, &env, target, MAX_LIST_BYTES).await?;
        }
        fs::remove_file(index)?;
        Ok(())
    }

    fn common_args(&self) -> Vec<OsString> {
        let empty = if self.head.len() == 40 {
            EMPTY_TREE_SHA1
        } else {
            EMPTY_TREE_SHA256
        };
        let mut dir = OsString::from("--git-dir=");
        dir.push(&self.git_dir);
        let mut args = vec![dir, format!("--attr-source={empty}").into()];
        for setting in SETTINGS {
            args.extend(["-c".into(), setting.into()]);
        }
        args
    }

    async fn read(&self, args: &[&str], max_bytes: usize) -> Result<Vec<u8>, Error> {
        let mut all = self.common_args();
        all.extend(args.iter().map(OsString::from));
        self.call(&all, &[], Path::new("/"), max_bytes).await
    }

    async fn call(
        &self,
        args: &[OsString],
        env: &[(&OsStr, &OsStr)],
        dir: &Path,
        max_bytes: usize,
    ) -> Result<Vec<u8>, Error> {
        let mut argv = vec![self.program.clone().into_os_string()];
        argv.extend_from_slice(args);
        let env: Vec<_> = ENV
            .iter()
            .map(|(name, value)| (OsStr::new(name), OsStr::new(value)))
            .chain(env.iter().copied())
            .map(|(name, value)| (name.to_owned(), value.to_owned()))
            .collect();
        let ran = run(&Job {
            argv: &argv,
            dir,
            env: &env,
            limit: LIMIT,
            max_bytes,
        })
        .await;
        match ran.end {
            End::Exit(0) if ran.stdout.cut => Err(Error::TooLarge),
            End::Exit(0) => Ok(ran.stdout.bytes),
            End::Exit(_) => {
                let said = String::from_utf8_lossy(&ran.stderr.bytes);
                Err(Error::Git(said.trim().chars().take(400).collect()))
            }
            other => Err(Error::Git(format!("git did not finish: {other:?}"))),
        }
    }
}

fn fields(data: &[u8]) -> Vec<String> {
    String::from_utf8_lossy(data)
        .split('\0')
        .filter(|part| !part.is_empty())
        .map(str::to_string)
        .collect()
}

/// Looked up here, because git itself is started without a PATH.
fn find_git() -> Result<PathBuf, Error> {
    let path = std::env::var_os("PATH").unwrap_or_default();
    std::env::split_paths(&path)
        .filter(|folder| folder.is_absolute())
        .map(|folder| folder.join("git"))
        .find(|file| file.is_file())
        .ok_or_else(|| io::Error::new(io::ErrorKind::NotFound, "git is not installed").into())
}
