//! The private database: one SQLite file (0600) in a folder of its own (0700).
use std::fs::{DirBuilder, File, TryLockError};
use std::os::fd::OwnedFd;
use std::os::unix::fs::DirBuilderExt;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use jiff::tz::TimeZone;
use rusqlite::{Connection, OpenFlags, OptionalExtension, Statement, TransactionBehavior, params};
use rustix::fs::{AtFlags, CWD, FileType, Mode, OFlags};
use rustix::io::Errno;

use crate::Error;
use crate::export::{Clock, Item, Sample, Source, Workout};
use crate::signal::Signal;
use crate::stamp::{self, Stamp};

/// "VeHe", so that no other program's database is ever written to.
const APP: i64 = 0x5665_4865;
const VERSION: i64 = 2;

// The key is what makes a record the same record: type, time and source. A later export of the same
// record then changes nothing, also when the unit setting or the time zone of the phone has changed.
// `own` is 0 when `offset` is only the one of the export. `zones` says where the person was, by the hour.
const TABLES: &str = "
    CREATE TABLE samples (
        signal INTEGER NOT NULL, start INTEGER NOT NULL, end INTEGER NOT NULL, source INTEGER NOT NULL,
        rank INTEGER NOT NULL, own INTEGER NOT NULL, offset INTEGER NOT NULL, value REAL NOT NULL,
        PRIMARY KEY (signal, start, end, source)
    ) WITHOUT ROWID, STRICT;
    CREATE TABLE workouts (
        start INTEGER NOT NULL, end INTEGER NOT NULL, source INTEGER NOT NULL, kind TEXT NOT NULL,
        rank INTEGER NOT NULL, own INTEGER NOT NULL, offset INTEGER NOT NULL,
        minutes REAL NOT NULL, kcal REAL, avg_hr REAL,
        PRIMARY KEY (start, end, source, kind)
    ) WITHOUT ROWID, STRICT;
    CREATE TABLE zones (at INTEGER NOT NULL, name TEXT NOT NULL, PRIMARY KEY (at, name)) WITHOUT ROWID, STRICT;
    CREATE TABLE state (
        id INTEGER PRIMARY KEY CHECK (id = 1), as_of INTEGER NOT NULL, offset INTEGER NOT NULL
    ) STRICT;";

const CLEAR: &str = "
    DROP TABLE IF EXISTS samples; DROP TABLE IF EXISTS workouts;
    DROP TABLE IF EXISTS zones; DROP TABLE IF EXISTS state;";

// Two records with the same key: the larger value stays, so the order in the file does not matter.
const PUT_SAMPLE: &str = "
    INSERT INTO samples (signal, start, end, source, rank, own, offset, value)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
    ON CONFLICT DO UPDATE SET
        value = max(value, excluded.value), rank = min(rank, excluded.rank), own = max(own, excluded.own),
        offset = iif(excluded.own > own, excluded.offset, offset)
    WHERE excluded.value > value OR excluded.rank < rank OR excluded.own > own";

// A newer iOS can add numbers to an old workout. -1 stands for a missing number while comparing.
const PUT_WORKOUT: &str = "
    INSERT INTO workouts (start, end, source, kind, rank, own, offset, minutes, kcal, avg_hr)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
    ON CONFLICT DO UPDATE SET
        rank = min(rank, excluded.rank), own = max(own, excluded.own),
        offset = iif(excluded.own > own, excluded.offset, offset), minutes = max(minutes, excluded.minutes),
        kcal = nullif(max(ifnull(kcal, -1), ifnull(excluded.kcal, -1)), -1),
        avg_hr = nullif(max(ifnull(avg_hr, -1), ifnull(excluded.avg_hr, -1)), -1)
    WHERE excluded.rank < rank OR excluded.own > own OR excluded.minutes > minutes
        OR ifnull(excluded.kcal, -1) > ifnull(kcal, -1) OR ifnull(excluded.avg_hr, -1) > ifnull(avg_hr, -1)";

/// The fields go in this order: the database is closed, then what was made for nothing is taken away,
/// and only then may the next import start.
pub struct Store {
    db: Connection,
    made: Made,
    _lock: Option<File>,
}

/// What this run made on the disk. Taken away again when it is dropped, unless something was imported.
#[derive(Default)]
pub(crate) struct Made {
    file: Option<PathBuf>,
    /// The deepest one first.
    folders: Vec<PathBuf>,
}

impl Made {
    /// From here on there is something to keep.
    pub(crate) fn keep(&mut self) {
        self.file = None;
        self.folders.clear();
    }
}

impl Drop for Made {
    fn drop(&mut self) {
        if let Some(file) = &self.file {
            let _ = std::fs::remove_file(file);
        }
        for folder in &self.folders {
            // Fails, as it should, when something else is in there by now.
            let _ = std::fs::remove_dir(folder);
        }
    }
}

/// Where the person was: moments with the zone that a record named then, by time.
struct Travels(Vec<(i64, TimeZone)>);

impl Travels {
    /// The clock at the place of the record that is nearest in time.
    fn offset(&self, at: i64, written: i32) -> i32 {
        let next = self.0.partition_point(|stop| stop.0 < at);
        let near = self.0[next.saturating_sub(1)..].iter().take(2);
        let zone = near.min_by_key(|stop| (stop.0 - at).abs());
        let stamp = Stamp {
            at,
            offset: written,
        };
        zone.map_or(written, |(_, zone)| stamp.moved(zone).offset)
    }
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
    /// Opens the database, or makes it with its folder. Waits while another import into this folder runs.
    pub fn create(path: &Path) -> Result<Self, Error> {
        let (dir, path, lock, mut made) = make_folder(path, None)?;
        make_file(&dir, &path, &mut made)?;
        let db = match connect(&dir, &path) {
            Ok(db) => db,
            Err(err) => {
                // While the lock is still held.
                drop(made);
                return Err(err);
            }
        };
        Ok(Self {
            db,
            made,
            _lock: Some(lock),
        })
    }

    /// Opens a database that exists. Makes nothing.
    pub fn open(path: &Path) -> Result<Self, Error> {
        let (dir, path) = private(path)?;
        Ok(Self {
            db: connect(&dir, &path)?,
            made: Made::default(),
            _lock: None,
        })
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
                "the database was made by another version of this program, import again with --replace",
            ));
        }
        Ok(())
    }

    /// Runs `work` in one transaction. An error undoes all of it. `replace` starts from nothing.
    pub fn fill<T>(
        &mut self,
        replace: bool,
        work: impl FnOnce(&mut Put<'_>) -> Result<T, Error>,
    ) -> Result<T, Error> {
        let empty = self.is_empty()?;
        let clear = replace && !empty && self.pragma("application_id")? == APP;
        if !empty && !clear {
            self.check_ours()?;
        }
        let tx = self
            .db
            .transaction_with_behavior(TransactionBehavior::Immediate)?;
        if clear {
            tx.execute_batch(CLEAR)?;
        }
        if empty || clear {
            tx.execute_batch(TABLES)?;
            tx.pragma_update(None, "application_id", APP)?;
            tx.pragma_update(None, "user_version", VERSION)?;
        }
        let done = work(&mut Put {
            db: &tx,
            sample: tx.prepare(PUT_SAMPLE)?,
            workout: tx.prepare(PUT_WORKOUT)?,
            zone: tx.prepare("INSERT OR IGNORE INTO zones (at, name) VALUES (?1, ?2)")?,
        })?;
        tx.commit()?;
        self.made.keep();
        Ok(done)
    }

    fn travels(&self) -> Result<Travels, Error> {
        let mut ask = self
            .db
            .prepare("SELECT at, name FROM zones ORDER BY at, name")?;
        let stops = ask.query_map([], |row| Ok((row.get(0)?, row.get::<_, String>(1)?)))?;
        let mut travels = Vec::new();
        for stop in stops {
            let (at, name) = stop?;
            travels.extend(stamp::zone(&name).map(|zone| (at, zone)));
        }
        Ok(Travels(travels))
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
        self.some_rows(signal, from, -1)
    }

    /// The day of the very first record of a signal.
    pub fn first_day(&self, signal: &Signal) -> Result<Option<i32>, Error> {
        let first = self.some_rows(signal, i64::MIN, 1)?;
        let day = |row: &Row| Stamp {
            at: row.start,
            offset: row.offset,
        };
        Ok(first.first().map(|row| day(row).day()))
    }

    /// The newest values of a signal by their start, oldest first.
    pub fn newest(&self, signal: &Signal, most: usize) -> Result<Vec<(i64, f64)>, Error> {
        let most = i64::try_from(most).unwrap_or(i64::MAX);
        let mut ask = self.db.prepare(
            "SELECT start, value FROM samples WHERE signal = ?1
             ORDER BY start DESC, end DESC, source DESC LIMIT ?2",
        )?;
        let rows = ask.query_map(params![signal.number(), most], |row| {
            Ok((row.get(0)?, row.get(1)?))
        })?;
        let mut rows = rows.collect::<Result<Vec<_>, _>>()?;
        rows.reverse();
        Ok(rows)
    }

    fn some_rows(&self, signal: &Signal, from: i64, most: i64) -> Result<Vec<Row>, Error> {
        let travels = self.travels()?;
        let mut ask = self.db.prepare(
            "SELECT start, end, source, rank, own, offset, value FROM samples WHERE signal = ?1 AND start >= ?2
             ORDER BY start, end, source LIMIT ?3",
        )?;
        let rows = ask.query_map(params![signal.number(), from, most], |row| {
            let (start, end, mut offset) = (row.get(0)?, row.get(1)?, row.get(5)?);
            if !row.get::<_, bool>(4)? {
                offset = travels.offset(if signal.is_night() { end } else { start }, offset);
            }
            Ok(Row {
                start,
                end,
                source: row.get(2)?,
                rank: row.get(3)?,
                offset,
                value: row.get(6)?,
            })
        })?;
        Ok(rows.collect::<Result<_, _>>()?)
    }

    pub fn workouts(&self, from: i64) -> Result<Vec<WorkoutRow>, Error> {
        let travels = self.travels()?;
        let mut ask = self.db.prepare(
            "SELECT start, offset, end, rank, kind, minutes, kcal, avg_hr, own FROM workouts WHERE start >= ?1
             ORDER BY rank, start, end, source, kind",
        )?;
        let rows = ask.query_map([from], |row| {
            let (at, mut offset) = (row.get(0)?, row.get(1)?);
            if !row.get::<_, bool>(8)? {
                offset = travels.offset(at, offset);
            }
            Ok(WorkoutRow {
                start: Stamp { at, offset },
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
    zone: Statement<'a>,
}

impl Put<'_> {
    /// How many records are new or have changed: 0 or 1.
    pub fn item(&mut self, item: &Item) -> Result<u64, Error> {
        if let Item::Sample(Sample { start, clock, .. })
        | Item::Workout(Workout { start, clock, .. }) = item
            && let Clock::Named(name) = clock
        {
            let hour = start.at - start.at.rem_euclid(3600);
            self.zone.execute(params![hour, name])?;
        }
        let changed = match item {
            Item::Exported(_) => 0,
            Item::Sample(s) => {
                let Source { id, rank } = s.source;
                let time = if s.signal.is_night() { s.end } else { s.start };
                self.sample.execute(params![
                    s.signal.number(),
                    s.start.at,
                    s.end.at,
                    id,
                    rank,
                    s.clock != Clock::Export,
                    time.offset,
                    s.value
                ])?
            }
            Item::Workout(w) => {
                let Source { id, rank } = w.source;
                self.workout.execute(params![
                    w.start.at,
                    w.end.at,
                    id,
                    w.kind,
                    rank,
                    w.clock != Clock::Export,
                    w.start.offset,
                    w.minutes,
                    w.kcal,
                    w.avg_hr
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

/// Makes the folder if it is missing, and holds it against every other program that makes something in it.
/// Dropped in reverse, what was made for nothing goes before the lock does.
/// With `most` it gives up after that long, and then nothing was made.
pub(crate) fn make_folder(
    path: &Path,
    most: Option<Duration>,
) -> Result<(OwnedFd, PathBuf, File, Made), Error> {
    let mut made = Made::default();
    let folder = folder(path);
    let missing = folder
        .ancestors()
        .take_while(|folder| !folder.as_os_str().is_empty() && folder.symlink_metadata().is_err());
    made.folders.extend(missing.map(Path::to_path_buf));
    DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(folder)?;
    let (dir, path) = private(path)?;
    // Without it, an import that fails could take away the file that another one just filled.
    let lock = File::from(dir.try_clone()?);
    match most {
        None => lock.lock()?,
        Some(most) => {
            let end = Instant::now() + most;
            while let Err(why) = lock.try_lock() {
                match why {
                    TryLockError::Error(why) => return Err(why.into()),
                    TryLockError::WouldBlock if Instant::now() >= end => {
                        let busy = "another program works in this folder, nothing was written";
                        return Err(Error::Database(busy.into()));
                    }
                    TryLockError::WouldBlock => std::thread::sleep(Duration::from_millis(20)),
                }
            }
        }
    }
    Ok((dir, path, lock, made))
}

/// Makes an empty file with mode 600, unless there is something already.
pub(crate) fn make_file(dir: &OwnedFd, path: &Path, made: &mut Made) -> Result<(), Error> {
    let name = path
        .file_name()
        .ok_or(Error::Unsafe("no database file name"))?;
    let flags = OFlags::RDWR | OFlags::CREATE | OFlags::EXCL | OFlags::NOFOLLOW | OFlags::CLOEXEC;
    match rustix::fs::openat(dir, name, flags, Mode::RUSR | Mode::WUSR) {
        Ok(_) => made.file = Some(path.to_path_buf()),
        Err(Errno::EXIST) => {}
        Err(err) => return Err(err.into()),
    }
    Ok(())
}

/// Opens a file that exists, if it is a plain one that only this user can open.
pub(crate) fn connect(dir: &OwnedFd, path: &Path) -> Result<Connection, Error> {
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
    let db = Connection::open_with_flags(path, flags)?;
    db.busy_timeout(Duration::from_secs(5))?;
    // Nothing of the content goes to a shared temporary folder.
    // What is taken out of the database is overwritten.
    db.execute_batch(
        "PRAGMA temp_store = MEMORY; PRAGMA cache_size = -4096; PRAGMA secure_delete = ON;",
    )?;
    Ok(db)
}

fn folder(path: &Path) -> &Path {
    match path.parent() {
        Some(folder) if !folder.as_os_str().is_empty() => folder,
        _ => Path::new("."),
    }
}

/// The folder must be ours alone. Returns it with the real path of the file, links in the folder's own path resolved.
pub(crate) fn private(path: &Path) -> Result<(OwnedFd, PathBuf), Error> {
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
