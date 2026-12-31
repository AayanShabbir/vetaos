//! From the engine's use by day to a forecast. Everything comes in, the time too, so nothing here depends on when
//! it runs. A number that is not known is never taken as 0: then there is no forecast, and `problem` says why.
use std::collections::BTreeMap;

use serde::Deserialize;
use veta_analyze::{Instant as Moment, UsageSample};

use crate::config::UsageLimit;
use crate::wire::{Problem, UsageUnit};

const DAY: i64 = 86_400_000_000;
/// How far back to look for a pace when no limit is set.
const PACE_DAYS: i64 = 60;

#[derive(Deserialize)]
pub struct Daily {
    from: String,
    to: String,
    totals: Vec<DayTotal>,
}

#[derive(Deserialize)]
struct DayTotal {
    day: String,
    harness: String,
    runs: u64,
    tokens_in: Total,
    tokens_out: Total,
    cost_usd: Total,
}

#[derive(Deserialize)]
struct Total {
    known: Option<f64>,
    unknown_runs: u64,
}

/// What is known of the use, and how many runs did not say theirs.
#[derive(Clone, Copy, Default)]
struct Used {
    known: Option<f64>,
    unknown_runs: u64,
    runs: u64,
}

impl Used {
    fn add(self, other: Self) -> Self {
        Self {
            known: match (self.known, other.known) {
                (Some(a), Some(b)) => Some(a + b),
                (a, b) => a.or(b),
            },
            unknown_runs: self.unknown_runs + other.unknown_runs,
            runs: self.runs + other.runs,
        }
    }
}

impl DayTotal {
    fn used(&self, unit: UsageUnit) -> Option<Used> {
        let of = |totals: &[&Total]| {
            let known = totals.iter().filter_map(|total| total.known);
            let known = known.reduce(|a, b| a + b);
            let silent = totals.iter().any(|total| total.known.is_none());
            let unknown = totals.iter().map(|total| total.unknown_runs).max();
            Used {
                known,
                // No sum at all means that nobody said anything, whatever the count says.
                unknown_runs: if silent {
                    self.runs
                } else {
                    unknown.unwrap_or(0)
                },
                runs: self.runs,
            }
        };
        let used = match unit {
            UsageUnit::Runs => Used {
                known: Some(self.runs as f64),
                unknown_runs: 0,
                runs: self.runs,
            },
            UsageUnit::CostUsd => of(&[&self.cost_usd]),
            UsageUnit::Tokens => of(&[&self.tokens_in, &self.tokens_out]),
        };
        used.known
            .is_none_or(|known| known.is_finite() && known >= 0.0)
            .then_some(used)
    }
}

fn midnight(day: &str) -> Option<i64> {
    Some(Moment::parse(&format!("{day}T00:00:00Z"))?.micros())
}

/// The last reset that has passed, and the next one.
fn resets(limit: &UsageLimit, now: Moment) -> Option<(i64, i64)> {
    // Checked with the config.
    let any = humantime::parse_rfc3339(&limit.reset).ok()?;
    let any = Moment::parse(&humantime::format_rfc3339_micros(any).to_string())?.micros();
    let every = i64::from(limit.every_days) * DAY;
    let passed = any + (now.micros() - any).div_euclid(every) * every;
    Some((passed, passed + every))
}

/// How many days to ask the engine for: all since the last reset, and one more in case its day begins meanwhile.
/// `every_days` is at most 366, so this stays below the 400 of the engine.
pub fn days_needed(limit: Option<&UsageLimit>, now: Moment) -> i64 {
    match limit.and_then(|limit| resets(limit, now)) {
        None => PACE_DAYS,
        Some((passed, _)) => now.micros().div_euclid(DAY) - passed.div_euclid(DAY) + 2,
    }
}

#[derive(Debug)]
pub struct Counted {
    pub resets_at: Option<String>,
    pub unknown_runs: u64,
    /// All that is known since the last reset. `None`: nothing is.
    pub used_at_least: Option<f64>,
    pub found: Result<veta_analyze::Forecast, Problem>,
}

fn why(code: &str, say: &str) -> Problem {
    Problem {
        code: code.into(),
        say: say.into(),
        retry_after_s: None,
    }
}

/// `None`: the engine's answer makes no sense.
pub fn count(
    daily: &Daily,
    tool: &str,
    unit: UsageUnit,
    limit: Option<&UsageLimit>,
    now: Moment,
) -> Option<Counted> {
    let (from, to) = (midnight(&daily.from)?, midnight(&daily.to)?);
    let today = now.micros().div_euclid(DAY) * DAY;
    let resets = limit.and_then(|limit| resets(limit, now));
    let start = resets.map_or(from, |(passed, _)| passed);
    let mut days: BTreeMap<i64, Used> = BTreeMap::new();
    for total in daily.totals.iter().filter(|total| total.harness == tool) {
        let day = midnight(&total.day)?;
        // A run after midnight, when the question was from before it, is not counted yet.
        if day <= today {
            let used = days.entry(day).or_default();
            *used = used.add(total.used(unit)?);
        }
    }
    // The engine tells whole days only. Of the day with a reset in its middle nobody can say what came after it.
    let reset_day = start.div_euclid(DAY) * DAY;
    let split = reset_day != start && days.get(&reset_day).is_some_and(|used| used.runs > 0);
    let window = days.range(start..).map(|(_, used)| *used);
    let all = window.fold(Used::default(), Used::add);

    let problem = if from > reset_day || to < today {
        Some(why(
            "history_too_short",
            "The engine's numbers do not cover all days since the last reset.",
        ))
    } else if split {
        Some(why(
            "reset_mid_day",
            "The engine counts whole days, and this limit resets in the middle of a day with runs.",
        ))
    } else if all.unknown_runs > 0 {
        Some(why(
            "usage_unknown",
            "Some runs did not say what they used, or have not ended, so the total is not known.",
        ))
    } else {
        None
    };
    let found = match problem {
        Some(problem) => Err(problem),
        None => {
            forecast(&days, start, now, limit.map(|limit| limit.limit), resets).ok_or_else(|| {
                why(
                    "too_few_days",
                    "There are too few days since the last reset for a forecast. It needs three.",
                )
            })
        }
    };
    Some(Counted {
        resets_at: resets
            .and_then(|(_, next)| Moment::from_micros(next))
            .map(|next| next.to_string()),
        unknown_runs: all.unknown_runs,
        // Without a run the use is 0, but only when all days were there to look at.
        used_at_least: match &found {
            Err(problem) if problem.code != "too_few_days" => all.known,
            _ => Some(all.known.unwrap_or(0.0)),
        },
        found,
    })
}

fn forecast(
    days: &BTreeMap<i64, Used>,
    start: i64,
    now: Moment,
    limit: Option<f64>,
    resets: Option<(i64, i64)>,
) -> Option<veta_analyze::Forecast> {
    let sample = |at: i64, used: f64| {
        Some(UsageSample {
            at: Moment::from_micros(at)?,
            used: Some(used),
        })
    };
    let mut samples = vec![sample(start, 0.0)?];
    let mut used = 0.0;
    let mut day = start.div_euclid(DAY) * DAY;
    while day <= now.micros() {
        // The engine has a line for every day with a run, so a day without one is a real 0.
        used += days.get(&day).and_then(|used| used.known).unwrap_or(0.0);
        samples.push(sample((day + DAY).min(now.micros()), used)?);
        day += DAY;
    }
    let next = resets.and_then(|(_, next)| Moment::from_micros(next));
    veta_analyze::forecast(&samples, limit, next)
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};
    use veta_analyze::Outlook;

    use super::*;

    fn at(text: &str) -> Moment {
        Moment::parse(text).unwrap()
    }

    fn limit(reset: &str, every_days: u32) -> UsageLimit {
        UsageLimit {
            tool: "tester".into(),
            unit: UsageUnit::Tokens,
            limit: 1000.0,
            reset: reset.into(),
            every_days,
        }
    }

    /// Two runs that used 100 tokens together.
    fn line(day: &str) -> Value {
        let total = |known: u32| json!({"known": known, "unknown_runs": 0});
        json!({
            "day": day, "harness": "tester", "runs": 2,
            "tokens_in": total(60), "tokens_out": total(40), "cost_usd": {"known": null, "unknown_runs": 2},
        })
    }

    fn june(days: std::ops::RangeInclusive<u32>) -> Vec<Value> {
        days.map(|day| line(&format!("2026-06-{day:02}"))).collect()
    }

    fn daily(from: &str, to: &str, totals: &[Value]) -> Daily {
        serde_json::from_value(json!({"from": from, "to": to, "totals": totals})).unwrap()
    }

    fn code(counted: &Counted) -> &str {
        counted
            .found
            .as_ref()
            .err()
            .map_or("none", |problem| &problem.code)
    }

    /// Right after midnight the new day has no use yet, so the forecast is less sure of itself. A test that took
    /// the time from the clock failed there.
    #[test]
    fn the_outlook_at_a_fixed_hour_is_always_the_same() {
        let limit = limit("2026-06-04T00:00:00Z", 30);
        let june = daily("2026-05-01", "2026-06-10", &june(1..=10));
        for (time, outlook) in [
            ("2026-06-10T00:00:01Z", Outlook::MayRunOut),
            ("2026-06-10T12:00:00Z", Outlook::WillRunOut),
            ("2026-06-10T23:59:59Z", Outlook::WillRunOut),
        ] {
            let counted = count(&june, "tester", limit.unit, Some(&limit), at(time)).unwrap();
            let found = counted.found.unwrap();
            assert_eq!((found.used, counted.used_at_least), (700.0, Some(700.0)));
            assert_eq!(found.outlook, outlook, "{time}: {found:?}");
            assert_eq!(counted.resets_at.unwrap(), "2026-07-04T00:00:00Z");
        }
    }

    #[test]
    fn unknown_use_is_no_forecast_and_not_zero() {
        let limit = limit("2026-06-04T00:00:00Z", 30);
        let now = at("2026-06-10T12:00:00Z");
        let count = |totals: &[Value]| {
            let daily = daily("2026-05-01", "2026-06-10", totals);
            count(&daily, "tester", limit.unit, Some(&limit), now).unwrap()
        };
        let silent = |day: &str| {
            let mut line = line(day);
            let total = json!({"known": null, "unknown_runs": 2});
            (line["tokens_in"], line["tokens_out"]) = (total.clone(), total);
            line
        };
        // Nobody said anything: this used to be 0 tokens and "will not run out".
        let days = ["2026-06-05", "2026-06-07", "2026-06-09"];
        let none = count(&days.map(silent));
        assert_eq!((code(&none), none.unknown_runs), ("usage_unknown", 6));
        assert_eq!(none.used_at_least, None);
        // One run is enough, and what the others said is a lower bound.
        let mut some = june(4..=10);
        some[3]["tokens_out"]["unknown_runs"] = json!(1);
        let some = count(&some);
        assert_eq!((code(&some), some.unknown_runs), ("usage_unknown", 1));
        assert_eq!(some.used_at_least, Some(700.0));
        // Half of the sum is missing, also when the engine counts no such run.
        let mut half = june(4..=10);
        half[3]["tokens_in"]["known"] = json!(null);
        assert_eq!(code(&count(&half)), "usage_unknown");
        // Before the reset it does not matter, and no run at all is a true 0.
        let old = count(&[silent("2026-06-03")]);
        assert_eq!((code(&old), old.used_at_least), ("none", Some(0.0)));
        // What cannot be a sum is not taken.
        let mut bad = line("2026-06-05");
        bad["tokens_in"]["known"] = json!(-500);
        let bad = daily("2026-05-01", "2026-06-10", &[bad]);
        assert!(super::count(&bad, "tester", limit.unit, Some(&limit), now).is_none());
    }

    #[test]
    fn a_reset_in_the_middle_of_a_day_counts_only_when_that_day_was_empty() {
        let limit = limit("2026-06-04T15:00:00Z", 30);
        let now = at("2026-06-10T12:00:00Z");
        let count = |totals: &[Value]| {
            let daily = daily("2026-05-01", "2026-06-10", totals);
            count(&daily, "tester", limit.unit, Some(&limit), now).unwrap()
        };
        let split = count(&june(1..=10));
        assert_eq!(code(&split), "reset_mid_day");
        assert_eq!(split.used_at_least, Some(600.0), "not the day of the reset");
        let mut empty = june(1..=10);
        empty.remove(3);
        assert_eq!(count(&empty).found.unwrap().used, 600.0);
    }

    #[test]
    fn a_long_window_asks_for_all_its_days_and_refuses_less() {
        let limit = limit("2026-01-01T00:00:00Z", 366);
        let now = at("2026-06-10T12:00:00Z");
        assert_eq!(days_needed(Some(&limit), now), 162);
        assert_eq!(days_needed(None, now), PACE_DAYS);
        let last = at("2026-12-31T23:59:59Z");
        assert!(days_needed(Some(&limit), last) <= 400);
        let count = |from: &str, to: &str| {
            let daily = daily(from, to, &june(1..=9));
            count(&daily, "tester", limit.unit, Some(&limit), now).unwrap()
        };
        let whole = count("2025-12-31", "2026-06-10");
        assert_eq!((code(&whole), whole.used_at_least), ("none", Some(900.0)));
        // 60 days, as it used to ask for, and an engine that is a day behind.
        for (from, to) in [("2026-04-12", "2026-06-10"), ("2025-12-31", "2026-06-09")] {
            let part = count(from, to);
            assert_eq!(code(&part), "history_too_short", "{from} to {to}");
            assert_eq!(part.used_at_least, Some(900.0));
        }
    }

    /// `engine/tests/test_usage_daily.py` checks that the engine still gives this answer.
    #[test]
    fn the_answer_of_the_real_engine_is_understood() {
        let vector = concat!(
            env!("CARGO_MANIFEST_DIR"),
            "/../../engine/tests/vectors/usage_daily.json"
        );
        let saved: Value = serde_json::from_slice(&std::fs::read(vector).unwrap()).unwrap();
        let daily: Daily = serde_json::from_value(saved.clone()).unwrap();
        let noon = at(&format!("{}T12:00:00Z", saved["to"].as_str().unwrap()));
        let six_days_ago = Moment::from_micros(noon.micros() - 6 * DAY - DAY / 2).unwrap();
        let limit = limit(&six_days_ago.to_string(), 30);
        assert_eq!(days_needed(Some(&limit), noon), saved["days"]);
        let count = |tool: &str, unit| count(&daily, tool, unit, Some(&limit), noon).unwrap();
        let claude = count("claude", UsageUnit::Tokens);
        assert_eq!(claude.found.unwrap().used, 700.0);
        assert_eq!(
            count("claude", UsageUnit::CostUsd).used_at_least,
            Some(1.75)
        );
        let codex = count("codex", UsageUnit::Tokens);
        assert_eq!((code(&codex), codex.unknown_runs), ("usage_unknown", 1));
        assert_eq!(codex.used_at_least, Some(600.0));
        // Nobody told a cost for it.
        let cost = count("codex", UsageUnit::CostUsd);
        assert_eq!((cost.used_at_least, cost.unknown_runs), (None, 7));
        assert_eq!(count("codex", UsageUnit::Runs).found.unwrap().used, 7.0);
    }

    #[test]
    fn a_new_window_needs_three_days() {
        let limit = limit("2026-06-10T00:00:00Z", 7);
        let daily = daily("2026-06-01", "2026-06-11", &june(1..=11));
        let now = at("2026-06-11T12:00:00Z");
        let counted = count(&daily, "tester", limit.unit, Some(&limit), now).unwrap();
        assert_eq!(code(&counted), "too_few_days");
        assert_eq!(counted.used_at_least, Some(200.0));
    }
}
