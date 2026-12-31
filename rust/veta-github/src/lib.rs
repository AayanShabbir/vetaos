//! Reads GitHub for the dashboard and never writes: the only call in this crate is GET.
//!
//! [`deck`] always gives an answer. Each part says how sure it is, and a part that fails leaves the
//! others alone. What is not known is null, never 0.
mod cache;
mod client;
mod error;
mod parts;
mod source;
mod text;
mod transport;

use std::path::PathBuf;
use std::time::Duration;

use futures_util::future::join_all;
use serde::Serialize;
use time::OffsetDateTime;

pub use error::Error;
pub use parts::CheckState;
pub use parts::actions::{Cell, Column, FailedTest, FlakyTest, Matrix, Row, SlowJob};
pub use parts::commits::{AuthorKind, Day, Year};
pub use parts::issues::Issue;
pub use parts::pulls::{Check, Pull, PullState, Review};
pub use parts::unreleased::{Commit, Release, Unreleased};
pub use source::{RepoSource, Source, State};
pub use text::{Repo, Sha, Text};
pub use transport::{Gh, MAX_BODY, Public, Response, Transport};

use client::{Client, Pages, Reader};
use parts::pulls::PullState::{Draft, Open};
use parts::{actions, commits, issues, pulls, unreleased};

/// More would not fit into the calls of one hour.
pub const MAX_REPOS: usize = 20;

#[derive(Debug, Clone)]
pub struct Options {
    pub now: OffsetDateTime,
    /// Where answers are kept. `None` keeps nothing, and then GitHub's wish to wait is forgotten too.
    pub cache: Option<PathBuf>,
    pub stale_after_days: i64,
    /// More names or mail addresses that agents commit with, for those the crate does not know.
    pub agents: Vec<String>,
    /// No call starts after this, and a running one ends.
    pub time_limit: Duration,
}

impl Options {
    pub fn new(cache: Option<PathBuf>) -> Self {
        Self {
            now: OffsetDateTime::now_utc()
                .replace_nanosecond(0)
                .unwrap_or_else(|_| OffsetDateTime::now_utc()),
            cache,
            stale_after_days: 30,
            agents: Vec::new(),
            time_limit: Duration::from_secs(60),
        }
    }
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "GithubDeck"))]
pub struct Deck {
    pub version: u32,
    #[serde(with = "time::serde::rfc3339")]
    #[cfg_attr(feature = "ts", ts(type = "string"))]
    pub generated_at: OffsetDateTime,
    /// `gh` or `public`.
    pub transport: &'static str,
    pub cache: CacheNote,
    pub rate: Rate,
    pub pulls: Pulls,
    pub issues: Issues,
    pub actions: Actions,
    pub commits: Commits,
    pub unreleased: Releases,
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "GithubCacheNote"))]
pub struct CacheNote {
    pub on: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "ts", ts(optional))]
    pub reason: Option<&'static str>,
}

/// What GitHub last said about the calls of this hour.
#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "GithubRate"))]
pub struct Rate {
    pub source: Source,
    pub limit: Option<u64>,
    pub left: Option<u64>,
    #[serde(with = "time::serde::rfc3339::option")]
    #[cfg_attr(feature = "ts", ts(type = "string | null"))]
    pub resets_at: Option<OffsetDateTime>,
    /// GitHub asked for no calls before this time.
    #[serde(with = "time::serde::rfc3339::option")]
    #[cfg_attr(feature = "ts", ts(type = "string | null"))]
    pub blocked_until: Option<OffsetDateTime>,
    /// Calls this deck made.
    pub calls_made: u32,
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "GithubPulls"))]
pub struct Pulls {
    pub source: Source,
    pub repos: Vec<RepoSource>,
    /// Open and draft ones. Null when a repository is unknown or was not read to the end.
    pub open: Option<usize>,
    pub items: Option<Vec<Pull>>,
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "GithubIssues"))]
pub struct Issues {
    pub source: Source,
    pub repos: Vec<RepoSource>,
    pub open: Option<usize>,
    pub stale_after_days: i64,
    pub items: Option<Vec<Issue>>,
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "GithubActions"))]
pub struct Actions {
    pub source: Source,
    pub repos: Vec<RepoSource>,
    /// One for each repository that could be read.
    pub matrix: Option<Vec<Matrix>>,
    pub slowest_jobs: Option<Vec<SlowJob>>,
    pub flaky_tests: Option<Vec<FlakyTest>>,
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "GithubCommits"))]
pub struct Commits {
    pub source: Source,
    pub repos: Vec<RepoSource>,
    pub time_zone: &'static str,
    /// All repositories together. Null in a day that one of them does not know.
    pub days: Option<Vec<Day>>,
    /// One year for each repository that could be read.
    pub by_repo: Option<Vec<Year>>,
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "GithubReleases"))]
pub struct Releases {
    pub source: Source,
    pub repos: Vec<RepoSource>,
    pub items: Option<Vec<Unreleased>>,
}

/// How many calls each part may make for one repository. The parts cannot take from each other.
struct Calls {
    pulls: u32,
    issues: u32,
    actions: u32,
    commits: u32,
    unreleased: u32,
    depth: actions::Depth,
}

impl Calls {
    fn of(signed_in: bool, repos: usize) -> Self {
        let share = |all: u32, least: u32| {
            let repos = u32::try_from(repos).unwrap_or(u32::MAX).max(1);
            if signed_in {
                all
            } else {
                (all / repos).max(least)
            }
        };
        if signed_in {
            return Self {
                pulls: 130,
                issues: 10,
                actions: 60,
                commits: 150,
                unreleased: 5,
                depth: actions::Depth {
                    run_pages: 2,
                    name_calls: 10,
                },
            };
        }
        // 60 calls an hour in all, so one deck of one repository fits.
        Self {
            pulls: share(20, 2),
            issues: share(3, 1),
            actions: share(10, 2),
            commits: share(12, 1),
            unreleased: share(5, 4),
            depth: actions::Depth {
                run_pages: 1,
                name_calls: 2,
            },
        }
    }
}

/// What a part found in one repository, and why there is more than that.
type Read<D> = Result<(D, Option<String>), Error>;

/// One part of all repositories, before it gets its shape for the screens.
struct Part<D> {
    source: Source,
    repos: Vec<RepoSource>,
    found: Vec<D>,
}

impl<D> Part<D> {
    async fn finish<T: Transport>(read: Vec<(Reader<'_, T>, Read<D>)>) -> Self {
        let mut repos = Vec::new();
        let mut found = Vec::new();
        for (reader, result) in read {
            let mut source = reader.source(result.as_ref().err()).await;
            let mut truncated = None;
            if let Ok((data, cut)) = result {
                truncated = Some(cut.is_some());
                if let Some(cut) = cut {
                    source.reason = Some(match source.reason {
                        Some(reason) => format!("{reason}; {cut}"),
                        None => cut,
                    });
                }
                found.push(data);
            }
            repos.push(RepoSource {
                repo: reader.repo.clone(),
                source,
                truncated,
            });
        }
        Self {
            source: source::combine(&repos),
            repos,
            found,
        }
    }

    /// `None` when no repository could be read: an empty list would say that there is nothing.
    fn found(self) -> Option<Vec<D>> {
        (!self.found.is_empty()).then_some(self.found)
    }
}

impl<D> Part<Vec<D>> {
    /// The number of entries that count, if there is a list and every one is whole.
    fn count(&self, counts: impl Fn(&D) -> bool) -> Option<usize> {
        let whole = self.repos.iter().all(|r| r.truncated == Some(false));
        let whole = whole && !self.repos.is_empty();
        whole.then(|| self.found.iter().flatten().filter(|d| counts(d)).count())
    }

    fn items(self) -> Option<Vec<D>> {
        Some(self.found()?.into_iter().flatten().collect())
    }
}

fn split<D>(pages: Pages<D>) -> (Vec<D>, Option<String>) {
    (pages.items, pages.cut)
}

/// Reads everything at once. The same repository twice counts once, and more than [`MAX_REPOS`] are refused.
pub async fn deck<T: Transport>(
    transport: T,
    repos: &[Repo],
    options: &Options,
) -> Result<Deck, TooManyRepos> {
    let mut unique: Vec<Repo> = Vec::new();
    for repo in repos {
        if !unique.iter().any(|known| known.same(repo)) {
            unique.push(repo.clone());
        }
    }
    if unique.len() > MAX_REPOS {
        return Err(TooManyRepos);
    }
    let (repos, now) = (&unique, options.now);
    let agents = options
        .agents
        .iter()
        .map(|agent| agent.to_ascii_lowercase());
    let agents = &agents.collect::<Vec<String>>();
    let calls = Calls::of(T::SIGNED_IN, repos.len());
    let (client, cache_reason) = Client::new(transport, options).await;
    let client = &client;
    let readers = |calls: u32| {
        repos
            .iter()
            .map(move |repo| Reader::new(client, repo, calls))
    };

    let (pulls, issues, actions, commits, unreleased) = tokio::join!(
        async {
            let read = readers(calls.pulls).map(|r| async move {
                let got = pulls::read(&r, now).await.map(split);
                (r, got)
            });
            Part::finish(join_all(read).await).await
        },
        async {
            let read = readers(calls.issues).map(|r| async move {
                let got = issues::read(&r, now, options.stale_after_days).await;
                (r, got.map(split))
            });
            Part::finish(join_all(read).await).await
        },
        async {
            let depth = &calls.depth;
            let read = readers(calls.actions).map(|r| async move {
                let got = actions::read(&r, depth).await;
                (
                    r,
                    got.map(|mut found| {
                        let cut = found.cut.take();
                        (found, cut)
                    }),
                )
            });
            Part::finish(join_all(read).await).await
        },
        async {
            let read = readers(calls.commits).map(|r| async move {
                let got = commits::read(&r, now, agents).await;
                (r, got)
            });
            Part::finish(join_all(read).await).await
        },
        async {
            let read = readers(calls.unreleased).map(|r| async move {
                let got = unreleased::read(&r, agents).await.map(split);
                (r, got)
            });
            Part::finish(join_all(read).await).await
        },
    );

    let (gate, calls_made) = client.rate().await;
    Ok(Deck {
        version: 1,
        generated_at: now,
        transport: T::NAME,
        cache: CacheNote {
            on: cache_reason.is_none(),
            reason: cache_reason,
        },
        rate: rate(&gate, calls_made, now),
        pulls: Pulls {
            source: pulls.source.clone(),
            repos: pulls.repos.clone(),
            open: pulls.count(|p| matches!(p.state, Open | Draft)),
            items: pulls.items(),
        },
        issues: Issues {
            source: issues.source.clone(),
            repos: issues.repos.clone(),
            open: issues.count(|_| true),
            stale_after_days: options.stale_after_days,
            items: issues.items(),
        },
        actions: shape_actions(actions),
        commits: Commits {
            source: commits.source.clone(),
            repos: commits.repos.clone(),
            time_zone: "UTC",
            days: commits::add_up(&commits.found, repos.len()),
            by_repo: commits.found(),
        },
        unreleased: Releases {
            source: unreleased.source.clone(),
            repos: unreleased.repos.clone(),
            items: unreleased.items(),
        },
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct TooManyRepos;

impl std::fmt::Display for TooManyRepos {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "at most {MAX_REPOS} repositories")
    }
}

impl std::error::Error for TooManyRepos {}

fn rate(gate: &client::Gate, calls_made: u32, now: OffsetDateTime) -> Rate {
    // After the reset the old number says nothing any more.
    let known = gate.resets_at.is_some_and(|at| at > now);
    let source = match gate.as_of.filter(|_| known) {
        Some(as_of) => Source {
            state: if as_of >= now {
                State::Live
            } else {
                State::Stale
            },
            as_of: Some(as_of),
            reason: None,
        },
        None => Source::unknown("GitHub has not said it yet"),
    };
    Rate {
        source,
        limit: gate.limit.filter(|_| known),
        left: gate.left.filter(|_| known),
        resets_at: gate.resets_at.filter(|_| known),
        blocked_until: gate.blocked_until.filter(|at| *at > now),
        calls_made,
    }
}

fn shape_actions(part: Part<actions::Found>) -> Actions {
    let (source, repos) = (part.source.clone(), part.repos.clone());
    let mut lists = (Vec::new(), None, None);
    for found in part.found {
        lists.0.push(found.matrix);
        if let Some(slowest) = found.slowest {
            lists.1.get_or_insert_with(Vec::new).extend(slowest);
        }
        if let Some(flaky) = found.flaky {
            lists.2.get_or_insert_with(Vec::new).extend(flaky);
        }
    }
    let (matrix, mut slowest_jobs, mut flaky_tests) = lists;
    if let Some(list) = &mut slowest_jobs {
        list.sort_by_key(|job| std::cmp::Reverse(job.median_seconds));
    }
    if let Some(list) = &mut flaky_tests {
        list.sort_by_key(|test| std::cmp::Reverse(test.failed_at));
    }
    Actions {
        source,
        repos,
        matrix: (!matrix.is_empty()).then_some(matrix),
        slowest_jobs,
        flaky_tests,
    }
}
