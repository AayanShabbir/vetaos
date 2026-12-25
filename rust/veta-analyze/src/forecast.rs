use serde::{Deserialize, Serialize};

use crate::time::Instant;

const MIN_SAMPLES: usize = 4;
const MIN_BLOCKS: usize = 3;
const HOUR: f64 = 3_600_000_000.0;
/// A pace that needs longer than this never reaches the limit.
const NEVER_HOURS: f64 = 24.0 * 365.0 * 10.0;
/// Student's t for an 80 % range, by the number of steps minus one. The last one serves for more steps too.
const T80: [f64; 10] = [
    3.078, 1.886, 1.638, 1.533, 1.476, 1.440, 1.415, 1.397, 1.383, 1.372,
];

/// How much of a limit was used at one moment, counted up since the last reset.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct UsageSample {
    pub at: Instant,
    pub used: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Burn {
    pub low: f64,
    pub likely: f64,
    pub high: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Outlook {
    AlreadyOut,
    /// The whole range is before the reset.
    WillRunOut,
    /// Only a part of the range is.
    MayRunOut,
    WillNot,
    /// No usable limit was given.
    Unknown,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct RunsOut {
    pub earliest: Instant,
    /// Null: the slow end of the range does not reach the limit before the reset, or at all.
    pub latest: Option<Instant>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Sure {
    Low,
    Medium,
    High,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Forecast {
    /// The last sample. The forecast knows no other "now".
    pub as_of: Instant,
    pub used: f64,
    pub burn_per_hour: Burn,
    pub outlook: Outlook,
    pub runs_out: Option<RunsOut>,
    pub sure: Sure,
    /// The samples of the current window that were used.
    pub samples: usize,
    pub span_minutes: f64,
}

/// `None` when the current window has fewer than four samples with a number.
///
/// Usage is taken as a steady pace plus noise that grows with time. The range is the 80 % range of that.
/// Work in bursts makes the noise of single steps look too small, so longer stretches are measured too.
pub fn forecast(
    samples: &[UsageSample],
    limit: Option<f64>,
    reset: Option<Instant>,
) -> Option<Forecast> {
    let mut points: Vec<(Instant, f64)> = samples
        .iter()
        .filter_map(|s| Some((s.at, s.used.filter(|used| is_amount(*used))?)))
        .collect();
    points.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)));
    // Of two samples of the same moment the higher one is newer.
    points.reverse();
    points.dedup_by_key(|point| point.0);
    points.reverse();
    let as_of = points.last()?.0;
    // A reset that has passed says where the current window starts, not where it ends.
    let old = reset.filter(|reset| *reset <= as_of);
    let reset = reset.filter(|reset| *reset > as_of);
    if let Some(old) = old {
        points.retain(|(at, _)| *at >= old);
    }
    // Usage only grows, so a drop is a reset too.
    if let Some(drop) = points.windows(2).rposition(|pair| pair[1].1 < pair[0].1) {
        points.drain(..=drop);
    }
    if points.len() < MIN_SAMPLES {
        return None;
    }

    let (first, start) = points[0];
    let used = points[points.len() - 1].1;
    let span = hours(first, as_of);
    let pace = (used - start) / span;
    let steps = points.len() - 1;
    let wide = noise(&points, pace);
    let margin = (wide / span).sqrt();
    let burn = Burn {
        low: (pace - margin).max(0.0),
        likely: pace,
        high: pace + margin,
    };
    if ![burn.high, wide].into_iter().all(f64::is_finite) {
        return None;
    }

    let limit = limit.filter(|limit| is_amount(*limit));
    let until_reset = reset.map(|reset| hours(as_of, reset));
    let in_window = |time: &f64| *time < until_reset.unwrap_or(NEVER_HOURS).min(NEVER_HOURS);
    let (outlook, runs_out, ahead) = match limit {
        // Then only the pace is told, and nothing ahead.
        None => (Outlook::Unknown, None, Some(0.0)),
        Some(limit) if used >= limit => {
            let over = points.partition_point(|(_, used)| *used < limit);
            let runs_out = RunsOut {
                earliest: points[over.saturating_sub(1)].0,
                latest: Some(points[over.min(steps)].0),
            };
            (Outlook::AlreadyOut, Some(runs_out), Some(0.0))
        }
        Some(limit) => {
            let (fast, slow) = hours_left(limit - used, pace, wide, span);
            let earliest = fast.filter(in_window).and_then(|time| later(as_of, time));
            let latest = slow.filter(in_window).and_then(|time| later(as_of, time));
            match earliest {
                None => (Outlook::WillNot, None, until_reset),
                Some(earliest) => {
                    let outlook = match latest {
                        Some(_) => Outlook::WillRunOut,
                        None => Outlook::MayRunOut,
                    };
                    (outlook, Some(RunsOut { earliest, latest }), fast)
                }
            }
        }
    };
    Some(Forecast {
        as_of,
        used,
        sure: how_sure(steps, margin, pace, ahead.map(|ahead| ahead / span)),
        burn_per_hour: burn,
        outlook,
        runs_out,
        samples: points.len(),
        span_minutes: span * 60.0,
    })
}

/// The squared 80 % range of the noise in one hour: the largest that steps of any length show.
fn noise(points: &[(Instant, f64)], pace: f64) -> f64 {
    let steps = points.len() - 1;
    let lengths = std::iter::successors(Some(1), |length| Some(length * 2));
    lengths
        .map(|length| (length, steps / length))
        .take_while(|(length, blocks)| *length == 1 || *blocks >= MIN_BLOCKS)
        .map(|(length, blocks)| {
            // The oldest steps are left out when the length does not fit.
            let ends = points[steps - blocks * length..].iter().step_by(length);
            let sum: f64 = ends
                .clone()
                .zip(ends.skip(1))
                .map(|(from, to)| {
                    let time = hours(from.0, to.0);
                    (to.1 - from.1 - pace * time).powi(2) / time
                })
                .sum();
            T80[(blocks - 2).min(T80.len() - 1)].powi(2) * sum / (blocks - 1) as f64
        })
        .fold(0.0, f64::max)
}

fn is_amount(value: f64) -> bool {
    value.is_finite() && value >= 0.0
}

fn hours(from: Instant, to: Instant) -> f64 {
    (to.micros() - from.micros()) as f64 / HOUR
}

fn later(from: Instant, time: f64) -> Option<Instant> {
    Instant::from_micros(from.micros().checked_add((time * HOUR) as i64)?)
}

/// The fast and the slow end of the range: where `left = pace·t ± sqrt(wide·(t + t²/span))`.
fn hours_left(left: f64, pace: f64, wide: f64, span: f64) -> (Option<f64>, Option<f64>) {
    let square = pace * pace - wide / span;
    let half = left * pace + wide / 2.0;
    let root = (half * half - square * left * left).max(0.0).sqrt();
    let fast = left * left / (half + root);
    let slow = (half + root) / square;
    (
        Some(fast).filter(|time| time.is_finite()),
        Some(slow).filter(|time| square > 0.0 && time.is_finite()),
    )
}

/// `ahead` is how many times the measured span the forecast looks forward.
fn how_sure(steps: usize, margin: f64, pace: f64, ahead: Option<f64>) -> Sure {
    let by_steps = if steps < 6 { Sure::Medium } else { Sure::High };
    let by_noise = match margin {
        m if m <= pace * 0.2 => Sure::High,
        m if m <= pace * 0.5 => Sure::Medium,
        _ => Sure::Low,
    };
    let by_reach = match ahead {
        Some(times) if times <= 1.0 => Sure::High,
        Some(times) if times <= 4.0 => Sure::Medium,
        _ => Sure::Low,
    };
    by_steps.min(by_noise).min(by_reach)
}
