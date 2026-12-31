//! Kept answers on disk: a folder of our own (0700) with one file (0600) for each address.
//! All calls block. A file that is missing, damaged or not ours counts as not kept.
use std::fs::{DirBuilder, File};
use std::io::{Read, Write};
use std::os::fd::OwnedFd;
use std::os::unix::fs::DirBuilderExt;
use std::path::Path;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use rustix::fs::{AtFlags, CWD, Dir, FileType, Mode, OFlags};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use sha2::{Digest, Sha256};
use time::OffsetDateTime;

/// A body can grow when it is stored as a JSON string.
const MAX_FILE: u64 = 4 * crate::transport::MAX_BODY as u64;
const MAX_TOTAL: u64 = 256 * 1024 * 1024;
const MAX_AGE_SECONDS: i64 = 14 * 24 * 60 * 60;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(crate) struct Entry {
    pub key: String,
    pub etag: Option<String>,
    /// A 304 does not repeat it.
    pub link: Option<String>,
    /// For how long GitHub said not to ask again.
    pub max_age: i64,
    #[serde(with = "time::serde::rfc3339")]
    pub fetched_at: OffsetDateTime,
    pub body: String,
}

pub(crate) struct Cache {
    dir: OwnedFd,
}

impl Cache {
    pub fn open(path: &Path) -> Result<Self, &'static str> {
        DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(path)
            .map_err(|_| "the cache folder cannot be made")?;
        let flags = OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC;
        let dir = rustix::fs::openat(CWD, path, flags, Mode::empty())
            .map_err(|_| "the cache folder cannot be opened")?;
        if !is_private(&dir) {
            return Err("the cache folder is open to other users");
        }
        let cache = Self { dir };
        cache.prune();
        Ok(cache)
    }

    pub fn load(&self, key: &str) -> Option<Entry> {
        self.read::<Entry>(&name(key)).filter(|e| e.key == key)
    }

    pub fn save(&self, entry: &Entry) {
        self.write(&name(&entry.key), entry);
    }

    pub fn remove(&self, key: &str) {
        let _ = rustix::fs::unlinkat(&self.dir, name(key), AtFlags::empty());
    }

    pub fn read<V: DeserializeOwned>(&self, name: &str) -> Option<V> {
        // NONBLOCK so that a planted pipe cannot hang us.
        let flags = OFlags::RDONLY | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC;
        let fd = rustix::fs::openat(&self.dir, name, flags, Mode::empty()).ok()?;
        let kind = FileType::from_raw_mode(rustix::fs::fstat(&fd).ok()?.st_mode);
        if kind != FileType::RegularFile || !is_private(&fd) {
            return None;
        }
        let mut data = Vec::new();
        File::from(fd).take(MAX_FILE).read_to_end(&mut data).ok()?;
        serde_json::from_slice(&data).ok()
    }

    /// In one step, so that a reader sees the old file or the new one. A failure only costs a call later.
    pub fn write(&self, name: &str, value: &impl Serialize) {
        static COUNT: AtomicU32 = AtomicU32::new(0);
        let count = COUNT.fetch_add(1, Ordering::Relaxed);
        let temp = format!(".{name}.{}.{count}", std::process::id());
        let flags =
            OFlags::WRONLY | OFlags::CREATE | OFlags::EXCL | OFlags::NOFOLLOW | OFlags::CLOEXEC;
        let Ok(data) = serde_json::to_vec(value) else {
            return;
        };
        let mode = Mode::RUSR | Mode::WUSR;
        let Ok(fd) = rustix::fs::openat(&self.dir, &temp, flags, mode) else {
            return;
        };
        let written = File::from(fd).write_all(&data).is_ok();
        if !written || rustix::fs::renameat(&self.dir, &temp, &self.dir, name).is_err() {
            let _ = rustix::fs::unlinkat(&self.dir, &temp, AtFlags::empty());
        }
    }

    /// Reads, changes and writes one file while no other process does the same.
    pub fn update<V: Serialize + DeserializeOwned>(
        &self,
        name: &str,
        change: impl FnOnce(Option<V>) -> V,
    ) {
        // Without the lock the change is still made: that is better than losing it.
        let _lock = self.lock(&format!("{name}.lock"));
        self.write(name, &change(self.read(name)));
    }

    /// Waits one second at most: a process that was put to sleep with the lock must not stop this one.
    fn lock(&self, name: &str) -> Option<File> {
        let open = |more: OFlags| {
            let flags = OFlags::RDWR | OFlags::NOFOLLOW | OFlags::NONBLOCK | OFlags::CLOEXEC;
            let mode = Mode::RUSR | Mode::WUSR;
            let fd = rustix::fs::openat(&self.dir, name, flags | more, mode).ok()?;
            is_private(&fd).then_some(fd)
        };
        // Two steps, because on macOS a plain CREATE fails with "not found" when several race.
        let create = OFlags::CREATE | OFlags::EXCL;
        let fd = open(create).or_else(|| open(OFlags::empty())).or_else(|| {
            // Not ours: a link, or open to others.
            let _ = rustix::fs::unlinkat(&self.dir, name, AtFlags::empty());
            open(create)
        })?;
        let file = File::from(fd);
        for _ in 0..100 {
            if file.try_lock().is_ok() {
                return Some(file);
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        None
    }

    /// Removes files older than two weeks, then the oldest while all together are too large.
    fn prune(&self) {
        let Ok(files) = Dir::read_from(&self.dir) else {
            return;
        };
        let mut kept = Vec::new();
        for file in files.flatten() {
            if let Ok(info) =
                rustix::fs::statat(&self.dir, file.file_name(), AtFlags::SYMLINK_NOFOLLOW)
                && FileType::from_raw_mode(info.st_mode) == FileType::RegularFile
                // Removing a lock would split it, and the note about calls must outlive any answer.
                && !file.file_name().to_bytes().starts_with(b"rate.")
            {
                kept.push((info.st_mtime, info.st_size, file.file_name().to_owned()));
            }
        }
        let now = SystemTime::now().duration_since(UNIX_EPOCH);
        let now = now.map_or(0, |d| d.as_secs().cast_signed());
        kept.sort_unstable_by(|a, b| b.cmp(a));
        let mut total = 0;
        for (modified, size, file) in kept {
            total += size.cast_unsigned();
            if now - modified > MAX_AGE_SECONDS || total > MAX_TOTAL {
                let _ = rustix::fs::unlinkat(&self.dir, &file, AtFlags::empty());
            }
        }
    }
}

fn is_private(fd: &OwnedFd) -> bool {
    rustix::fs::fstat(fd).is_ok_and(|info| {
        info.st_uid == rustix::process::geteuid().as_raw() && info.st_mode & 0o077 == 0
    })
}

fn name(key: &str) -> String {
    format!("{:x}.json", Sha256::digest(key))
}
