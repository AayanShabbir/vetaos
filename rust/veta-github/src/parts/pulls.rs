use std::collections::BTreeMap;

use futures_util::future::join_all;
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

use super::{CheckState, User, check_state, days_since, login};
use crate::client::{Page, Pages, Reader};
use crate::transport::Transport;
use crate::{Error, Repo, Sha, Text};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum PullState {
    Open,
    Draft,
    Merged,
    Closed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "PullReview"))]
#[serde(rename_all = "lowercase")]
pub enum Review {
    Approved,
    Changes,
    None,
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "PullCheck"))]
pub struct Check {
    pub name: Text,
    pub state: Option<CheckState>,
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Pull {
    pub repo: Repo,
    pub number: u64,
    pub title: Text,
    pub author: Option<Text>,
    pub branch: Text,
    pub base: Text,
    pub head_sha: Sha,
    pub state: PullState,
    /// The last word of each owner, member or collaborator. Null when not read.
    pub review: Option<Review>,
    /// Null when not read, and while GitHub is still working it out.
    pub conflicts: Option<bool>,
    /// What could be read. Null when nothing was.
    pub checks: Option<Vec<Check>>,
    /// The worst of all checks. Null when some are unknown and none is known to fail.
    pub checks_state: Option<CheckState>,
    #[serde(with = "time::serde::rfc3339::option")]
    #[cfg_attr(feature = "ts", ts(type = "string | null"))]
    pub created_at: Option<OffsetDateTime>,
    #[serde(with = "time::serde::rfc3339::option")]
    #[cfg_attr(feature = "ts", ts(type = "string | null"))]
    pub updated_at: Option<OffsetDateTime>,
    pub age_days: Option<i64>,
}

#[derive(Deserialize)]
struct RawPull {
    number: u64,
    title: Text,
    state: String,
    draft: Option<bool>,
    user: Option<User>,
    head: Side,
    base: Side,
    #[serde(default, with = "time::serde::rfc3339::option")]
    created_at: Option<OffsetDateTime>,
    #[serde(default, with = "time::serde::rfc3339::option")]
    updated_at: Option<OffsetDateTime>,
    #[serde(default, with = "time::serde::rfc3339::option")]
    merged_at: Option<OffsetDateTime>,
}

#[derive(Deserialize)]
struct Side {
    #[serde(rename = "ref")]
    name: Text,
    sha: Sha,
}

#[derive(Deserialize)]
struct RawDetail {
    mergeable: Option<bool>,
}

#[derive(Deserialize)]
struct RawReview {
    user: Option<User>,
    state: String,
    author_association: Option<String>,
}

#[derive(Deserialize)]
struct CheckRuns {
    check_runs: Vec<CheckRun>,
}

#[derive(Deserialize)]
struct CheckRun {
    name: Text,
    status: Option<String>,
    conclusion: Option<String>,
}

impl Page for CheckRuns {
    type Item = Check;
    fn items(self) -> Vec<Check> {
        let check = |run: CheckRun| Check {
            state: check_state(run.status.as_deref(), run.conclusion.as_deref()),
            name: run.name,
        };
        self.check_runs.into_iter().map(check).collect()
    }
}

#[derive(Deserialize)]
struct Statuses {
    statuses: Vec<RawStatus>,
}

#[derive(Deserialize)]
struct RawStatus {
    context: Text,
    state: String,
}

impl Page for Statuses {
    type Item = Check;
    fn items(self) -> Vec<Check> {
        let check = |status: RawStatus| Check {
            name: status.context,
            state: match status.state.as_str() {
                "success" => Some(CheckState::Pass),
                "pending" => Some(CheckState::Running),
                "failure" | "error" => Some(CheckState::Fail),
                _ => None,
            },
        };
        self.statuses.into_iter().map(check).collect()
    }
}

/// Open pull requests with their details, then the ones closed last without.
pub(crate) async fn read<T: Transport>(
    reader: &Reader<'_, T>,
    now: OffsetDateTime,
) -> Result<Pages<Pull>, Error> {
    let open = "/pulls?state=open&sort=updated&direction=desc&per_page=100";
    let open = reader.pages::<Vec<RawPull>>(open, 3).await?;
    let mut items: Vec<Pull> = Vec::new();
    for raw in open.items {
        // An update between two pages can move one onto both.
        if !items.iter().any(|p| p.number == raw.number) {
            items.push(shape(raw, reader.repo, now));
        }
    }
    for some in items.chunks_mut(4) {
        join_all(some.iter_mut().map(|pull| detail(reader, pull))).await;
    }
    let closed = "/pulls?state=closed&sort=updated&direction=desc&per_page=20";
    match reader.get::<Vec<RawPull>>(closed).await {
        Ok(closed) => {
            for raw in closed {
                if !items.iter().any(|p| p.number == raw.number) {
                    items.push(shape(raw, reader.repo, now));
                }
            }
        }
        Err(err) => reader.miss("closed pull requests", err).await,
    }
    Ok(Pages {
        items,
        cut: open.cut,
    })
}

fn shape(raw: RawPull, repo: &Repo, now: OffsetDateTime) -> Pull {
    let state = match (raw.state.as_str(), raw.merged_at, raw.draft) {
        (_, Some(_), _) => PullState::Merged,
        ("open", _, Some(true)) => PullState::Draft,
        ("open", ..) => PullState::Open,
        _ => PullState::Closed,
    };
    Pull {
        repo: repo.clone(),
        number: raw.number,
        title: raw.title,
        author: login(raw.user),
        branch: raw.head.name,
        base: raw.base.name,
        head_sha: raw.head.sha,
        state,
        review: None,
        conflicts: None,
        checks: None,
        checks_state: None,
        created_at: raw.created_at,
        updated_at: raw.updated_at,
        age_days: days_since(raw.created_at, now),
    }
}

async fn detail<T: Transport>(reader: &Reader<'_, T>, pull: &mut Pull) {
    let (number, sha) = (pull.number, &pull.head_sha);
    let paths = (
        format!("/pulls/{number}"),
        format!("/pulls/{number}/reviews?per_page=100"),
        format!("/commits/{sha}/check-runs?per_page=100"),
        format!("/commits/{sha}/status?per_page=100"),
    );
    let (merge, reviews, runs, statuses) = tokio::join!(
        reader.get::<RawDetail>(&paths.0),
        reader.pages::<Vec<RawReview>>(&paths.1, 5),
        reader.pages::<CheckRuns>(&paths.2, 5),
        reader.pages::<Statuses>(&paths.3, 5),
    );
    match merge {
        Ok(merge) => pull.conflicts = merge.mergeable.map(|clean| !clean),
        Err(err) => reader.miss("conflicts", err).await,
    }
    match reviews {
        Ok(all) => match all.cut {
            None => pull.review = Some(verdict(all.items)),
            Some(cut) => reader.miss("review state", cut).await,
        },
        Err(err) => reader.miss("review state", err).await,
    }
    let mut gap = None;
    let mut checks = Vec::new();
    let mut any = false;
    for part in [runs, statuses] {
        match part {
            Ok(part) => {
                any = true;
                gap = gap.or(part.cut);
                checks.extend(part.items);
            }
            Err(err) => gap = Some(err.to_string()),
        }
    }
    pull.checks_state = worst(&checks, gap.is_none());
    pull.checks = any.then_some(checks);
    if let Some(gap) = gap {
        reader.miss("checks", gap).await;
    }
}

fn worst(checks: &[Check], whole: bool) -> Option<CheckState> {
    let states = checks.iter().map(|c| c.state);
    let known = states.clone().flatten().max().unwrap_or(CheckState::None);
    let sure = known == CheckState::Fail || whole && states.clone().all(|s| s.is_some());
    sure.then_some(known)
}

/// Like GitHub: a comment does not undo a verdict, and a stranger's verdict does not count.
fn verdict(reviews: Vec<RawReview>) -> Review {
    let mut last: BTreeMap<Option<Text>, bool> = BTreeMap::new();
    for review in reviews {
        let trusted = matches!(
            review.author_association.as_deref(),
            Some("OWNER" | "MEMBER" | "COLLABORATOR")
        );
        if !trusted {
            continue;
        }
        let who = login(review.user);
        match review.state.as_str() {
            "APPROVED" => _ = last.insert(who, true),
            "CHANGES_REQUESTED" => _ = last.insert(who, false),
            "DISMISSED" => _ = last.remove(&who),
            _ => {}
        }
    }
    if last.values().any(|approved| !approved) {
        Review::Changes
    } else if last.is_empty() {
        Review::None
    } else {
        Review::Approved
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reviews(list: &[(&str, &str, &str)]) -> Review {
        let one = |(who, state, role): &(&str, &str, &str)| RawReview {
            user: Some(User {
                login: Some(Text::new(who)),
                kind: None,
            }),
            state: (*state).into(),
            author_association: Some((*role).into()),
        };
        verdict(list.iter().map(one).collect())
    }

    #[test]
    fn the_last_verdict_of_each_trusted_person_counts() {
        let (ok, no) = ("APPROVED", "CHANGES_REQUESTED");
        assert_eq!(reviews(&[]), Review::None);
        assert_eq!(reviews(&[("a", ok, "NONE")]), Review::None);
        assert_eq!(reviews(&[("a", ok, "CONTRIBUTOR")]), Review::None);
        assert_eq!(
            reviews(&[("a", no, "MEMBER"), ("a", ok, "MEMBER")]),
            Review::Approved
        );
        assert_eq!(
            reviews(&[("a", no, "OWNER"), ("b", ok, "MEMBER")]),
            Review::Changes
        );
        assert_eq!(
            reviews(&[("a", ok, "OWNER"), ("a", "COMMENTED", "OWNER")]),
            Review::Approved
        );
        assert_eq!(
            reviews(&[("a", ok, "OWNER"), ("a", "DISMISSED", "OWNER")]),
            Review::None
        );
    }

    #[test]
    fn a_summary_is_only_given_when_it_is_sure() {
        let checks = |states: &[Option<CheckState>]| -> Vec<Check> {
            let one = |state: &Option<CheckState>| Check {
                name: Text::new("x"),
                state: *state,
            };
            states.iter().map(one).collect()
        };
        let (pass, fail) = (Some(CheckState::Pass), Some(CheckState::Fail));
        assert_eq!(worst(&checks(&[]), true), Some(CheckState::None));
        assert_eq!(worst(&checks(&[]), false), None);
        assert_eq!(worst(&checks(&[pass]), true), pass);
        assert_eq!(worst(&checks(&[pass]), false), None);
        assert_eq!(worst(&checks(&[pass, None]), true), None);
        assert_eq!(worst(&checks(&[None, fail]), false), fail);
    }
}
