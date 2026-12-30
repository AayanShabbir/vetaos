//! One keeper for tool sign-in files. All calls block: from async code use `spawn_blocking`.
//!
//! The store is a private folder (0700, files 0600) owned by the user running this.
//! No error ever carries file content, a hash or a path.
use std::ffi::{OsStr, OsString};
use std::fmt;
use std::fs::File;
use std::io::{self, Read, Write};
use std::os::fd::OwnedFd;
use std::path::{Component, Path};

use rustix::fs::{AtFlags, CWD, FileType, Mode, OFlags};
use rustix::io::Errno;
use sha2::{Digest, Sha256};

/// Same limit as `MAX_CREDENTIAL_BYTES` in the Python runner.
pub const MAX_BYTES: u64 = 1024 * 1024;

const DIR_FLAGS: OFlags = OFlags::RDONLY
    .union(OFlags::DIRECTORY)
    .union(OFlags::NOFOLLOW)
    .union(OFlags::CLOEXEC);

#[derive(Debug)]
pub enum Error {
    /// The stored sign-in is not the one this run was given. Nothing was written.
    Changed,
    NotFound,
    Unsafe(&'static str),
    BadContent(&'static str),
    Io(io::Error),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Changed => f.write_str("changed meanwhile: the stored sign-in was kept"),
            Self::NotFound => f.write_str("not found"),
            Self::Unsafe(why) => write!(f, "unsafe path: {why}"),
            Self::BadContent(why) => write!(f, "bad sign-in file: {why}"),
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

impl From<Errno> for Error {
    fn from(err: Errno) -> Self {
        match err {
            Errno::NOENT => Self::NotFound,
            Errno::LOOP | Errno::NOTDIR => Self::Unsafe("a link or a non-folder is in the way"),
            Errno::NXIO | Errno::OPNOTSUPP => Self::Unsafe("not a regular file"),
            other => Self::Io(other.into()),
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum Renewed {
    Stored,
    /// The run did not renew it, or the same bytes are already stored.
    Unchanged,
}

/// Copies `root/file` to `run_home/file` (0400, new folders 0700) and returns the hash `renew` needs.
/// `run_home` must be private and must not hold that file yet.
pub fn copy(root: &Path, file: &Path, run_home: &Path) -> Result<String, Error> {
    let (folders, name) = split(file)?;
    // No lock: writers replace the file in one step, so an open file is always one whole version.
    let data = read(&open_private(root, &folders, false)?, name, me(), true)?;
    let dir = open_private(run_home, &folders, true)?;
    write_new(&dir, name, &data, Mode::RUSR)?;
    Ok(hash(&data))
}

/// Stores `run_home/file` as `root/file`, only if the stored bytes still hash to `expected`.
/// The run's home is untrusted: its file must be a plain file owned by `run_uid`.
pub fn renew(
    root: &Path,
    file: &Path,
    run_home: &Path,
    run_uid: u32,
    expected: &str,
) -> Result<Renewed, Error> {
    let (folders, name) = split(file)?;
    let mut run_dir = rustix::fs::openat(CWD, run_home, DIR_FLAGS, Mode::empty())?;
    for folder in &folders {
        run_dir = rustix::fs::openat(&run_dir, *folder, DIR_FLAGS, Mode::empty())?;
    }
    let data = read(&run_dir, name, run_uid, false)?;
    let new = hash(&data);
    if new == expected {
        return Ok(Renewed::Unchanged);
    }

    let dir = open_private(root, &folders, false)?;
    let _lock = lock(&dir, name)?;
    // shortcut: a program that ignores the lock (a vendor's own login command) can still write
    // between this check and the rename, sign in through the keeper when that becomes real.
    let stored = read(&dir, name, me(), true)?;
    let current = hash(&stored);
    if current == new {
        return Ok(Renewed::Unchanged);
    }
    if current != expected {
        return Err(Error::Changed);
    }
    // A tool killed while rewriting its sign-in in place leaves a cut-off file behind.
    // shortcut: a cut-off sign-in that is not JSON is not noticed, add a check per format when a tool uses one.
    if is_json(&stored) && !is_json(&data) {
        return Err(Error::BadContent("cut off or no longer JSON"));
    }

    // One fixed name is enough under the lock, and it clears what a crash left behind.
    let temp = with_affixes(".", name, ".new");
    match rustix::fs::unlinkat(&dir, &temp, AtFlags::empty()) {
        Ok(()) | Err(Errno::NOENT) => {}
        Err(err) => return Err(err.into()),
    }
    write_new(&dir, &temp, &data, Mode::RUSR | Mode::WUSR)?;
    if let Err(err) = rustix::fs::renameat(&dir, &temp, &dir, name) {
        let _ = rustix::fs::unlinkat(&dir, &temp, AtFlags::empty());
        return Err(err.into());
    }
    rustix::fs::fsync(&dir)?;
    Ok(Renewed::Stored)
}

fn me() -> u32 {
    rustix::process::geteuid().as_raw()
}

fn hash(data: &[u8]) -> String {
    format!("{:x}", Sha256::digest(data))
}

fn is_json(data: &[u8]) -> bool {
    serde_json::from_slice::<serde_json::Value>(data).is_ok()
}

fn with_affixes(before: &str, name: &OsStr, after: &str) -> OsString {
    let mut full = OsString::from(before);
    full.push(name);
    full.push(after);
    full
}

/// Splits a relative path into folders and a file name; anything but plain names is refused.
fn split(file: &Path) -> Result<(Vec<&OsStr>, &OsStr), Error> {
    let mut parts = Vec::new();
    for part in file.components() {
        match part {
            Component::Normal(name) => parts.push(name),
            _ => return Err(Error::Unsafe("the file must be below its root")),
        }
    }
    let name = parts.pop().ok_or(Error::Unsafe("no file name"))?;
    Ok((parts, name))
}

/// Walks down from `root` without following links; every folder must be ours alone.
fn open_private(root: &Path, folders: &[&OsStr], create: bool) -> Result<OwnedFd, Error> {
    let mut dir = rustix::fs::openat(CWD, root, DIR_FLAGS, Mode::empty())?;
    check_private(&dir)?;
    for folder in folders {
        if create {
            match rustix::fs::mkdirat(&dir, *folder, Mode::RWXU) {
                Ok(()) | Err(Errno::EXIST) => {}
                Err(err) => return Err(err.into()),
            }
        }
        dir = rustix::fs::openat(&dir, *folder, DIR_FLAGS, Mode::empty())?;
        check_private(&dir)?;
    }
    Ok(dir)
}

fn check_private(fd: &OwnedFd) -> Result<(), Error> {
    let info = rustix::fs::fstat(fd)?;
    if info.st_uid != me() {
        return Err(Error::Unsafe("wrong owner"));
    }
    if info.st_mode & 0o077 != 0 {
        return Err(Error::Unsafe("open to other users"));
    }
    Ok(())
}

fn check_file(fd: &OwnedFd, owner: u32) -> Result<(), Error> {
    let info = rustix::fs::fstat(fd)?;
    if FileType::from_raw_mode(info.st_mode) != FileType::RegularFile {
        return Err(Error::Unsafe("not a regular file"));
    }
    if info.st_uid != owner {
        return Err(Error::Unsafe("wrong owner"));
    }
    // Zero links is fine: a writer replaced the file after we opened it.
    if info.st_nlink > 1 {
        return Err(Error::Unsafe("it has a second hard link"));
    }
    Ok(())
}

fn read(dir: &OwnedFd, name: &OsStr, owner: u32, private: bool) -> Result<Vec<u8>, Error> {
    // NONBLOCK so that a planted pipe cannot hang us.
    let flags = OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC;
    let fd = rustix::fs::openat(dir, name, flags, Mode::empty())?;
    check_file(&fd, owner)?;
    if private {
        check_private(&fd)?;
    }
    let mut data = Vec::new();
    File::from(fd).take(MAX_BYTES + 1).read_to_end(&mut data)?;
    if data.is_empty() {
        return Err(Error::BadContent("empty"));
    }
    if data.len() as u64 > MAX_BYTES {
        return Err(Error::BadContent("too large"));
    }
    Ok(data)
}

fn write_new(dir: &OwnedFd, name: &OsStr, data: &[u8], mode: Mode) -> Result<(), Error> {
    let flags = OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::NOFOLLOW | OFlags::CLOEXEC;
    let fd = match rustix::fs::openat(dir, name, flags, mode) {
        Err(Errno::EXIST) => return Err(Error::Unsafe("the target already exists")),
        other => other?,
    };
    let mut file = File::from(fd);
    if let Err(err) = file.write_all(data).and_then(|()| file.sync_all()) {
        let _ = rustix::fs::unlinkat(dir, name, AtFlags::empty());
        return Err(err.into());
    }
    Ok(())
}

/// Same lock file and lock kind (flock) as the Python runner. It is never deleted: that would split the lock.
fn lock(dir: &OwnedFd, name: &OsStr) -> Result<File, Error> {
    let flags = OFlags::RDWR | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC;
    let path = with_affixes("", name, ".lock");
    // Two steps, because on macOS a plain CREATE fails with "not found" when several race.
    let create = flags | OFlags::CREATE | OFlags::EXCL;
    let fd = match rustix::fs::openat(dir, &path, create, Mode::RUSR | Mode::WUSR) {
        Err(Errno::EXIST) => rustix::fs::openat(dir, &path, flags, Mode::empty())?,
        other => other?,
    };
    check_file(&fd, me())?;
    let file = File::from(fd);
    loop {
        match file.lock() {
            Err(err) if err.kind() == io::ErrorKind::Interrupted => {}
            other => {
                other?;
                return Ok(file);
            }
        }
    }
}
