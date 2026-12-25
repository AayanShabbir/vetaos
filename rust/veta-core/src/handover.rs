//! Hands the token of this start to whoever started the gateway.
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::os::fd::RawFd;
use std::os::unix::fs::{FileTypeExt, MetadataExt, OpenOptionsExt};
use std::path::{Path, PathBuf};

use nix::errno::Errno;
use nix::sys::socket::{MsgFlags, send};
use serde::Deserialize;

use crate::secret::Secret;

#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Handover {
    /// An inherited pipe or socket. It gets one line and is closed.
    Fd(RawFd),
    /// A 0600 file, replaced at every start.
    File(PathBuf),
}

impl Handover {
    /// Call this before anything else is opened: only then is an open number surely an inherited one.
    pub fn check(&self) -> Result<(), String> {
        let Self::Fd(fd) = self else { return Ok(()) };
        if *fd < 3 {
            return Err("refused handover fd: use 3 or higher, never the terminal or a log".into());
        }
        let kind = fs::metadata(fd_path(*fd))
            .map_err(|_| "the handover fd is not open".to_owned())?
            .file_type();
        if kind.is_fifo() || kind.is_socket() {
            Ok(())
        } else {
            Err("refused handover fd: it is not a pipe or a socket".into())
        }
    }
}

fn fd_path(fd: RawFd) -> PathBuf {
    format!("/dev/fd/{fd}").into()
}

pub fn hand_over(to: &Handover, token: &Secret) -> Result<(), String> {
    let line = format!("{}\n", token.expose());
    match to {
        Handover::Fd(fd) => {
            let sent = write_fd(*fd, line.as_bytes());
            // Closed in every case, so that the reader sees the end.
            let closed = nix::unistd::close(*fd);
            if sent.is_err() || closed.is_err() {
                return Err("cannot write the token to the handover fd".into());
            }
            Ok(())
        }
        Handover::File(path) => {
            write_file(path, line.as_bytes()).map_err(|why| format!("bad handover file: {why}"))
        }
    }
}

fn write_fd(fd: RawFd, line: &[u8]) -> Result<(), ()> {
    // Node hands over sockets, which cannot be opened through /dev/fd on Linux. A shell hands over pipes.
    match send(fd, line, MsgFlags::empty()) {
        Ok(size) if size == line.len() => Ok(()),
        Err(Errno::ENOTSOCK) => OpenOptions::new()
            .write(true)
            .open(fd_path(fd))
            .and_then(|mut pipe| pipe.write_all(line))
            .map_err(|_| ()),
        _ => Err(()),
    }
}

fn write_file(path: &Path, line: &[u8]) -> Result<(), &'static str> {
    let folder = match path.parent() {
        Some(folder) if !folder.as_os_str().is_empty() => folder,
        _ => return Err("write the full path"),
    };
    let info = fs::symlink_metadata(folder).map_err(|_| "its folder cannot be read")?;
    if !info.is_dir() || info.uid() != nix::unistd::geteuid().as_raw() || info.mode() & 0o022 != 0 {
        return Err("its folder must belong to this user, and no other may write to it");
    }
    let mut temp = path.as_os_str().to_owned();
    temp.push(".new");
    // What a crash left behind.
    let _ = fs::remove_file(&temp);
    OpenOptions::new()
        .write(true)
        .create_new(true)
        .mode(0o600)
        .open(&temp)
        .and_then(|mut file| file.write_all(line))
        .and_then(|()| fs::rename(&temp, path))
        .map_err(|_| "it cannot be written")
}
