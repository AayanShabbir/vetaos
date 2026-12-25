use std::collections::BTreeSet;

use time::format_description::well_known::Rfc3339;
use time::{Duration, OffsetDateTime};
use veta_fit::{Error, LIFTS, Log, Reading, Reason, Region, Set, day, history, json, preview};

fn at(text: &str) -> OffsetDateTime {
    OffsetDateTime::parse(text, &Rfc3339).unwrap()
}

fn now() -> OffsetDateTime {
    at("2026-03-30T18:00:00Z")
}

fn set(exercise: &str, kg: i32, reps: u32, effort: Option<f64>, hours_ago: i64) -> Set {
    Set {
        exercise: exercise.into(),
        weight_g: Some(kg * 1000),
        reps,
        effort,
        time: now() - Duration::hours(hours_ago),
    }
}

fn log(sets: Vec<Set>) -> Log {
    Log {
        sets,
        ..Log::default()
    }
}

/// The table in the README.
fn squats() -> Log {
    let mut sets = vec![set("back_squat", 100, 8, Some(10.0), 24)];
    for days in [30, 22, 15, 8, 4] {
        for _ in 0..2 {
            sets.push(set("back_squat", 100, 10, Some(7.0), days * 24));
        }
    }
    log(sets)
}

fn close(got: Option<f64>, want: f64) {
    let got = got.expect("a value");
    assert!((got - want).abs() < 1e-9, "got {got}, want {want}");
}

fn is_unknown(reading: &Reading, reason: Reason) -> bool {
    (reading.load_7d, reading.load_28d_weekly) == (None, None)
        && (reading.strain, reading.recovery) == (None, None)
        && reading.reason == Some(reason)
}

#[test]
fn the_table_is_sound() {
    let ids: BTreeSet<_> = LIFTS.iter().map(|lift| lift.id).collect();
    assert_eq!(ids.len(), 80);
    let mut covered = BTreeSet::new();
    for lift in &LIFTS {
        let total: u32 = lift.shares.iter().map(|(_, share)| u32::from(*share)).sum();
        assert_eq!(total, 100, "{}", lift.id);
        assert!(
            lift.shares.iter().all(|(_, share)| *share > 0),
            "{}",
            lift.id
        );
        let regions: BTreeSet<_> = lift.shares.iter().map(|(region, _)| *region).collect();
        assert_eq!(
            regions.len(),
            lift.shares.len(),
            "{} names a region twice",
            lift.id
        );
        assert!(
            !lift.why.is_empty() && !lift.why.contains(' '),
            "{}",
            lift.id
        );
        assert!(lift.body <= 100, "{}", lift.id);
        covered.extend(regions);
    }
    assert_eq!(covered, BTreeSet::from(Region::ALL));
    assert_eq!(covered.len(), 24);
}

#[test]
fn worked_example() {
    let day = day(&squats(), now()).unwrap();
    let quads = &day.regions[&Region::Quads];
    close(quads.load_7d, 1260.0);
    close(quads.load_28d_weekly, 990.0);
    close(quads.strain, 1260.0 / 990.0 / 2.0);
    close(quads.recovery, 1.0 - 360.0 / 990.0 * 0.75);
    assert_eq!(format!("{:.3}", quads.strain.unwrap()), "0.636");
    assert_eq!(format!("{:.3}", quads.recovery.unwrap()), "0.727");
    assert_eq!(quads.last_trained, Some(now() - Duration::days(1)));
    assert_eq!(quads.reason, None);
    // Whole sets: the same without the 0.45.
    close(day.overall.load_7d, 2800.0);
    close(day.overall.load_28d_weekly, 2200.0);
    close(day.overall.strain, 1260.0 / 990.0 / 2.0);
}

#[test]
fn a_region_that_was_never_trained_is_a_known_zero() {
    let day = day(&squats(), now()).unwrap();
    let neck = &day.regions[&Region::Neck];
    assert_eq!((neck.load_7d, neck.strain), (Some(0.0), Some(0.0)));
    assert_eq!((neck.recovery, neck.last_trained), (Some(1.0), None));
    assert_eq!(neck.reason, None);
}

#[test]
fn a_short_log_gives_a_reason_and_no_number() {
    let empty = day(&log(vec![]), now()).unwrap();
    assert!(is_unknown(&empty.overall, Reason::ShortHistory));

    let almost = log(vec![set("bench_press", 80, 10, None, 14 * 24 - 1)]);
    let day13 = day(&almost, now()).unwrap();
    for reading in day13.regions.values().chain([&day13.overall]) {
        assert!(is_unknown(reading, Reason::ShortHistory));
        assert!(!reading.effort_missing);
    }
    let chest = &day13.regions[&Region::ChestLower];
    assert_eq!(chest.last_trained, Some(almost.sets[0].time));

    let day14 = day(&almost, now() + Duration::hours(1)).unwrap();
    // One set in 14 days: half of it a week.
    close(day14.regions[&Region::ChestLower].load_28d_weekly, 160.0);
    assert_eq!(day14.overall.reason, None);
}

#[test]
fn windows_leave_out_their_far_end() {
    let sets = [28, 7, 0].map(|days| set("leg_extension", 10, 10, None, days * 24));
    let quads = day(&log(sets.into()), now()).unwrap().regions[&Region::Quads].clone();
    close(quads.load_7d, 100.0);
    close(quads.load_28d_weekly, 50.0);
}

#[test]
fn later_sets_are_ignored() {
    let mut log = squats();
    let before = day(&log, now()).unwrap();
    log.sets.push(set("back_squat", 200, 10, None, -1));
    assert_eq!(day(&log, now()).unwrap(), before);
}

#[test]
fn body_weight_counts_or_is_unknown() {
    let mut log = squats();
    log.sets.push(set("pull_up", 10, 5, Some(8.0), 48));
    let unknown = day(&log, now()).unwrap();
    assert!(is_unknown(
        &unknown.regions[&Region::Lats],
        Reason::NoBodyWeight
    ));
    assert!(is_unknown(&unknown.overall, Reason::NoBodyWeight));
    assert!(unknown.regions[&Region::Lats].last_trained.is_some());
    assert!(unknown.regions[&Region::Quads].strain.is_some());

    log.body_weight_g = Some(80_000);
    let known = day(&log, now()).unwrap();
    close(known.regions[&Region::Lats].load_7d, 90.0 * 5.0 * 0.5);

    // More help than body weight: nothing was moved.
    log.sets.last_mut().unwrap().weight_g = Some(-90_000);
    let helped = day(&log, now()).unwrap();
    close(helped.regions[&Region::Lats].load_7d, 0.0);
}

#[test]
fn a_set_without_weight_is_unknown_only_while_it_counts() {
    let mut log = squats();
    log.sets.push(set("leg_press", 0, 10, None, 20 * 24));
    log.sets.last_mut().unwrap().weight_g = None;
    let day = day(&log, now()).unwrap();
    let quads = &day.regions[&Region::Quads];
    close(quads.load_7d, 1260.0);
    assert_eq!((quads.load_28d_weekly, quads.strain), (None, None));
    assert_eq!(
        (quads.recovery, quads.reason),
        (None, Some(Reason::NoWeight))
    );
}

#[test]
fn high_effort_recovers_slower_and_missing_effort_is_told() {
    let recovery = |effort| {
        let mut log = squats();
        log.sets[0].effort = effort;
        let quads = day(&log, now()).unwrap().regions[&Region::Quads].clone();
        (quads.recovery.unwrap(), quads.effort_missing)
    };
    assert!(recovery(Some(10.0)).0 < recovery(Some(7.5)).0);
    assert!(recovery(Some(7.5)).0 < recovery(Some(5.0)).0);
    assert!(!recovery(Some(5.0)).1);
    assert_eq!(recovery(None), (recovery(Some(5.0)).0, true));
}

#[test]
fn everything_is_gone_after_48_to_96_hours() {
    // The last hour in which something is felt, for a small and a large region.
    for (exercise, region, effort, hours) in [
        ("standing_calf_raise", Region::Calves, 5.0, 48),
        ("leg_extension", Region::Quads, 10.0, 96),
    ] {
        let sets = vec![
            set(exercise, 50, 10, Some(effort), 40 * 24),
            set(exercise, 50, 10, Some(effort), 0),
        ];
        let after = |hours| {
            let day = day(&log(sets.clone()), now() + Duration::hours(hours)).unwrap();
            day.regions[&region].recovery.unwrap()
        };
        assert_eq!(after(0), 0.0);
        assert!(after(hours - 1) < 1.0);
        assert_eq!(after(hours), 1.0);
    }
}

#[test]
fn a_hurt_region_stays_capped() {
    let mut log = squats();
    log.injuries.insert(Region::Neck, 2);
    let day = day(&log, now()).unwrap();
    assert_eq!(day.regions[&Region::Neck].recovery, Some(0.5));
    assert!(day.overall.recovery < plain_day().overall.recovery);
}

fn plain_day() -> veta_fit::Day {
    day(&squats(), now()).unwrap()
}

#[test]
fn unknown_lifts_are_named_not_dropped_in_silence() {
    let mut log = squats();
    log.sets.push(set("cartwheel", 0, 5, None, 24));
    let day = day(&log, now()).unwrap();
    assert_eq!(day.unknown_exercises, BTreeSet::from(["cartwheel".into()]));
    close(day.overall.load_7d, 2800.0);
}

#[test]
fn history_goes_back_in_weeks() {
    let weeks = history(&squats(), now(), 5).unwrap();
    assert_eq!(weeks.len(), 5);
    assert_eq!(weeks[4].to, now());
    assert_eq!(weeks[0].to, now() - Duration::days(28));
    let quads: Vec<_> = weeks
        .iter()
        .map(|week| &week.regions[&Region::Quads])
        .collect();
    // The log starts 2 days before the end of the first week.
    assert_eq!(
        (quads[0].load, quads[0].reason),
        (None, Some(Reason::ShortHistory))
    );
    // 9 days of log: the week is known, usual is not yet.
    assert_eq!((quads[1].load, quads[1].strain), (Some(900.0), None));
    assert_eq!(quads[1].reason, Some(Reason::ShortHistory));
    close(quads[4].load, 1260.0);
    let today = day(&squats(), now()).unwrap();
    assert_eq!(quads[4].strain, today.regions[&Region::Quads].strain);
    assert!(history(&squats(), now(), 0).is_err());
    assert!(history(&squats(), now(), 521).is_err());
}

#[test]
fn preview_tells_what_a_plan_adds() {
    let mut log = squats();
    log.injuries.insert(Region::Quads, 1);
    log.injuries.insert(Region::Neck, 1);
    let plan = [
        set("leg_extension", 50, 10, Some(8.0), -1),
        set("moonwalk", 0, 10, None, -2),
    ];
    let preview = preview(&log, &plan).unwrap();
    assert_eq!(preview.at, plan[1].time);
    let quads = &preview.regions[&Region::Quads];
    close(quads.added, 500.0);
    assert!(quads.strain_after > quads.strain_before);
    assert!(quads.recovery_after < quads.recovery_before);
    assert_eq!(preview.regions[&Region::Neck].added, Some(0.0));
    assert_eq!(preview.injured, BTreeSet::from([Region::Quads]));
    assert_eq!(
        preview.unknown_exercises,
        BTreeSet::from(["moonwalk".into()])
    );

    log.sets.extend(plan);
    let done = day(&log, preview.at).unwrap();
    assert_eq!(quads.strain_after, done.regions[&Region::Quads].strain);
    assert_eq!(quads.recovery_after, done.regions[&Region::Quads].recovery);
}

#[test]
fn a_plan_is_not_history() {
    let plan = [
        set("bench_press", 80, 10, None, 0),
        set("bench_press", 80, 10, None, -20 * 24),
    ];
    let preview = preview(&log(vec![]), &plan).unwrap();
    close(preview.overall.added, 1600.0);
    assert_eq!(preview.overall.strain_after, None);
    assert_eq!(preview.overall.reason, Some(Reason::ShortHistory));
    assert!(veta_fit::preview(&squats(), &[]).is_err());
}

#[test]
fn bad_sets_are_refused() {
    let good = set("bench_press", 80, 10, Some(8.0), 24);
    let bad = [
        Set {
            reps: 0,
            ..good.clone()
        },
        Set {
            reps: 1001,
            ..good.clone()
        },
        Set {
            effort: Some(0.0),
            ..good.clone()
        },
        Set {
            effort: Some(f64::NAN),
            ..good.clone()
        },
        Set {
            weight_g: Some(-1),
            ..good.clone()
        },
        Set {
            weight_g: Some(1_000_001),
            ..good.clone()
        },
        Set {
            time: at("1969-12-31T00:00:00Z"),
            ..good.clone()
        },
    ];
    for bad in bad {
        let result = day(&log(vec![good.clone(), bad]), now());
        assert!(matches!(
            result,
            Err(Error::BadSet {
                planned: false,
                index: 1,
                ..
            })
        ));
    }
    let result = preview(&squats(), &[Set { reps: 0, ..good }]);
    assert!(matches!(
        result,
        Err(Error::BadSet {
            planned: true,
            index: 0,
            ..
        })
    ));
    let kilos = Log {
        body_weight_g: Some(80),
        ..squats()
    };
    assert!(day(&kilos, now()).is_err());
    let level = Log {
        injuries: [(Region::Neck, 4)].into(),
        ..squats()
    };
    assert!(day(&level, now()).is_err());
}

#[test]
fn json_in_and_out() {
    let text = r#"{
      "sets": [
        {"exercise": "back_squat", "weight_g": 100000, "reps": 10, "time": "2026-03-01T18:00:00-05:00"},
        {"exercise": "pull_up", "weight_g": 0, "reps": 8, "effort": null, "time": "2026-03-29T18:20:00-04:00"}
      ],
      "injuries": {"neck": 3}
    }"#;
    let now = "2026-03-30T14:00:00-04:00";
    let day: serde_json::Value = serde_json::from_str(&json::day(text, now).unwrap()).unwrap();
    assert_eq!(day["at"], now);
    let regions = day["regions"].as_object().unwrap();
    assert_eq!(regions.len(), 24);
    assert_eq!(
        regions["quads"]["last_trained"],
        "2026-03-01T18:00:00-05:00"
    );
    assert_eq!(regions["neck"]["recovery"], 0.25);
    assert!(regions["lats"]["strain"].is_null());
    assert_eq!(regions["lats"]["reason"], "no_body_weight");

    let weeks: serde_json::Value =
        serde_json::from_str(&json::history(text, now, 3).unwrap()).unwrap();
    assert_eq!(weeks.as_array().unwrap().len(), 3);
    let plan = r#"[{"exercise": "neck_curl", "weight_g": 5000, "reps": 20, "time": "2026-03-31T18:00:00-04:00"}]"#;
    let preview: serde_json::Value =
        serde_json::from_str(&json::preview(text, plan).unwrap()).unwrap();
    assert_eq!(preview["regions"]["neck"]["added"], 100.0);
    assert_eq!(preview["injured"], serde_json::json!(["neck"]));
    let lifts: serde_json::Value = serde_json::from_str(&json::lifts().unwrap()).unwrap();
    assert_eq!(lifts.as_array().unwrap().len(), 80);
    assert_eq!(
        lifts[0]["shares"][0],
        serde_json::json!(["chest_lower", 40])
    );
}

#[test]
fn errors_never_quote_the_input() {
    let now = "2026-03-30T18:00:00Z";
    for text in [
        r#"{"sets": [], "sk-fake-secret": 1}"#,
        r#"{"sets": "sk-fake-secret"}"#,
        r#"{"sets": [], "injuries": {"sk-fake-secret": 1}}"#,
        r#"{"sets": [{"exercise": "dip", "weight_g": 0, "reps": 1, "time": "sk-fake-secret"}]}"#,
        r#"{"sets": [{"exercise": "sk-fake-secret", "weight_g": 0, "reps": 0, "time": "2026-03-30T18:00:00Z"}]}"#,
    ] {
        let err = json::day(text, now).unwrap_err();
        assert!(!format!("{err} {err:?}").contains("secret"), "{err}");
    }
    let err = json::day(r#"{"sets": []}"#, "sk-fake-secret").unwrap_err();
    assert!(!format!("{err} {err:?}").contains("secret"));
}
