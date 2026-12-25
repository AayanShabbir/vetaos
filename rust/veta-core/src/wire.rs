//! Everything that crosses the wire. `bindings/veta-core.ts` is made from this file by a test.
//! `null` means unknown, never zero and never empty.
use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;
#[cfg(test)]
use ts_rs::TS;

pub const V: u8 = 1;

#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, Ord, PartialEq, PartialOrd, Serialize)]
#[serde(rename_all = "lowercase")]
#[cfg_attr(test, derive(TS))]
pub enum Topic {
    Runs,
    Tools,
    Machines,
}

impl Topic {
    pub const ALL: [Self; 3] = [Self::Runs, Self::Tools, Self::Machines];

    pub fn parse(name: &str) -> Option<Self> {
        match name {
            "runs" => Some(Self::Runs),
            "tools" => Some(Self::Tools),
            "machines" => Some(Self::Machines),
            _ => None,
        }
    }
}

/// Every failed request has this body.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[cfg_attr(test, derive(TS))]
pub struct Problem {
    /// Fixed, for programs.
    pub code: String,
    /// One sentence for people.
    pub say: String,
    /// `null`: trying again later is not known to help.
    #[cfg_attr(test, ts(type = "number | null"))]
    pub retry_after_s: Option<u64>,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
#[cfg_attr(test, derive(TS))]
pub enum State {
    Live,
    /// Read before, and the last try failed.
    Stale,
    /// The engine runs with made-up data.
    Sample,
    /// Nothing is known. Forget every item seen before.
    Unknown,
}

#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub struct SourceState {
    pub state: State,
    /// When the data was last read in full.
    pub as_of: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub reason: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[cfg_attr(test, derive(TS))]
pub struct LastAnswer {
    pub at: String,
    /// `null` for a source that is not asked over HTTP.
    pub http_status: Option<u16>,
    #[cfg_attr(test, ts(type = "number"))]
    pub took_ms: u64,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[cfg_attr(test, derive(TS))]
pub struct SourceHealth {
    pub source: String,
    #[serde(flatten)]
    pub state: SourceState,
    /// The last time it answered at all, also with an error.
    pub last_answer: Option<LastAnswer>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[cfg_attr(test, derive(TS))]
pub struct Health {
    pub v: u8,
    pub at: String,
    pub sources: Vec<SourceHealth>,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
#[cfg_attr(test, derive(TS))]
pub enum RunState {
    Queued,
    Running,
    Stopping,
    Succeeded,
    Failed,
    Cancelled,
    /// Also for a state this version does not know.
    #[serde(other)]
    Unknown,
}

/// One of the newest 200 runs of the engine's ledger.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub struct Run {
    pub run_id: String,
    pub command_id: Option<String>,
    pub state: RunState,
    pub started_at: Option<String>,
    pub ended_at: Option<String>,
    pub receipt_ref: Option<String>,
}

/// Same fields as `EngineTool` in the web app.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub struct Tool {
    pub harness: String,
    pub enabled: Option<bool>,
    pub version: Option<String>,
    #[cfg_attr(test, ts(type = "number | null"))]
    pub queued: Option<u64>,
    pub last_run_at: Option<String>,
    pub last_run_ok: Option<bool>,
    pub last_error: Option<String>,
}

/// Facts that stay the same between two starts, so that the stream is quiet.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[cfg_attr(test, derive(TS))]
pub struct Machine {
    pub machine_id: String,
    pub host: Option<String>,
    pub os: Option<String>,
    pub os_version: Option<String>,
    pub cpu: Option<String>,
    #[cfg_attr(test, ts(type = "number | null"))]
    pub ram_total_bytes: Option<u64>,
    pub booted_at: Option<String>,
}

/// The topic says which one it is.
#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(untagged)]
#[cfg_attr(test, derive(TS))]
pub enum Item {
    Run(Run),
    Tool(Tool),
    Machine(Machine),
}

impl Item {
    pub fn id(&self) -> &str {
        match self {
            Self::Run(run) => &run.run_id,
            Self::Tool(tool) => &tool.harness,
            Self::Machine(machine) => &machine.machine_id,
        }
    }
}

/// The client's first and only message, within 5 seconds: the last `seq` it has of each topic.
/// Without one, the topic starts with a `resync`.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(test, derive(TS))]
pub struct Hello {
    #[cfg_attr(test, ts(type = "{ [topic in Topic]?: number | null }"))]
    pub last: BTreeMap<Topic, Option<u64>>,
}

/// `seq` grows by exactly 1 within a topic, except at a `resync`, which has the newest `seq`.
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(test, derive(TS))]
pub struct Frame {
    pub v: u8,
    pub topic: Topic,
    #[cfg_attr(test, ts(type = "number"))]
    pub seq: u64,
    pub at: String,
    pub source: String,
    pub body: Body,
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "op", rename_all = "lowercase")]
#[cfg_attr(test, derive(TS))]
pub enum Body {
    /// The item is new or changed.
    Put { id: String, item: Item },
    /// The source no longer lists it. An old run is not deleted, it only left the newest 200.
    Remove { id: String },
    /// Comes after the items it speaks of.
    State(SourceState),
    /// A run changed its state. These come in order and complete for the runs of requests, also when
    /// `put` only shows where it ended. They do not change the items.
    Event {
        run_id: String,
        /// The engine's own count within the run.
        #[cfg_attr(test, ts(type = "number"))]
        run_seq: u64,
        /// For example `claimed` or `finished`.
        kind: String,
        state: RunState,
        at: String,
    },
    /// Frames are missing. Read the snapshot, then drop every frame with a `seq` up to the snapshot's.
    Resync { why: ResyncWhy },
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
#[cfg_attr(test, derive(TS))]
pub enum ResyncWhy {
    /// The client said it has nothing yet.
    First,
    /// The frames after its `seq` are gone, or come from an earlier start.
    Gone,
    /// The client read too slowly.
    Slow,
}

#[derive(Clone, Debug, Serialize)]
#[cfg_attr(test, derive(TS))]
pub struct Snapshot {
    pub v: u8,
    pub topic: Topic,
    #[cfg_attr(test, ts(type = "number"))]
    pub seq: u64,
    pub at: String,
    pub source: String,
    #[serde(flatten)]
    pub state: SourceState,
    /// In no order. `null`: not known. An empty list: known to be empty.
    pub items: Option<Vec<Item>>,
}

/// The answer of `prepare`. Nothing has happened yet.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[cfg_attr(test, derive(TS))]
pub struct Prepared {
    pub confirm_id: String,
    pub expires_at: String,
    pub name: String,
    /// One sentence for people.
    pub will: String,
    /// What it will happen to, as the engine describes it now.
    #[cfg_attr(test, ts(type = "Record<string, unknown>"))]
    pub target: Value,
}

/// The answer of `confirm`, only when the engine said that it is done.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[cfg_attr(test, derive(TS))]
pub struct Done {
    pub confirm_id: String,
    pub name: String,
    pub at: String,
    /// The engine's own answer.
    #[cfg_attr(test, ts(type = "unknown"))]
    pub result: Value,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(test, derive(TS))]
pub struct RequestTarget {
    pub request_id: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(test, derive(TS))]
pub struct BranchTarget {
    pub request_id: String,
    pub run_id: String,
}

/// Every unfinished request of the workspace.
#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(test, derive(TS))]
#[cfg_attr(test, ts(type = "Record<string, never>"))]
pub struct EverythingTarget {}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(test, derive(TS))]
pub struct CommandApproval {
    pub command_id: String,
    pub task_key: String,
    pub command: String,
    pub protocol_id: String,
    pub protocol_digest: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(test, derive(TS))]
pub struct CommandTarget {
    pub command_id: String,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "snake_case")]
#[cfg_attr(test, derive(TS))]
pub enum Verdict {
    Succeeded,
    Failed,
    NotApplied,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
#[cfg_attr(test, derive(TS))]
pub struct Reconcile {
    pub command_id: String,
    pub run_id: String,
    pub verdict: Verdict,
    pub evidence: String,
}

/// `POST /v1/actions/{name}/prepare`: each name and the body it takes.
#[cfg(test)]
#[derive(TS)]
#[allow(dead_code)]
pub struct ActionInputs {
    approve_request: RequestTarget,
    stop_request: RequestTarget,
    stop_branch: BranchTarget,
    stop_all: EverythingTarget,
    approve_command: CommandApproval,
    cancel_command: CommandTarget,
    reconcile_command: Reconcile,
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
#[cfg_attr(test, derive(TS))]
pub enum AuditEvent {
    Prepared,
    /// Written before the engine is asked to act.
    Confirmed,
    Done,
    /// Certainly not done; `code` says why.
    Refused,
    /// Nobody knows whether it was done.
    Unknown,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[cfg_attr(test, derive(TS))]
pub struct AuditEntry {
    pub at: String,
    pub event: AuditEvent,
    pub name: String,
    /// The first 8 digits of the `confirm_id`: enough to join lines, too few to confirm with.
    pub confirm_ref: String,
    pub target_id: Option<String>,
    pub code: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[cfg_attr(test, derive(TS))]
pub struct AuditList {
    /// The newest 500, oldest first.
    pub entries: Vec<AuditEntry>,
    /// Lines that could not be read, for example cut off by a crash.
    #[cfg_attr(test, ts(type = "number"))]
    pub unreadable: usize,
}
