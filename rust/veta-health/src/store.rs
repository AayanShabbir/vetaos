//! The private database: one SQLite file (0600) in a folder of its own (0700).
use std::fs::DirBuilder;
use std::os::fd::OwnedFd;
use std::os::unix::fs::DirBuilderExt;
use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::{Connection, OpenFlags, OptionalExtension, Statement, TransactionBehavior, params};
use rustix::fs::{AtFlags, CWD, FileType, Mode, OFlags};
use rustix::io::Errno;

use crate::Error;
use crate::export::{Item, Source};
use crate::signal::{Day, Signal};
use crate::stamp::Stamp;

/// "VeHe", so that no other program's database is ever written to.
const APP: i64 = 0x5665_4865;
const VERSION: i64 = 1;

// The key is what makes a record the same record: type, time and source. A later export of the same
// record then changes nothing, also when the unit setting or the time zone of the phone has changed.
const TABLES: &str = "
    CREATE TABLE samples (
        signal INTEGER NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, source INTEGER NOT NULL,
        rank INTEGER NOT NULL, offset INTEGER NOT NULL, value REAL NOT NULL,
        PRIMARY KEY (signal, start, end, source)
    ) WITHOUT ROWID, STRICT;
    CREATE TABLE workouts (
        start INTEGER NOT NULL, end INTEGER NOT NULL, source INTEGER NOT NULL, kind TEXT NOT NULL,
        rank INTEGER NOT NULL, offset INTEGER NOT NULL, minutes REAL NOT NULL, kcal REAL, avg_hr REAL,
        PRIMARY KEY (start, end, source, kind)
    ) WITHOUT ROWID, STRICT;
    CREATE TABLE state (
        id INTEGER PRIMARY KEY CHECK (id = 1), as_of INTEGER NOT NULL, offset INTEGER NOT NULL
    ) STRICT;";

// Two records with the same key: the larger value stays, so the order in the file does not matter.
const PUT_SAMPLE: &str = "
    INSERT INTO samples (signal, start, end, source, rank, offset, value) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
    ON CONFLICT DO UPDATE SET value = max(value, excluded.value), rank = min(rank, excluded.rank)
    WHERE excluded.value > value OR excluded.rank < rank";

// A newer iOS can add numbers to an old workout. -1 stands for a missing number while comparing.
const PUT_WORKOUT: &str = "
    INSERT INTO workouts (start, end, source, kind, rank, offset, minutes, kcal, avg_hr)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
    ON CONFLICT DO UPDATE SET
        rank = min(rank, excluded.rank), minutes = max(minutes, excluded.minutes),
        kcal = nullif(max(ifnull(kcal, -1), ifnull(excluded.kcal, -1)), -1),
        avg_hr = nullif(max(ifnull(avg_hr, -1), ifnull(excluded.avg_hr, -1)), -1)
    WHERE excluded.rank < rank OR excluded.minutes > minutes
        OR ifnull(excluded.kcal, -1) > ifnull(kcal, -1) OR ifnull(excluded.avg_hr, -1) > ifnull(avg_hr, -1)";

pub struct Store {
    db: Connection,
    path: PathBuf,
    /// This run made the file.
    new: bool,
}

/// One stored record.
#[derive(Clone, Copy, Debug)]
pub struct Row {
    pub start: i64,
    pub end: i64,
    pub source: i64,
    pub rank: i64,
    /// Minutes east of UTC at the end of the record for a night, at its start for all else.
    pub offset: i32,
    pub value: f64,
}

#[derive(Debug)]
pub struct WorkoutRow {
    pub start: Stamp,
    pub end: i64,
    pub rank: i64,
    pub kind: String,
    pub minutes: f64,
    pub kcal: Option<f64>,
    pub avg_hr: Option<f64>,
}

impl Store {
    /// Opens the database, or makes it with its folder.
    pub fn create(path: &Path) -> Result<Self, Error> {
        let folder = folder(path);
        DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(folder)?;
        let (dir, path) = private(path)?;
        let name = path
            .file_name()
            .ok_or(Error::Unsafe("no database file name"))?;
        let flags =
            OFlags::RDWR | OFlags::CREATE | OFlags::EXCL | OFlags::NOFOLLOW | OFlags::CLOEXEC;
        let new = match rustix::fs::openat(&dir, name, flags, Mode::RUSR | Mode::WUSR) {
            Ok(_) => true,
            Err(Errno::EXIST) => false,
            Err(err) => return Err(err.into()),
        };
        Self::connect(&dir, path, new)
    }

    /// Opens a database that exists. Makes nothing.
    pub fn open(path: &Path) -> Result<Self, Error> {
        let (dir, path) = private(path)?;
        Self::connect(&dir, path, false)
    }

    fn connect(dir: &OwnedFd, path: PathBuf, new: bool) -> Result<Self, Error> {
        let name = path
            .file_name()
            .ok_or(Error::Unsafe("no database file name"))?;
        let info = rustix::fs::statat(dir, name, AtFlags::SYMLINK_NOFOLLOW)?;
        if FileType::from_raw_mode(info.st_mode) != FileType::RegularFile || info.st_nlink > 1 {
            return Err(Error::Unsafe("the database is not a plain file"));
        }
        if info.st_uid != rustix::process::geteuid().as_raw() || info.st_mode & 0o077 != 0 {
            return Err(Error::Unsafe(
                "the database file is open to other users, it needs mode 600",
            ));
        }
        // Read and write also for a summary: after a crash SQLite must first undo the half import.
        let flags = OpenFlags::SQLITE_OPEN_READ_WRITE
            | OpenFlags::SQLITE_OPEN_NO_MUTEX
            | OpenFlags::SQLITE_OPEN_NOFOLLOW;
        let db = Connection::open_with_flags(&path, flags)?;
        db.busy_timeout(Duration::from_secs(5))?;
        // Nothing of the content goes to a shared temporary folder.
        db.execute_batch("PRAGMA temp_store = MEMORY; PRAGMA cache_size = -4096;")?;
        Ok(Self { db, path, new })
    }

    fn pragma(&self, name: &str) -> Result<i64, Error> {
        Ok(self.db.pragma_query_value(None, name, |row| row.get(0))?)
    }

    fn is_empty(&self) -> Result<bool, Error> {
        let count = "SELECT count(*) FROM sqlite_schema";
        let count: i64 = self.db.query_row(count, [], |row| row.get(0))?;
        Ok(count == 0 && self.pragma("application_id")? == 0)
    }

    fn check_ours(&self) -> Result<(), Error> {
        if self.pragma("application_id")? != APP {
            return Err(Error::Unsafe("this is the database of another program"));
        }
        if self.pragma("user_version")? != VERSION {
            return Err(Error::Unsafe(
                "the database was made by another version of this program",
            ));
        }
        Ok(())
    }

    /// Runs `work` in one transaction. An error undoes all of it.
    pub fn fill<T>(
        &mut self,
        work: impl FnOnce(&mut Put<'_>) -> Result<T, Error>,
    ) -> Result<T, Error> {
        let empty = self.is_empty()?;
        if !empty {
            self.check_ours()?;
        }
        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if empty {
            tx.execute_batch(TABLES)?;
            tx.pragma_update(None, "application_id", APP)?;
            tx.pragma_update(None, "user_version", VERSION)?;
        }
        let done = work(&mut Put {
            db: &tx,
            sample: tx.prepare(PUT_SAMPLE)?,
            workout: tx.prepare(PUT_WORKOUT)?,
        })?;
        tx.commit()?;
        Ok(done)
    }

    /// Takes away the file again if this run made it for nothing.
    pub fn close(self, keep: bool) {
        let Self { db, path, new } = self;
        drop(db);
        if new && !keep {
            let _ = std::fs::remove_file(path);
        }
    }

    /// The moment the data is from; `None` for a database without an import.
    pub fn as_of(&self) -> Result<Option<Stamp>, Error> {
        if self.is_empty()? {
            return Ok(None);
        }
        self.check_ours()?;
        let ask = "SELECT as_of, offset FROM state";
        let read = |row: &rusqlite::Row<'_>| {
            Ok(Stamp {
                at: row.get(0)?,
                offset: row.get(1)?,
            })
        };
        Ok(self.db.query_row(ask, [], read).optional()?)
    }

    /// All records of a signal that start at or after `from`, by start.
    pub fn rows(&self, signal: &Signal, from: i64) -> Result<Vec<Row>, Error> {
        let mut ask = self.db.prepare(
            "SELECT start, end, source, rank, offset, value FROM samples WHERE signal = ?1 AND start >= ?2
             ORDER BY start, end, source",
        )?;
        let rows = ask.query_map(params![signal.number(), from], |row| {
            Ok(Row {
                start: row.get(0)?,
                end: row.get(1)?,
                source: row.get(2)?,
                rank: row.get(3)?,
                offset: row.get(4)?,
                value: row.get(5)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn workouts(&self, from: i64) -> Result<Vec<WorkoutRow>, Error> {
        let mut ask = self.db.prepare(
            "SELECT start, offset, end, rank, kind, minutes, kcal, avg_hr FROM workouts WHERE start >= ?1
             ORDER BY rank, start, end, source, kind",
        )?;
        let rows = ask.query_map([from], |row| {
            Ok(WorkoutRow {
                start: Stamp {
                    at: row.get(0)?,
                    offset: row.get(1)?,
                },
                end: row.get(2)?,
                rank: row.get(3)?,
                kind: row.get(4)?,
                minutes: row.get(5)?,
                kcal: row.get(6)?,
                avg_hr: row.get(7)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }
}

pub struct Put<'a> {
    db: &'a Connection,
    sample: Statement<'a>,
    workout: Statement<'a>,
}

impl Put<'_> {
    /// How many records are new or have changed: 0 or 1.
    pub fn item(&mut self, item: &Item) -> Result<u64, Error> {
        let changed = match item {
            Item::Exported(_) => 0,
            Item::Sample(s) => {
                let Source { id, rank } = s.source;
                let night = s.signal.day == Day::Sleep || s.signal.id == "wrist_temp";
                let offset = if night { s.end.offset } else { s.start.offset };
                let number = s.signal.number();
                let key = params![number, s.start.at, s.end.at, id, rank, offset, s.value];
                self.sample.execute(key)?
            }
            Item::Workout(w) => {
                let Source { id, rank } = w.source;
                let (start, end, offset) = (w.start.at, w.end.at, w.start.offset);
                self.workout.execute(params![
                    start, end, id, w.kind, rank, offset, w.minutes, w.kcal, w.avg_hr
                ])?
            }
        };
        Ok(changed as u64)
    }

    /// An older export that comes later does not turn the clock back.
    pub fn as_of(&mut self, at: Stamp) -> Result<(), Error> {
        self.db.execute(
            "INSERT INTO state (id, as_of, offset) VALUES (1, ?1, ?2)
             ON CONFLICT DO UPDATE SET as_of = excluded.as_of, offset = excluded.offset
             WHERE excluded.as_of > as_of",
            params![at.at, at.offset],
        )?;
        Ok(())
    }
}

fn folder(path: &Path) -> &Path {
    match path.parent() {
        Some(folder) if !folder.as_os_str().is_empty() => folder,
        _ => Path::new("."),
    }
}

/// The folder must be ours alone. Returns it with the real path of the file, links in the folder's own path resolved.
fn private(path: &Path) -> Result<(OwnedFd, PathBuf), Error> {
    let name = path
        .file_name()
        .ok_or(Error::Unsafe("no database file name"))?;
    let folder = folder(path).canonicalize()?;
    let flags = OFlags::RDONLY | OFlags::DIRECTORY | OFlags::NOFOLLOW | OFlags::CLOEXEC;
    let dir = rustix::fs::openat(CWD, &folder, flags, Mode::empty())?;
    let info = rustix::fs::fstat(&dir)?;
    if info.st_uid != rustix::process::geteuid().as_raw() || info.st_mode & 0o077 != 0 {
        return Err(Error::Unsafe(
            "the database folder is open to other users, it needs mode 700",
        ));
    }
    Ok((dir, folder.join(name)))
}
