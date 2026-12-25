use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::model::{RequestState, Run, RunState};

/// `RequestDetail` or `RequestResult` of the engine, as far as the cost needs it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Request {
    pub request_id: String,
    pub state: RequestState,
    pub checked: bool,
    pub runs: Vec<Run>,
}

/// One run and whether the work of its request was accepted. Null: not decided.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CostRun {
    pub request_id: String,
    pub accepted: Option<bool>,
    pub run: Run,
}

impl Request {
    /// Accepted means done and checked. A report that is done but was never checked stays undecided.
    pub fn cost_runs(&self) -> impl Iterator<Item = CostRun> {
        let accepted = match self.state {
            RequestState::Done => self.checked.then_some(true),
            RequestState::NeedsOwner | RequestState::Stopped => Some(false),
            RequestState::Draft | RequestState::Active | RequestState::Checking => None,
        };
        self.runs.iter().map(move |run| CostRun {
            request_id: self.request_id.clone(),
            accepted,
            run: run.clone(),
        })
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct CostPerAccepted {
    /// Requests, not runs: one accepted change can take ten runs.
    pub accepted: usize,
    pub rejected: usize,
    /// Not decided yet. Their cost is left out.
    pub undecided: usize,
    /// What the accepted and the rejected requests cost together, as far as known.
    pub known_cost_usd: Option<f64>,
    /// Runs of those requests that did not say what they cost.
    pub unknown_runs: usize,
    /// Null when nothing was accepted or a cost is unknown.
    pub usd_per_accepted: Option<f64>,
    /// The same with the known costs only.
    pub at_least_usd_per_accepted: Option<f64>,
}

pub fn cost_per_accepted(runs: &[CostRun]) -> CostPerAccepted {
    let mut requests: BTreeMap<&str, Option<bool>> = BTreeMap::new();
    let mut costs: BTreeMap<(&str, &str), Option<f64>> = BTreeMap::new();
    for item in runs {
        requests
            .entry(&item.request_id)
            .and_modify(|known| *known = known.filter(|_| *known == item.accepted))
            .or_insert(item.accepted);
        // Same rule as `_runs_of` in dispatch.py: these used no model.
        if item.run.kind == "check" || item.run.state == RunState::Queued {
            continue;
        }
        let cost = item
            .run
            .usage
            .cost_usd
            .filter(|usd| usd.is_finite() && *usd >= 0.0);
        // The same run twice counts once, and with two different costs it is unknown.
        costs
            .entry((&item.request_id, &item.run.run_id))
            .and_modify(|known| *known = known.filter(|_| *known == cost))
            .or_insert(cost);
    }
    let count = |wanted| requests.values().filter(|a| **a == wanted).count();
    let accepted = count(Some(true));
    let decided: Vec<Option<f64>> = costs
        .into_iter()
        .filter(|((request, _), _)| requests[request].is_some())
        .map(|(_, cost)| cost)
        .collect();
    let unknown_runs = decided.iter().filter(|cost| cost.is_none()).count();
    let known_cost_usd = decided
        .into_iter()
        .flatten()
        .reduce(|sum, usd| sum + usd)
        .filter(|sum| sum.is_finite());
    let per_accepted = known_cost_usd
        .filter(|_| accepted > 0)
        .map(|sum| sum / accepted as f64);
    CostPerAccepted {
        accepted,
        rejected: count(Some(false)),
        undecided: count(None),
        known_cost_usd,
        unknown_runs,
        usd_per_accepted: per_accepted.filter(|_| unknown_runs == 0),
        at_least_usd_per_accepted: per_accepted,
    }
}
