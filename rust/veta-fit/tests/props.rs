//! Rules that must hold for every log.
use proptest::collection::vec;
use proptest::option;
use proptest::prelude::*;
use time::{Duration, OffsetDateTime, UtcOffset};
use veta_fit::{Day, LIFTS, Log, Region, Set, day, history, preview};

/// Far below any difference that counts, far above the rounding of `f64`.
const TINY: f64 = 1e-9;
const DAY: i64 = 24 * 3600;

fn now() -> OffsetDateTime {
    OffsetDateTime::from_unix_timestamp(1_800_000_000).unwrap()
}

/// A set `age` seconds before now, written with any offset.
fn a_set(age: std::ops::Range<i64>) -> impl Strategy<Value = Set> {
    let effort = option::of((2u8..=20).prop_map(|half| f64::from(half) / 2.0));
    // Whole days half of the time, so that sets often share a moment.
    let age =
        (age, any::<bool>()).prop_map(|(age, round)| if round { age / DAY * DAY } else { age });
    (
        0..LIFTS.len() + 1,
        0..300_000i32,
        1..30u32,
        effort,
        age,
        -12..=14i8,
    )
        .prop_map(|(lift, grams, reps, effort, age, offset)| Set {
            exercise: LIFTS
                .get(lift)
                .map_or("not_in_the_table", |lift| lift.id)
                .into(),
            weight_g: Some(grams),
            reps,
            effort,
            time: (now() - Duration::seconds(age))
                .to_offset(UtcOffset::from_hms(offset, 0, 0).unwrap()),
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
    )
        .prop_map(|(mut sets, first, body, injuries)| {
            sets.push(first);
            Log {
                sets,
                body_weight_g: Some(body),
                injuries,
            }
        })
}

/// Also with gaps: no body weight, no weight, a short or empty log.
fn any_log() -> impl Strategy<Value = Log> {
    let sets = vec((a_set(-DAY..45 * DAY), any::<u8>()), 0..40);
    (sets, option::of(10_000..=500_000u32)).prop_map(|(sets, body_weight_g)| Log {
        sets: sets
            .into_iter()
            .map(|(set, dice)| Set {
                weight_g: set.weight_g.filter(|_| dice > 10),
                ..set
            })
            .collect(),
        body_weight_g,
        ..Log::default()
    })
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
            let mixed = Just(log.sets.clone()).prop_shuffle();
            (Just(log), mixed)
        }),
        (plan, other) in vec(a_set(-3 * DAY..0), 1..8).prop_flat_map(|plan| {
            let other = Just(plan.clone()).prop_shuffle();
            (Just(plan), other)
        }),
    ) {
        let mixed = Log { sets: mixed, ..log.clone() };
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
