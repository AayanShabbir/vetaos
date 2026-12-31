//! The answers of veta-analyze and veta-fit once more, only to write their TypeScript. The tests below fail
//! when one of them gets another field, name or kind.
use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use ts_rs::TS;

use crate::wire::RunState;

/// An enum of names, and the proof that the other crate has the same ones.
macro_rules! names {
    ($(#[$doc:meta])* $mine:ident = $theirs:path { $($name:ident),* $(,)? }) => {
        $(#[$doc])*
        #[derive(Clone, Copy, Debug, Deserialize, Eq, Ord, PartialEq, PartialOrd, Serialize, TS)]
        #[serde(rename_all = "snake_case")]
        pub enum $mine { $($name),* }

        impl $mine {
            /// Does not compile when the other one has more names or fewer.
            fn check() {
                use $theirs as Theirs;
                let of = |theirs: Theirs| match theirs { $(Theirs::$name => $mine::$name),* };
                for theirs in [$(Theirs::$name),*] {
                    assert_eq!(json!(theirs), json!(of(theirs)));
                }
            }
        }
    };
}

names!(
    FitRegion = veta_fit::Region {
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
);
names!(
    /// Why a value is null.
    FitReason = veta_fit::Reason { ShortHistory, NoBodyWeight, NoWeight, UnknownExercise }
);

/// One region, or all of them together. Loads are in kilogram x reps.
#[derive(Deserialize, Serialize, TS)]
#[serde(deny_unknown_fields)]
pub struct FitReading {
    pub load_7d: Option<f64>,
    /// The mean week of the last 28 days, or of the whole log if that is shorter.
    pub load_28d_weekly: Option<f64>,
    /// 0.5: a usual week. 1: twice the usual or more.
    pub strain: Option<f64>,
    /// 1: nothing left to feel.
    pub recovery: Option<f64>,
    /// `recovery` counts a set without an effort, taken as the hardest: it may be too low.
    pub effort_missing: bool,
    pub last_trained: Option<String>,
    /// Set when a value above is null. `last_trained` can also be null: then it never was.
    pub reason: Option<FitReason>,
}

#[derive(Deserialize, Serialize, TS)]
#[serde(deny_unknown_fields)]
pub struct FitDay {
    pub at: String,
    /// All regions are there.
    #[ts(type = "Record<FitRegion, FitReading>")]
    pub regions: BTreeMap<FitRegion, FitReading>,
    pub overall: FitReading,
    /// Ids from the last 28 days that are in no table. If there are any, a region can have more load than shown.
    #[ts(type = "Array<string>")]
    pub unknown_exercises: BTreeSet<String>,
}

names!(
    AutopsyCause = veta_analyze::Cause {
        TimeLimit,
        SignIn,
        Quota,
        TestFailed,
        ToolCrash,
        StoppedByOwner,
        LostMachine,
        Unknown,
    }
);
names!(
    /// `proven`: the engine, the runner or an error code of the tool says it. `likely`: read from its words.
    AutopsyCertainty = veta_analyze::Certainty { Proven, Likely }
);

/// Points at an event. Its text stays out, because a run can print anything.
#[derive(Deserialize, Serialize, TS)]
#[serde(deny_unknown_fields)]
pub struct AutopsyEvent {
    #[ts(type = "number")]
    pub seq: u64,
    #[serde(rename = "type")]
    pub kind: String,
    pub at: String,
}

#[derive(Deserialize, Serialize, TS)]
#[serde(deny_unknown_fields)]
pub struct AutopsyLink {
    pub event: AutopsyEvent,
    /// Our own words, never the text of the event.
    pub why: String,
    /// This event proves the cause. False: it only belongs to the end.
    pub proves: bool,
}

#[derive(Deserialize, Serialize, TS)]
#[serde(deny_unknown_fields)]
pub struct Autopsy {
    pub run_id: String,
    pub harness: String,
    pub kind: String,
    pub state: RunState,
    /// `null`: the run did not break. It succeeded or has not ended.
    pub cause: Option<AutopsyCause>,
    /// Somebody or something stopped the run. The cause says who, when that is known.
    pub stopped: bool,
    /// `null` when the cause is unknown or null.
    pub certainty: Option<AutopsyCertainty>,
    /// The code of the engine or the runner, when it gave one.
    pub code: Option<String>,
    #[ts(type = "number | null")]
    pub exit_code: Option<i64>,
    /// The earliest event of the chain.
    pub first_bad: Option<AutopsyEvent>,
    /// From the end back to the first bad event.
    pub chain: Vec<AutopsyLink>,
    pub last_good: Option<AutopsyEvent>,
    /// Hash of the wording of the failure.
    pub shape: Option<String>,
}

/// An 80 % range, in the unit of the answer.
#[derive(Deserialize, Serialize, TS)]
#[serde(deny_unknown_fields)]
pub struct ForecastBurn {
    pub low: f64,
    pub likely: f64,
    pub high: f64,
}

names!(
    /// `will_run_out`: the whole range is before the reset. `may_run_out`: a part of it is.
    ForecastOutlook = veta_analyze::Outlook { AlreadyOut, WillRunOut, MayRunOut, WillNot, Unknown }
);
names!(ForecastSure = veta_analyze::Sure { Low, Medium, High });

#[derive(Deserialize, Serialize, TS)]
#[serde(deny_unknown_fields)]
pub struct ForecastRunsOut {
    pub earliest: String,
    /// `null`: the slow end of the range does not reach the limit before the reset, or at all.
    pub latest: Option<String>,
}

#[derive(Deserialize, Serialize, TS)]
#[serde(deny_unknown_fields)]
pub struct Forecast {
    /// The last sample. The forecast knows no other "now".
    pub as_of: String,
    pub used: f64,
    pub burn_per_hour: ForecastBurn,
    pub outlook: ForecastOutlook,
    pub runs_out: Option<ForecastRunsOut>,
    pub sure: ForecastSure,
    #[ts(type = "number")]
    pub samples: usize,
    pub span_minutes: f64,
}

#[derive(Deserialize, Serialize, TS)]
#[serde(deny_unknown_fields)]
pub struct RunBroke {
    pub run_id: String,
    pub cause: AutopsyCause,
    pub certainty: Option<AutopsyCertainty>,
    pub code: Option<String>,
}

#[derive(Deserialize, Serialize, TS)]
#[serde(deny_unknown_fields)]
pub struct RunWaits {
    pub run_id: String,
    pub state: Option<RunState>,
}

#[derive(Deserialize, Serialize, TS)]
#[serde(deny_unknown_fields)]
pub struct NeedsOwner {
    pub request_id: String,
    pub reason: Option<String>,
}

#[derive(Deserialize, Serialize, TS)]
#[serde(deny_unknown_fields)]
pub struct RunsSince {
    pub finished: Vec<String>,
    pub broke: Vec<RunBroke>,
    /// Stopped runs neither finished nor broke. Only an autopsy can say who stopped them.
    pub stopped: Vec<String>,
    /// Runs without an end, also when they have no new event.
    pub waits: Vec<RunWaits>,
    /// `null`: the list of requests could not be read.
    pub needs_owner: Option<Vec<NeedsOwner>>,
    /// Finished, broke, waits, and how much is new, each as one line.
    pub facts: [String; 4],
}

#[test]
fn the_names_are_the_same() {
    FitRegion::check();
    FitReason::check();
    AutopsyCause::check();
    AutopsyCertainty::check();
    ForecastOutlook::check();
    ForecastSure::check();
    assert_eq!(veta_fit::Region::ALL.len(), 24);
}

/// The mirror takes the real answer, and gives the same one back.
fn same<M: Serialize + serde::de::DeserializeOwned>(real: &Value) {
    let mirror: M = serde_json::from_value(real.clone()).unwrap();
    assert_eq!(&json!(mirror), real);
}

#[test]
fn the_mirrors_show_what_is_there() {
    let folder =
        std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../veta-analyze/tests/golden");
    let mut seen = [0; 3];
    for entry in std::fs::read_dir(folder).unwrap() {
        let text = std::fs::read_to_string(entry.unwrap().path()).unwrap();
        let case: Value = serde_json::from_str(&text).unwrap();
        let answer = veta_analyze::answer(
            case["command"].as_str().unwrap(),
            &case["input"].to_string(),
        );
        let answer: Value = serde_json::from_str(&answer.unwrap()).unwrap();
        match case["command"].as_str().unwrap() {
            "autopsy" => same::<Autopsy>(&answer),
            "forecast" => same::<Option<Forecast>>(&answer),
            "since" => same::<RunsSince>(&answer),
            _ => continue,
        }
        let kinds = ["autopsy", "forecast", "since"];
        seen[kinds
            .iter()
            .position(|kind| case["command"] == *kind)
            .unwrap()] += 1;
    }
    assert!(seen.iter().all(|count| *count > 1), "{seen:?}");

    let at = time::OffsetDateTime::from_unix_timestamp(1_780_000_000).unwrap();
    let mut log = veta_fit::Log::default();
    same::<FitDay>(&json!(veta_fit::day(&log, at).unwrap()));
    log.sets = (1..40)
        .map(|day| veta_fit::Set {
            exercise: if day == 3 {
                "no_such_lift"
            } else {
                "back_squat"
            }
            .into(),
            weight_g: Some(100_000),
            reps: 5,
            effort: None,
            time: at - time::Duration::days(day),
        })
        .collect();
    same::<FitDay>(&json!(veta_fit::day(&log, at).unwrap()));
}
