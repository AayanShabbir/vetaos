//! The shapes of web/src/requests/requestContract.ts, as far as the answers need them.
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;

use crate::time::Instant;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RunState {
    Queued,
    Running,
    Stopping,
    Succeeded,
    Failed,
    Cancelled,
    /// Ended or lost without proof of how.
    Unknown,
}

impl RunState {
    pub fn is_end(self) -> bool {
        !matches!(self, Self::Queued | Self::Running | Self::Stopping)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RequestState {
    Draft,
    Active,
    Checking,
    Done,
    NeedsOwner,
    Stopped,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct RunUsage {
    pub tokens_in: Option<u64>,
    pub tokens_out: Option<u64>,
    pub tokens_cached: Option<u64>,
    pub cost_usd: Option<f64>,
    pub cost_source: Option<String>,
}

/// A sum of the engine over the runs that used a model and said what they used.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct UsageTotal {
    pub known: Option<f64>,
    pub unknown_runs: usize,
}

/// `RequestUsage`, as far as the cost needs it.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct RequestUsage {
    pub cost_usd: UsageTotal,
}

/// `RequestRun`, plus the state of its request when the caller has it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Run {
    pub run_id: String,
    pub parent_run_id: Option<String>,
    pub harness: String,
    pub kind: String,
    pub state: RunState,
    pub retry_of: Option<String>,
    #[serde(default)]
    pub usage: RunUsage,
    /// The engine also stops runs by itself, and this helps to tell the two apart.
    #[serde(default)]
    pub request_state: Option<RequestState>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct RequestRow {
    pub request_id: String,
    pub state: RequestState,
    pub reason: Option<String>,
}

/// The payload keys that the engine and the runner write. A value of another type counts as unknown.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Payload {
    #[serde(deserialize_with = "text")]
    pub data: Option<String>,
    #[serde(deserialize_with = "text")]
    pub error: Option<String>,
    #[serde(deserialize_with = "text")]
    pub code: Option<String>,
    #[serde(deserialize_with = "whole")]
    pub exit_code: Option<i64>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Event {
    pub run_id: String,
    pub seq: u64,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(deserialize_with = "state")]
    pub state: Option<RunState>,
    pub at: Instant,
    pub payload: Option<Payload>,
}

/// Points at an event. Its text stays out, because a run can print anything.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct EventRef {
    pub seq: u64,
    #[serde(rename = "type")]
    pub kind: String,
    pub at: Instant,
}

impl From<&Event> for EventRef {
    fn from(event: &Event) -> Self {
        Self {
            seq: event.seq,
            kind: event.kind.clone(),
            at: event.at,
        }
    }
}

fn text<'de, D: Deserializer<'de>>(from: D) -> Result<Option<String>, D::Error> {
    Ok(match Value::deserialize(from)? {
        Value::String(text) => Some(text),
        _ => None,
    })
}

fn whole<'de, D: Deserializer<'de>>(from: D) -> Result<Option<i64>, D::Error> {
    Ok(Value::deserialize(from)?.as_i64())
}

/// The contract allows any text here, so a state this crate does not know is unknown.
fn state<'de, D: Deserializer<'de>>(from: D) -> Result<Option<RunState>, D::Error> {
    Ok(RunState::deserialize(Value::deserialize(from)?).ok())
}
