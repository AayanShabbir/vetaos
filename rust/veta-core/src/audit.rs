//! The list of everything that was prepared, confirmed and done. It is only ever added to.
use std::io::{self, SeekFrom};
use std::os::unix::fs::MetadataExt;
use std::path::Path;

use axum::http::StatusCode;
use nix::fcntl::OFlag;
use tokio::fs::{File, OpenOptions};
use tokio::io::{AsyncReadExt, AsyncSeekExt, AsyncWriteExt};
use tokio::sync::Mutex;

use crate::error::Refusal;
use crate::now;
use crate::secret::{check_folder, check_private};
use crate::wire::{AuditEntry, AuditEvent, AuditList};

const MAX_ENTRIES: usize = 500;
/// Far more than 500 lines need.
const MAX_TAIL: u64 = 1024 * 1024;

pub struct Audit {
    /// Reads go through it too: the path could lead to another file by then.
    pub(crate) file: Mutex<File>,
}

/// What the lines of one action have in common.
#[derive(Clone)]
pub struct Subject {
    pub name: String,
    pub confirm_ref: String,
    pub target_id: Option<String>,
}

impl Audit {
    pub async fn open(path: &Path) -> io::Result<Self> {
        let bad = |why: &str| io::Error::other(format!("bad audit file: {why}"));
        check_folder(path).map_err(bad)?;
        let file = OpenOptions::new()
            .create(true)
            .read(true)
            .append(true)
            .mode(0o600)
            .custom_flags((OFlag::O_NOFOLLOW | OFlag::O_NONBLOCK).bits())
            .open(path)
            .await
            .map_err(|err| bad(&err.kind().to_string()))?;
        let file = file.into_std().await;
        check_private(&file).map_err(bad)?;
        let mut file = File::from_std(file);
        // A crash can leave half a line. The next entry must not become a part of it.
        if file.metadata().await?.len() > 0 {
            let mut last = [0];
            file.seek(SeekFrom::End(-1)).await?;
            file.read_exact(&mut last).await?;
            if last != *b"\n" {
                file.write_all(b"\n").await?;
                file.flush().await?;
            }
        }
        Ok(Self {
            file: Mutex::new(file),
        })
    }

    /// Returns only after the line is on the disk. Whoever calls this before an action stops when it fails.
    pub async fn add(
        &self,
        event: AuditEvent,
        subject: &Subject,
        code: Option<&str>,
    ) -> Result<(), Refusal> {
        let entry = AuditEntry {
            at: now(),
            event,
            name: subject.name.clone(),
            confirm_ref: subject.confirm_ref.clone(),
            target_id: subject.target_id.clone(),
            code: code.map(Into::into),
        };
        let mut line = serde_json::to_vec(&entry).expect("an entry has only string keys");
        line.push(b'\n');
        let mut file = self.file.lock().await;
        let written = async {
            if file.metadata().await?.nlink() == 0 {
                // Someone deleted it. A line in it now would be seen by nobody.
                return Err(io::ErrorKind::NotFound.into());
            }
            file.write_all(&line).await?;
            file.flush().await?;
            file.sync_data().await
        };
        written.await.map_err(|error| {
            eprintln!("veta-core: cannot write the audit list: {}", error.kind());
            Refusal::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "audit_failed",
                "The audit list cannot be written.",
            )
        })
    }

    pub async fn list(&self) -> Result<AuditList, Refusal> {
        let read = async {
            let mut file = self.file.lock().await;
            let start = file.metadata().await?.len().saturating_sub(MAX_TAIL);
            file.seek(SeekFrom::Start(start)).await?;
            let mut bytes = Vec::new();
            (&mut *file).take(MAX_TAIL).read_to_end(&mut bytes).await?;
            io::Result::Ok((bytes, start > 0))
        };
        let (bytes, cut) = read.await.map_err(|_| {
            Refusal::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "audit_unreadable",
                "The audit list cannot be read.",
            )
        })?;
        let mut unreadable = 0;
        let mut entries = Vec::new();
        for line in bytes.split(|b| *b == b'\n').skip(usize::from(cut)) {
            match serde_json::from_slice(line) {
                _ if line.is_empty() => {}
                Ok(entry) => entries.push(entry),
                Err(_) => unreadable += 1,
            }
        }
        let entries = entries.split_off(entries.len().saturating_sub(MAX_ENTRIES));
        Ok(AuditList {
            entries,
            unreadable,
        })
    }
}
