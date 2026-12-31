use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::model::{RequestState, RequestUsage, Run, RunState};

/// `RequestDetail` or `RequestResult` of the engine, as far as the cost needs it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Request {
    pub request_id: String,
    pub state: RequestState,
    pub checked: bool,
    pub runs: Vec<Run>,
    /// Null when the caller does not have it: then a stopped run without a cost counts as unknown.
    #[serde(default)]
    pub usage: Option<RequestUsage>,
}

/// One run and whether the work of its request was accepted. Null: not decided.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct CostRun {
    pub request_id: String,
    pub accepted: Option<bool>,
    /// False when no runner ever took the run: then it cost nothing. A run row alone does not show it.
    #[serde(default)]
    pub started: Option<bool>,
    pub run: Run,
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

#[derive(Clone, Debug, Default, PartialEq)]
struct Share {
    accepted: Option<bool>,
    known: Option<f64>,
    unknown_runs: usize,
}

pub fn cost_per_accepted(runs: &[CostRun]) -> CostPerAccepted {
    let mut requests: BTreeMap<&str, Vec<&CostRun>> = BTreeMap::new();
    for item in runs {
        requests.entry(&item.request_id).or_default().push(item);
    }
    settle(requests.into_values().map(|items| {
        Share {
            accepted: items
                .iter()
                .map(|item| item.accepted)
                .reduce(agreed)
                .flatten(),
            ..cost_of(items.iter().map(|item| (&item.run, item.started)))
        }
    }))
}

/// Takes the engine's own total where it is given: only the engine knows which runs a runner took.
pub fn cost_per_accepted_of_requests(requests: &[Request]) -> CostPerAccepted {
    let mut shares: BTreeMap<&str, Share> = BTreeMap::new();
    for request in requests {
        // Accepted means done and checked. A report that is done but was never checked stays undecided.
        let accepted = match request.state {
            RequestState::Done => request.checked.then_some(true),
            RequestState::NeedsOwner | RequestState::Stopped => Some(false),
            RequestState::Draft | RequestState::Active | RequestState::Checking => None,
        };
        let cost = match &request.usage {
            Some(usage) => {
                let known = usage.cost_usd.known.filter(|usd| is_amount(*usd));
                let unusable = known.is_none() && usage.cost_usd.known.is_some();
                Share {
                    accepted: None,
                    known,
                    unknown_runs: usage.cost_usd.unknown_runs + usize::from(unusable),
                }
            }
            None => cost_of(request.runs.iter().map(|run| (run, None))),
        };
        let share = Share { accepted, ..cost };
        // Two different answers about one request: which one is newer is unknown, so it is not decided.
        shares
            .entry(&request.request_id)
            .and_modify(|known| {
                if *known != share {
                    known.accepted = None;
                }
            })
            .or_insert(share);
    }
    settle(shares.into_values())
}

/// Same rule as `_runs_of` in dispatch.py: a check and a run that no runner took used no model.
fn cost_of<'a>(runs: impl Iterator<Item = (&'a Run, Option<bool>)>) -> Share {
    let mut costs: BTreeMap<&str, Option<f64>> = BTreeMap::new();
    for (run, started) in runs {
        if run.kind == "check" || run.state == RunState::Queued || started == Some(false) {
            continue;
        }
        let cost = run.usage.cost_usd.filter(|usd| is_amount(*usd));
        // The same run twice counts once, and with two different costs it is unknown.
        costs
            .entry(&run.run_id)
            .and_modify(|known| *known = agreed(*known, cost))
            .or_insert(cost);
    }
    Share {
        accepted: None,
        unknown_runs: costs.values().filter(|cost| cost.is_none()).count(),
        known: costs.into_values().flatten().reduce(|sum, usd| sum + usd),
    }
}

fn agreed<T: PartialEq>(first: Option<T>, second: Option<T>) -> Option<T> {
    if first == second { first } else { None }
}

fn settle(shares: impl Iterator<Item = Share>) -> CostPerAccepted {
    let mut answer = CostPerAccepted {
        accepted: 0,
        rejected: 0,
        undecided: 0,
        known_cost_usd: None,
        unknown_runs: 0,
        usd_per_accepted: None,
        at_least_usd_per_accepted: None,
    };
    let mut complete = true;
    for share in shares {
        match share.accepted {
            None => {
                answer.undecided += 1;
                continue;
            }
            Some(true) => {
                answer.accepted += 1;
                // Accepted work had a run. Without one here, its cost is unknown, not 0.
                complete &= share.known.is_some();
            }
            Some(false) => answer.rejected += 1,
        }
        answer.unknown_runs += share.unknown_runs;
        if let Some(usd) = share.known {
            answer.known_cost_usd = Some(answer.known_cost_usd.unwrap_or(0.0) + usd);
        }
    }
    answer.known_cost_usd = answer.known_cost_usd.filter(|sum| sum.is_finite());
    let share = answer
        .known_cost_usd
        .filter(|_| answer.accepted > 0)
        .map(|sum| sum / answer.accepted as f64);
    answer.at_least_usd_per_accepted = share;
    answer.usd_per_accepted = share.filter(|_| complete && answer.unknown_runs == 0);
    answer
}

fn is_amount(usd: f64) -> bool {
    usd.is_finite() && usd >= 0.0
}
