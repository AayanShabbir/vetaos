//! Reads the file that the iPhone's Health app writes with "Export All Health Data".
//!
//! One pass, flat memory: `file` opens the zip or the XML, `export` picks the few record types on
//! the allow-list, `store` keeps them in a private SQLite file, `daily` makes one number per local
//! day and `report` compares them with the person's own past. All calls block.
//! No error ever carries a health value, a name or a path. It is not medical advice.
use std::collections::BTreeMap;
use std::fmt;
use std::io;
use std::path::Path;

use rustix::io::Errno;
use serde::Serialize;

mod daily;
mod export;
mod file;
mod report;
pub mod sets;
mod signal;
mod stamp;
mod store;

pub use report::{
    Baseline, Note, Part, Point, Range, Readiness, SignalReport, SourceState, Summary,
    WorkoutReport,
};

pub use export::Skipped;

use export::Item;
use stamp::Stamp;
use store::Store;

/// The longest range `summary` accepts, in days.
pub const MAX_DAYS: u32 = 730;

#[derive(Debug)]
pub enum Error {
    NotFound,
    Unsafe(&'static str),
    /// Cut off or damaged. Nothing was imported.
    Broken {
        what: &'static str,
        at: Option<Place>,
    },
    NotHealth(&'static str),
    Database(String),
    /// A workout set that cannot be true, or no place for it.
    BadSet(&'static str),
    /// Whoever watched the reading ended it. Nothing was imported.
    Stopped,
    Io(io::Error),
}

/// How far the reading of an export is, in unpacked bytes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Progress {
    pub read: u64,
    /// What the file says it holds. A zip can be wrong about it.
    pub of: u64,
}

/// A place in the unpacked `export.xml`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Place {
    pub line: u64,
    pub byte: u64,
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NotFound => f.write_str("not found"),
            Self::Unsafe(why) => write!(f, "refused: {why}"),
            Self::Broken { what, at: None } => {
                write!(f, "damaged file, nothing was imported: {what}")
            }
            Self::Broken { what, at: Some(at) } => write!(
                f,
                "damaged file, nothing was imported: {what}, at line {}, byte {} of export.xml",
                at.line, at.byte
            ),
            Self::NotHealth(why) => write!(f, "not a Health export: {why}"),
            Self::Database(why) => write!(f, "database error: {why}"),
            Self::BadSet(why) => write!(f, "this set was not kept: {why}"),
            Self::Stopped => f.write_str("stopped, nothing was imported"),
            Self::Io(err) => write!(f, "system error: {err}"),
        }
    }
}

impl std::error::Error for Error {}

impl From<io::Error> for Error {
    fn from(err: io::Error) -> Self {
        match err.kind() {
            io::ErrorKind::NotFound => Self::NotFound,
            _ => Self::Io(err),
        }
    }
}

impl From<Errno> for Error {
    fn from(err: Errno) -> Self {
        match err {
            Errno::NOENT => Self::NotFound,
            Errno::LOOP | Errno::NOTDIR => Self::Unsafe("a link or a non-folder is in the way"),
            other => Self::Io(other.into()),
        }
    }
}

impl From<rusqlite::Error> for Error {
    fn from(err: rusqlite::Error) -> Self {
        // Only the kind: the full text could quote a statement.
        Self::Database(match err.sqlite_error_code() {
            Some(code) => format!("{code:?}"),
            None => "unexpected answer".to_string(),
        })
    }
}

/// What one run read. Counts only, never a value.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "HealthReceipt"))]
pub struct Receipt {
    /// False for a dry run.
    pub imported: bool,
    /// Usable records per signal.
    pub read: BTreeMap<&'static str, u64>,
    pub workouts: u64,
    /// Records that were not in the database yet; null for a dry run.
    pub added: Option<u64>,
    pub skipped: Skipped,
    pub from: Option<String>,
    pub to: Option<String>,
}

/// Reads the whole file and says what an import would read. Writes nothing.
pub fn check(source: &Path) -> Result<Receipt, Error> {
    check_watched(source, &mut |_| true)
}

/// As [`check`]. `watch` hears about every MiB or so, and its `false` ends the work with [`Error::Stopped`].
pub fn check_watched(
    source: &Path,
    watch: &mut dyn FnMut(Progress) -> bool,
) -> Result<Receipt, Error> {
    let mut tally = Tally::default();
    let skipped = file::with_xml(source, watch, |xml| {
        export::read(xml, &mut |item| {
            tally.count(&item);
            Ok(())
        })
    })?;
    Ok(tally.receipt(skipped, None))
}

/// All or nothing: any error leaves the database as it was. A second import of the same file changes nothing.
/// With `replace` the database holds exactly this export afterwards, so what was deleted on the phone goes too.
pub fn import(source: &Path, db: &Path, replace: bool) -> Result<Receipt, Error> {
    import_watched(source, db, replace, &mut |_| true)
}

/// As [`import`], watched as in [`check_watched`]. A stop undoes everything too.
pub fn import_watched(
    source: &Path,
    db: &Path,
    replace: bool,
    watch: &mut dyn FnMut(Progress) -> bool,
) -> Result<Receipt, Error> {
    let mut tally = Tally::default();
    let mut added = 0;
    let skipped = file::with_xml(source, watch, |xml| {
        let mut store = Store::create(db)?;
        store.fill(replace, |put| {
            let skipped = export::read(xml, &mut |item| {
                tally.count(&item);
                added += put.item(&item)?;
                Ok(())
            })?;
            if let Some(as_of) = tally.exported.or(tally.last) {
                put.as_of(as_of)?;
            }
            Ok(skipped)
        })
    })?;
    Ok(tally.receipt(skipped, Some(added)))
}

/// The numbers for the screen. `now` is in seconds since 1970. A missing database is a normal answer: state "unknown".
pub fn summary(db: &Path, days: u32, now: i64) -> Result<Summary, Error> {
    let days = days.clamp(1, MAX_DAYS);
    let store = match Store::open(db) {
        Ok(store) => Some(store),
        Err(Error::NotFound) => None,
        Err(err) => return Err(err),
    };
    report::build(store.as_ref(), days, now)
}

/// Body weights, and how old the export is that they are from.
#[derive(Debug)]
pub struct Weights {
    pub source: SourceState,
    /// (seconds since 1970, grams), oldest first. `None`: nothing was imported yet, which is not "no weight".
    pub newest: Option<Vec<(i64, u32)>>,
}

/// The newest `most` body weights. `now` is in seconds since 1970. A missing database is a normal answer, as in [`summary`].
pub fn weights(db: &Path, most: usize, now: i64) -> Result<Weights, Error> {
    let store = match Store::open(db) {
        Ok(store) => Some(store),
        Err(Error::NotFound) => None,
        Err(err) => return Err(err),
    };
    let as_of = store.as_ref().map(Store::as_of).transpose()?.flatten();
    let source = report::judge_source(as_of, now);
    let (Some(store), Some(_)) = (store, as_of) else {
        return Ok(Weights {
            source,
            newest: None,
        });
    };
    let weight = signal::SIGNALS.iter().find(|signal| signal.id == "weight");
    let weight = weight.ok_or(Error::NotFound)?;
    // Kilograms within the plausible range of the signal, so the grams fit.
    let grams = |kg: f64| (kg * 1000.0).round() as u32;
    let rows = store.newest(weight, most)?.into_iter();
    Ok(Weights {
        source,
        newest: Some(rows.map(|(at, kg)| (at, grams(kg))).collect()),
    })
}

#[derive(Default)]
struct Tally {
    read: BTreeMap<&'static str, u64>,
    workouts: u64,
    exported: Option<Stamp>,
    /// The end of the newest record, used when the export carries no date of its own.
    last: Option<Stamp>,
    days: Option<(i32, i32)>,
}

impl Tally {
    fn count(&mut self, item: &Item) {
        let (day, end) = match item {
            Item::Exported(at) => {
                self.exported = Some(*at);
                return;
            }
            Item::Sample(sample) => {
                *self.read.entry(sample.signal.id).or_default() += 1;
                (sample.start.day(), sample.end)
            }
            Item::Workout(workout) => {
                self.workouts += 1;
                (workout.start.day(), workout.end)
            }
        };
        let (first, last) = self.days.unwrap_or((day, day));
        self.days = Some((first.min(day), last.max(day)));
        if self.last.is_none_or(|last| end.at > last.at) {
            self.last = Some(end);
        }
    }

    fn receipt(self, skipped: Skipped, added: Option<u64>) -> Receipt {
        Receipt {
            imported: added.is_some(),
            read: self.read,
            workouts: self.workouts,
            added,
            skipped,
            from: self.days.map(|(first, _)| stamp::iso(first)),
            to: self.days.map(|(_, last)| stamp::iso(last)),
        }
    }
}
