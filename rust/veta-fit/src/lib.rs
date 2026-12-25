//! Turns logged sets into load, strain and recovery for each muscle region.
//!
//! Pure functions: no clock, no files, no threads. The README has the formulas in plain words.
//! What is not known is `None`, with a [`Reason`]. It is never 0.
use std::cmp::Ordering;
use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use std::ops::Range;

use serde::{Deserialize, Serialize};
use time::{Duration, OffsetDateTime, serde::rfc3339};

pub mod json;
mod lifts;
mod overview;
#[cfg(feature = "wasm")]
mod wasm;

pub use lifts::{LIFTS, Lift};
pub use overview::{
    Best, Curve, DayLoad, Detail, Felt, LastSet, LiftLoad, Overview, WeekStrain, overview,
};

pub const MAX_SETS: usize = 100_000;
pub const MAX_WEEKS: u32 = 520;
pub const MAX_OWN_LIFTS: usize = 200;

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
    /// An id from [`LIFTS`] or [`Log::lifts`]. Any other id is listed in `unknown_exercises`.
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
    /// For sets that are older than every entry in `weigh_ins`.
    pub body_weight_g: Option<u32>,
    /// A set takes the last one that is not later than itself.
    #[serde(default)]
    pub weigh_ins: Vec<WeighIn>,
    /// Own lifts, for what the table does not have.
    #[serde(default)]
    pub lifts: Vec<Lift>,
    /// Hurt regions: 1 a little, 2 clearly, 3 badly. Recovery stays at or below 0.75, 0.5, 0.25.
    #[serde(default)]
    pub injuries: BTreeMap<Region, u8>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WeighIn {
    pub weight_g: u32,
    #[serde(with = "rfc3339")]
    pub time: OffsetDateTime,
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
    /// Only for all regions together: a set is of a lift that is not in the table.
    UnknownExercise,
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
    /// `recovery` counts a set without an effort, taken as the hardest: it may be too low.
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
    /// Ids from the last 28 days that are in no table. If there are any, a region can have more load than shown.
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
    /// Planned ids that are in no table.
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
    let ledger = Ledger::new(log)?;
    let before = ledger.day(at);
    let added = Rules::new(log)?.rows(plan, true)?;
    // A plan is not history, so `first` stays as the log has it.
    let rows = [ledger.rows, added.clone()].concat();
    let after = Ledger::build(rows, ledger.first, &log.injuries).day(at);
    let tracks = tracks(&added);

    let change = |part: Part, before: &Reading, after: &Reading| {
        let track = &tracks[index(part)];
        let load = track.sum(0..track.rows.len());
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
            .filter(|r| !tracks[index(Some(*r))].rows.is_empty())
            .collect(),
        unknown_exercises: unknown(&added),
    })
}

/// One region, or `None` for all of them together.
type Part = Option<Region>;

/// Where a part has its [`Track`].
fn index(part: Part) -> usize {
    part.map_or(0, |region| 1 + region as usize)
}

/// A checked set.
#[derive(Clone)]
struct Row<'a> {
    /// The place of the set in its list, from 0.
    index: usize,
    set: &'a Set,
    seconds: i64,
    lift: Option<&'a Lift>,
    /// For the whole lift, in gram x percent x reps.
    load: Result<u64, Reason>,
}

impl Row<'_> {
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

/// The rows that count for one part, with running totals: the load of any stretch of time takes a
/// few lookups, however many sets it has.
struct Track {
    /// Seconds, and the place in the list of rows. Oldest first.
    rows: Vec<(i64, usize)>,
    /// `totals[i]` is the load of all rows before row `i`.
    totals: Vec<u64>,
    /// The rows without a known load. They add 0 to `totals`.
    unknown: Vec<(usize, Reason)>,
}

impl Track {
    fn push(&mut self, seconds: i64, place: usize, load: Result<u64, Reason>) {
        let load = load.unwrap_or_else(|reason| {
            self.unknown.push((self.rows.len(), reason));
            0
        });
        self.rows.push((seconds, place));
        self.totals.push(self.totals[self.totals.len() - 1] + load);
    }

    /// The `length` seconds up to and including `end`.
    fn window(&self, end: i64, length: i64) -> Range<usize> {
        let until = |last| self.rows.partition_point(|(seconds, _)| *seconds <= last);
        until(end - length)..until(end)
    }

    /// Exact. The limits on weight, reps and sets keep it far below the end of `u64`.
    fn sum(&self, range: Range<usize>) -> Result<u64, Reason> {
        let next = self.unknown.partition_point(|(i, _)| *i < range.start);
        match self.unknown.get(next) {
            Some((i, reason)) if *i < range.end => Err(*reason),
            _ => Ok(self.totals[range.end] - self.totals[range.start]),
        }
    }

    fn load(&self, end: i64, length: i64) -> Result<u64, Reason> {
        self.sum(self.window(end, length))
    }
}

/// One for each part, see [`index`].
fn tracks(rows: &[Row]) -> Vec<Track> {
    let new = |_| Track {
        rows: Vec::new(),
        totals: vec![0],
        unknown: Vec::new(),
    };
    let mut tracks: Vec<_> = (0..=Region::ALL.len()).map(new).collect();
    for (place, row) in rows.iter().enumerate() {
        let shares = row.lift.map_or(&[][..], |lift| &lift.shares);
        let parts = shares.iter().map(|(region, share)| (Some(*region), *share));
        for (part, share) in parts.chain([(None, 100)]) {
            let load = row.load.map(|load| load * u64::from(share));
            tracks[index(part)].push(row.seconds, place, load);
        }
    }
    tracks
}

struct Ledger<'a> {
    /// Oldest first.
    rows: Vec<Row<'a>>,
    tracks: Vec<Track>,
    first: Option<i64>,
    injuries: &'a BTreeMap<Region, u8>,
}

impl<'a> Ledger<'a> {
    fn new(log: &'a Log) -> Result<Self, Error> {
        if log.injuries.values().any(|level| !(1..=3).contains(level)) {
            return Err(Error::BadInput("an injury level must be 1, 2 or 3"));
        }
        let rows = Rules::new(log)?.rows(&log.sets, false)?;
        let first = rows.iter().map(|row| row.seconds).min();
        Ok(Self::build(rows, first, &log.injuries))
    }

    fn build(
        mut rows: Vec<Row<'a>>,
        first: Option<i64>,
        injuries: &'a BTreeMap<Region, u8>,
    ) -> Self {
        rows.sort_by(Row::order);
        Self {
            tracks: tracks(&rows),
            rows,
            first,
            injuries,
        }
    }

    fn track(&self, part: Part) -> &Track {
        &self.tracks[index(part)]
    }

    /// Ids without a table row in the `length` seconds up to and including `end`.
    fn unknown(&self, end: i64, length: i64) -> BTreeSet<String> {
        // Every row counts for all regions together, so places are the same in both lists.
        unknown(&self.rows[self.track(None).window(end, length)])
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
        let load = self.track(part).load(end, MONTH)?;
        Ok(kg(load) * WEEK as f64 / span as f64)
    }

    fn strain(&self, part: Part, end: i64) -> Result<f64, Reason> {
        if self.span(end).is_none_or(|span| span < MIN_HISTORY) {
            return Err(Reason::ShortHistory);
        }
        let usual = self.usual(part, end)?;
        let load = kg(self.track(part).load(end, WEEK)?);
        // Nothing in 28 days that are known: a real 0.
        Ok(if usual == 0.0 {
            0.0
        } else {
            (load / usual / 2.0).min(1.0)
        })
    }

    fn recovery(&self, region: Region, end: i64) -> Result<f64, Reason> {
        let mut felt = 0.0;
        let track = self.track(Some(region));
        for i in track.window(end, LONGEST_RECOVERY) {
            let row = &self.rows[track.rows[i].1];
            let load = track.sum(i..i + 1)?;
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
        let track = self.track(part);
        let set = |i: usize| self.rows[track.rows[i].1].set;
        let week = known(track.load(end, WEEK).map(kg));
        let usual = known(self.usual(part, end));
        let recovery = known(recovery);
        let recent = track.window(end, LONGEST_RECOVERY);
        Reading {
            load_7d: week.ok(),
            load_28d_weekly: usual.ok(),
            strain: strain.ok(),
            recovery: recovery.ok(),
            last_trained: recent.end.checked_sub(1).map(|i| set(i).time),
            effort_missing: recovery.is_ok() && recent.into_iter().any(|i| set(i).effort.is_none()),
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
        // A set of an unknown lift could be felt anywhere.
        let felt = self.track(None).load(end, LONGEST_RECOVERY);
        let mean = sum.and_then(|sum| felt.map(|_| sum / hours));
        Day {
            at,
            regions: regions.into(),
            overall: self.reading(None, at, mean),
            unknown_exercises: self.unknown(end, MONTH),
        }
    }

    fn week(&self, to: OffsetDateTime) -> Week {
        let end = to.unix_timestamp();
        let reading = |part| {
            let load = if self.span(end).is_none_or(|span| span < WEEK) {
                Err(Reason::ShortHistory)
            } else {
                self.track(part).load(end, WEEK)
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
            unknown_exercises: self.unknown(end, WEEK),
        }
    }
}

/// What a log says about lifts and body weight, checked.
struct Rules<'a> {
    lifts: BTreeMap<&'a str, &'a Lift>,
    body: Option<u32>,
    /// Seconds and grams, oldest first.
    weigh_ins: Vec<(i64, u32)>,
}

impl<'a> Rules<'a> {
    fn new(log: &'a Log) -> Result<Self, Error> {
        if log.lifts.len() > MAX_OWN_LIFTS || log.weigh_ins.len() > MAX_SETS {
            return Err(Error::BadInput(
                "more than 200 own lifts or 100000 weigh-ins",
            ));
        }
        let mut lifts: BTreeMap<_, _> = LIFTS.iter().map(|lift| (&*lift.id, lift)).collect();
        for lift in &log.lifts {
            lift.check().map_err(Error::BadInput)?;
            if lifts.insert(&lift.id, lift).is_some() {
                return Err(Error::BadInput("two lifts have the same id"));
            }
        }
        let mut weigh_ins = Vec::with_capacity(log.weigh_ins.len());
        for entry in &log.weigh_ins {
            check_time(entry.time).map_err(Error::BadInput)?;
            weigh_ins.push((entry.time.unix_timestamp(), entry.weight_g));
        }
        weigh_ins.sort_unstable();
        let grams = weigh_ins.iter().map(|(_, grams)| *grams);
        if (grams.chain(log.body_weight_g)).any(|g| !(10_000..=500_000).contains(&g)) {
            return Err(Error::BadInput(
                "body weight must be 10 to 500 kg, in grams, or null",
            ));
        }
        Ok(Self {
            lifts,
            body: log.body_weight_g,
            weigh_ins,
        })
    }

    fn rows(&self, sets: &'a [Set], planned: bool) -> Result<Vec<Row<'a>>, Error> {
        if sets.len() > MAX_SETS {
            return Err(Error::BadInput("more than 100000 sets"));
        }
        let row = |(index, set)| {
            self.row(index, set).map_err(|why| Error::BadSet {
                planned,
                index,
                why,
            })
        };
        sets.iter().enumerate().map(row).collect()
    }

    fn row(&self, index: usize, set: &'a Set) -> Result<Row<'a>, &'static str> {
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
        let seconds = set.time.unix_timestamp();
        let lift = self.lifts.get(&*set.exercise).copied();
        if lift.is_some_and(|lift| lift.body == 0) && set.weight_g.is_some_and(|g| g < 0) {
            return Err("weight can be below 0 only for a body-weight lift");
        }
        let load = lift.ok_or(Reason::UnknownExercise).and_then(|lift| {
            let body = match lift.body {
                0 => 0,
                percent => {
                    let grams = self.body_at(seconds).ok_or(Reason::NoBodyWeight)?;
                    i64::from(grams) * i64::from(percent)
                }
            };
            let added = i64::from(set.weight_g.ok_or(Reason::NoWeight)?) * i64::from(lift.counts);
            // More help than body weight moves nothing.
            Ok((body + added).max(0).unsigned_abs() * u64::from(set.reps))
        });
        Ok(Row {
            index,
            set,
            seconds,
            lift,
            load,
        })
    }

    fn body_at(&self, seconds: i64) -> Option<u32> {
        let next = self.weigh_ins.partition_point(|(time, _)| *time <= seconds);
        let last = next.checked_sub(1).map(|i| self.weigh_ins[i].1);
        last.or(self.body)
    }
}

/// Keeps every date that is worked out from this one inside what RFC 3339 can write.
fn check_time(time: OffsetDateTime) -> Result<(), &'static str> {
    if (1970..=9998).contains(&time.year()) {
        Ok(())
    } else {
        Err("the year must be 1970 to 9998")
    }
}

fn kg(units: u64) -> f64 {
    units as f64 / UNITS_PER_KG
}

/// 1 up to effort 5, then in a straight line to 1.2 at effort 10. Not known counts as 10, so
/// recovery is never told too high because of it.
fn slower(effort: Option<f64>) -> f64 {
    1.0 + 0.2 * ((effort.unwrap_or(10.0) - 5.0) / 5.0).max(0.0)
}

fn unknown(rows: &[Row]) -> BTreeSet<String> {
    rows.iter()
        .filter(|row| row.lift.is_none())
        .map(|row| row.set.exercise.clone())
        .collect()
}
