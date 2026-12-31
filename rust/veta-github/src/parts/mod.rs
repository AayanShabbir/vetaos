pub mod actions;
pub mod commits;
pub mod issues;
pub mod pulls;
pub mod unreleased;

use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

use crate::Text;

/// The words the screens already use, and `none` for "there are no checks".
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum CheckState {
    None,
    Skipped,
    Pass,
    Running,
    Fail,
}

/// `None` for a word this program does not know: a new kind of failure must not look like a pass.
fn check_state(status: Option<&str>, conclusion: Option<&str>) -> Option<CheckState> {
    match status? {
        "completed" => match conclusion? {
            "success" => Some(CheckState::Pass),
            "neutral" | "skipped" => Some(CheckState::Skipped),
            "failure" | "timed_out" | "cancelled" | "action_required" | "startup_failure"
            | "stale" => Some(CheckState::Fail),
            _ => None,
        },
        "queued" | "in_progress" | "waiting" | "requested" | "pending" => Some(CheckState::Running),
        _ => None,
    }
}

#[derive(Deserialize)]
struct User {
    login: Option<Text>,
    #[serde(rename = "type")]
    kind: Option<String>,
}

fn login(user: Option<User>) -> Option<Text> {
    user?.login
}

/// Whole days, or `None` when there is no date or it lies ahead.
fn days_since(then: Option<OffsetDateTime>, now: OffsetDateTime) -> Option<i64> {
    let age = now - then?;
    // A minute of difference between two clocks is not the future.
    (age > -time::Duration::MINUTE).then(|| age.whole_days().max(0))
}

fn seconds_between(from: Option<OffsetDateTime>, to: Option<OffsetDateTime>) -> Option<i64> {
    Some((to? - from?).whole_seconds()).filter(|s| *s >= 0)
}
