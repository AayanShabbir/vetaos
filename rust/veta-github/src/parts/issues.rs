use serde::de::IgnoredAny;
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

use super::{User, days_since, login};
use crate::client::{Pages, Reader};
use crate::transport::Transport;
use crate::{Error, Repo, Text};

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Issue {
    pub repo: Repo,
    pub number: u64,
    pub title: Text,
    pub author: Option<Text>,
    pub labels: Vec<Text>,
    #[serde(with = "time::serde::rfc3339::option")]
    #[cfg_attr(feature = "ts", ts(type = "string | null"))]
    pub created_at: Option<OffsetDateTime>,
    #[serde(with = "time::serde::rfc3339::option")]
    #[cfg_attr(feature = "ts", ts(type = "string | null"))]
    pub updated_at: Option<OffsetDateTime>,
    pub age_days: Option<i64>,
    pub idle_days: Option<i64>,
    /// No news for `stale_after_days`, or somebody labelled it `stale`.
    pub stale: Option<bool>,
}

#[derive(Deserialize)]
struct RawIssue {
    number: u64,
    title: Text,
    user: Option<User>,
    labels: Vec<Label>,
    #[serde(default, with = "time::serde::rfc3339::option")]
    created_at: Option<OffsetDateTime>,
    #[serde(default, with = "time::serde::rfc3339::option")]
    updated_at: Option<OffsetDateTime>,
    /// GitHub lists pull requests as issues too, and marks them with this.
    pull_request: Option<IgnoredAny>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Label {
    Plain(Text),
    Full { name: Option<Text> },
}

/// The open issues, the ones with the newest news first.
pub(crate) async fn read<T: Transport>(
    reader: &Reader<'_, T>,
    now: OffsetDateTime,
    stale_after_days: i64,
) -> Result<Pages<Issue>, Error> {
    let path = "/issues?state=open&sort=updated&direction=desc&per_page=100";
    let all = reader.pages::<Vec<RawIssue>>(path, 10).await?;
    let mut items: Vec<Issue> = Vec::new();
    for raw in all.items {
        if raw.pull_request.is_some() || items.iter().any(|i| i.number == raw.number) {
            continue;
        }
        let labels: Vec<Text> = raw
            .labels
            .into_iter()
            .filter_map(|label| match label {
                Label::Plain(name) => Some(name),
                Label::Full { name } => name,
            })
            .collect();
        let marked = labels
            .iter()
            .any(|label| label.as_str().eq_ignore_ascii_case("stale"));
        let idle_days = days_since(raw.updated_at, now);
        items.push(Issue {
            repo: reader.repo.clone(),
            number: raw.number,
            title: raw.title,
            author: login(raw.user),
            labels,
            created_at: raw.created_at,
            updated_at: raw.updated_at,
            age_days: days_since(raw.created_at, now),
            idle_days,
            stale: if marked {
                Some(true)
            } else {
                idle_days.map(|days| days >= stale_after_days)
            },
        });
    }
    Ok(Pages {
        items,
        cut: all.cut,
    })
}
