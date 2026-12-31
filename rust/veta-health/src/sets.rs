//! The log of workout sets: one small SQLite file (0600) in a folder that only this user can open.
//!
//! It keeps what was typed in and works nothing out: veta-fit does that. All calls block.
use std::path::{Path, PathBuf};
use std::time::Duration;

use jiff::Timestamp;
use rusqlite::{Connection, OptionalExtension, Row, TransactionBehavior, params};
use serde::{Deserialize, Serialize};

use crate::Error;
use crate::store::{connect, make_file, make_folder, private};

/// "VeSe", so that no other program's database is ever written to.
const APP: i64 = 0x5665_5365;
/// 1 had `at` in whole seconds, so two sets of one second came in the order they were typed in.
const VERSION: i64 = 2;
/// How long to wait for another program that makes a database in the same folder.
const WAIT: Duration = Duration::from_secs(5);
/// As many as veta-fit reads.
pub const MAX_SETS: usize = 100_000;
/// The most that one `list` gives.
pub const MAX_PAGE: usize = 500;

// `at` is `time` in nanoseconds since 1970, which is all that a time of a set can say.
// AUTOINCREMENT: the number of a deleted set never comes back for another one.
const TABLE: &str = "
    CREATE TABLE sets (
        id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, time TEXT NOT NULL, exercise TEXT NOT NULL,
        weight_g INTEGER, reps INTEGER NOT NULL, effort REAL
    ) STRICT;
    CREATE INDEX sets_at ON sets (at, id);";
const FIELDS: &str = "id, time, exercise, weight_g, reps, effort";

/// What a person logs. `null` means not known.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "WorkoutSetInput"))]
pub struct Entry {
    /// An id such as `back_squat`: small letters, digits and `_`.
    pub exercise: String,
    pub weight_g: Option<i32>,
    pub reps: u32,
    /// 1 to 10.
    pub effort: Option<f64>,
    /// RFC 3339 with its offset, kept as it was written.
    pub time: String,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "WorkoutSet"))]
pub struct Logged {
    pub id: i64,
    #[serde(flatten)]
    #[cfg_attr(feature = "ts", ts(flatten))]
    pub entry: Entry,
}

/// The newest sets first.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "WorkoutSetPage"))]
pub struct Page {
    pub sets: Vec<Logged>,
    /// All sets in the log, not only these.
    pub total: usize,
    /// The `before` of the next page. `null`: this was the last one.
    pub next: Option<i64>,
}

/// Where the log is. Every call opens it anew, so a file that was swapped is looked at again.
#[derive(Clone, Debug)]
pub struct Sets(PathBuf);

/// The limits of veta-fit, so that a set which is in the log never makes a whole answer fail.
fn check(entry: &Entry) -> Result<i64, Error> {
    let plain = |b: u8| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_';
    if !(1..=64).contains(&entry.exercise.len()) || !entry.exercise.bytes().all(plain) {
        return Err(Error::BadSet(
            "the exercise must be 1 to 64 small letters, digits or _",
        ));
    }
    if !(1..=1000).contains(&entry.reps) {
        return Err(Error::BadSet("reps must be 1 to 1000"));
    }
    if entry
        .weight_g
        .is_some_and(|g| !(-1_000_000..=1_000_000).contains(&g))
    {
        return Err(Error::BadSet("weight must be at most 1000 kg, in grams"));
    }
    if entry.effort.is_some_and(|e| !(1.0..=10.0).contains(&e)) {
        return Err(Error::BadSet("effort must be 1 to 10, or null"));
    }
    let bad = || Error::BadSet("the time must look like 2026-12-25T18:00:00-05:00");
    let text = entry.time.as_bytes();
    // jiff also reads other forms, which another reader of this log would not.
    let marks = [(4, b'-'), (7, b'-'), (10, b'T'), (13, b':'), (16, b':')];
    if !(20..=35).contains(&text.len()) || marks.iter().any(|&(i, mark)| text[i] != mark) {
        return Err(bad());
    }
    let end = &text[19..];
    let whole = end.last() == Some(&b'Z') || (end.len() >= 6 && end[end.len() - 3] == b':');
    let at = entry.time.parse::<Timestamp>().map_err(|_| bad())?;
    // 1970 to 2199.
    if !whole || !(0..7_258_118_400).contains(&at.as_second()) {
        return Err(Error::BadSet("the time must be a full one after 1970"));
    }
    i64::try_from(at.as_nanosecond()).map_err(|_| bad())
}

fn read(row: &Row<'_>) -> rusqlite::Result<Logged> {
    Ok(Logged {
        id: row.get(0)?,
        entry: Entry {
            time: row.get(1)?,
            exercise: row.get(2)?,
            weight_g: row.get(3)?,
            reps: row.get(4)?,
            effort: row.get(5)?,
        },
    })
}

fn pragma(db: &Connection, name: &str) -> Result<i64, Error> {
    Ok(db.pragma_query_value(None, name, |row| row.get(0))?)
}

fn is_empty(db: &Connection) -> Result<bool, Error> {
    let tables = "SELECT count(*) FROM sqlite_schema";
    let tables: i64 = db.query_row(tables, [], |row| row.get(0))?;
    Ok(tables == 0 && pragma(db, "application_id")? == 0)
}

fn count(db: &Connection) -> Result<usize, Error> {
    let count: i64 = db.query_row("SELECT count(*) FROM sets", [], |row| row.get(0))?;
    Ok(usize::try_from(count).unwrap_or(usize::MAX))
}

impl Sets {
    pub fn at(path: impl Into<PathBuf>) -> Self {
        Self(path.into())
    }

    fn check_ours(db: &mut Connection) -> Result<(), Error> {
        if pragma(db, "application_id")? == APP && pragma(db, "user_version")? == 1 {
            Self::finer(db)?;
        }
        if pragma(db, "application_id")? != APP || pragma(db, "user_version")? != VERSION {
            return Err(Error::Unsafe(
                "this is the database of another program or version",
            ));
        }
        Ok(())
    }

    /// Brings a log of version 1 to this one, all or nothing. What was typed in stays as it is.
    fn finer(db: &mut Connection) -> Result<(), Error> {
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        // Another call may have done it while this one waited.
        if pragma(&tx, "user_version")? != 1 {
            return Ok(());
        }
        let times = {
            let mut ask = tx.prepare("SELECT id, at, time FROM sets")?;
            let row = |row: &Row<'_>| Ok((row.get(0)?, row.get(1)?, row.get(2)?));
            ask.query_map([], row)?
                .collect::<Result<Vec<(i64, i64, String)>, _>>()?
        };
        let mut put = tx.prepare("UPDATE sets SET at = ?2 WHERE id = ?1")?;
        for (id, second, time) in times {
            let at = time.parse::<Timestamp>().ok();
            let at = at.and_then(|at| i64::try_from(at.as_nanosecond()).ok());
            put.execute([id, at.unwrap_or(second.saturating_mul(1_000_000_000))])?;
        }
        drop(put);
        tx.pragma_update(None, "user_version", VERSION)?;
        Ok(tx.commit()?)
    }

    /// `None` when nothing was logged yet.
    fn open(&self) -> Result<Option<Connection>, Error> {
        let opened = private(&self.0).and_then(|(dir, path)| connect(&dir, &path));
        match opened {
            // Another call is just making it.
            Ok(db) if is_empty(&db)? => Ok(None),
            Ok(mut db) => {
                Self::check_ours(&mut db)?;
                Ok(Some(db))
            }
            Err(Error::NotFound) => Ok(None),
            Err(err) => Err(err),
        }
    }

    fn open_or_make(&self) -> Result<Connection, Error> {
        if let Some(db) = self.open()? {
            return Ok(db);
        }
        self.make(&self.0)
    }

    fn make(&self, path: &Path) -> Result<Connection, Error> {
        let (dir, path, _lock, mut made) = make_folder(path, Some(WAIT))?;
        make_file(&dir, &path, &mut made)?;
        let mut db = connect(&dir, &path)?;
        // Another program may have made it while this one waited for the folder.
        if is_empty(&db)? {
            let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
            tx.execute_batch(TABLE)?;
            tx.pragma_update(None, "application_id", APP)?;
            tx.pragma_update(None, "user_version", VERSION)?;
            tx.commit()?;
        }
        Self::check_ours(&mut db)?;
        made.keep();
        Ok(db)
    }

    pub fn add(&self, entry: &Entry) -> Result<Logged, Error> {
        let at = check(entry)?;
        let mut db = self.open_or_make()?;
        let tx = db.transaction_with_behavior(TransactionBehavior::Immediate)?;
        if count(&tx)? >= MAX_SETS {
            return Err(Error::BadSet("the log is full: it holds 100000 sets"));
        }
        tx.execute(
            "INSERT INTO sets (at, time, exercise, weight_g, reps, effort) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![at, entry.time, entry.exercise, entry.weight_g, entry.reps, entry.effort],
        )?;
        let id = tx.last_insert_rowid();
        tx.commit()?;
        Ok(Logged {
            id,
            entry: entry.clone(),
        })
    }

    /// Puts `entry` in the place of the set with this number. [`Error::NotFound`] when there is none.
    pub fn edit(&self, id: i64, entry: &Entry) -> Result<Logged, Error> {
        let at = check(entry)?;
        let db = self.open()?.ok_or(Error::NotFound)?;
        let changed = db.execute(
            "UPDATE sets SET at = ?2, time = ?3, exercise = ?4, weight_g = ?5, reps = ?6, effort = ?7 WHERE id = ?1",
            params![id, at, entry.time, entry.exercise, entry.weight_g, entry.reps, entry.effort],
        )?;
        if changed == 0 {
            return Err(Error::NotFound);
        }
        Ok(Logged {
            id,
            entry: entry.clone(),
        })
    }

    pub fn delete(&self, id: i64) -> Result<(), Error> {
        let db = self.open()?.ok_or(Error::NotFound)?;
        match db.execute("DELETE FROM sets WHERE id = ?1", [id])? {
            0 => Err(Error::NotFound),
            _ => Ok(()),
        }
    }

    /// The newest `limit` sets, or those that come after the set `before` in that order.
    pub fn list(&self, before: Option<i64>, limit: usize) -> Result<Page, Error> {
        let limit = limit.clamp(1, MAX_PAGE);
        let Some(db) = self.open()? else {
            return match before {
                Some(_) => Err(Error::NotFound),
                None => Ok(Page {
                    sets: Vec::new(),
                    total: 0,
                    next: None,
                }),
            };
        };
        let from: (i64, i64) = match before {
            None => (i64::MAX, i64::MAX),
            Some(id) => {
                let at = db.query_row("SELECT at FROM sets WHERE id = ?1", [id], |row| row.get(0));
                (at.optional()?.ok_or(Error::NotFound)?, id)
            }
        };
        let mut ask = db.prepare(&format!(
            "SELECT {FIELDS} FROM sets WHERE (at, id) < (?1, ?2) ORDER BY at DESC, id DESC LIMIT ?3"
        ))?;
        // One more than asked for says whether there is a next page.
        let most = i64::try_from(limit + 1).unwrap_or(i64::MAX);
        let mut sets = ask
            .query_map(params![from.0, from.1, most], read)?
            .collect::<Result<Vec<_>, _>>()?;
        let more = sets.len() > limit;
        sets.truncate(limit);
        Ok(Page {
            next: sets.last().filter(|_| more).map(|set| set.id),
            total: count(&db)?,
            sets,
        })
    }

    /// Every set, oldest first.
    pub fn all(&self) -> Result<Vec<Logged>, Error> {
        let Some(db) = self.open()? else {
            return Ok(Vec::new());
        };
        let most = i64::try_from(MAX_SETS).unwrap_or(i64::MAX);
        let mut ask = db.prepare(&format!(
            "SELECT {FIELDS} FROM sets ORDER BY at, id LIMIT ?1"
        ))?;
        let sets = ask.query_map([most], read)?;
        Ok(sets.collect::<Result<_, _>>()?)
    }
}
