//! Rules that must hold for every log.
use proptest::collection::vec;
use proptest::option;
use proptest::prelude::*;
use time::{Duration, OffsetDateTime, UtcOffset};
use veta_fit::{Day, LIFTS, Lift, Log, Region, Set, WeighIn, day, history, preview};

/// Far below any difference that counts, far above the rounding of `f64`.
const TINY: f64 = 1e-9;
const DAY: i64 = 24 * 3600;

fn now() -> OffsetDateTime {
    OffsetDateTime::from_unix_timestamp(1_800_000_000).unwrap()
}

/// A set `age` seconds before now, written with any offset,
/// from the table or the own lift.
fn a_set(age: std::ops::Range<i64>) -> impl Strategy<Value = Set> {
    any_set(age, LIFTS.len() + 1)
}

/// The last of `LIFTS.len() + 2` ids is known to nobody.
fn any_set(age: std::ops::Range<i64>, ids: usize) -> impl Strategy<Value = Set> {
    let effort = option::of((2u8..=20).prop_map(|half| f64::from(half) / 2.0));
    // Whole days half of the time, so that sets often share a moment.
    let age =
        (age, any::<bool>()).prop_map(|(age, round)| if round { age / DAY * DAY } else { age });
    (0..ids, 0..300_000i32, 1..30u32, effort, age, -12..=14i8).prop_map(
        |(lift, grams, reps, effort, age, offset)| Set {
            exercise: match LIFTS.get(lift) {
                Some(lift) => lift.id.to_string(),
                None if lift == LIFTS.len() => "own_lift".into(),
                None => "known_to_nobody".into(),
            },
            weight_g: Some(grams),
            reps,
            effort,
            time: (now() - Duration::seconds(age))
                .to_offset(UtcOffset::from_hms(offset, 0, 0).unwrap()),
        },
    )
}

fn own_lift() -> Vec<Lift> {
    vec![Lift {
        id: "own_lift".into(),
        body: 45,
        counts: 60,
        shares: vec![(Region::Tibialis, 35), (Region::Neck, 65)].into(),
        why: "".into(),
    }]
}

fn weigh_ins() -> impl Strategy<Value = Vec<WeighIn>> {
    // Whole days, so that some share a moment with a set or with each other.
    vec((40_000..150_000u32, 0..50i64), 0..6).prop_map(|list| {
        let entry = |(weight_g, days)| WeighIn {
            weight_g,
            time: now() - Duration::days(days),
        };
        list.into_iter().map(entry).collect()
    })
}

/// With a body weight and at least 14 days, so that every value is known.
fn a_full_log() -> impl Strategy<Value = Log> {
    let injuries = proptest::collection::btree_map(
        (0..Region::ALL.len()).prop_map(|i| Region::ALL[i]),
        1..=3u8,
        0..4,
    );
    (
        vec(a_set(0..45 * DAY), 0..60),
        a_set(14 * DAY..60 * DAY),
        40_000..150_000u32,
        injuries,
        weigh_ins(),
    )
        .prop_map(|(mut sets, first, body, injuries, weigh_ins)| {
            sets.push(first);
            Log {
                sets,
                body_weight_g: Some(body),
                injuries,
                weigh_ins,
                lifts: own_lift(),
            }
        })
}

/// Also with gaps: unknown lifts, no body weight, no weight, a short or empty log.
fn any_log() -> impl Strategy<Value = Log> {
    let sets = vec(
        (any_set(-DAY..45 * DAY, LIFTS.len() + 2), any::<u8>()),
        0..40,
    );
    (sets, option::of(10_000..=500_000u32), weigh_ins()).prop_map(
        |(sets, body_weight_g, weigh_ins)| Log {
            sets: sets
                .into_iter()
                .map(|(set, dice)| Set {
                    weight_g: set.weight_g.filter(|_| dice > 10),
                    ..set
                })
                .collect(),
            body_weight_g,
            weigh_ins,
            lifts: own_lift(),
            ..Log::default()
        },
    )
}

/// Strain and recovery of every region and of all together.
fn values(day: &Day) -> Vec<(f64, f64)> {
    day.regions
        .values()
        .chain([&day.overall])
        .map(|r| (r.strain.unwrap(), r.recovery.unwrap()))
        .collect()
}

fn check(value: Option<f64>, max: f64) -> bool {
    value.is_none_or(|v| v.is_finite() && (0.0..=max).contains(&v))
}

/// The README once more, in the plainest way, without any of the shortcuts of the crate.
/// Returns 7-day load, usual week, strain and recovery.
fn by_hand(log: &Log, region: Region, at: OffsetDateTime) -> [f64; 4] {
    let load = |set: &Set| {
        let mut lifts = LIFTS.iter().chain(&log.lifts);
        let lift = lifts.find(|lift| lift.id == set.exercise).unwrap();
        let earlier = log.weigh_ins.iter().filter(|entry| entry.time <= set.time);
        let body = (earlier.max_by_key(|entry| (entry.time, entry.weight_g)))
            .map_or(log.body_weight_g.unwrap(), |entry| entry.weight_g);
        let moved = f64::from(set.weight_g.unwrap()) * f64::from(lift.counts)
            + f64::from(body) * f64::from(lift.body);
        let share = lift.shares.iter().find(|(r, _)| *r == region);
        moved / 1e5 * f64::from(set.reps) * share.map_or(0.0, |(_, s)| f64::from(*s) / 100.0)
    };
    let total = |end: OffsetDateTime, days: i64| -> f64 {
        let sets = log.sets.iter();
        sets.filter(|set| set.time <= end && set.time > end - Duration::days(days))
            .map(load)
            .sum()
    };
    let first = log.sets.iter().map(|set| set.time).min().unwrap();
    let usual = |end| total(end, 28) * 7.0 / ((end - first).as_seconds_f64() / 86400.0).min(28.0);
    let felt: f64 = (log.sets.iter())
        .filter(|set| set.time <= at && set.time > at - Duration::days(4) && load(set) > 0.0)
        .map(|set| {
            let factor = 1.0 + (set.effort.unwrap_or(10.0) - 5.0).max(0.0) * 0.04;
            let age = (at - set.time).as_seconds_f64() / 3600.0;
            load(set) / usual(set.time) * (1.0 - age / (region.hours() * factor)).max(0.0)
        })
        .sum();
    let cap = 1.0 - 0.25 * f64::from(log.injuries.get(&region).copied().unwrap_or(0));
    let week = total(at, 7);
    let strain = if total(at, 28) == 0.0 {
        0.0
    } else {
        (week / usual(at) / 2.0).min(1.0)
    };
    [week, usual(at), strain, (1.0 - felt).max(0.0).min(cap)]
}

proptest! {
    #![proptest_config(ProptestConfig { cases: 500, failure_persistence: None, ..ProptestConfig::default() })]

    #[test]
    fn more_load_this_week_never_lowers_strain(log in a_full_log(), extra in vec(a_set(0..7 * DAY), 1..5)) {
        let before = values(&day(&log, now()).unwrap());
        let mut more = log;
        more.sets.extend(extra);
        let after = values(&day(&more, now()).unwrap());
        for (before, after) in before.iter().zip(&after) {
            prop_assert!(after.0 >= before.0 - TINY, "{before:?} {after:?}");
        }
    }

    #[test]
    fn a_heavier_set_this_week_never_lowers_strain(
        log in a_full_log(), set in a_set(0..7 * DAY), grams in 1..200_000i32, reps in 0..10u32,
    ) {
        let with = |set: Set| {
            let mut log = log.clone();
            log.sets.push(set);
            values(&day(&log, now()).unwrap())
        };
        let heavier = Set { weight_g: set.weight_g.map(|g| g + grams), reps: set.reps + reps, ..set.clone() };
        for (before, after) in with(set).iter().zip(&with(heavier)) {
            prop_assert!(after.0 >= before.0 - TINY, "{before:?} {after:?}");
        }
    }

    #[test]
    fn the_same_numbers_come_out_by_hand(log in a_full_log(), hours in 0..200i64) {
        let at = now() + Duration::hours(hours);
        for (region, r) in day(&log, at).unwrap().regions {
            let got = [r.load_7d, r.load_28d_weekly, r.strain, r.recovery].map(Option::unwrap);
            for (got, want) in got.iter().zip(by_hand(&log, region, at)) {
                prop_assert!((got - want).abs() < 1e-6, "{region:?}: got {got}, by hand {want}");
            }
        }
    }

    #[test]
    fn time_never_lowers_recovery(log in a_full_log(), start in 0..40 * DAY, step in 1..10 * DAY) {
        let early = values(&day(&log, now() + Duration::seconds(start)).unwrap());
        let late = values(&day(&log, now() + Duration::seconds(start + step)).unwrap());
        for (early, late) in early.iter().zip(&late) {
            prop_assert!(late.1 >= early.1 - TINY, "{early:?} {late:?}");
        }
        // Soon after the last set as well, where most of it happens.
        let soon = values(&day(&log, now() + Duration::seconds(step % (4 * DAY))).unwrap());
        for (now, soon) in values(&day(&log, now()).unwrap()).iter().zip(&soon) {
            prop_assert!(soon.1 >= now.1 - TINY, "{now:?} {soon:?}");
        }
    }

    #[test]
    fn order_does_not_matter(
        (log, mixed) in any_log().prop_flat_map(|log| {
            let sets = Just(log.sets.clone()).prop_shuffle();
            let weigh_ins = Just(log.weigh_ins.clone()).prop_shuffle();
            let mixed = (Just(log.clone()), sets, weigh_ins)
                .prop_map(|(log, sets, weigh_ins)| Log { sets, weigh_ins, ..log });
            (Just(log), mixed)
        }),
        (plan, other) in vec(a_set(-3 * DAY..0), 1..8).prop_flat_map(|plan| {
            let other = Just(plan.clone()).prop_shuffle();
            (Just(plan), other)
        }),
    ) {
        // Text, because two times with another offset are equal as values.
        let text = |log: &Log, plan: &[Set]| {
            let all = (day(log, now()), history(log, now(), 6), preview(log, plan));
            serde_json::to_string(&(all.0.unwrap(), all.1.unwrap(), all.2.unwrap())).unwrap()
        };
        prop_assert_eq!(text(&log, &plan), text(&mixed, &other));
    }

    #[test]
    fn every_number_is_real_and_every_null_has_a_reason(log in any_log(), plan in vec(a_set(-3 * DAY..0), 1..8)) {
        let today = day(&log, now()).unwrap();
        for r in today.regions.values().chain([&today.overall]) {
            prop_assert!(check(r.load_7d, f64::MAX) && check(r.load_28d_weekly, f64::MAX));
            prop_assert!(check(r.strain, 1.0) && check(r.recovery, 1.0));
            let all = [r.load_7d, r.load_28d_weekly, r.strain, r.recovery];
            prop_assert_eq!(all.contains(&None), r.reason.is_some());
        }
        for week in history(&log, now(), 8).unwrap() {
            for r in week.regions.values().chain([&week.overall]) {
                prop_assert!(check(r.load, f64::MAX) && check(r.strain, 1.0));
                prop_assert_eq!([r.load, r.strain].contains(&None), r.reason.is_some());
            }
        }
        let next = preview(&log, &plan).unwrap();
        for r in next.regions.values().chain([&next.overall]) {
            prop_assert!(check(r.added, f64::MAX));
            prop_assert!(check(r.strain_before, 1.0) && check(r.strain_after, 1.0));
            prop_assert!(check(r.recovery_before, 1.0) && check(r.recovery_after, 1.0));
            let all = [r.added, r.strain_before, r.strain_after, r.recovery_before, r.recovery_after];
            prop_assert_eq!(all.contains(&None), r.reason.is_some());
        }
    }
}
