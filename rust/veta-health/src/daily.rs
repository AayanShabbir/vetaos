//! One number per local day.
//!
//! The rule for time that two sources cover: every moment counts once, from the first of typed in by hand,
//! Watch, other app on the Watch, iPhone, other app on the iPhone, anything else. A record that is partly
//! covered counts for its free part. The day of a record is the day on the clock where it started.
use std::collections::BTreeMap;

use crate::signal::{ASLEEP, AWAKE, CORE, DEEP, Day, REM, Signal};
use crate::stamp::Stamp;
use crate::store::{Row, WorkoutRow};

pub type Days = BTreeMap<i32, f64>;

/// Two stretches of sleep with more than this between them are a night and a nap.
const NAP_GAP: i64 = 3600;
/// A sleep that ends in the evening belongs to the night that begins, so to the next day.
const EVENING: i64 = 18;

/// The sleep that belongs to one day, in hours.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Night {
    pub total: f64,
    /// The longest stretch. The rest are naps.
    pub main: f64,
    pub naps: usize,
    pub core: f64,
    pub deep: f64,
    pub rem: f64,
}

pub fn numbers(signal: &Signal, rows: Vec<Row>) -> Days {
    let day = |row: &Row| {
        // One temperature stands for a whole night, which belongs to the morning.
        let at = if signal.is_night() {
            row.end
        } else {
            row.start
        };
        let offset = row.offset;
        Stamp { at, offset }.day()
    };
    let mut days = Days::new();
    match signal.day {
        Day::Last => days.extend(rows.iter().map(|row| (day(row), row.value))),
        Day::Mean => {
            let mut sums: BTreeMap<i32, (f64, f64)> = BTreeMap::new();
            for row in &rows {
                let sum = sums.entry(day(row)).or_default();
                *sum = (sum.0 + row.value, sum.1 + 1.0);
            }
            days.extend(sums.iter().map(|(day, (sum, count))| (*day, sum / count)));
        }
        Day::Sum => once(
            rows,
            |_| false,
            |row, start, end| {
                let share = match row.end - row.start {
                    0 => 1.0,
                    whole => (end - start) as f64 / whole as f64,
                };
                *days.entry(day(row)).or_default() += row.value * share;
            },
        ),
        Day::Sleep => days.extend(nights(rows).iter().map(|(day, night)| (*day, night.total))),
    }
    for value in days.values_mut() {
        *value = signal.round(*value);
    }
    days
}

pub fn nights(rows: Vec<Row>) -> BTreeMap<i32, Night> {
    let mut pieces = Vec::new();
    // Within one source, stages and waking come before a plain "asleep" over the whole night.
    let plain = |row: &Row| row.value == ASLEEP;
    once(rows, plain, |row, start, end| {
        if start < end {
            pieces.push((start, end, row.offset, row.value));
        }
    });
    pieces.sort_by_key(|piece| piece.0);

    let mut nights: BTreeMap<i32, Night> = BTreeMap::new();
    for stretch in pieces.chunk_by(|a, b| b.0 - a.1 <= NAP_GAP) {
        let hours = |wanted: f64| {
            let parts = stretch.iter().filter(|piece| piece.3 == wanted);
            parts.map(|piece| piece.1 - piece.0).sum::<i64>() as f64 / 3600.0
        };
        let (core, deep, rem) = (hours(CORE), hours(DEEP), hours(REM));
        let total = hours(ASLEEP) + core + deep + rem;
        let Some(last) = stretch.iter().rfind(|piece| piece.3 != AWAKE) else {
            continue;
        };
        let woke = Stamp {
            at: last.1,
            offset: last.2,
        };
        let day = woke.day() + i32::from(woke.hour() >= EVENING);
        let night = nights.entry(day).or_default();
        night.naps += usize::from(night.total > 0.0);
        night.total += total;
        night.main = night.main.max(total);
        night.core += core;
        night.deep += deep;
        night.rem += rem;
    }
    nights
}

/// Calls `keep` with every stretch of a record that no record before it in the order covers.
/// The order is by rank, then source, and within a source `later` records come after the rest.
/// Records without a length are kept unless another source covers that moment.
fn once(mut rows: Vec<Row>, later: impl Fn(&Row) -> bool, mut keep: impl FnMut(&Row, i64, i64)) {
    let group = |row: &Row| (row.rank, row.source, later(row));
    rows.sort_by_key(|row| (group(row), row.start, row.end));
    // Sorted and apart from each other.
    let mut covered: Vec<(i64, i64)> = Vec::new();
    for same in rows.chunk_by(|a, b| group(a) == group(b)) {
        let mut own: Vec<(i64, i64)> = Vec::new();
        for row in same {
            let next = covered.partition_point(|c| c.1 <= row.start);
            if row.start == row.end {
                if covered.get(next).is_none_or(|c| c.0 > row.start) {
                    keep(row, row.start, row.end);
                }
                continue;
            }
            let mut from = own.last().map_or(row.start, |last| last.1.max(row.start));
            for &(start, end) in &covered[next..] {
                if start >= row.end || from >= row.end {
                    break;
                }
                if from < start {
                    keep(row, from, start);
                }
                from = from.max(end);
            }
            if from < row.end {
                keep(row, from, row.end);
            }
            match own.last_mut() {
                Some(last) if last.1 >= row.start => last.1 = last.1.max(row.end),
                _ => own.push((row.start, row.end)),
            }
        }
        covered.append(&mut own);
        covered.sort_unstable();
        covered.dedup_by(|next, last| {
            let touch = next.0 <= last.1;
            if touch {
                last.1 = last.1.max(next.1);
            }
            touch
        });
    }
}

/// A workout that a better source covers for half of its time or more is the same workout. Comes sorted by rank.
pub fn workouts_once(rows: Vec<WorkoutRow>) -> Vec<WorkoutRow> {
    let mut kept: Vec<WorkoutRow> = Vec::new();
    // Also the ones that are left out: a copy of a copy is a copy.
    let mut seen: Vec<(i64, i64, i64)> = Vec::new();
    for row in rows {
        let (start, end) = (row.start.at, row.end);
        let same = seen.iter().any(|other| {
            let both = end.min(other.2) - start.max(other.1);
            other.0 < row.rank && both > 0 && both * 2 >= end - start
        });
        seen.push((row.rank, start, end));
        if !same {
            kept.push(row);
        }
    }
    kept.sort_by_key(|row| (row.start.at, row.end));
    kept
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::signal::SIGNALS;

    fn row(rank: i64, start: i64, end: i64, value: f64) -> Row {
        let (source, offset) = (rank, 0);
        Row {
            start,
            end,
            source,
            rank,
            offset,
            value,
        }
    }

    fn steps(rows: &[Row]) -> f64 {
        let signal = SIGNALS.iter().find(|signal| signal.id == "steps").unwrap();
        numbers(signal, rows.to_vec()).values().sum()
    }

    #[test]
    fn covered_time_counts_once_whatever_the_order() {
        // The iPhone has 100 steps in 0..100, the Watch covers 20..40 and 60..80 of it.
        let mut rows = vec![
            row(2, 0, 100, 100.0),
            row(0, 20, 40, 7.0),
            row(0, 60, 80, 5.0),
        ];
        assert_eq!(steps(&rows), 72.0);
        rows.reverse();
        assert_eq!(steps(&rows), 72.0);
    }

    #[test]
    fn edges_and_single_moments() {
        // Next to each other is not on top of each other.
        assert_eq!(steps(&[row(0, 0, 10, 1.0), row(2, 10, 20, 2.0)]), 3.0);
        // The same source over its own time.
        assert_eq!(steps(&[row(2, 0, 10, 10.0), row(2, 5, 15, 10.0)]), 15.0);
        // A single moment: inside a better source it is dropped, at its end it is not.
        assert_eq!(
            steps(&[
                row(0, 0, 10, 1.0),
                row(2, 5, 5, 40.0),
                row(2, 10, 10, 200.0)
            ]),
            201.0
        );
    }

    #[test]
    fn the_total_does_not_depend_on_a_value_of_two() {
        // Two is also the number of a plain "asleep", which has its own place in the order.
        for value in [1.0, 2.0, 3.0] {
            let rows = [row(0, 0, 600, value), row(0, 300, 900, 10.0)];
            assert_eq!(steps(&rows), value + 5.0);
        }
    }

    #[test]
    fn a_short_workout_is_not_a_copy_of_a_long_one_before_it() {
        let make = |rank, start, end| WorkoutRow {
            start: Stamp {
                at: start,
                offset: 0,
            },
            end,
            rank,
            kind: String::new(),
            minutes: 0.0,
            kcal: None,
            avg_hr: None,
        };
        let kept = workouts_once(vec![
            make(0, 0, 100),
            make(4, 10, 105),
            make(4, 90, 200),
            make(4, 300, 400),
        ]);
        let starts: Vec<_> = kept.iter().map(|row| row.start.at).collect();
        assert_eq!(starts, [0, 90, 300]);

        // The second is a copy of the first, and the third a copy of the second.
        let chain = [make(0, 0, 100), make(1, 40, 140), make(2, 90, 190)];
        assert_eq!(workouts_once(chain.into()).len(), 1);
    }
}
