//! Compares every signal with the person's own past. Facts about own numbers only, not medical advice.
use std::collections::BTreeMap;

use serde::Serialize;

use crate::Error;
use crate::daily::{self, Days, Night};
use crate::signal::{Day, SIGNALS, Signal, round};
use crate::stamp::{DAY, Stamp, iso};
use crate::store::Store;

/// Older than this and the numbers no longer say anything about today.
const FRESH_HOURS: i64 = 48;
const WINDOW: i32 = 28;
const NEEDED: usize = 14;
/// Makes the median absolute deviation comparable to a standard deviation.
const MAD_SCALE: f64 = 1.4826;
/// The usual range is the median, plus and minus this many spreads.
const WIDTH: f64 = 2.0;
/// The parts of `readiness`: signal, most points, and whether a higher number is the better one.
const PARTS: [(&str, u32, bool); 4] = [
    ("hrv_sdnn", 35, true),
    ("resting_hr", 25, false),
    ("sleep_hours", 25, true),
    ("respiratory_rate", 15, false),
];

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "HealthSummary"))]
pub struct Summary {
    pub version: u32,
    pub generated_at: String,
    pub range: Range,
    pub source: SourceState,
    pub signals: Vec<SignalReport>,
    pub readiness: Readiness,
    pub workouts: Vec<WorkoutReport>,
    pub notes: Vec<Note>,
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "HealthRange"))]
pub struct Range {
    pub from: String,
    pub to: String,
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "HealthSource"))]
pub struct SourceState {
    /// "live", "stale" or "unknown". "sample" is for screens with made-up data and never comes from here.
    pub state: &'static str,
    pub as_of: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub reason: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "HealthPoint"))]
pub struct Point {
    pub day: String,
    pub value: f64,
}

#[derive(Clone, Copy, Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "HealthBaseline"))]
pub struct Baseline {
    pub median: f64,
    pub low: f64,
    pub high: f64,
    pub days: usize,
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "HealthSignal"))]
pub struct SignalReport {
    pub id: &'static str,
    pub unit: &'static str,
    pub latest: Option<Point>,
    pub baseline: Option<Baseline>,
    pub state: &'static str,
    /// Change over 28 days, in the unit of the signal.
    pub trend_28d: Option<f64>,
    pub series: Vec<Point>,
    pub why: String,
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Readiness {
    pub score: Option<u32>,
    pub parts: Vec<Part>,
    pub missing: Vec<&'static str>,
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "ReadinessPart"))]
pub struct Part {
    pub id: &'static str,
    pub points: u32,
    pub max: u32,
    pub why: String,
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "HealthWorkout"))]
pub struct WorkoutReport {
    pub day: String,
    pub kind: String,
    pub minutes: f64,
    pub kcal: Option<f64>,
    pub avg_hr: Option<f64>,
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "HealthNote"))]
pub struct Note {
    pub level: &'static str,
    pub say: String,
    pub signals: Vec<&'static str>,
}

/// What is known about one signal before it is put into words.
struct Finding {
    signal: &'static Signal,
    /// All days up to the end of the range, with the weeks before it.
    days: Days,
    latest: Option<(i32, f64)>,
    past: usize,
    usual: Option<Usual>,
}

#[derive(Clone, Copy)]
struct Usual {
    median: f64,
    low: f64,
    high: f64,
    /// One spread.
    spread: f64,
}

impl Usual {
    fn side(&self, value: f64) -> &'static str {
        if value > self.high {
            "above"
        } else if value < self.low {
            "below"
        } else {
            "usual"
        }
    }
}

pub fn build(store: Option<&Store>, days: u32, now: i64) -> Result<Summary, Error> {
    let as_of = match store {
        Some(store) => store.as_of()?,
        None => None,
    };
    let source = judge_source(as_of, now);
    // Today on the clock of the place where the export was made.
    let offset = as_of.map_or(0, |at| at.offset);
    let today = Stamp { at: now, offset }.day();
    let to = as_of.map_or(today, |at| at.day().min(today));
    let from = to - (i32::try_from(days).unwrap_or(1) - 1);
    // Enough before the range for the usual values of its first day, and for a night that began before that.
    let load = i64::from(from - WINDOW - 2) * DAY;

    let mut nights = BTreeMap::new();
    let mut all: BTreeMap<&str, Days> = BTreeMap::new();
    for signal in &SIGNALS {
        let rows = match store.filter(|_| as_of.is_some()) {
            Some(store) => store.rows(signal, load)?,
            None => Vec::new(),
        };
        if signal.day == Day::Sleep {
            nights = daily::nights(rows.clone());
        }
        let mut days = daily::numbers(signal, rows);
        // The day of the export is not over: a half day would look like a bad one.
        let last = if signal.day == Day::Sum { to - 1 } else { to };
        days.retain(|day, _| *day <= last);
        all.insert(signal.id, days);
    }
    // From the very first day with exercise on, which can be long before the range.
    let exercise = SIGNALS
        .iter()
        .find(|signal| signal.id == "exercise_minutes");
    if let (Some(store), Some(signal)) = (store.filter(|_| as_of.is_some()), exercise)
        && let Some(first) = store.first_day(signal)?
    {
        fill_rest_days(&mut all, first);
    }

    let findings: Vec<Finding> = SIGNALS
        .iter()
        .map(|signal| find(signal, all.remove(signal.id).unwrap_or_default(), from))
        .collect();
    let fresh = |finding: &Finding| {
        let slack = 1 + i32::from(finding.signal.day == Day::Sum);
        source.state == "live" && finding.latest.is_some_and(|(day, _)| day >= to - slack)
    };
    let readiness = readiness(&findings, fresh);
    let mut notes = notes(&findings, fresh);
    if as_of.is_some() && readiness.score.is_none() {
        let say = match &source.reason {
            Some(reason) => format!("{reason}, so no readiness is given."),
            None => format!(
                "Readiness needs two of its four parts, and {} can be judged now.",
                readiness.parts.len()
            ),
        };
        let signals = readiness.missing.clone();
        notes.push(Note {
            level: "info",
            say,
            signals,
        });
    }
    let workouts = match store.filter(|_| as_of.is_some()) {
        Some(store) => daily::workouts_once(store.workouts(load)?),
        None => Vec::new(),
    };
    Ok(Summary {
        version: 1,
        generated_at: Stamp { at: now, offset: 0 }.rfc3339().ok_or(BAD_CLOCK)?,
        range: Range {
            from: iso(from),
            to: iso(to),
        },
        signals: findings
            .iter()
            .map(|finding| describe(finding, &nights, from))
            .collect(),
        source: SourceState {
            reason: source.reason.map(|reason| format!("{reason}.")),
            ..source
        },
        readiness,
        workouts: workouts
            .iter()
            .filter(|row| (from..=to).contains(&row.start.day()))
            .map(|row| WorkoutReport {
                day: iso(row.start.day()),
                kind: row.kind.clone(),
                minutes: round(row.minutes, 1),
                kcal: row.kcal.map(|kcal| round(kcal, 0)),
                avg_hr: row.avg_hr.map(|rate| round(rate, 0)),
            })
            .collect(),
        notes,
    })
}

const BAD_CLOCK: Error = Error::Unsafe("the clock of this computer is wrong");

pub(crate) fn judge_source(as_of: Option<Stamp>, now: i64) -> SourceState {
    let Some(at) = as_of else {
        return SourceState {
            state: "unknown",
            as_of: None,
            reason: Some("No Health export has been imported yet".to_string()),
        };
    };
    let hours = (now - at.at).div_euclid(3600);
    let (state, reason) = if hours < -24 {
        (
            "unknown",
            Some("The export is dated in the future".to_string()),
        )
    } else if hours > FRESH_HOURS {
        (
            "stale",
            Some(format!("The newest export is {} days old", hours / 24)),
        )
    } else {
        ("live", None)
    };
    SourceState {
        state,
        as_of: at.rfc3339(),
        reason,
    }
}

/// The Watch writes no record for a day without exercise. Where it did count energy, that day is a zero.
fn fill_rest_days(all: &mut BTreeMap<&str, Days>, first: i32) {
    let worn = all["active_energy"].range(first..);
    let worn: Vec<i32> = worn.map(|(day, _)| *day).collect();
    if let Some(days) = all.get_mut("exercise_minutes") {
        for day in worn {
            days.entry(day).or_insert(0.0);
        }
    }
}

fn find(signal: &'static Signal, days: Days, from: i32) -> Finding {
    let latest = days.range(from..).next_back().map(|(d, v)| (*d, *v));
    let mut past = Vec::new();
    if let Some((last, _)) = latest {
        past.extend(days.range(last - WINDOW..last).map(|(_, value)| *value));
    }
    let count = past.len();
    let usual = (count >= NEEDED).then(|| {
        let middle = median(&mut past);
        let mut away: Vec<f64> = past.iter().map(|value| (value - middle).abs()).collect();
        let half = (WIDTH * MAD_SCALE * median(&mut away)).max(signal.least);
        Usual {
            median: signal.round(middle),
            low: signal.round(middle - half),
            high: signal.round(middle + half),
            spread: half / WIDTH,
        }
    });
    Finding {
        signal,
        days,
        latest,
        past: count,
        usual,
    }
}

/// Of a list that is not empty.
fn median(values: &mut [f64]) -> f64 {
    values.sort_by(f64::total_cmp);
    let half = values.len() / 2;
    if values.len() % 2 == 1 {
        values[half]
    } else {
        f64::midpoint(values[half - 1], values[half])
    }
}

/// The middle one of all slopes between two days (Theil-Sen), so that single odd days do not matter.
fn trend(finding: &Finding) -> Option<f64> {
    let (last, _) = finding.latest?;
    let window = finding.days.range(last - WINDOW + 1..=last);
    let points: Vec<(i32, f64)> = window.map(|(day, value)| (*day, *value)).collect();
    if points.len() < NEEDED {
        return None;
    }
    let mut slopes = Vec::new();
    for (i, a) in points.iter().enumerate() {
        slopes.extend(
            points[i + 1..]
                .iter()
                .map(|b| (b.1 - a.1) / f64::from(b.0 - a.0)),
        );
    }
    let change = median(&mut slopes) * f64::from(WINDOW);
    Some(round(change, finding.signal.decimals + 1))
}

fn describe(finding: &Finding, nights: &BTreeMap<i32, Night>, from: i32) -> SignalReport {
    let Finding {
        signal,
        latest,
        usual,
        ..
    } = finding;
    let point = |(day, value): (i32, f64)| Point {
        day: iso(day),
        value,
    };
    SignalReport {
        id: signal.id,
        unit: signal.unit,
        latest: latest.map(point),
        baseline: usual.map(|usual| Baseline {
            median: usual.median,
            low: usual.low,
            high: usual.high,
            days: finding.past,
        }),
        state: match (latest, usual) {
            (Some((_, value)), Some(usual)) => usual.side(*value),
            _ => "unknown",
        },
        trend_28d: trend(finding),
        series: finding
            .days
            .range(from..)
            .map(|(d, v)| point((*d, *v)))
            .collect(),
        why: why(finding, nights),
    }
}

fn why(finding: &Finding, nights: &BTreeMap<i32, Night>) -> String {
    let Signal { label, said, .. } = finding.signal;
    let Some((day, value)) = finding.latest else {
        return format!("{label}: no full day with data in this range.");
    };
    let mut text = format!("{label} was {value}{said} on {}", iso(day));
    if finding.signal.day == Day::Sleep
        && let Some(night) = nights.get(&day)
    {
        text += &stages(night);
    }
    match finding.usual {
        None => {
            let days = count(finding.past, "day");
            format!(
                "{text}, and your usual is not known yet: {days} of data in the 28 before, {NEEDED} are needed."
            )
        }
        Some(usual) => {
            let side = match usual.side(value) {
                "usual" => "inside",
                side => side,
            };
            let (low, high) = (usual.low, usual.high);
            format!("{text}, {side} your usual range of {low} to {high}{said}.")
        }
    }
}

fn stages(night: &Night) -> String {
    let mut parts = Vec::new();
    if night.core + night.deep + night.rem > 0.0 {
        let (core, deep, rem) = (
            round(night.core, 1),
            round(night.deep, 1),
            round(night.rem, 1),
        );
        parts.push(format!("core {core}, deep {deep}, REM {rem}"));
    }
    if night.naps > 0 {
        let rest = round(night.total - night.main, 1);
        parts.push(format!("{} of {rest} h", count(night.naps, "nap")));
    }
    if parts.is_empty() {
        String::new()
    } else {
        format!(" ({})", parts.join(", with "))
    }
}

fn count(number: usize, word: &str) -> String {
    let end = if number == 1 { "" } else { "s" };
    format!("{number} {word}{end}")
}

/// At the usual value a part gives 80 % of its points, and 20 % less or more for each spread away from it.
fn readiness(findings: &[Finding], fresh: impl Fn(&Finding) -> bool) -> Readiness {
    let mut parts = Vec::new();
    let mut missing = Vec::new();
    for (id, max, higher_is_better) in PARTS {
        let known = findings.iter().find(|f| f.signal.id == id && fresh(f));
        let known = known.and_then(|f| Some((f.signal, f.latest?.1, f.usual?)));
        let Some((signal, value, usual)) = known else {
            missing.push(id);
            continue;
        };
        let away = (value - usual.median) / usual.spread;
        let good = if higher_is_better { away } else { -away };
        let points = (f64::from(max) * (0.8 + 0.2 * good).clamp(0.0, 1.0)).round();
        let Signal { label, said, .. } = signal;
        let difference = signal.round((value - usual.median).abs());
        let place = match value.total_cmp(&usual.median) {
            _ if difference == 0.0 => "at your usual value".to_string(),
            std::cmp::Ordering::Less => format!("{difference} below your usual {}", usual.median),
            _ => format!("{difference} above your usual {}", usual.median),
        };
        let better = if higher_is_better { "higher" } else { "lower" };
        parts.push(Part {
            id,
            // Between 0 and max.
            points: points as u32,
            max,
            why: format!("{label} is {value}{said}, {place}; {better} gives more points."),
        });
    }
    let score = (parts.len() >= 2).then(|| {
        let points: u32 = parts.iter().map(|part| part.points).sum();
        let max: u32 = parts.iter().map(|part| part.max).sum();
        (f64::from(points) / f64::from(max) * 100.0).round() as u32
    });
    Readiness {
        score,
        parts,
        missing,
    }
}

/// One day outside of the usual range is worth a note for a body signal, three in a row for any.
fn notes(findings: &[Finding], fresh: impl Fn(&Finding) -> bool) -> Vec<Note> {
    let body = [
        "resting_hr",
        "hrv_sdnn",
        "sleep_hours",
        "respiratory_rate",
        "spo2",
        "wrist_temp",
    ];
    let mut notes = Vec::new();
    for finding in findings.iter().filter(|finding| fresh(finding)) {
        let (Some((last, value)), Some(usual)) = (finding.latest, finding.usual) else {
            continue;
        };
        let side = usual.side(value);
        if side == "usual" {
            continue;
        }
        let same = |day: &i32| {
            finding
                .days
                .get(day)
                .is_some_and(|v| usual.side(*v) == side)
        };
        let run = (0..WINDOW).map(|back| last - back).take_while(same).count();
        let is_body = body.contains(&finding.signal.id);
        if run < 3 && !is_body {
            continue;
        }
        let Signal {
            id, label, said, ..
        } = finding.signal;
        let difference = finding.signal.round((value - usual.median).abs());
        let days = if run == 1 {
            format!("on {}", iso(last))
        } else {
            format!("for {run} days")
        };
        notes.push(Note {
            level: if run >= 3 && is_body { "watch" } else { "info" },
            say: format!("{label} is {difference}{said} {side} your usual {days}."),
            signals: vec![id],
        });
    }
    notes
}
