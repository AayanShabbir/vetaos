//! Pure functions that turn run data into answers. No clock, no files, no network, no model.
//!
//! What is not known is `None` (JSON null), never 0. A total that misses a part is given as `at_least`.
//! No error and no answer carries text that a run printed.
mod answer;
mod autopsy;
mod blast;
mod cost;
mod event_list;
mod forecast;
mod model;
mod path;
mod risk;
mod shape;
mod since;
mod time;
#[cfg(feature = "wasm")]
mod wasm;
mod waterfall;

use std::fmt;

pub use answer::{COMMANDS, answer};
pub use autopsy::{Autopsy, Cause, Certainty, Link, autopsy, fingerprint};
pub use blast::{Blast, Edge, Reached, TestReach, blast};
pub use cost::{
    CostPerAccepted, CostRun, Request, cost_per_accepted, cost_per_accepted_of_requests,
};
pub use event_list::EventList;
pub use forecast::{Burn, Forecast, Outlook, RunsOut, Sure, UsageSample, forecast};
pub use model::{
    Event, EventRef, Payload, RequestRow, RequestState, RequestUsage, Run, RunState, RunUsage,
    UsageTotal,
};
pub use path::{CriticalPath, Saving, Slack, Task, critical_path};
pub use risk::{ChangeFacts, Reason, Review, Risk, Verdict, risk};
pub use since::{Broke, LastSeen, NeedsOwner, Since, Waiting, since, since_with_requests};
pub use time::Instant;
pub use waterfall::{Lane, MAX_CELLS, Waterfall, waterfall};

#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    UnknownCommand,
    /// Only the place: the parser's own message can quote the input.
    BadJson {
        line: usize,
        column: usize,
    },
    BadInput(&'static str),
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::UnknownCommand => f.write_str("unknown command"),
            Self::BadJson { line, column } => write!(
                f,
                "bad input: not the expected JSON at line {line}, column {column}"
            ),
            Self::BadInput(why) => write!(f, "bad input: {why}"),
        }
    }
}

impl std::error::Error for Error {}

impl From<serde_json::Error> for Error {
    fn from(err: serde_json::Error) -> Self {
        Self::BadJson {
            line: err.line(),
            column: err.column(),
        }
    }
}
