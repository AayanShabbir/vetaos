//! Follows the engine's event stream of every request at work. The lists are read only now and then, so
//! a run that starts and ends in between would show only its end. Here every change of state arrives.
use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use axum::http::{StatusCode, header};
use serde::Deserialize;
use tokio::task::JoinSet;

use crate::App;
use crate::actions::is_id;
use crate::engine::{Call, contains};
use crate::hub::Happened;
use crate::wire::RunState;

const MAX_FOLLOWED: usize = 16;
/// The engine says something at least every 15 seconds.
const QUIET: Duration = Duration::from_secs(60);
/// One message. The engine's own limit for an event is 8 KiB.
const MAX_MESSAGE: usize = 256 * 1024;
/// The codes of the engine and the runner are short words.
const MAX_CODE: usize = 200;
/// The engine's limit for a cursor.
const MAX_CURSOR: usize = 4000;

/// What the list says about a request.
#[derive(Deserialize)]
pub struct Row {
    request_id: String,
    state: String,
    runs_used: Option<u64>,
    run_states: Option<Vec<String>>,
}

impl Row {
    fn is_at_work(&self) -> bool {
        let mut runs = self.run_states.iter().flatten();
        matches!(self.state.as_str(), "active" | "checking")
            || runs.any(|run| matches!(run.as_str(), "queued" | "running" | "stopping"))
    }

    fn mark(&self) -> Mark {
        (self.state.clone(), self.runs_used, self.run_states.clone())
    }
}

/// When this is another one, something happened since the last look.
type Mark = (String, Option<u64>, Option<Vec<String>>);

#[derive(Default)]
struct Known {
    mark: Option<Mark>,
    /// The id of the last event that was passed on. The engine goes on after it.
    cursor: Option<String>,
}

#[derive(Default)]
pub struct Followers {
    /// Each ends with its request, its cursor, and whether the engine said that this was all.
    /// All are cut when this is dropped.
    tasks: JoinSet<(String, Option<String>, bool)>,
    busy: HashSet<String>,
    known: HashMap<String, Known>,
    began: bool,
}

impl Followers {
    pub fn update(&mut self, app: &Arc<App>, rows: &[Row]) {
        while let Some(ended) = self.tasks.try_join_next() {
            if let Ok((id, cursor, complete)) = ended {
                self.busy.remove(&id);
                let known = self.known.entry(id).or_default();
                known.cursor = cursor;
                if !complete {
                    // The rest is still to be read, whatever the list says by then.
                    known.mark = None;
                }
            }
        }
        let listed: HashSet<&str> = rows.iter().map(|row| row.request_id.as_str()).collect();
        let busy = &self.busy;
        self.known
            .retain(|id, _| busy.contains(id) || listed.contains(id.as_str()));
        for row in rows {
            let id = &row.request_id;
            // A draft has no runs.
            if row.state == "draft" || !is_id(id) || self.busy.contains(id) {
                continue;
            }
            let known = self.known.entry(id.clone()).or_default();
            let mark = Some(row.mark());
            // What had ended before this start is history, not news.
            let is_news = self.began && known.mark != mark;
            if !row.is_at_work() && !is_news {
                known.mark = mark;
                continue;
            }
            if self.busy.len() == MAX_FOLLOWED {
                // Its mark stays old, so it is news again next time.
                continue;
            }
            known.mark = mark;
            self.busy.insert(id.clone());
            let (app, id, cursor) = (app.clone(), id.clone(), known.cursor.clone());
            self.tasks.spawn(async move {
                let mut cursor = cursor;
                let complete = follow(&app, &id, &mut cursor).await;
                (id, cursor, complete)
            });
        }
        self.began = true;
    }
}

#[derive(Deserialize)]
struct Event {
    run_id: String,
    seq: u64,
    #[serde(rename = "type")]
    kind: String,
    state: Option<RunState>,
    at: String,
    payload: Option<serde_json::Value>,
}

/// Which request a run belongs to. The engine's list of runs does not say it.
#[derive(Default)]
pub struct RequestsOfRuns(Mutex<(HashMap<String, String>, VecDeque<String>)>);

const MAX_KNOWN_RUNS: usize = 5000;

impl RequestsOfRuns {
    pub fn learn(&self, run_id: &str, request_id: &str) {
        let mut guard = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        let (known, order) = &mut *guard;
        if known.contains_key(run_id) {
            return;
        }
        if order.len() == MAX_KNOWN_RUNS
            && let Some(oldest) = order.pop_front()
        {
            known.remove(&oldest);
        }
        known.insert(run_id.into(), request_id.into());
        order.push_back(run_id.into());
    }

    #[cfg(feature = "analyze")]
    pub fn get(&self, run_id: &str) -> Option<String> {
        let guard = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        guard.0.get(run_id).cloned()
    }
}

/// Until the stream ends. True when the engine itself said that the request has ended.
async fn follow(app: &App, id: &str, cursor: &mut Option<String>) -> bool {
    let after = cursor.as_ref().map(|cursor| format!("?after={cursor}"));
    let path = format!(
        "/engine/v1/requests/{id}/stream{}",
        after.unwrap_or_default()
    );
    let mut call = Call::get(&path);
    call.accept = "text/event-stream";
    let sent = tokio::time::timeout(app.engine.call_time, app.engine.send(call)).await;
    let Ok(Ok((mut response, token))) = sent else {
        return false;
    };
    let kind = response.headers().get(header::CONTENT_TYPE);
    let events = kind.is_some_and(|kind| kind.as_bytes().starts_with(b"text/event-stream"));
    if response.status() != StatusCode::OK || !events {
        return false;
    }
    let mut held = Vec::new();
    while let Ok(Ok(Some(chunk))) = tokio::time::timeout(QUIET, response.chunk()).await {
        held.extend_from_slice(&chunk);
        while let Some(end) = held.windows(2).position(|pair| pair == b"\n\n") {
            let message: Vec<u8> = held.drain(..end + 2).collect();
            if contains(&message, token.expose().as_bytes()) {
                return false;
            }
            if message.starts_with(b"event: end\n") {
                return true;
            }
            let Some((new, event)) = parse(&message) else {
                continue;
            };
            app.requests_of_runs.learn(&event.run_id, id);
            // A client gets it before the cursor moves on, so none is lost and none comes twice.
            if let Some(state) = event.state {
                let payload = event.payload.unwrap_or_default();
                let word = |key: &str| {
                    let text = payload.get(key)?.as_str()?;
                    (text.len() <= MAX_CODE).then(|| text.to_owned())
                };
                app.hub.tell_run(Happened {
                    code: word("code"),
                    error: word("error"),
                    exit_code: payload.get("exit_code").and_then(|code| code.as_i64()),
                    run_id: event.run_id,
                    run_seq: event.seq,
                    kind: event.kind,
                    state,
                    at: event.at,
                });
            }
            *cursor = Some(new);
        }
        if held.len() > MAX_MESSAGE {
            return false;
        }
    }
    false
}

/// The id and the event of one message. `None` for a sign of life, the end, or what is not understood.
fn parse(message: &[u8]) -> Option<(String, Event)> {
    let text = str::from_utf8(message).ok()?;
    let field = |name: &str| text.lines().find_map(|line| line.strip_prefix(name));
    if field("event: ")? != "event" {
        return None;
    }
    let id = field("id: ")?;
    let plain = |b: u8| b.is_ascii_alphanumeric() || b"_:,-".contains(&b);
    let event: Event = serde_json::from_str(field("data: ")?).ok()?;
    let good = id.len() <= MAX_CURSOR
        && id.bytes().all(plain)
        && is_id(&event.run_id)
        && event.kind.len() <= 64
        && humantime::parse_rfc3339(&event.at).is_ok();
    good.then(|| (id.into(), event))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_whole_events_are_taken() {
        let data = r#"{"run_id":"run-1","seq":2,"type":"finished","state":"failed","at":"2026-01-02T03:04:05.678Z","payload":{"a":1}}"#;
        let message = |id: &str, event: &str, data: &str| {
            parse(format!("id: {id}\nevent: {event}\ndata: {data}\n\n").as_bytes())
        };
        let (id, event) = message("run-0:9,run-1:2", "event", data).unwrap();
        assert_eq!((id.as_str(), event.seq), ("run-0:9,run-1:2", 2));
        assert_eq!(event.state, Some(RunState::Failed));
        assert!(message("run-1:2&x=1", "event", data).is_none());
        assert!(message("run-1:2", "end", "{}").is_none());
        assert!(message("run-1:2", "event", "{}").is_none());
        assert!(message("run-1:2", "event", &data.replace("2026-01", "never")).is_none());
        assert!(parse(b": keepalive\n\n").is_none());
    }
}
