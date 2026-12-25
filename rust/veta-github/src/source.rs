use serde::Serialize;
use time::OffsetDateTime;

use crate::Repo;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "GithubState"))]
#[serde(rename_all = "lowercase")]
pub enum State {
    Live,
    Stale,
    /// Part of the shared contract. This crate never makes up data, so it never says it.
    Sample,
    Unknown,
}

/// How sure the reader is of one part.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "GithubSource"))]
pub struct Source {
    pub state: State,
    /// When GitHub last confirmed the oldest piece that was used.
    #[serde(with = "time::serde::rfc3339::option")]
    #[cfg_attr(feature = "ts", ts(type = "string | null"))]
    pub as_of: Option<OffsetDateTime>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub reason: Option<String>,
}

impl Source {
    pub(crate) fn unknown(reason: impl Into<String>) -> Self {
        Self {
            state: State::Unknown,
            as_of: None,
            reason: Some(reason.into()),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct RepoSource {
    pub repo: Repo,
    pub source: Source,
    /// True when GitHub has more than was read; null when that is not known.
    pub truncated: Option<bool>,
}

/// One state for a part made of several repositories: the worst one, with the oldest time.
pub(crate) fn combine(all: &[RepoSource]) -> Source {
    if all.is_empty() {
        return Source::unknown("no repository was asked for");
    }
    let state = all.iter().map(|r| r.source.state).max();
    let reasons: Vec<String> = all
        .iter()
        .filter_map(|r| {
            let reason = r.source.reason.as_deref()?;
            Some(if all.len() == 1 {
                reason.to_string()
            } else {
                format!("{}: {reason}", r.repo)
            })
        })
        .collect();
    Source {
        state: state.unwrap_or(State::Unknown),
        as_of: all.iter().filter_map(|r| r.source.as_of).min(),
        reason: (!reasons.is_empty()).then(|| reasons.join("; ")),
    }
}
