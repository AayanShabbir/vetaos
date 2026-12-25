//! `GET /v1/runs/{id}/autopsy`, `GET /v1/tools/{id}/forecast` and `GET /v1/since`.
use std::collections::{BTreeSet, HashMap};
use std::sync::Arc;
use std::time::Duration;

use axum::Json;
use axum::extract::rejection::QueryRejection;
use axum::extract::{Path, Query, State as Shared};
use axum::http::{StatusCode, header};
use futures_util::StreamExt;
use serde::Deserialize;
use serde_json::Value;
use tokio::time::{Instant, timeout, timeout_at};
use veta_analyze::{Event, Instant as Moment, LastSeen, Payload, RequestRow, Run, UsageSample};

use super::{bad_query, blocking, place};
use crate::actions::{get, is_id};
use crate::engine::{Call, Trouble, contains};
use crate::error::Refusal;
use crate::hub::{Happened, Mark, Past};
use crate::wire::{RunAutopsy, RunState, SinceAnswer, ToolForecast, Topic, UsageUnit, V};
use crate::{App, now};

const COUNT_TIME: Duration = Duration::from_secs(10);
/// To find the request of a run and to read all its events.
const READ_TIME: Duration = Duration::from_secs(15);
/// The engine sends all that is there at once. After this much silence it waits for something new.
const QUIET: Duration = Duration::from_millis(1500);
const MAX_STORY: usize = 16 * 1024 * 1024;
const LOOKED_AT_ONCE: usize = 8;
const DAYS: u32 = 60;
const DAY: i64 = 86_400_000_000;

/// All that the engine says about one run.
pub struct Story {
    pub request_id: String,
    pub run: Run,
    pub events: Vec<Event>,
    /// False: the request still works, or the stream was cut.
    pub complete: bool,
}

#[derive(Deserialize)]
struct Detail {
    request_id: String,
    state: Value,
    runs: Vec<Value>,
}

impl Detail {
    fn take(self, run_id: &str) -> Option<(String, Run)> {
        let has_id = |run: &Value| run.get("run_id").and_then(Value::as_str) == Some(run_id);
        let mut run = self.runs.into_iter().find(has_id)?;
        run["request_state"] = self.state;
        let run = serde_json::from_value(run).ok()?;
        Some((self.request_id, run))
    }
}

fn run_unknown() -> Refusal {
    Refusal::new(
        StatusCode::NOT_FOUND,
        "run_not_found",
        "None of the newest 100 requests has such a run. A run without a request has no events here.",
    )
}

async fn detail(app: &App, request_id: &str) -> Result<Detail, Refusal> {
    get(&app.engine, &format!("/engine/v1/requests/{request_id}")).await
}

/// The engine names the request of a run only the other way round.
async fn find(app: &App, run_id: &str) -> Result<(String, Run), Refusal> {
    if let Some(request_id) = app.requests_of_runs.get(run_id) {
        return detail(app, &request_id)
            .await?
            .take(run_id)
            .ok_or_else(run_unknown);
    }
    #[derive(Deserialize)]
    struct Page {
        requests: Vec<Row>,
    }
    #[derive(Deserialize)]
    struct Row {
        request_id: String,
    }
    let page: Page = get(&app.engine, "/engine/v1/requests?limit=100").await?;
    let ids = page.requests.into_iter().map(|row| row.request_id);
    let looks = futures_util::stream::iter(ids.filter(|id| is_id(id)))
        .map(async |id| detail(app, &id).await)
        .buffered(LOOKED_AT_ONCE);
    let mut looks = std::pin::pin!(looks);
    let mut failed = None;
    while let Some(look) = looks.next().await {
        match look {
            Ok(detail) => {
                if let Some((request_id, run)) = detail.take(run_id) {
                    app.requests_of_runs.learn(run_id, &request_id);
                    return Ok((request_id, run));
                }
            }
            Err(refusal) => failed = Some(refusal),
        }
    }
    // "Not found" would be wrong when one of them could not be read.
    Err(failed.unwrap_or_else(run_unknown))
}

/// Every message of the stream so far, as bytes, and the engine's token to look for.
async fn messages(
    app: &App,
    request_id: &str,
    end: Instant,
) -> Result<(Vec<u8>, crate::secret::Secret), Refusal> {
    let late = |_| Refusal::from(Trouble::TimedOut);
    let path = format!("/engine/v1/requests/{request_id}/stream");
    let mut call = Call::get(&path);
    call.accept = "text/event-stream";
    let sent = timeout_at(end, app.engine.send(call)).await;
    let (mut response, token) = sent.map_err(late)??;
    let kind = response.headers().get(header::CONTENT_TYPE);
    let events = kind.is_some_and(|kind| kind.as_bytes().starts_with(b"text/event-stream"));
    if response.status() != StatusCode::OK || !events {
        let whole = timeout_at(end, crate::engine::read(response, &token)).await;
        let whole = whole.map_err(late)??;
        return Err(if whole.status.as_u16() < 400 {
            Refusal::new(
                StatusCode::BAD_GATEWAY,
                "engine_answer_malformed",
                "The engine's answer cannot be understood.",
            )
        } else {
            whole.refusal()
        });
    }
    let mut held = Vec::new();
    loop {
        match timeout(QUIET, timeout_at(end, response.chunk())).await {
            Ok(Ok(Ok(Some(chunk)))) => {
                if held.len() + chunk.len() > MAX_STORY {
                    return Err(Trouble::TooLarge.into());
                }
                held.extend_from_slice(&chunk);
            }
            Ok(Ok(Ok(None))) | Err(_) => return Ok((held, token)),
            Ok(Ok(Err(_))) => return Err(Trouble::Broken.into()),
            Ok(Err(_)) => return Err(Trouble::TimedOut.into()),
        }
    }
}

/// What the run did, from its first event on. Also what Veta's tools read.
pub async fn with_story<T: Send + 'static>(
    app: &App,
    run_id: &str,
    work: impl FnOnce(&Story) -> T + Send + 'static,
) -> Result<T, Refusal> {
    if !is_id(run_id) {
        return Err(run_unknown());
    }
    let end = Instant::now() + READ_TIME;
    // Held from here on: what is read stays in memory until it is counted.
    let place = place(app).await?;
    let (request_id, run) = timeout_at(end, find(app, run_id))
        .await
        .map_err(|_| Refusal::from(Trouble::TimedOut))??;
    let (text, token) = messages(app, &request_id, end).await?;
    let count = move || {
        if contains(&text, token.expose().as_bytes()) {
            return Err(Refusal::from(Trouble::Leak));
        }
        let (events, complete) = parse(&text, &run.run_id);
        Ok(work(&Story {
            request_id,
            run,
            events,
            complete,
        }))
    };
    blocking(place, COUNT_TIME, count).await?
}

/// The events of one run, and whether the engine said that this was all.
fn parse(text: &[u8], run_id: &str) -> (Vec<Event>, bool) {
    let text = String::from_utf8_lossy(text);
    let mut events = Vec::new();
    let mut complete = false;
    for message in text.split("\n\n") {
        let field = |name: &str| message.lines().find_map(|line| line.strip_prefix(name));
        match field("event: ") {
            Some("end") => complete = true,
            Some("event") => {
                let event =
                    field("data: ").and_then(|data| serde_json::from_str::<Event>(data).ok());
                events.extend(event.filter(|event| event.run_id == run_id));
            }
            _ => {}
        }
    }
    (events, complete)
}

pub async fn autopsy(
    Shared(app): Shared<Arc<App>>,
    Path(run_id): Path<String>,
) -> Result<Json<RunAutopsy>, Refusal> {
    read_autopsy(&app, &run_id).await.map(Json)
}

pub async fn read_autopsy(app: &App, run_id: &str) -> Result<RunAutopsy, Refusal> {
    with_story(app, run_id, |story| {
        let found = veta_analyze::autopsy(&story.run, &story.events);
        RunAutopsy {
            v: V,
            at: now(),
            request_id: story.request_id.clone(),
            complete: story.complete,
            fingerprint: veta_analyze::fingerprint(&found),
            autopsy: serde_json::to_value(found).unwrap_or_default(),
        }
    })
    .await
}

#[derive(Deserialize)]
struct Daily {
    from: String,
    to: String,
    totals: Vec<DayTotal>,
}

#[derive(Deserialize)]
struct DayTotal {
    day: String,
    harness: String,
    runs: u64,
    tokens_in: Total,
    tokens_out: Total,
    cost_usd: Total,
}

#[derive(Deserialize)]
struct Total {
    known: Option<f64>,
    unknown_runs: u64,
}

impl DayTotal {
    /// The known use, and how many runs did not say theirs.
    fn used(&self, unit: UsageUnit) -> (f64, u64) {
        let known = |total: &Total| total.known.unwrap_or(0.0);
        match unit {
            UsageUnit::Runs => (self.runs as f64, 0),
            UsageUnit::CostUsd => (known(&self.cost_usd), self.cost_usd.unknown_runs),
            UsageUnit::Tokens => (
                known(&self.tokens_in) + known(&self.tokens_out),
                self.tokens_in
                    .unknown_runs
                    .max(self.tokens_out.unknown_runs),
            ),
        }
    }
}

fn midnight(day: &str) -> Option<i64> {
    Some(Moment::parse(&format!("{day}T00:00:00Z"))?.micros())
}

pub async fn forecast(
    Shared(app): Shared<Arc<App>>,
    Path(tool): Path<String>,
) -> Result<Json<ToolForecast>, Refusal> {
    read_forecast(&app, &tool).await.map(Json)
}

pub async fn read_forecast(app: &App, tool: &str) -> Result<ToolForecast, Refusal> {
    let known = is_id(tool) && {
        let tools = app.hub.snapshot(Topic::Tools).items;
        // Without the list of tools nobody can say that it does not exist.
        tools.is_none_or(|tools| tools.iter().any(|item| item.id() == tool))
    };
    if !known {
        return Err(Refusal::new(
            StatusCode::NOT_FOUND,
            "tool_not_found",
            "The engine has no such tool.",
        ));
    }
    let daily: Daily = get(&app.engine, &format!("/engine/v1/usage/daily?days={DAYS}")).await?;
    let limit = app.config.usage_limits.iter().find(|l| l.tool == tool);
    let unit = limit.map_or(UsageUnit::default(), |limit| limit.unit);
    let malformed = || {
        Refusal::new(
            StatusCode::BAD_GATEWAY,
            "engine_answer_malformed",
            "The engine's answer cannot be understood.",
        )
    };
    let at = now();
    let time = Moment::parse(&at).ok_or_else(malformed)?.micros();
    let first = midnight(&daily.from).ok_or_else(malformed)?;
    let last = midnight(&daily.to).ok_or_else(malformed)?.min(time);
    // The last reset that has passed, and the next one.
    let resets = limit.and_then(|limit| {
        // Checked with the config.
        let any = humantime::parse_rfc3339(&limit.reset).ok()?;
        let any = Moment::parse(&humantime::format_rfc3339_micros(any).to_string())?.micros();
        let every = i64::from(limit.every_days) * DAY;
        let passed = any + (time - any).div_euclid(every) * every;
        Some((passed, Moment::from_micros(passed + every)?))
    });
    let mut days: HashMap<i64, f64> = HashMap::new();
    let mut unknown_runs = 0;
    let start = resets.map_or(first, |(passed, _)| passed.max(first));
    for total in daily.totals.iter().filter(|total| total.harness == tool) {
        let day = midnight(&total.day).ok_or_else(malformed)?;
        // The engine tells days only, so the day of the reset counts as after it.
        if day + DAY > start {
            let (used, unknown) = total.used(unit);
            *days.entry(day).or_default() += used;
            unknown_runs += unknown;
        }
    }
    let mut used = 0.0;
    let mut samples = Vec::new();
    let mut sample = |at: i64, used: f64| {
        let at = Moment::from_micros(at);
        samples.extend(at.map(|at| UsageSample {
            at,
            used: Some(used),
        }));
    };
    sample(start, 0.0);
    let mut day = first;
    while day <= last {
        if day + DAY > start {
            // A day without a run has no line.
            used += days.get(&day).copied().unwrap_or(0.0);
            sample((day + DAY).min(time), used);
        }
        day += DAY;
    }
    let reset = resets.map(|(_, next)| next);
    let found = veta_analyze::forecast(&samples, limit.map(|limit| limit.limit), reset);
    Ok(ToolForecast {
        v: V,
        at,
        tool: tool.into(),
        unit,
        limit: limit.map(|limit| limit.limit),
        resets_at: reset.map(|reset| reset.to_string()),
        unknown_runs,
        forecast: found.and_then(|found| serde_json::to_value(found).ok()),
    })
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct From {
    topic: String,
    seq: u64,
}

pub async fn since(
    Shared(app): Shared<Arc<App>>,
    from: Result<Query<From>, QueryRejection>,
) -> Result<Json<SinceAnswer>, Refusal> {
    let bad = || {
        bad_query("Use ?topic= with the name of a topic and ?seq= with the last number you have.")
    };
    let Query(from) = from.map_err(|_| bad())?;
    let topic = Topic::parse(&from.topic).ok_or_else(bad)?;
    read_since(&app, topic, from.seq).await.map(Json)
}

pub async fn read_since(app: &App, topic: Topic, after: u64) -> Result<SinceAnswer, Refusal> {
    let requests = async {
        // Only this names the requests that wait for the owner. Without it they are unknown.
        #[derive(Deserialize)]
        struct Page {
            requests: Vec<RequestRow>,
        }
        let read = get::<Page>(&app.engine, "/engine/v1/requests?limit=100");
        match topic {
            Topic::Runs => read.await.ok().map(|page| page.requests),
            _ => None,
        }
    };
    let requests = requests.await;
    // Taken after that, so nothing is in the answer that its `seq` leaves out.
    let past = app.hub.past(topic);
    if after > past.seq {
        return Err(bad_query("This number was not given out yet."));
    }
    let work = move || compare(topic, after, &past, requests.as_deref());
    blocking(place(app).await?, COUNT_TIME, work).await
}

fn compare(topic: Topic, after: u64, past: &Past, requests: Option<&[RequestRow]>) -> SinceAnswer {
    let (mut changed, mut removed) = (BTreeSet::new(), BTreeSet::new());
    let mut events = Vec::new();
    let mut read = HashMap::new();
    for (seq, mark) in &past.marks {
        let is_new = *seq > after;
        match &**mark {
            Mark::Put(id) if is_new => {
                removed.remove(id);
                changed.insert(id.clone());
            }
            Mark::Remove(id) if is_new => {
                changed.remove(id);
                removed.insert(id.clone());
            }
            Mark::Event(event) => {
                if !is_new {
                    read.insert(event.run_id.clone(), event.run_seq);
                }
                events.extend(as_event(event));
            }
            _ => {}
        }
    }
    let runs = (topic == Topic::Runs).then(|| {
        let read = LastSeen::Cursor(read);
        let found = veta_analyze::since_with_requests(&read, &events, requests);
        serde_json::to_value(found).unwrap_or_default()
    });
    SinceAnswer {
        v: V,
        at: now(),
        topic,
        seq: past.seq,
        complete: after >= past.floor,
        changed: changed.into_iter().collect(),
        removed: removed.into_iter().collect(),
        runs,
    }
}

fn as_event(event: &Happened) -> Option<Event> {
    use veta_analyze::RunState as Theirs;
    Some(Event {
        run_id: event.run_id.clone(),
        seq: event.run_seq,
        kind: event.kind.clone(),
        state: Some(match event.state {
            RunState::Queued => Theirs::Queued,
            RunState::Running => Theirs::Running,
            RunState::Stopping => Theirs::Stopping,
            RunState::Succeeded => Theirs::Succeeded,
            RunState::Failed => Theirs::Failed,
            RunState::Cancelled => Theirs::Cancelled,
            RunState::Unknown => Theirs::Unknown,
        }),
        at: Moment::parse(&event.at)?,
        payload: Some(Payload {
            data: None,
            error: event.error.clone(),
            code: event.code.clone(),
            exit_code: event.exit_code,
        }),
    })
}
