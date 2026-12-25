//! Turns logged sets into load, strain and recovery for each muscle region.
//!
//! Pure functions: no clock, no files, no threads. The README has the formulas in plain words.
//! What is not known is `None`, with a [`Reason`]. It is never 0.
use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};
use std::fmt;

use serde::{Deserialize, Serialize};
use time::{Duration, OffsetDateTime, serde::rfc3339};

pub mod json;
mod lifts;
#[cfg(feature = "wasm")]
mod wasm;

pub use lifts::{LIFTS, Lift};

pub const MAX_SETS: usize = 100_000;
pub const MAX_WEEKS: u32 = 520;

const HOUR: i64 = 3600;
const DAY: i64 = 24 * HOUR;
const WEEK: i64 = 7 * DAY;
const MONTH: i64 = 28 * DAY;
/// With a shorter log than this nothing can be compared with "usual".
const MIN_HISTORY: i64 = 14 * DAY;
/// No set is felt for longer than this: 80 hours x 1.2.
const LONGEST_RECOVERY: i64 = 96 * HOUR;
/// Row loads are kept as whole numbers of gram x percent x percent, so adding them is exact.
const UNITS_PER_KG: f64 = 1000.0 * 100.0 * 100.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Region {
    Neck,
    TrapsUpper,
    TrapsMid,
    Rhomboids,
    DeltFront,
    DeltSide,
    DeltRear,
    ChestUpper,
    ChestLower,
    Biceps,
    Triceps,
    Forearms,
    Lats,
    ErectorLower,
    AbsUpper,
    AbsLower,
    Obliques,
    GluteMax,
    GluteMed,
    Quads,
    Hamstrings,
    Adductors,
    Calves,
    Tibialis,
}

impl Region {
    #[rustfmt::skip]
    pub const ALL: [Self; 24] = [
        Self::Neck, Self::TrapsUpper, Self::TrapsMid, Self::Rhomboids, Self::DeltFront, Self::DeltSide,
        Self::DeltRear, Self::ChestUpper, Self::ChestLower, Self::Biceps, Self::Triceps, Self::Forearms,
        Self::Lats, Self::ErectorLower, Self::AbsUpper, Self::AbsLower, Self::Obliques, Self::GluteMax,
        Self::GluteMed, Self::Quads, Self::Hamstrings, Self::Adductors, Self::Calves, Self::Tibialis,
    ];

    /// Hours until an easy set is no longer felt, by muscle size: small 48, medium 64, large 80.
    /// A very hard set takes up to 1.2 times as long, so the whole span is 48 to 96. Estimates.
    pub fn hours(self) -> f64 {
        match self {
            Self::GluteMax | Self::Quads | Self::Hamstrings | Self::Lats | Self::ErectorLower => {
                80.0
            }
            Self::ChestUpper
            | Self::ChestLower
            | Self::TrapsUpper
            | Self::TrapsMid
            | Self::Triceps
            | Self::Adductors
            | Self::GluteMed => 64.0,
            _ => 48.0,
        }
    }
}

/// One logged or planned set.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Set {
    /// An id from [`LIFTS`]. Any other id is listed in `unknown_exercises` and adds no load.
    pub exercise: String,
    /// All the weight moved, both dumbbells together. For a body-weight lift: what was added,
    /// 0 for nothing, below 0 for help from a band or a machine.
    pub weight_g: Option<i32>,
    pub reps: u32,
    /// How hard it was, 1 to 10. Half steps are fine.
    pub effort: Option<f64>,
    #[serde(with = "rfc3339")]
    pub time: OffsetDateTime,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Log {
    pub sets: Vec<Set>,
    pub body_weight_g: Option<u32>,
    /// Hurt regions: 1 a little, 2 clearly, 3 badly. Recovery stays at or below 0.75, 0.5, 0.25.
    #[serde(default)]
    pub injuries: BTreeMap<Region, u8>,
}

/// Why a value is null.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Reason {
    /// The log does not reach back far enough.
    ShortHistory,
    /// A body-weight lift counts here and the body weight is not known.
    NoBodyWeight,
    /// A set that counts here has no weight.
    NoWeight,
}

/// One region, or all of them together. Loads are in kilogram x reps.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Reading {
    pub load_7d: Option<f64>,
    /// The mean week of the last 28 days, or of the whole log if that is shorter.
    pub load_28d_weekly: Option<f64>,
    /// 0.5: a usual week. 1: twice the usual or more.
    pub strain: Option<f64>,
    /// 1: nothing left to feel.
    pub recovery: Option<f64>,
    /// `recovery` counts a set without an effort, taken as an easy one: it may be too high.
    pub effort_missing: bool,
    #[serde(with = "rfc3339::option")]
    pub last_trained: Option<OffsetDateTime>,
    /// Set when a value above is null. `last_trained` can also be null: then it never was.
    pub reason: Option<Reason>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Day {
    #[serde(with = "rfc3339")]
    pub at: OffsetDateTime,
    pub regions: BTreeMap<Region, Reading>,
    pub overall: Reading,
    /// Ids from the last 28 days that are not in the table. If there are any, real loads are higher.
    pub unknown_exercises: BTreeSet<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct WeekReading {
    pub load: Option<f64>,
    /// As it stood at the end of that week.
    pub strain: Option<f64>,
    pub reason: Option<Reason>,
}

/// The 7 days up to and including `to`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Week {
    #[serde(with = "rfc3339")]
    pub to: OffsetDateTime,
    pub regions: BTreeMap<Region, WeekReading>,
    pub overall: WeekReading,
    pub unknown_exercises: BTreeSet<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Change {
    /// Load that the plan adds, in kilogram x reps.
    pub added: Option<f64>,
    pub strain_before: Option<f64>,
    pub strain_after: Option<f64>,
    pub recovery_before: Option<f64>,
    pub recovery_after: Option<f64>,
    pub reason: Option<Reason>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Preview {
    /// The last planned set. Before and after are both read at this moment.
    #[serde(with = "rfc3339")]
    pub at: OffsetDateTime,
    pub regions: BTreeMap<Region, Change>,
    pub overall: Change,
    /// Hurt regions that the plan would train.
    pub injured: BTreeSet<Region>,
    /// Planned ids that are not in the table.
    pub unknown_exercises: BTreeSet<String>,
}

/// Never carries a value from the input.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    BadJson {
        line: usize,
        column: usize,
    },
    /// `index` counts from 0 in the log, or in the plan.
    BadSet {
        planned: bool,
        index: usize,
        why: &'static str,
    },
    BadInput(&'static str),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::BadJson { line, column } => {
                write!(f, "not the expected JSON, see line {line}, column {column}")
            }
            Self::BadSet {
                planned,
                index,
                why,
            } => {
                let list = if *planned { "planned" } else { "logged" };
                write!(f, "{list} set {index} (from 0): {why}")
            }
            Self::BadInput(why) => f.write_str(why),
        }
    }
}

impl std::error::Error for Error {}

/// How every region stands at `at`. Later sets are ignored.
pub fn day(log: &Log, at: OffsetDateTime) -> Result<Day, Error> {
    check_time(at).map_err(Error::BadInput)?;
    Ok(Ledger::new(log)?.day(at))
}

/// The last `weeks` weeks, oldest first. The last one ends at `at`.
pub fn history(log: &Log, at: OffsetDateTime, weeks: u32) -> Result<Vec<Week>, Error> {
    check_time(at).map_err(Error::BadInput)?;
    if !(1..=MAX_WEEKS).contains(&weeks) {
        return Err(Error::BadInput("weeks must be 1 to 520"));
    }
    let ledger = Ledger::new(log)?;
    let week = |back| ledger.week(at - Duration::weeks(i64::from(back)));
    Ok((0..weeks).rev().map(week).collect())
}

/// What the planned sets would add, read at the time of the last one.
pub fn preview(log: &Log, plan: &[Set]) -> Result<Preview, Error> {
    let Some(at) = plan.iter().map(|set| set.time).max_by_key(order) else {
        return Err(Error::BadInput("the plan has no sets"));
    };
    let mut ledger = Ledger::new(log)?;
    let before = ledger.day(at);
    let added = rows(plan, true, log.body_weight_g)?;
    ledger.rows.extend(added.iter().cloned());
    // A plan is not history, so `first` stays as the log has it.
    ledger.rows.sort_by(Row::order);
    let after = ledger.day(at);

    let change = |part: Part, before: &Reading, after: &Reading| {
        let load = sum(&added, part);
        Change {
            added: load.ok().map(kg),
            strain_before: before.strain,
            strain_after: after.strain,
            recovery_before: before.recovery,
            recovery_after: after.recovery,
            reason: load.err().or(after.reason),
        }
    };
    Ok(Preview {
        at,
        regions: Region::ALL
            .map(|r| (r, change(Some(r), &before.regions[&r], &after.regions[&r])))
            .into(),
        overall: change(None, &before.overall, &after.overall),
        injured: (log.injuries.keys().copied())
            .filter(|r| added.iter().any(|row| row.share(Some(*r)) > 0))
            .collect(),
        unknown_exercises: unknown(&added),
    })
}

/// One region, or `None` for all of them together.
type Part = Option<Region>;

/// A checked set.
#[derive(Clone)]
struct Row<'a> {
    set: &'a Set,
    seconds: i64,
    lift: Option<&'static Lift>,
    /// For the whole lift, in gram x percent x reps.
    load: Result<u64, Reason>,
}

impl Row<'_> {
    fn share(&self, part: Part) -> u64 {
        match (self.lift, part) {
            (None, _) => 0,
            (Some(_), None) => 100,
            (Some(lift), Some(region)) => lift.share(region).into(),
        }
    }

    /// Two rows that compare as equal are the same in every way that counts,
    /// so the order of the input cannot change a result.
    fn order(&self, other: &Self) -> Ordering {
        let (a, b) = (self.set, other.set);
        order(&a.time)
            .cmp(&order(&b.time))
            .then_with(|| a.exercise.cmp(&b.exercise))
            .then_with(|| (a.weight_g, a.reps).cmp(&(b.weight_g, b.reps)))
            .then_with(|| (a.effort.partial_cmp(&b.effort)).unwrap_or(Ordering::Equal))
    }
}

/// The same moment can be written with two offsets.
fn order(time: &OffsetDateTime) -> (OffsetDateTime, i32) {
    (*time, time.offset().whole_seconds())
}

struct Ledger<'a> {
    /// Oldest first.
    rows: Vec<Row<'a>>,
    first: Option<i64>,
    injuries: &'a BTreeMap<Region, u8>,
}

impl<'a> Ledger<'a> {
    fn new(log: &'a Log) -> Result<Self, Error> {
        if (log.body_weight_g).is_some_and(|g| !(10_000..=500_000).contains(&g)) {
            return Err(Error::BadInput(
                "body weight must be 10 to 500 kg, in grams, or null",
            ));
        }
        if log.injuries.values().any(|level| !(1..=3).contains(level)) {
            return Err(Error::BadInput("an injury level must be 1, 2 or 3"));
        }
        let mut rows = rows(&log.sets, false, log.body_weight_g)?;
        rows.sort_by(Row::order);
        Ok(Self {
            first: rows.first().map(|row| row.seconds),
            rows,
            injuries: &log.injuries,
        })
    }

    /// The rows in the `length` seconds up to and including `end`.
    fn window(&self, end: i64, length: i64) -> &[Row<'a>] {
        let from = self.rows.partition_point(|row| row.seconds <= end - length);
        let to = self.rows.partition_point(|row| row.seconds <= end);
        &self.rows[from..to]
    }

    /// Seconds of log before `end`. `None` without a log.
    fn span(&self, end: i64) -> Option<i64> {
        self.first.map(|first| end - first)
    }

    /// The mean week of the 28 days before `end`, or of the log if that is shorter.
    fn usual(&self, part: Part, end: i64) -> Result<f64, Reason> {
        let span = self.span(end).ok_or(Reason::ShortHistory)?.min(MONTH);
        if span <= 0 {
            return Err(Reason::ShortHistory);
        }
        let load = sum(self.window(end, MONTH), part)?;
        Ok(kg(load) * WEEK as f64 / span as f64)
    }

    fn strain(&self, part: Part, end: i64) -> Result<f64, Reason> {
        if self.span(end).is_none_or(|span| span < MIN_HISTORY) {
            return Err(Reason::ShortHistory);
        }
        let usual = self.usual(part, end)?;
        let load = kg(sum(self.window(end, WEEK), part)?);
        // Nothing in 28 days that are known: a real 0.
        Ok(if usual == 0.0 {
            0.0
        } else {
            (load / usual / 2.0).min(1.0)
        })
    }

    fn recovery(&self, region: Region, end: i64) -> Result<f64, Reason> {
        let mut felt = 0.0;
        for row in self.window(end, LONGEST_RECOVERY) {
            let load = sum(std::slice::from_ref(row), Some(region))?;
            if load == 0 {
                continue;
            }
            // Compared with what was usual when the set was done. That number never changes later,
            // so waiting can only shrink what is felt.
            let usual = self.usual(Some(region), row.seconds)?;
            let hours = region.hours() * slower(row.set.effort);
            let age = (end - row.seconds) as f64 / HOUR as f64;
            felt += kg(load) / usual * (1.0 - age / hours).max(0.0);
        }
        let cap = 1.0 - 0.25 * f64::from(self.injuries.get(&region).copied().unwrap_or(0));
        Ok((1.0 - felt).clamp(0.0, cap))
    }

    fn reading(&self, part: Part, at: OffsetDateTime, recovery: Result<f64, Reason>) -> Reading {
        let end = at.unix_timestamp();
        let strain = self.strain(part, end);
        // The rest is only told together with a strain, or with the reason why there is none.
        let known = |value: Result<f64, Reason>| match strain {
            Err(Reason::ShortHistory) => Err(Reason::ShortHistory),
            _ => value,
        };
        let week = known(sum(self.window(end, WEEK), part).map(kg));
        let usual = known(self.usual(part, end));
        let recovery = known(recovery);
        let trained = |row: &&Row| row.share(part) > 0;
        Reading {
            load_7d: week.ok(),
            load_28d_weekly: usual.ok(),
            strain: strain.ok(),
            recovery: recovery.ok(),
            effort_missing: recovery.is_ok()
                && (self.window(end, LONGEST_RECOVERY).iter())
                    .filter(trained)
                    .any(|row| row.set.effort.is_none()),
            last_trained: (self.window(end, i64::MAX / 2).iter())
                .rfind(trained)
                .map(|row| row.set.time),
            reason: strain.err().or(recovery.err()),
        }
    }

    fn day(&self, at: OffsetDateTime) -> Day {
        let end = at.unix_timestamp();
        // Large regions count for more, by the same hours that recovery uses.
        let (mut sum, mut hours) = (Ok(0.0), 0.0);
        let regions = Region::ALL.map(|region| {
            let recovery = self.recovery(region, end);
            sum = sum.and_then(|sum| Ok(sum + recovery? * region.hours()));
            hours += region.hours();
            (region, self.reading(Some(region), at, recovery))
        });
        Day {
            at,
            regions: regions.into(),
            overall: self.reading(None, at, sum.map(|sum| sum / hours)),
            unknown_exercises: unknown(self.window(end, MONTH)),
        }
    }

    fn week(&self, to: OffsetDateTime) -> Week {
        let end = to.unix_timestamp();
        let reading = |part| {
            let load = if self.span(end).is_none_or(|span| span < WEEK) {
                Err(Reason::ShortHistory)
            } else {
                sum(self.window(end, WEEK), part)
            };
            let strain = self.strain(part, end);
            WeekReading {
                load: load.ok().map(kg),
                strain: strain.ok(),
                reason: load.err().or(strain.err()),
            }
        };
        Week {
            to,
            regions: Region::ALL.map(|r| (r, reading(Some(r)))).into(),
            overall: reading(None),
            unknown_exercises: unknown(self.window(end, WEEK)),
        }
    }
}

fn rows(sets: &[Set], planned: bool, body: Option<u32>) -> Result<Vec<Row<'_>>, Error> {
    if sets.len() > MAX_SETS {
        return Err(Error::BadInput("more than 100000 sets"));
    }
    let row = |(index, set)| {
        row(set, body).map_err(|why| Error::BadSet {
            planned,
            index,
            why,
        })
    };
    sets.iter().enumerate().map(row).collect()
}

fn row(set: &Set, body: Option<u32>) -> Result<Row<'_>, &'static str> {
    check_time(set.time)?;
    if !(1..=1000).contains(&set.reps) {
        return Err("reps must be 1 to 1000");
    }
    if set.effort.is_some_and(|e| !(1.0..=10.0).contains(&e)) {
        return Err("effort must be 1 to 10, or null");
    }
    if (set.weight_g).is_some_and(|g| !(-1_000_000..=1_000_000).contains(&g)) {
        return Err("weight must be at most 1000 kg, in grams");
    }
    let lift = Lift::find(&set.exercise);
    let percent = lift.map_or(0, |lift| i64::from(lift.body));
    if lift.is_some() && percent == 0 && set.weight_g.is_some_and(|g| g < 0) {
        return Err("weight can be below 0 only for a body-weight lift");
    }
    let body = match (percent, body) {
        (0, _) => Ok(0),
        (_, Some(grams)) => Ok(i64::from(grams) * percent),
        (_, None) => Err(Reason::NoBodyWeight),
    };
    let added = set.weight_g.map(i64::from).ok_or(Reason::NoWeight);
    let load = body.and_then(|body| {
        // More help than body weight moves nothing.
        let moved = (body + added? * 100).max(0).unsigned_abs();
        Ok(moved * u64::from(set.reps))
    });
    Ok(Row {
        set,
        seconds: set.time.unix_timestamp(),
        lift,
        load,
    })
}

/// Keeps every date that is worked out from this one inside what RFC 3339 can write.
fn check_time(time: OffsetDateTime) -> Result<(), &'static str> {
    if (1970..=9998).contains(&time.year()) {
        Ok(())
    } else {
        Err("the year must be 1970 to 9998")
    }
}

/// Exact. The limits on weight, reps and sets keep it far below the end of `u64`.
fn sum(rows: &[Row], part: Part) -> Result<u64, Reason> {
    rows.iter()
        .filter(|row| row.share(part) > 0)
        .map(|row| Ok(row.load? * row.share(part)))
        .sum()
}

fn kg(units: u64) -> f64 {
    units as f64 / UNITS_PER_KG
}

/// 1 up to effort 5, then in a straight line to 1.2 at effort 10.
fn slower(effort: Option<f64>) -> f64 {
    1.0 + 0.2 * ((effort.unwrap_or(5.0) - 5.0) / 5.0).max(0.0)
}

fn unknown(rows: &[Row]) -> BTreeSet<String> {
    rows.iter()
        .filter(|row| row.lift.is_none())
        .map(|row| row.set.exercise.clone())
        .collect()
}
