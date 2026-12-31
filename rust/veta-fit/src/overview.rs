//! Everything that a screen shows of one log at one moment, in one answer, so that no part of it can be
//! from another log or another time.
use std::collections::BTreeMap;

use serde::Serialize;
use time::{Duration, OffsetDateTime, serde::rfc3339};

use crate::{
    DAY, Day, Error, HOUR, LONGEST_RECOVERY, Ledger, Log, MIN_HISTORY, MONTH, Preview, Reason,
    Region, Row, Set, WEEK, check_time, kg, preview, slower,
};

const WEEKS: i64 = 12;
const FEWEST_WEEKS: usize = 4;
const RECENT_DAYS: i64 = 14;
const BEST_WEEKS: i64 = 8;
const PAST_DAYS: i64 = 28;
const AHEAD_DAYS: i64 = 4;
const CURVE_HOURS: i64 = 4;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Overview {
    pub day: Day,
    /// Strain at the end of each of the last 12 weeks, oldest first. The last one ends at the moment asked for.
    pub weeks: Vec<WeekStrain>,
    /// The middle half of the overall strain in the 12 weeks before this one. `None` with fewer than 4 known.
    pub usual_strain: Option<(f64, f64)>,
    /// Recovery on each of the last 14 days, oldest first.
    pub recent: BTreeMap<Region, Vec<Option<f64>>>,
    /// The lift of `last_trained`.
    pub last_lift: BTreeMap<Region, Option<String>>,
    pub detail: Detail,
    /// `None` without a plan.
    pub preview: Option<Preview>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct WeekStrain {
    #[serde(with = "rfc3339")]
    pub to: OffsetDateTime,
    pub strain: BTreeMap<Region, Option<f64>>,
}

/// One region from close by. `index` is the place of a set in the log, from 0. Loads are in kilogram x reps.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Detail {
    pub region: Region,
    /// Hours until an easy set is no longer felt.
    pub hours: f64,
    /// Sets in the last 7 days, and in a usual week.
    pub sets: usize,
    pub sets_usual: Option<f64>,
    /// The lifts of the last 28 days, the largest load first. A set without a known load adds nothing here;
    /// `reason` of the region says that there is one.
    pub lifts: Vec<LiftLoad>,
    pub best: Option<Best>,
    pub last: Option<LastSet>,
    /// The sets of the last 96 hours that left something to feel, oldest first.
    pub felt: Vec<Felt>,
    /// When nothing is felt any more, if nothing else is done. `None` when that is now, or not known.
    #[serde(with = "rfc3339::option")]
    pub clear_at: Option<OffsetDateTime>,
    /// The last 28 days, oldest first.
    pub days: Vec<DayLoad>,
    pub curve: Curve,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LiftLoad {
    pub exercise: String,
    pub week: f64,
    pub usual: Option<f64>,
}

/// The heaviest set of the first of `lifts` in each of the last 8 weeks, oldest first, in gram.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Best {
    pub exercise: String,
    /// The body moves too, and is in the weight.
    pub body_weight: bool,
    pub weeks_g: Vec<Option<f64>>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LastSet {
    pub index: usize,
    pub load: Option<f64>,
    pub reason: Option<Reason>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Felt {
    pub index: usize,
    /// Load of the set against the usual week at that time.
    pub size: f64,
    pub hours: f64,
    pub age_hours: f64,
    /// What is left of `size` now.
    pub left: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DayLoad {
    #[serde(with = "rfc3339")]
    pub to: OffsetDateTime,
    /// `None` before the log starts, or when a set has no known load.
    pub load: Option<f64>,
    pub exercises: Vec<String>,
}

/// Recovery every 4 hours, from 28 days before the moment to 4 days after it as if nothing else is done.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Curve {
    #[serde(with = "rfc3339")]
    pub from: OffsetDateTime,
    pub step_hours: i64,
    pub recovery: Vec<Option<f64>>,
}

/// The answer for a whole screen. `region` is the one that is shown from close by. An empty plan is no plan.
pub fn overview(
    log: &Log,
    at: OffsetDateTime,
    region: Region,
    plan: &[Set],
) -> Result<Overview, Error> {
    check_time(at).map_err(Error::BadInput)?;
    let ledger = Ledger::new(log)?;
    let end = at.unix_timestamp();
    let day = ledger.day(at);

    let mut past: Vec<f64> = (1..=WEEKS)
        .filter_map(|back| ledger.strain(None, end - back * WEEK).ok())
        .collect();
    past.sort_by(f64::total_cmp);
    let part = |share: f64| past[((past.len() - 1) as f64 * share).round() as usize];

    Ok(Overview {
        weeks: (0..WEEKS)
            .rev()
            .map(|back| {
                let to = at - Duration::weeks(back);
                let strain = |r| (r, ledger.strain(Some(r), to.unix_timestamp()).ok());
                WeekStrain {
                    to,
                    strain: Region::ALL.map(strain).into(),
                }
            })
            .collect(),
        usual_strain: (past.len() >= FEWEST_WEEKS).then(|| (part(0.25), part(0.75))),
        recent: Region::ALL
            .map(|r| {
                let days = (0..RECENT_DAYS).rev();
                (
                    r,
                    days.map(|back| ledger.known(r, end - back * DAY)).collect(),
                )
            })
            .into(),
        last_lift: Region::ALL
            .map(|r| (r, ledger.last(r, end).map(|row| row.set.exercise.clone())))
            .into(),
        detail: ledger.detail(region, at),
        day,
        preview: if plan.is_empty() {
            None
        } else {
            Some(preview(log, plan)?)
        },
    })
}

impl<'a> Ledger<'a> {
    /// The same rule as in a [`Day`]: a recovery is only told together with a strain.
    fn known(&self, region: Region, end: i64) -> Option<f64> {
        self.strain(Some(region), end).ok()?;
        self.recovery(region, end).ok()
    }

    fn last(&self, region: Region, end: i64) -> Option<&Row<'a>> {
        let rows = &self.track(Some(region)).rows;
        let count = rows.partition_point(|(seconds, _)| *seconds <= end);
        count.checked_sub(1).map(|i| &self.rows[rows[i].1])
    }

    /// The sets of a region in the `length` seconds up to and including `end`, each with its load there.
    fn sets(
        &self,
        region: Region,
        end: i64,
        length: i64,
    ) -> impl Iterator<Item = (&Row<'a>, Result<f64, Reason>)> {
        let track = self.track(Some(region));
        let load = |i| track.sum(i..i + 1).map(kg);
        (track.window(end, length)).map(move |i| (&self.rows[track.rows[i].1], load(i)))
    }

    fn detail(&self, region: Region, at: OffsetDateTime) -> Detail {
        let end = at.unix_timestamp();
        let part = Some(region);
        let span = self.span(end).unwrap_or(0).min(MONTH);
        let per_week = (span >= MIN_HISTORY).then(|| WEEK as f64 / span as f64);

        // In the order of the first set, so that lifts with the same load keep it.
        let mut lifts: Vec<(&Row, f64, f64)> = Vec::new();
        for (row, load) in self.sets(region, end, MONTH) {
            let load = load.unwrap_or(0.0);
            let week = if row.seconds > end - WEEK { load } else { 0.0 };
            match (lifts.iter_mut()).find(|(first, ..)| first.set.exercise == row.set.exercise) {
                Some(sum) => (sum.1, sum.2) = (sum.1 + load, sum.2 + week),
                None => lifts.push((row, load, week)),
            }
        }
        lifts.sort_by(|a, b| b.1.total_cmp(&a.1));

        let best = lifts.first().map(|(top, ..)| {
            let body_weight = top.lift.is_some_and(|lift| lift.body > 0);
            // On a sled the plates are what the owner knows, not the part of them that pushes back.
            let grams = |row: &Row| match body_weight {
                true => (row.load.ok()).map(|load| load as f64 / f64::from(row.set.reps) / 100.0),
                false => row.set.weight_g.map(f64::from),
            };
            let heaviest = |back: i64| {
                self.sets(region, end - back * WEEK, WEEK)
                    .filter(|(row, _)| row.set.exercise == top.set.exercise)
                    .filter_map(|(row, _)| grams(row))
                    .reduce(f64::max)
            };
            Best {
                exercise: top.set.exercise.clone(),
                body_weight,
                weeks_g: (0..BEST_WEEKS).rev().map(heaviest).collect(),
            }
        });

        let felt: Vec<Felt> = self
            .sets(region, end, LONGEST_RECOVERY)
            .filter_map(|(row, load)| {
                let load = load.ok().filter(|load| *load > 0.0)?;
                let size = load / self.usual(part, row.seconds).ok()?;
                let hours = region.hours() * slower(row.set.effort);
                let age_hours = (end - row.seconds) as f64 / HOUR as f64;
                Some(Felt {
                    index: row.index,
                    size,
                    hours,
                    age_hours,
                    left: size * (1.0 - age_hours / hours).max(0.0),
                })
            })
            .collect();
        let wait = (felt.iter())
            .map(|set| set.hours - set.age_hours)
            .fold(0.0, f64::max);

        Detail {
            region,
            hours: region.hours(),
            sets: self.track(part).window(end, WEEK).len(),
            sets_usual: per_week
                .map(|per_week| self.track(part).window(end, MONTH).len() as f64 * per_week),
            lifts: lifts
                .iter()
                .map(|(row, month, week)| LiftLoad {
                    exercise: row.set.exercise.clone(),
                    week: *week,
                    usual: per_week.map(|per_week| month * per_week),
                })
                .collect(),
            best,
            last: self.last(region, end).map(|row| {
                let share = (row.lift.iter().flat_map(|lift| lift.shares.iter()))
                    .find(|(r, _)| *r == region)
                    .map_or(0, |(_, share)| u64::from(*share));
                LastSet {
                    index: row.index,
                    load: row.load.ok().map(|load| kg(load * share)),
                    reason: row.load.err(),
                }
            }),
            felt,
            clear_at: (per_week.is_some() && wait > 0.0)
                .then(|| at + Duration::seconds_f64(wait * HOUR as f64)),
            days: (0..PAST_DAYS)
                .rev()
                .map(|back| self.day_load(region, at - Duration::days(back)))
                .collect(),
            curve: Curve {
                from: at - Duration::days(PAST_DAYS),
                step_hours: CURVE_HOURS,
                recovery: (0..=(PAST_DAYS + AHEAD_DAYS) * 24 / CURVE_HOURS)
                    .map(|i| {
                        let when = end - PAST_DAYS * DAY + i * CURVE_HOURS * HOUR;
                        self.known(region, when)
                    })
                    .collect(),
            },
        }
    }

    fn day_load(&self, region: Region, to: OffsetDateTime) -> DayLoad {
        let end = to.unix_timestamp();
        let mut exercises: Vec<String> = Vec::new();
        for (row, load) in self.sets(region, end, DAY) {
            if load != Ok(0.0) && !exercises.contains(&row.set.exercise) {
                exercises.push(row.set.exercise.clone());
            }
        }
        let load = self.track(Some(region)).load(end, DAY).ok().map(kg);
        DayLoad {
            to,
            load: load.filter(|_| self.span(end).is_some_and(|span| span >= 0)),
            exercises,
        }
    }
}
