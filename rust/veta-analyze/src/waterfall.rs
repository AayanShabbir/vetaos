use std::collections::HashMap;

use serde::Serialize;

use crate::Error;
use crate::model::{Event, RunState};
use crate::time::Instant;

/// Lanes times width. More cells than this are more than any screen has.
pub const MAX_CELLS: usize = 4_000_000;

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Lane {
    pub run_id: String,
    /// Events per bin. Null is a gap: no event at all, never drawn as 0 and never filled in.
    pub heat: Vec<Option<u32>>,
    /// The bins in which the run failed, was stopped or got lost.
    pub bad: Vec<usize>,
    /// A gap between these two is silence; outside of them the run was not there.
    pub first_bin: Option<usize>,
    pub last_bin: Option<usize>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Waterfall {
    /// The first and the last event that is drawn. Null without one.
    pub from: Option<Instant>,
    pub to: Option<Instant>,
    /// Null without an event.
    pub bin_ms: Option<f64>,
    /// The fullest bin, for the colour scale. Null without an event.
    pub max: Option<u32>,
    pub lanes: Vec<Lane>,
    /// Events of runs that have no lane here.
    pub not_drawn: usize,
}

/// `lanes` are run ids from top to bottom; empty means every run, in order of its first event.
/// The events may come in any order. Each counts once, so give each once.
pub fn waterfall(events: &[Event], lanes: &[String], width: usize) -> Result<Waterfall, Error> {
    if width == 0 {
        return Err(Error::BadInput("width must be at least 1"));
    }
    let mut index: HashMap<&str, usize> = HashMap::new();
    let mut names: Vec<&str> = Vec::new();
    if lanes.is_empty() {
        let mut first: Vec<(Instant, &str)> = Vec::new();
        for event in events {
            let next = first.len();
            let at = *index.entry(&event.run_id).or_insert(next);
            if at == next {
                first.push((event.at, &event.run_id));
            }
            first[at].0 = first[at].0.min(event.at);
        }
        first.sort_unstable();
        names.extend(first.into_iter().map(|(_, run_id)| run_id));
        index.clear();
    } else {
        names.extend(lanes.iter().map(String::as_str));
    }
    for (i, name) in names.iter().enumerate() {
        if index.insert(name, i).is_some() {
            return Err(Error::BadInput("two lanes show the same run"));
        }
    }
    if names.len().saturating_mul(width) > MAX_CELLS {
        return Err(Error::BadInput(
            "too many cells: fewer lanes or a smaller width",
        ));
    }

    let mut drawn = Vec::with_capacity(events.len());
    let mut range: Option<(Instant, Instant)> = None;
    for event in events {
        if let Some(&lane) = index.get(event.run_id.as_str()) {
            let (from, to) = range.unwrap_or((event.at, event.at));
            range = Some((from.min(event.at), to.max(event.at)));
            drawn.push((lane, event));
        }
    }
    let mut answer = Waterfall {
        from: range.map(|(from, _)| from),
        to: range.map(|(_, to)| to),
        bin_ms: None,
        max: None,
        lanes: names
            .into_iter()
            .map(|name| Lane {
                run_id: name.to_string(),
                heat: vec![None; width],
                bad: Vec::new(),
                first_bin: None,
                last_bin: None,
            })
            .collect(),
        not_drawn: events.len() - drawn.len(),
    };
    let Some((from, to)) = range else {
        return Ok(answer);
    };
    // One microsecond more than the span, so that the last event falls into the last bin.
    let length = i128::from(to.micros() - from.micros()) + 1;
    answer.bin_ms = Some(length as f64 / width as f64 / 1000.0);
    for (lane, event) in drawn {
        let since = i128::from(event.at.micros() - from.micros());
        let bin = (since * width as i128 / length) as usize;
        let lane = &mut answer.lanes[lane];
        let heat = lane.heat[bin].map_or(1, |count| count.saturating_add(1));
        lane.heat[bin] = Some(heat);
        lane.first_bin = Some(lane.first_bin.map_or(bin, |first| first.min(bin)));
        lane.last_bin = Some(lane.last_bin.map_or(bin, |last| last.max(bin)));
        answer.max = answer.max.max(Some(heat));
        if event
            .state
            .is_some_and(|state| state.is_end() && state != RunState::Succeeded)
        {
            lane.bad.push(bin);
        }
    }
    for lane in &mut answer.lanes {
        lane.bad.sort_unstable();
        lane.bad.dedup();
    }
    Ok(answer)
}
