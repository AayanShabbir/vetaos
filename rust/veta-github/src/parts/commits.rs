use std::collections::{BTreeMap, BTreeSet};

use futures_util::future::join_all;
use serde::{Deserialize, Serialize};
use time::{Date, Duration, OffsetDateTime, UtcOffset};

use super::User;
use crate::client::{Pages, Reader};
use crate::transport::Transport;
use crate::{Error, Repo, Sha, Text};

/// Today and the 364 days before it.
const DAYS: i64 = 365;
/// For one list, 100 commits each.
const MOST_PAGES: u32 = 30;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[serde(rename_all = "lowercase")]
pub enum AuthorKind {
    Person,
    Agent,
}

/// Commits of one UTC day. Null, never 0, where the history was not read.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "CommitDay"))]
pub struct Day {
    #[serde(serialize_with = "plain_date")]
    #[cfg_attr(feature = "ts", ts(type = "string"))]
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
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "CommitYear"))]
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
    pub author: Option<Signed>,
    pub committer: Option<Signed>,
}

#[derive(Deserialize)]
pub(super) struct Signed {
    name: Option<String>,
    email: Option<String>,
    #[serde(default, with = "time::serde::rfc3339::option")]
    pub date: Option<OffsetDateTime>,
}

impl RawCommit {
    pub fn date(&self) -> Option<OffsetDateTime> {
        self.commit.committer.as_ref()?.date
    }

    fn day(&self) -> Option<Date> {
        Some(self.date()?.to_offset(UtcOffset::UTC).date())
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

    /// `agents` are more names or addresses to look for, in lower case.
    pub fn kind(&self, agents: &[String]) -> AuthorKind {
        let bot = self
            .author
            .as_ref()
            .is_some_and(|user| user.kind.as_deref() == Some("Bot"));
        // An agent that commits by itself needs no trailer.
        let own = self.commit.author.as_ref().map(|author| {
            let (name, mail) = (author.name.as_deref(), author.email.as_deref());
            format!("{} <{}>", name.unwrap_or(""), mail.unwrap_or(""))
        });
        let mut signatures = co_authors(&self.commit.message).chain(own.as_deref());
        if bot || signatures.any(|signature| is_agent(signature, agents)) {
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
const AGENT_MAILS: [&str; 3] = [
    "aider@aider.chat",
    "amp@ampcode.com",
    "cursoragent@cursor.com",
];

/// A machine signs with a `[bot]` account or with an address nobody reads, such as `noreply@anthropic.com`.
/// `GitHub <noreply@github.com>` is the web page and `…@users.noreply.github.com` is a person.
fn is_agent(signature: &str, more: &[String]) -> bool {
    let signature = signature.to_ascii_lowercase();
    let (name, mail) = signature.split_once('<').unwrap_or((&signature, ""));
    let (name, mail) = (name.trim(), mail.trim_end_matches('>').trim());
    let (user, host) = mail.split_once('@').unwrap_or((mail, ""));
    // "aider (some/model)"
    let plain = name.split(" (").next().unwrap_or(name);
    name.ends_with("[bot]")
        || user.ends_with("[bot]")
        || matches!(user, "noreply" | "no-reply") && host != "github.com"
        || AGENT_MAILS.contains(&mail)
        || AGENT_NAMES.contains(&plain)
        || more.iter().any(|agent| agent == name || agent == mail)
}

/// Days that were asked for together, and how far they are known.
struct Span {
    from: Date,
    to: Date,
    /// Only days after this one are known. `None`: all of them.
    known_after: Option<Date>,
}

impl Span {
    /// The list of a span is newest first. The day where the reading stopped is only half read.
    fn of(from: Date, to: Date, all: &Pages<RawCommit>) -> Self {
        let last = || all.items.last().and_then(RawCommit::day);
        Self {
            from,
            to,
            known_after: all.cut.as_ref().map(|_| last().unwrap_or(to)),
        }
    }

    fn knows(&self, day: Date) -> bool {
        (self.from..=self.to).contains(&day) && self.known_after.is_none_or(|after| day > after)
    }
}

fn path(from: Date, to: Option<Date>) -> String {
    let until = to.map_or(String::new(), |to| format!("&until={to}T23:59:59Z"));
    format!("/commits?since={from}T00:00:00Z{until}&per_page=100")
}

/// The calendar months from `from` to `to`, newest first. The last one is whole, so its address
/// stays the same all month.
fn months(from: Date, to: Date) -> Vec<(Date, Date)> {
    let mut list = Vec::new();
    let mut day = to;
    loop {
        let first = day - Duration::days(i64::from(day.day()) - 1);
        let last = first + Duration::days(i64::from(day.month().length(day.year())) - 1);
        list.push((first.max(from), last));
        if first <= from {
            return list;
        }
        day = first - Duration::DAY;
    }
}

/// The commits on the default branch, counted by the day they were committed (UTC).
pub(crate) async fn read<T: Transport>(
    reader: &Reader<'_, T>,
    now: OffsetDateTime,
    agents: &[String],
) -> Result<(Year, Option<String>), Error> {
    let today = now.to_offset(UtcOffset::UTC).date();
    let from = today - Duration::days(DAYS - 1);
    let most = if T::SIGNED_IN { 1 } else { MOST_PAGES };
    let all = match reader
        .pages::<Vec<RawCommit>>(&path(from, None), most)
        .await
    {
        Ok(all) => all,
        Err(Error::Empty) => Pages {
            items: Vec::new(),
            cut: None,
        },
        Err(err) => return Err(err),
    };
    let (spans, commits, cut) = if T::SIGNED_IN && all.cut.is_some() {
        by_month(reader, from, today).await?
    } else {
        (vec![Span::of(from, today, &all)], all.items, all.cut)
    };
    let mut seen = BTreeSet::new();
    let mut counts: BTreeMap<Date, (u64, u64)> = BTreeMap::new();
    for commit in &commits {
        if !seen.insert(&commit.sha) {
            continue;
        }
        let Some(day) = commit.day() else {
            return Err(Error::Malformed);
        };
        let count = counts.entry(day).or_default();
        match commit.kind(agents) {
            AuthorKind::Person => count.0 += 1,
            AuthorKind::Agent => count.1 += 1,
        }
    }
    let days = (0..DAYS).map(|n| {
        let date = from + Duration::days(n);
        let known = spans.iter().any(|span| span.knows(date));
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

type Months = (Vec<Span>, Vec<RawCommit>, Option<String>);

/// A long history, one list for each month: a new commit changes only the newest list, the others
/// are unchanged and free, and a list that is too long costs only its own month.
async fn by_month<T: Transport>(
    reader: &Reader<'_, T>,
    from: Date,
    today: Date,
) -> Result<Months, Error> {
    let lists = months(from, today)
        .into_iter()
        .map(|(from, to)| async move {
            let path = path(from, Some(to));
            let list = reader.pages::<Vec<RawCommit>>(&path, MOST_PAGES).await;
            (from, to, list)
        });
    let (mut spans, mut commits) = (Vec::new(), Vec::new());
    let (mut gaps, mut last_error) = (0, None);
    for (from, to, list) in join_all(lists).await {
        match list {
            Ok(list) => {
                gaps += u32::from(list.cut.is_some());
                spans.push(Span::of(from, to, &list));
                commits.extend(list.items);
            }
            Err(err) if err.keeps_old() => {
                gaps += 1;
                reader.miss("a month of commits", &err).await;
                last_error = Some(err);
            }
            Err(err) => return Err(err),
        }
    }
    match last_error {
        Some(err) if spans.is_empty() => Err(err),
        _ => {
            let cut = (gaps > 0).then(|| format!("{gaps} months were not read to the end"));
            Ok((spans, commits, cut))
        }
    }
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
            "aider (some/model) <someone@example.org>",
            "Amp <amp@ampcode.com>",
        ] {
            assert!(is_agent(agent, &[]), "{agent}");
        }
        for person in [
            "Claude Example <claude@example.org>",
            "Someone <1+someone@users.noreply.github.com>",
            "GitHub <noreply@github.com>",
            "Codex Reader <reader@example.org>",
            "",
        ] {
            assert!(!is_agent(person, &[]), "{person}");
        }
    }

    #[test]
    fn an_agent_can_be_the_author_or_be_named_by_the_caller() {
        let commit = |name: &str, mail: &str| -> RawCommit {
            serde_json::from_value(serde_json::json!({
                "sha": "0".repeat(40),
                "commit": {"message": "Fix", "author": {"name": name, "email": mail}},
            }))
            .unwrap()
        };
        let more = ["night worker".to_string(), "worker@example.org".to_string()];
        let kind = |name, mail, more: &[String]| commit(name, mail).kind(more);
        assert_eq!(
            kind("Claude", "noreply@anthropic.com", &[]),
            AuthorKind::Agent
        );
        assert_eq!(
            kind("Night Worker", "x@example.org", &[]),
            AuthorKind::Person
        );
        assert_eq!(
            kind("Night Worker", "x@example.org", &more),
            AuthorKind::Agent
        );
        assert_eq!(kind("W", "Worker@example.org", &more), AuthorKind::Agent);
        assert_eq!(
            kind("Night", "night@example.org", &more),
            AuthorKind::Person
        );
    }

    #[test]
    fn months_cover_every_day_once() {
        use time::macros::date;
        let list = months(date!(2025 - 12 - 26), date!(2026 - 12 - 25));
        assert_eq!(list.len(), 13);
        assert_eq!(list[0], (date!(2026 - 12 - 01), date!(2026 - 12 - 31)));
        assert_eq!(list[10], (date!(2026 - 02 - 01), date!(2026 - 02 - 28)));
        assert_eq!(list[12], (date!(2025 - 12 - 26), date!(2025 - 12 - 31)));
        assert!(
            list.windows(2)
                .all(|two| two[1].1 + Duration::DAY == two[0].0)
        );
        let leap = months(date!(2027 - 03 - 02), date!(2028 - 02 - 29));
        assert_eq!(leap[0].1, date!(2028 - 02 - 29));
        assert_eq!(leap.last().unwrap().0, date!(2027 - 03 - 02));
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
