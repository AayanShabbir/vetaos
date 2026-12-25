//! Asks every source again and again, and tells the hub.
use std::sync::Arc;
use std::time::{Duration, Instant};

use axum::http::StatusCode;
use serde::de::DeserializeOwned;
use serde_json::Value;

use crate::App;
use crate::engine::{Answer, Part, Trouble};
use crate::follow::{Followers, Row};
use crate::hub::ids_are_unique;
use crate::wire::{Item, LastAnswer, State, Topic};
use crate::{machine, now};

const RUNS: &str = "/api/ledger/runs?limit=200";
/// The newest 100, which is the most the engine gives at once.
const REQUESTS: &str = "/engine/v1/requests?limit=100";
const TOOLS: &str = "/engine/v1/tools";
/// Facts about the machine almost never change.
const MACHINE_EVERY: Duration = Duration::from_secs(60);

pub async fn poll(app: &Arc<App>) {
    tokio::join!(poll_engine(app), poll_machine(app));
}

async fn poll_engine(app: &Arc<App>) {
    let mut followers = Followers::default();
    loop {
        match read_engine(app).await {
            Ok(state) => {
                tokio::join!(
                    read_list(app, Topic::Runs, RUNS, "runs", state, Item::Run),
                    read_list(app, Topic::Tools, TOOLS, "tools", state, Item::Tool),
                    read_requests(app, &mut followers, state),
                );
            }
            Err(reason) => {
                app.hub.lose(Topic::Runs, reason, None);
                app.hub.lose(Topic::Tools, reason, None);
                app.engine
                    .note(Part::Requests, None, |source| source.failed(reason));
            }
        }
        tokio::time::sleep(Duration::from_millis(app.config.poll_ms)).await;
    }
}

/// Says whether the engine's data is real or made up. Unsure is an error, not "real".
async fn read_engine(app: &App) -> Result<State, &'static str> {
    let (answer, last) = app.engine.ask("/health/ready").await;
    let read = answer.map_err(Trouble::code).and_then(|answer| {
        let body = answer.json().unwrap_or_default();
        // 503 is a proper answer here: the engine runs, but one of its checks failed.
        let ready = match answer.status {
            StatusCode::OK => true,
            StatusCode::SERVICE_UNAVAILABLE => false,
            StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => return Err("engine_denied"),
            _ => return Err("engine_answer_malformed"),
        };
        match body.get("fixture").and_then(Value::as_bool) {
            Some(true) => Ok((State::Sample, ready)),
            Some(false) => Ok((State::Live, ready)),
            None => Err("engine_answer_malformed"),
        }
    });
    app.engine.note(Part::Itself, last, |source| match read {
        Ok((state, ready)) => source.good(state, (!ready).then_some("engine_not_ready")),
        Err(reason) => source.failed(reason),
    });
    read.map(|(state, _)| state)
}

async fn read_list<T: DeserializeOwned>(
    app: &App,
    topic: Topic,
    path: &str,
    key: &str,
    state: State,
    item: fn(T) -> Item,
) {
    let (answer, last) = app.engine.ask(path).await;
    let list = answer
        .map_err(Trouble::code)
        .and_then(|answer| parse_list(&answer, key, item));
    match (list, last) {
        (Ok(items), Some(last)) => app.hub.learn(topic, items, state, last),
        (Err(reason), last) => app.hub.lose(topic, reason, last),
        (Ok(_), None) => unreachable!("an answer always has a time"),
    }
}

/// The list says which requests are worth following.
async fn read_requests(app: &Arc<App>, followers: &mut Followers, state: State) {
    let (answer, last) = app.engine.ask(REQUESTS).await;
    let rows = answer
        .map_err(Trouble::code)
        .and_then(|answer| parse_rows::<Row>(&answer, "requests"));
    app.engine.note(Part::Requests, last, |source| match &rows {
        Ok(_) => source.good(state, None),
        Err(reason) => source.failed(reason),
    });
    if let Ok(rows) = rows {
        followers.update(app, &rows);
    }
}

fn parse_list<T: DeserializeOwned>(
    answer: &Answer,
    key: &str,
    item: fn(T) -> Item,
) -> Result<Vec<Item>, &'static str> {
    let rows = parse_rows(answer, key)?;
    let items: Vec<Item> = rows.into_iter().map(item).collect();
    if ids_are_unique(&items) {
        Ok(items)
    } else {
        Err("engine_answer_malformed")
    }
}

/// One bad row spoils the list: a list with a silent hole is worse than none.
fn parse_rows<T: DeserializeOwned>(answer: &Answer, key: &str) -> Result<Vec<T>, &'static str> {
    match answer.status.as_u16() {
        200 => {}
        401 | 403 => return Err("engine_denied"),
        404 => return Err("engine_has_no_such_route"),
        _ => return Err("engine_error"),
    }
    let rows = answer.json().and_then(|mut body| {
        let rows = body.get_mut(key)?.take();
        serde_json::from_value::<Vec<T>>(rows).ok()
    });
    rows.ok_or("engine_answer_malformed")
}

async fn poll_machine(app: &App) {
    loop {
        let start = Instant::now();
        match tokio::task::spawn_blocking(machine::local).await {
            Ok(machine) => {
                let last = LastAnswer {
                    at: now(),
                    http_status: None,
                    took_ms: u64::try_from(start.elapsed().as_millis()).unwrap_or(u64::MAX),
                };
                let items = vec![Item::Machine(machine)];
                app.hub.learn(Topic::Machines, items, State::Live, last);
            }
            Err(_) => app.hub.lose(Topic::Machines, "machine_unreadable", None),
        }
        tokio::time::sleep(MACHINE_EVERY).await;
    }
}
