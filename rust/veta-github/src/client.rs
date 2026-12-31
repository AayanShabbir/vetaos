//! One reader for a whole deck: kept answers first, then GitHub, never more or faster than GitHub allows.
use std::collections::BTreeMap;
use std::fmt;
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use time::format_description::well_known::Rfc2822;
use tokio::sync::{Mutex, Semaphore};
use tokio::time::{Instant, timeout_at};

use crate::cache::{Cache, Entry};
use crate::source::{Source, State};
use crate::transport::{Response, Transport};
use crate::{Error, Options, Repo, Text};

const AT_ONCE: usize = 4;
const CALL_LIMIT: Duration = Duration::from_secs(20);
/// Calls that stay free for the person who shares this sign-in.
const RESERVE: u64 = 100;
/// GitHub's own advice when it names no time.
const PAUSE_SECONDS: i64 = 60;
const MAX_PAUSE_SECONDS: i64 = 24 * 60 * 60;
/// GitHub says 60. A longer one would hide changes.
const MAX_FRESH_SECONDS: i64 = 300;
const RATE_FILE: &str = "rate.json";
/// Without sign-in an unchanged answer costs a call too, and a deck needs about 25 of the 60 of an hour.
const SAVING_SECONDS: i64 = 30 * 60;

/// What GitHub said about calls. It is kept on disk, so the next run also waits.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub(crate) struct Gate {
    pub limit: Option<u64>,
    pub left: Option<u64>,
    #[serde(with = "time::serde::rfc3339::option")]
    pub resets_at: Option<OffsetDateTime>,
    #[serde(with = "time::serde::rfc3339::option")]
    pub blocked_until: Option<OffsetDateTime>,
    #[serde(with = "time::serde::rfc3339::option")]
    pub as_of: Option<OffsetDateTime>,
    #[serde(skip)]
    in_flight: u64,
}

impl Gate {
    /// The time before which no call may start.
    fn closed_until(&self, now: OffsetDateTime, reserve: u64) -> Option<OffsetDateTime> {
        let used_up = self
            .left
            .is_some_and(|left| left.saturating_sub(self.in_flight) <= reserve);
        let reset = self.resets_at.filter(|_| used_up);
        self.blocked_until.max(reset).filter(|until| *until > now)
    }

    /// What one answer says about calls.
    fn of(response: &Response, now: OffsetDateTime) -> Self {
        let number = |name| response.header(name)?.parse::<u64>().ok();
        let left = number("x-ratelimit-remaining");
        let resets_at = number("x-ratelimit-reset")
            .and_then(|at| OffsetDateTime::from_unix_timestamp(at.try_into().ok()?).ok());
        let mut said = Self {
            blocked_until: asked_to_wait(response, left, resets_at, now),
            ..Self::default()
        };
        if left.is_some() && resets_at.is_some() {
            said.limit = number("x-ratelimit-limit");
            (said.left, said.resets_at, said.as_of) = (left, resets_at, Some(now));
        }
        said
    }

    /// Takes in what another answer or another process knows. The order does not matter: a pause is
    /// never made shorter, and within one hour the lowest number of calls is the newest.
    fn absorb(&mut self, other: &Self, now: OffsetDateTime) {
        self.blocked_until = self.blocked_until.max(other.blocked_until);
        let open = |gate: &Self| gate.resets_at.is_some_and(|at| at > now);
        if self.resets_at == other.resets_at {
            self.left = self.left.into_iter().chain(other.left).min();
            self.as_of = self.as_of.max(other.as_of);
        } else if (open(other), other.as_of, other.resets_at)
            > (open(self), self.as_of, self.resets_at)
        {
            self.limit = other.limit;
            self.left = other.left;
            self.resets_at = other.resets_at;
            self.as_of = other.as_of;
        }
    }
}

/// Reads the two kinds of limit answers. `None` means the answer has nothing to do with limits.
fn asked_to_wait(
    response: &Response,
    left: Option<u64>,
    reset: Option<OffsetDateTime>,
    now: OffsetDateTime,
) -> Option<OffsetDateTime> {
    let seconds = time::Duration::seconds;
    let retry_after = response.header("retry-after").and_then(|raw| {
        if let Ok(wait) = raw.parse::<i64>() {
            return Some(now + seconds(wait.clamp(1, MAX_PAUSE_SECONDS)));
        }
        OffsetDateTime::parse(raw, &Rfc2822).ok()
    });
    let limited = match response.status {
        429 => true,
        403 => {
            left == Some(0)
                || String::from_utf8_lossy(&response.body)
                    .to_ascii_lowercase()
                    .contains("rate limit")
        }
        _ => false,
    };
    if !limited && retry_after.is_none() {
        return None;
    }
    // At least a pause even if the clocks disagree, and never for ever.
    let until = retry_after
        .or(reset.filter(|_| left == Some(0)))
        .unwrap_or(now + seconds(PAUSE_SECONDS));
    let least = if retry_after.is_some() {
        1
    } else {
        PAUSE_SECONDS
    };
    Some(until.clamp(now + seconds(least), now + seconds(MAX_PAUSE_SECONDS)))
}

pub(crate) struct Client<T> {
    transport: T,
    cache: Option<Arc<Cache>>,
    gate: Mutex<Gate>,
    slots: Semaphore,
    calls: AtomicU32,
    start: OffsetDateTime,
    started: Instant,
    deadline: Instant,
}

/// One answer and how sure it is.
struct Got<V> {
    value: V,
    link: Option<String>,
    as_of: OffsetDateTime,
    old: Option<Kept>,
}

/// Why a kept copy is used although GitHub allows to ask again.
#[derive(Clone)]
enum Kept {
    Saving,
    Failed(Error),
}

impl fmt::Display for Kept {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Saving => write!(
                f,
                "without sign-in GitHub is asked again after {} minutes",
                SAVING_SECONDS / 60
            ),
            Self::Failed(err) => err.fmt(f),
        }
    }
}

/// Turns a body into the JSON that is kept.
type Shrink = fn(Vec<u8>) -> Option<String>;

fn as_it_is(body: Vec<u8>) -> Option<String> {
    String::from_utf8(body).ok()
}

/// Keeps only the fields that this crate reads.
fn only_known<V: Serialize + DeserializeOwned>(body: Vec<u8>) -> Option<String> {
    serde_json::to_string(&serde_json::from_slice::<V>(&body).ok()?).ok()
}

impl<T: Transport> Client<T> {
    pub async fn new(transport: T, options: &Options) -> (Self, Option<&'static str>) {
        let (cache, why) = match options.cache.clone() {
            None => (None, Some("no cache folder is set")),
            Some(root) => match blocking(move || Cache::open(&root.join(T::NAME))).await {
                Some(Ok(cache)) => (Some(Arc::new(cache)), None),
                Some(Err(why)) => (None, Some(why)),
                None => (None, Some("the cache folder cannot be read")),
            },
        };
        let gate = match cache.clone() {
            Some(cache) => blocking(move || cache.read(RATE_FILE)).await.flatten(),
            None => None,
        };
        let started = Instant::now();
        let client = Self {
            transport,
            cache,
            gate: Mutex::new(gate.unwrap_or_default()),
            slots: Semaphore::new(AT_ONCE),
            calls: AtomicU32::new(0),
            start: options.now,
            started,
            deadline: started + options.time_limit,
        };
        (client, why)
    }

    fn now(&self) -> OffsetDateTime {
        // Whole seconds: nobody needs more, and the times stay readable.
        self.start + Duration::from_secs(self.started.elapsed().as_secs())
    }

    pub async fn rate(&self) -> (Gate, u32) {
        self.learn().await;
        let gate = self.gate.lock().await.clone();
        (gate, self.calls.load(Ordering::Relaxed))
    }

    /// Another process may have been told to wait since this one started.
    async fn learn(&self) {
        if let Some(cache) = self.cache.clone()
            && let Some(kept) = blocking(move || cache.read::<Gate>(RATE_FILE))
                .await
                .flatten()
        {
            self.gate.lock().await.absorb(&kept, self.now());
        }
    }

    /// `version` marks an answer that can never change while the version stays the same.
    async fn fetch<V: DeserializeOwned>(
        &self,
        path: &str,
        version: Option<u64>,
        shrink: Shrink,
        budget: &AtomicU32,
    ) -> Result<Got<V>, Error> {
        let mut key = format!("{}{path}", self.transport.base());
        if let Some(version) = version {
            key = format!("{key}#{version}");
        }
        let old = self.load(&key).await.and_then(|entry| {
            let value = serde_json::from_str::<V>(&entry.body).ok()?;
            Some((entry, value))
        });
        let got = |entry: Entry, value, old| Got {
            value,
            link: entry.link,
            as_of: entry.fetched_at,
            old,
        };
        let old = match old {
            Some((entry, value)) => {
                let age = (self.now() - entry.fetched_at).whole_seconds();
                if version.is_some() || (0..entry.max_age).contains(&age) {
                    return Ok(got(entry, value, None));
                }
                if !T::SIGNED_IN && (0..SAVING_SECONDS).contains(&age) {
                    return Ok(got(entry, value, Some(Kept::Saving)));
                }
                Some((entry, value))
            }
            None => None,
        };
        let etag = old.as_ref().and_then(|(entry, _)| entry.etag.clone());
        let answer = self.call(path, etag.as_deref(), budget).await;
        let fresh = answer.and_then(|mut answer| {
            if answer.status == 304 {
                return Ok((answer, None));
            }
            let body = shrink(std::mem::take(&mut answer.body)).ok_or(Error::Malformed)?;
            let value = serde_json::from_str::<V>(&body).map_err(|_| Error::Malformed)?;
            Ok((answer, Some((body, value))))
        });
        match (fresh, old) {
            (Ok((answer, Some((body, value)))), _) => {
                let entry = Entry {
                    key,
                    etag: answer.header("etag").filter(|e| is_etag(e)).map(Into::into),
                    link: answer.header("link").map(Into::into),
                    max_age: max_age(&answer),
                    fetched_at: self.now(),
                    body,
                };
                self.save(&entry).await;
                Ok(got(entry, value, None))
            }
            (Ok((answer, None)), Some((mut entry, value))) => {
                entry.fetched_at = self.now();
                entry.max_age = max_age(&answer);
                self.save(&entry).await;
                Ok(got(entry, value, None))
            }
            (Ok((_, None)), None) => Err(Error::Malformed),
            (Err(err), Some((entry, value))) if err.keeps_old() => {
                Ok(got(entry, value, Some(Kept::Failed(err))))
            }
            (Err(err), _) => {
                if !err.keeps_old() {
                    self.remove(key).await;
                }
                Err(err)
            }
        }
    }

    /// One GET, if there is a call left for this part, a free slot, time, and GitHub's permission.
    async fn call(
        &self,
        path: &str,
        etag: Option<&str>,
        budget: &AtomicU32,
    ) -> Result<Response, Error> {
        let slot = timeout_at(self.deadline, self.slots.acquire()).await;
        let _slot = slot
            .map_err(|_| Error::Budget)?
            .map_err(|_| Error::Budget)?;
        if Instant::now() >= self.deadline {
            return Err(Error::Budget);
        }
        let reserve = if T::SIGNED_IN { RESERVE } else { 0 };
        self.learn().await;
        {
            let mut gate = self.gate.lock().await;
            if let Some(until) = gate.closed_until(self.now(), reserve) {
                return Err(Error::Limited(until));
            }
            budget
                .try_update(Ordering::Relaxed, Ordering::Relaxed, |n| n.checked_sub(1))
                .map_err(|_| Error::Budget)?;
            gate.in_flight += 1;
        }
        self.calls.fetch_add(1, Ordering::Relaxed);
        let limit = self.deadline.min(Instant::now() + CALL_LIMIT);
        let answer = timeout_at(limit, self.transport.get(path, etag)).await;
        let now = self.now();
        let (answer, said) = {
            // In one step: between the two, a call that ended would count as one that is left.
            let mut gate = self.gate.lock().await;
            gate.in_flight -= 1;
            let answer = answer.map_err(|_| Error::TimedOut)??;
            let said = Gate::of(&answer, now);
            gate.absorb(&said, now);
            (answer, said)
        };
        let blocked_until = said.blocked_until;
        if let Some(cache) = self.cache.clone() {
            // Merged into what is there, so it does not matter which process or answer comes last.
            blocking(move || {
                cache.update(RATE_FILE, |kept: Option<Gate>| {
                    let mut gate = kept.unwrap_or_default();
                    gate.absorb(&said, now);
                    gate
                });
            })
            .await;
        }
        match answer.status {
            200 | 304 => Ok(answer),
            401 => Err(Error::SignIn),
            403 | 429 => Err(blocked_until.map_or(Error::Denied, Error::Limited)),
            404 | 410 | 451 => Err(Error::NotFound),
            409 => Err(Error::Empty),
            other => Err(Error::Status(other)),
        }
    }

    /// The part of one of GitHub's own links after its address, if it leads to a repository there.
    fn local<'a>(&self, link: &'a str) -> Option<&'a str> {
        let path = link.strip_prefix(self.transport.base())?;
        let known = path.starts_with("repos/") || path.starts_with("repositories/");
        // "/../" could climb out; the three dots of a comparison cannot.
        let climbs = path
            .split(['/', '?'])
            .any(|part| matches!(part, "." | ".."))
            || path.to_ascii_lowercase().contains("%2e");
        let plain = path
            .bytes()
            .all(|b| b.is_ascii_graphic() && !matches!(b, b'{' | b'}' | b'\\' | b'#'));
        (known && plain && !climbs).then_some(path)
    }

    async fn load(&self, key: &str) -> Option<Entry> {
        let (cache, key) = (self.cache.clone()?, key.to_string());
        blocking(move || cache.load(&key)).await.flatten()
    }

    async fn save(&self, entry: &Entry) {
        if let Some(cache) = self.cache.clone() {
            let entry = entry.clone();
            blocking(move || cache.save(&entry)).await;
        }
    }

    async fn remove(&self, key: String) {
        if let Some(cache) = self.cache.clone() {
            blocking(move || cache.remove(&key)).await;
        }
    }
}

async fn blocking<V: Send + 'static>(work: impl FnOnce() -> V + Send + 'static) -> Option<V> {
    tokio::task::spawn_blocking(work).await.ok()
}

/// It goes back out as a header, so only what a header may hold.
fn is_etag(raw: &str) -> bool {
    raw.len() <= 200 && raw.ends_with('"') && raw.bytes().all(|b| b.is_ascii_graphic())
}

fn max_age(response: &Response) -> i64 {
    response
        .header("cache-control")
        .and_then(|raw| {
            raw.split(',')
                .find_map(|part| part.trim().strip_prefix("max-age="))
        })
        .and_then(|raw| raw.parse::<i64>().ok())
        .map_or(0, |seconds| seconds.clamp(0, MAX_FRESH_SECONDS))
}

/// The address of one relation in a `Link` header.
fn link_to<'a>(header: &'a str, relation: &str) -> Option<&'a str> {
    let want = format!("rel=\"{relation}\"");
    header.split('<').skip(1).find_map(|part| {
        let (address, rest) = part.split_once('>')?;
        rest.split([';', ','])
            .any(|p| p.trim() == want)
            .then_some(address)
    })
}

/// An answer that holds a list, bare or inside an object.
pub(crate) trait Page: DeserializeOwned {
    type Item;
    fn items(self) -> Vec<Self::Item>;
}

impl<V: DeserializeOwned> Page for Vec<V> {
    type Item = V;
    fn items(self) -> Vec<V> {
        self
    }
}

pub(crate) struct Pages<V> {
    pub items: Vec<V>,
    /// Why there is more than this, or `None` if this is all.
    pub cut: Option<String>,
}

#[derive(Default)]
struct Seen {
    as_of: Option<OffsetDateTime>,
    old: Option<Kept>,
    missed: BTreeMap<&'static str, (u32, String)>,
}

/// Reads one part of one repository, and remembers how sure the pieces were.
pub(crate) struct Reader<'c, T> {
    client: &'c Client<T>,
    pub repo: &'c Repo,
    calls: AtomicU32,
    seen: Mutex<Seen>,
}

impl<'c, T: Transport> Reader<'c, T> {
    pub fn new(client: &'c Client<T>, repo: &'c Repo, calls: u32) -> Self {
        Self {
            client,
            repo,
            calls: AtomicU32::new(calls),
            seen: Mutex::default(),
        }
    }

    /// Sets calls aside for later, at most half of what is there. Give the number back to `release`.
    pub fn hold(&self, calls: u32) -> u32 {
        let calls = calls.min(self.calls.load(Ordering::Relaxed) / 2);
        self.calls.fetch_sub(calls, Ordering::Relaxed);
        calls
    }

    pub fn release(&self, calls: u32) {
        self.calls.fetch_add(calls, Ordering::Relaxed);
    }

    async fn ask<V: DeserializeOwned>(&self, path: &str) -> Result<Got<V>, Error> {
        let got = self.client.fetch(path, None, as_it_is, &self.calls).await?;
        let mut seen = self.seen.lock().await;
        seen.as_of = Some(seen.as_of.map_or(got.as_of, |old| old.min(got.as_of)));
        // A failure is worth more words than a pause we chose ourselves.
        if got.old.is_some() && !matches!(seen.old, Some(Kept::Failed(_))) {
            seen.old.clone_from(&got.old);
        }
        Ok(got)
    }

    /// `path` starts after `repos/owner/name`.
    pub async fn get<V: DeserializeOwned>(&self, path: &str) -> Result<V, Error> {
        let path = format!("repos/{}{path}", self.repo);
        Ok(self.ask(&path).await?.value)
    }

    /// Follows GitHub's own `next` links. A page that fails after the first one keeps what is there.
    pub async fn pages<P: Page>(&self, path: &str, most: u32) -> Result<Pages<P::Item>, Error> {
        self.follow::<P>(path, most, None).await
    }

    /// Like `pages`, for a list that can never change while `version` stays the same. It is asked
    /// for once, only what is needed is kept, and it is as good as new.
    pub async fn settled<P: Page + Serialize>(
        &self,
        path: &str,
        version: u64,
        most: u32,
    ) -> Result<Pages<P::Item>, Error> {
        self.follow::<P>(path, most, Some((version, only_known::<P>)))
            .await
    }

    /// What `find` picks from a text that can never change. The text itself is not kept.
    pub async fn picked(&self, path: &str, find: Shrink) -> Result<Vec<Text>, Error> {
        let path = format!("repos/{}{path}", self.repo);
        let got = self.client.fetch(&path, Some(0), find, &self.calls).await?;
        Ok(got.value)
    }

    async fn follow<P: Page>(
        &self,
        path: &str,
        most: u32,
        settled: Option<(u64, Shrink)>,
    ) -> Result<Pages<P::Item>, Error> {
        let mut path = format!("repos/{}{path}", self.repo);
        let mut items = Vec::new();
        for page in 1.. {
            let got = match settled {
                None => self.ask::<P>(&path).await,
                Some((version, shrink)) => {
                    let client = self.client;
                    client
                        .fetch(&path, Some(version), shrink, &self.calls)
                        .await
                }
            };
            let got = match got {
                Ok(got) => got,
                Err(err) if page > 1 => {
                    let cut = Some(format!("page {page} is missing: {err}"));
                    return Ok(Pages { items, cut });
                }
                Err(err) => return Err(err),
            };
            items.extend(got.value.items());
            let Some(next) = got.link.as_deref().and_then(|l| link_to(l, "next")) else {
                break;
            };
            if page == most {
                let cut = Some(format!("only the first {} were read", items.len()));
                return Ok(Pages { items, cut });
            }
            let Some(next) = self.client.local(next) else {
                let cut = Some("the link to the next page leads elsewhere".to_string());
                return Ok(Pages { items, cut });
            };
            path = next.to_string();
        }
        Ok(Pages { items, cut: None })
    }

    /// How many entries a list has, from the number of its last page with one entry each.
    pub async fn count(&self, path: &str) -> Result<u64, Error> {
        let path = format!("repos/{}{path}&per_page=1", self.repo);
        let got = self.ask::<Vec<serde::de::IgnoredAny>>(&path).await?;
        let Some(link) = got.link else {
            return Ok(got.value.len() as u64);
        };
        link_to(&link, "last")
            .and_then(|last| {
                let query = last.split_once('?')?.1;
                let page = query.split('&').find_map(|p| p.strip_prefix("page="))?;
                page.parse().ok()
            })
            .ok_or(Error::Malformed)
    }

    /// Notes a detail that stays unknown while the rest of the part is fine, and why.
    pub async fn miss(&self, what: &'static str, why: impl fmt::Display) {
        let mut seen = self.seen.lock().await;
        let entry = seen.missed.entry(what).or_default();
        *entry = (entry.0 + 1, why.to_string());
    }

    pub async fn source(&self, failed: Option<&Error>) -> Source {
        if let Some(err) = failed {
            return Source::unknown(err.to_string());
        }
        let seen = self.seen.lock().await;
        let mut reasons = Vec::new();
        if let Some(why) = &seen.old {
            reasons.push(format!("a kept copy is shown: {why}"));
        }
        for (what, (count, why)) in &seen.missed {
            reasons.push(format!("unknown for {count}: {what} ({why})"));
        }
        Source {
            state: if seen.old.is_some() {
                State::Stale
            } else {
                State::Live
            },
            as_of: seen.as_of,
            reason: (!reasons.is_empty()).then(|| reasons.join("; ")),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use time::macros::datetime;

    const NOW: OffsetDateTime = datetime!(2026-12-25 12:00 UTC);

    fn answer(status: u16, headers: &[(&str, &str)], body: &str) -> Response {
        let own = |(key, value): &(&str, &str)| ((*key).to_string(), (*value).to_string());
        Response {
            status,
            headers: headers.iter().map(own).collect(),
            body: body.into(),
        }
    }

    fn wait_after(status: u16, headers: &[(&str, &str)], body: &str) -> Option<i64> {
        let mut gate = Gate::default();
        gate.absorb(&Gate::of(&answer(status, headers, body), NOW), NOW);
        let until = gate.closed_until(NOW, 0)?;
        Some((until - NOW).whole_seconds())
    }

    #[test]
    fn every_kind_of_limit_answer_closes_the_gate() {
        let reset = (NOW.unix_timestamp() + 900).to_string();
        let past = (NOW.unix_timestamp() - 900).to_string();
        let used_up = [
            ("x-ratelimit-remaining", "0"),
            ("x-ratelimit-reset", &*reset),
        ];
        assert_eq!(wait_after(403, &used_up, ""), Some(900));
        assert_eq!(wait_after(200, &used_up, ""), Some(900));
        assert_eq!(wait_after(429, &[("retry-after", "30")], ""), Some(30));
        assert_eq!(wait_after(403, &[("retry-after", "7")], ""), Some(7));
        assert_eq!(wait_after(503, &[("retry-after", "7")], ""), Some(7));
        let date = [("retry-after", "Fri, 25 Dec 2026 12:02:00 GMT")];
        assert_eq!(wait_after(429, &date, ""), Some(120));
        assert_eq!(wait_after(429, &[("retry-after", "soon")], ""), Some(60));
        let secondary = "{\"message\":\"You have exceeded a secondary rate limit\"}";
        assert_eq!(wait_after(403, &[], secondary), Some(60));
        // A clock that runs ahead must not lead to a storm of calls.
        let skewed = [
            ("x-ratelimit-remaining", "0"),
            ("x-ratelimit-reset", &*past),
        ];
        assert_eq!(wait_after(403, &skewed, ""), Some(60));
        let huge = [("retry-after", "9223372036854775807")];
        assert_eq!(wait_after(429, &huge, ""), Some(MAX_PAUSE_SECONDS));
        // No permission is not a limit.
        assert_eq!(
            wait_after(403, &[("x-ratelimit-remaining", "9")], "{}"),
            None
        );
        assert_eq!(wait_after(500, &[], ""), None);
    }

    #[test]
    fn answers_out_of_order_keep_the_lowest_count() {
        let mut gate = Gate::default();
        let reset = (NOW.unix_timestamp() + 900).to_string();
        for left in ["12", "10", "11"] {
            let headers = [
                ("x-ratelimit-remaining", left),
                ("x-ratelimit-reset", &*reset),
            ];
            gate.absorb(&Gate::of(&answer(200, &headers, ""), NOW), NOW);
        }
        assert_eq!(gate.left, Some(10));
        assert!(gate.closed_until(NOW, 9).is_none());
        gate.in_flight = 1;
        assert!(gate.closed_until(NOW, 9).is_some(), "a running call counts");
        let next = (NOW.unix_timestamp() + 4500).to_string();
        let headers = [
            ("x-ratelimit-remaining", "59"),
            ("x-ratelimit-reset", &*next),
        ];
        gate.absorb(&Gate::of(&answer(200, &headers, ""), NOW), NOW);
        assert_eq!(gate.left, Some(59));
    }

    #[test]
    fn notes_of_two_processes_can_be_merged_in_any_order() {
        let at = |minutes| Some(NOW + time::Duration::minutes(minutes));
        let gate = |left, resets_at, as_of, blocked_until| Gate {
            limit: Some(60),
            left: Some(left),
            resets_at,
            blocked_until,
            as_of,
            in_flight: 0,
        };
        let notes = [
            gate(3, at(30), at(-2), at(10)),
            gate(40, at(30), at(-1), None),
            gate(55, at(-5), at(0), at(2)),
        ];
        for order in [
            [0, 1, 2],
            [0, 2, 1],
            [1, 0, 2],
            [1, 2, 0],
            [2, 0, 1],
            [2, 1, 0],
        ] {
            let mut all = Gate::default();
            for n in order {
                all.absorb(&notes[n], NOW);
            }
            assert_eq!(
                all.left,
                Some(3),
                "{order:?}: an hour that is over says nothing"
            );
            assert_eq!(all.resets_at, at(30));
            assert_eq!(all.blocked_until, at(10), "a pause is never made shorter");
        }
    }

    #[test]
    fn links_are_found_by_their_relation() {
        let header = "<https://x/a?page=2,3>; rel=\"next\", <https://x/a?page=9>; rel=\"last\"";
        assert_eq!(link_to(header, "next"), Some("https://x/a?page=2,3"));
        assert_eq!(link_to(header, "last"), Some("https://x/a?page=9"));
        assert_eq!(link_to(header, "prev"), None);
        assert_eq!(link_to("nonsense", "next"), None);
    }
}
