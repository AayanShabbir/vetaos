//! JSON in, JSON out. The command line and a WebAssembly wrapper need only this one function.
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};

use crate::*;

pub const COMMANDS: [&str; 9] = [
    "autopsy",
    "fingerprint",
    "critical-path",
    "forecast",
    "cost-per-accepted",
    "since",
    "risk",
    "blast",
    "waterfall",
];

#[derive(Deserialize)]
struct AutopsyInput {
    run: Run,
    events: Vec<Event>,
}

#[derive(Deserialize)]
struct PathInput {
    tasks: Vec<Task>,
}

#[derive(Deserialize)]
struct ForecastInput {
    samples: Vec<UsageSample>,
    limit: Option<f64>,
    reset: Option<Instant>,
}

#[derive(Deserialize)]
struct CostInput {
    runs: Option<Vec<CostRun>>,
    requests: Option<Vec<Request>>,
}

#[derive(Deserialize)]
struct SinceInput {
    #[serde(default)]
    last_seen: LastSeen,
    events: Vec<Event>,
    requests: Option<Vec<RequestRow>>,
}

#[derive(Deserialize)]
struct BlastInput {
    edges: Vec<Edge>,
    changed: Vec<String>,
}

#[derive(Deserialize)]
struct WaterfallInput {
    events: Vec<Event>,
    #[serde(default)]
    lanes: Vec<String>,
    width: usize,
}

pub fn answer(command: &str, input: &str) -> Result<String, Error> {
    match command {
        "autopsy" => {
            let given: AutopsyInput = read(input)?;
            write(&autopsy(&given.run, &given.events))
        }
        // Takes what `autopsy` gave.
        "fingerprint" => write(&fingerprint(&read(input)?)),
        "critical-path" => write(&critical_path(&read::<PathInput>(input)?.tasks)?),
        "forecast" => {
            let given: ForecastInput = read(input)?;
            write(&forecast(&given.samples, given.limit, given.reset))
        }
        "cost-per-accepted" => {
            let given: CostInput = read(input)?;
            if given.runs.is_none() && given.requests.is_none() {
                return Err(Error::BadInput("runs or requests must be given"));
            }
            let mut runs = given.runs.unwrap_or_default();
            runs.extend(given.requests.iter().flatten().flat_map(Request::cost_runs));
            write(&cost_per_accepted(&runs))
        }
        "since" => {
            let given: SinceInput = read(input)?;
            write(&since_with_requests(
                &given.last_seen,
                &given.events,
                given.requests.as_deref(),
            ))
        }
        "risk" => write(&risk(&read(input)?)),
        "blast" => {
            let given: BlastInput = read(input)?;
            write(&blast(&given.edges, &given.changed))
        }
        "waterfall" => {
            let given: WaterfallInput = read(input)?;
            write(&waterfall(&given.events, &given.lanes, given.width)?)
        }
        _ => Err(Error::UnknownCommand),
    }
}

fn read<T: DeserializeOwned>(input: &str) -> Result<T, Error> {
    Ok(serde_json::from_str(input)?)
}

fn write<T: Serialize>(value: &T) -> Result<String, Error> {
    Ok(serde_json::to_string(value)?)
}
