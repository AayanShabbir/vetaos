use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

use super::commits::{AuthorKind, RawCommit};
use super::login;
use crate::client::{Pages, Reader};
use crate::text::encode;
use crate::transport::Transport;
use crate::{Error, Repo, Sha, Text};

const PAGE: u64 = 100;

/// Commits on the default branch that the latest release does not have.
#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
pub struct Unreleased {
    pub repo: Repo,
    pub branch: Text,
    /// False when the repository has no full release: then every commit is unreleased.
    pub has_release: bool,
    pub release: Option<Release>,
    pub count: Option<u64>,
    /// The newest ones, newest first, at most 100.
    pub commits: Option<Vec<Commit>>,
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "GithubRelease"))]
pub struct Release {
    pub tag: Text,
    #[serde(with = "time::serde::rfc3339::option")]
    #[cfg_attr(feature = "ts", ts(type = "string | null"))]
    pub published_at: Option<OffsetDateTime>,
}

#[derive(Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "GithubCommit"))]
pub struct Commit {
    pub sha: Sha,
    pub title: Text,
    pub author: Option<Text>,
    pub kind: AuthorKind,
    #[serde(with = "time::serde::rfc3339::option")]
    #[cfg_attr(feature = "ts", ts(type = "string | null"))]
    pub committed_at: Option<OffsetDateTime>,
}

#[derive(Deserialize)]
struct RawRepo {
    default_branch: String,
}

#[derive(Deserialize)]
struct RawRelease {
    tag_name: String,
    #[serde(default, with = "time::serde::rfc3339::option")]
    published_at: Option<OffsetDateTime>,
}

#[derive(Deserialize)]
struct Comparison {
    total_commits: u64,
    commits: Vec<RawCommit>,
}

fn shape(raw: RawCommit, agents: &[String]) -> Commit {
    Commit {
        title: raw.title(),
        kind: raw.kind(agents),
        committed_at: raw.date(),
        author: login(raw.author),
        sha: raw.sha,
    }
}

pub(crate) async fn read<T: Transport>(
    reader: &Reader<'_, T>,
    agents: &[String],
) -> Result<Pages<Unreleased>, Error> {
    let repo: RawRepo = reader.get("").await?;
    let branch = encode(&repo.default_branch);
    // The repository was just seen, so "not found" can only mean that there is no release.
    let release = match reader.get::<RawRelease>("/releases/latest").await {
        Ok(release) => Some(release),
        Err(Error::NotFound) => None,
        Err(err) => return Err(err),
    };
    let (count, commits) = match &release {
        Some(release) => since(reader, &encode(&release.tag_name), &branch).await?,
        None => everything(reader, &branch).await?,
    };
    let cut = match (count, commits.as_ref().map(Vec::len)) {
        (Some(all), Some(read)) if read as u64 == all => None,
        (_, Some(read)) => Some(format!("only the newest {read} are listed")),
        (_, None) => Some("only the count is known".to_string()),
    };
    let item = Unreleased {
        repo: reader.repo.clone(),
        branch: Text::new(&repo.default_branch),
        has_release: release.is_some(),
        release: release.map(|release| Release {
            tag: Text::new(&release.tag_name),
            published_at: release.published_at,
        }),
        count,
        commits: commits.map(|list| list.into_iter().map(|raw| shape(raw, agents)).collect()),
    };
    Ok(Pages {
        items: vec![item],
        cut,
    })
}

type Found = (Option<u64>, Option<Vec<RawCommit>>);

/// GitHub lists a comparison oldest first, so the newest are on the last page.
async fn since<T: Transport>(
    reader: &Reader<'_, T>,
    tag: &str,
    branch: &str,
) -> Result<Found, Error> {
    let page = |n: u64| format!("/compare/{tag}...{branch}?per_page={PAGE}&page={n}");
    let first: Comparison = match reader.get(&page(1)).await {
        // Only the first page carries the changed files, and they can be huge.
        Err(Error::TooLarge) => {
            let second: Comparison = reader.get(&page(2)).await?;
            reader.miss("the commits themselves", Error::TooLarge).await;
            return Ok((Some(second.total_commits), None));
        }
        other => other?,
    };
    let count = first.total_commits;
    let last_page = count.div_ceil(PAGE);
    let mut newest = first.commits;
    if last_page > 1 {
        newest = match last_two(
            reader,
            page(last_page - 1),
            page(last_page),
            newest,
            last_page,
        )
        .await
        {
            Ok(list) => list,
            Err(err) => {
                reader.miss("the newest commits", err).await;
                return Ok((Some(count), None));
            }
        };
    }
    newest.reverse();
    newest.truncate(100);
    Ok((Some(count), Some(newest)))
}

async fn last_two<T: Transport>(
    reader: &Reader<'_, T>,
    before: String,
    last: String,
    first: Vec<RawCommit>,
    last_page: u64,
) -> Result<Vec<RawCommit>, Error> {
    let mut list = if last_page == 2 {
        first
    } else {
        reader.get::<Comparison>(&before).await?.commits
    };
    list.extend(reader.get::<Comparison>(&last).await?.commits);
    Ok(list)
}

async fn everything<T: Transport>(reader: &Reader<'_, T>, branch: &str) -> Result<Found, Error> {
    let path = format!("/commits?sha={branch}&per_page={PAGE}");
    let newest = match reader.pages::<Vec<RawCommit>>(&path, 1).await {
        Ok(newest) => newest,
        Err(Error::Empty) => return Ok((Some(0), Some(Vec::new()))),
        Err(err) => return Err(err),
    };
    let count = if newest.cut.is_none() {
        Some(newest.items.len() as u64)
    } else {
        match reader.count(&format!("/commits?sha={branch}")).await {
            Ok(count) => Some(count),
            Err(err) => {
                reader.miss("the count of commits", err).await;
                None
            }
        }
    };
    Ok((count, Some(newest.items)))
}
