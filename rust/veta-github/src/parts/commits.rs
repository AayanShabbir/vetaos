use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use time::{Date, Duration, OffsetDateTime, UtcOffset};

use super::User;
use crate::client::Reader;
use crate::transport::Transport;
use crate::{Error, Repo, Sha, Text};

/// Today and the 364 days before it.
const DAYS: i64 = 365;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AuthorKind {
    Person,
    Agent,
}

/// Commits of one UTC day. Null, never 0, where the history was not read.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Day {
    #[serde(serialize_with = "plain_date")]
    pub date: Date,
    pub total: Option<u64>,
    pub person: Option<u64>,
    pub agent: Option<u64>,
}

fn plain_date<S: serde::Serializer>(date: &Date, out: S) -> Result<S::Ok, S::Error> {
    // Its Display is YYYY-MM-DD.
    out.collect_str(date)
}

/// A year of the default branch of one repository. The sums are null when a day is.
#[derive(Debug, Serialize)]
pub struct Year {
    pub repo: Repo,
    pub total: Option<u64>,
    pub person: Option<u64>,
    pub agent: Option<u64>,
    /// Oldest first, one entry for each day.
    pub days: Vec<Day>,
}

#[derive(Deserialize)]
pub(super) struct RawCommit {
    pub sha: Sha,
    pub commit: Inner,
    pub author: Option<User>,
}

#[derive(Deserialize)]
pub(super) struct Inner {
    pub message: String,
    pub committer: Option<Signed>,
}

#[derive(Deserialize)]
pub(super) struct Signed {
    #[serde(default, with = "time::serde::rfc3339::option")]
    pub date: Option<OffsetDateTime>,
}

impl RawCommit {
    pub fn date(&self) -> Option<OffsetDateTime> {
        self.commit.committer.as_ref()?.date
    }

    pub fn title(&self) -> Text {
        Text::new(
            self.commit
                .message
                .trim_start()
                .lines()
                .next()
                .unwrap_or(""),
        )
    }

    pub fn kind(&self) -> AuthorKind {
        let bot = self
            .author
            .as_ref()
            .is_some_and(|user| user.kind.as_deref() == Some("Bot"));
        if bot || co_authors(&self.commit.message).any(is_agent) {
            AuthorKind::Agent
        } else {
            AuthorKind::Person
        }
    }
}

/// The values of the Co-Authored-By trailers: only the last paragraph counts, as in git.
fn co_authors(message: &str) -> impl Iterator<Item = &str> {
    message
        .trim_end()
        .lines()
        .rev()
        .take_while(|line| !line.trim().is_empty())
        .filter_map(|line| {
            let (key, value) = line.split_once(':')?;
            key.trim()
                .eq_ignore_ascii_case("co-authored-by")
                .then(|| value.trim())
        })
}

/// Tools that sign without a machine's mail address. No name that a person could have.
const AGENT_NAMES: [&str; 8] = [
    "aider",
    "chatgpt",
    "codex",
    "copilot",
    "deepseek",
    "github copilot",
    "opencode",
    "openhands",
];

/// A machine signs with a `[bot]` account or with an address nobody reads, such as `noreply@anthropic.com`.
/// `GitHub <noreply@github.com>` is the web page and `…@users.noreply.github.com` is a person.
fn is_agent(signature: &str) -> bool {
    let signature = signature.to_ascii_lowercase();
    let (name, mail) = signature.split_once('<').unwrap_or((&signature, ""));
    let (name, mail) = (name.trim(), mail.trim_end_matches('>').trim());
    let (user, host) = mail.split_once('@').unwrap_or((mail, ""));
    name.ends_with("[bot]")
        || user.ends_with("[bot]")
        || matches!(user, "noreply" | "no-reply") && host != "github.com"
        || mail == "cursoragent@cursor.com"
        || AGENT_NAMES.contains(&name)
}

/// The commits on the default branch, counted by the day they were committed (UTC).
pub(crate) async fn read<T: Transport>(
    reader: &Reader<'_, T>,
    now: OffsetDateTime,
) -> Result<(Year, Option<String>), Error> {
    let from = now.to_offset(UtcOffset::UTC).date() - Duration::days(DAYS - 1);
    let path = format!("/commits?since={from}T00:00:00Z&per_page=100");
    let (commits, cut) = match reader.pages::<Vec<RawCommit>>(&path, None, 30).await {
        Ok(all) => (all.items, all.cut),
        Err(Error::Empty) => (Vec::new(), None),
        Err(err) => return Err(err),
    };
    let day_of = |c: &RawCommit| Some(c.date()?.to_offset(UtcOffset::UTC).date());
    // The day where the reading stopped is only half read, and what lies before it is unknown.
    let known_after = cut
        .as_ref()
        .map(|_| commits.last().and_then(day_of).unwrap_or(Date::MAX));
    let mut seen = BTreeMap::new();
    let mut counts: BTreeMap<Date, (u64, u64)> = BTreeMap::new();
    for commit in &commits {
        if seen.insert(&commit.sha, ()).is_some() {
            continue;
        }
        let Some(day) = day_of(commit) else {
            return Err(Error::Malformed);
        };
        let count = counts.entry(day).or_default();
        match commit.kind() {
            AuthorKind::Person => count.0 += 1,
            AuthorKind::Agent => count.1 += 1,
        }
    }
    let days = (0..DAYS).map(|n| {
        let date = from + Duration::days(n);
        let known = known_after.is_none_or(|after| date > after);
        let (person, agent) = counts.get(&date).copied().unwrap_or_default();
        Day {
            date,
            total: known.then_some(person + agent),
            person: known.then_some(person),
            agent: known.then_some(agent),
        }
    });
    let days: Vec<Day> = days.collect();
    let year = Year {
        repo: reader.repo.clone(),
        total: days.iter().map(|d| d.total).sum(),
        person: days.iter().map(|d| d.person).sum(),
        agent: days.iter().map(|d| d.agent).sum(),
        days,
    };
    Ok((year, cut))
}

/// All repositories together. A day is null as soon as one of them does not know it.
pub(crate) fn add_up(years: &[Year], all: usize) -> Option<Vec<Day>> {
    let first = years.first()?;
    let sum = |n: usize, get: fn(&Day) -> Option<u64>| {
        (years.len() == all)
            .then(|| years.iter().map(|y| get(&y.days[n])).sum())
            .flatten()
    };
    let day = |(n, day): (usize, &Day)| Day {
        date: day.date,
        total: sum(n, |d| d.total),
        person: sum(n, |d| d.person),
        agent: sum(n, |d| d.agent),
    };
    Some(first.days.iter().enumerate().map(day).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn agents_are_told_from_people() {
        for agent in [
            "Claude Opus <noreply@anthropic.com>",
            "DeepSeek <NoReply@deepseek.com>",
            "Copilot <1+Copilot@users.noreply.github.com>",
            "devin-ai-integration[bot] <1+devin-ai-integration[bot]@users.noreply.github.com>",
            "Cursor <cursoragent@cursor.com>",
            "codex",
        ] {
            assert!(is_agent(agent), "{agent}");
        }
        for person in [
            "Claude Example <claude@example.org>",
            "Someone <1+someone@users.noreply.github.com>",
            "GitHub <noreply@github.com>",
            "Codex Reader <reader@example.org>",
            "",
        ] {
            assert!(!is_agent(person), "{person}");
        }
    }

    #[test]
    fn only_trailers_count() {
        let found = |message| co_authors(message).count();
        assert_eq!(
            found("Fix\n\nCo-Authored-By: A <a@x>\nco-authored-by: B <b@x>\n"),
            2
        );
        assert_eq!(
            found("Fix\r\n\r\nWhy\r\n\r\nCo-authored-by: A <a@x>\r\n"),
            1
        );
        assert_eq!(
            found("Fix\n\nCo-Authored-By: A <a@x>\n\nThe line above is only quoted."),
            0
        );
        assert_eq!(found("Talk about co-authored-by"), 0);
    }
}
