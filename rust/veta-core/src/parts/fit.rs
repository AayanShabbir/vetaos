//! `GET /v1/fit/body` and the log of sets behind it.
use std::sync::Arc;
use std::time::Duration;

use axum::Json;
use axum::extract::rejection::{PathRejection, QueryRejection};
use axum::extract::{Path, Query, Request, State as Shared};
use axum::http::StatusCode;
use serde::Deserialize;
use time::OffsetDateTime;
use time::format_description::well_known::Rfc3339;
use veta_fit::{Day, Log, Set, WeighIn};
use veta_health::sets::{Entry, Logged, MAX_PAGE, Page, Sets};
use veta_health::{Error, weights};

use super::health_error::refusal;
use super::{bad_query, blocking, not_set_up, place, read_json, to_the_end};
use crate::App;
use crate::error::Refusal;
use crate::wire::{FitBody, Problem, SourceState, State, V};

const TIME: Duration = Duration::from_secs(15);
/// Several a day for many years.
const MAX_WEIGH_INS: usize = 20_000;
/// What veta-fit takes as a body weight, in grams.
const BODY: std::ops::RangeInclusive<u32> = 10_000..=500_000;

fn sets(app: &App) -> Result<Sets, Refusal> {
    let config = app.config.fit.as_ref();
    Ok(Sets::at(&config.ok_or_else(|| not_set_up("fit"))?.sets))
}

/// The errors are about the log of sets here.
fn wrong(error: &Error) -> Refusal {
    match error {
        Error::NotFound => Refusal::new(
            StatusCode::NOT_FOUND,
            "set_not_found",
            "The log has no such set.",
        ),
        error => refusal(error),
    }
}

async fn on_disk<T: Send + 'static>(
    app: &App,
    work: impl FnOnce(&Sets) -> Result<T, Error> + Send + 'static,
) -> Result<T, Refusal> {
    let sets = sets(app)?;
    let done = blocking(place(app).await?, TIME, move || work(&sets)).await?;
    done.map_err(|error| wrong(&error))
}

/// For a change: the answer is what really became of it. SQLite and the wait for the folder give up by themselves,
/// and then nothing was written.
async fn change<T: Send + 'static>(
    app: &App,
    work: impl FnOnce(&Sets) -> Result<T, Error> + Send + 'static,
) -> Result<T, Refusal> {
    let sets = sets(app)?;
    let done = to_the_end(place(app).await?, move || work(&sets)).await?;
    done.map_err(|error| wrong(&error))
}

/// The form that veta-fit counts with. A set that it could not read is never taken in.
fn as_set(entry: &Entry) -> Option<Set> {
    Some(Set {
        exercise: entry.exercise.clone(),
        weight_g: entry.weight_g,
        reps: entry.reps,
        effort: entry.effort,
        time: OffsetDateTime::parse(&entry.time, &Rfc3339).ok()?,
    })
}

/// Asks veta-fit itself, so that both have the same rules.
fn check(entry: &Entry) -> Result<(), Refusal> {
    let bad = |say: &str| Refusal::new(StatusCode::UNPROCESSABLE_ENTITY, "bad_set", say);
    let set =
        as_set(entry).ok_or_else(|| bad("The time must look like 2026-12-25T18:00:00-05:00."))?;
    let at = set.time;
    let log = Log {
        sets: vec![set],
        ..Log::default()
    };
    match veta_fit::day(&log, at) {
        Ok(_) => Ok(()),
        Err(veta_fit::Error::BadSet { why, .. } | veta_fit::Error::BadInput(why)) => {
            Err(bad(&format!("This set was not kept: {why}.")))
        }
        Err(veta_fit::Error::BadJson { .. }) => Err(bad("This set was not kept.")),
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Moment {
    at: Option<String>,
}

pub async fn body(
    Shared(app): Shared<Arc<App>>,
    moment: Result<Query<Moment>, QueryRejection>,
) -> Result<Json<FitBody>, Refusal> {
    let bad = || bad_query("Use ?at= with a time such as 2026-12-25T18:00:00-05:00.");
    let Query(Moment { at }) = moment.map_err(|_| bad())?;
    let at = match at {
        None => OffsetDateTime::now_utc(),
        // A plus that was not written as %2B arrives as a space.
        Some(text) => {
            let text = text.replace(' ', "+");
            OffsetDateTime::parse(&text, &Rfc3339).map_err(|_| bad())?
        }
    };
    let (day, mut body) = read(&app, at).await?;
    body.day = serde_json::to_value(day).map_err(|_| bad())?;
    Ok(Json(body))
}

/// Also what Veta's tool reads.
pub async fn read(app: &App, at: OffsetDateTime) -> Result<(Day, FitBody), Refusal> {
    let sets = sets(app)?;
    let health = app.config.health.as_ref().map(|health| health.db.clone());
    let now = OffsetDateTime::now_utc().unix_timestamp();
    let work = move || {
        let logged = sets.all().map_err(|error| wrong(&error))?;
        // Without them only the lifts with the own body are unknown, so an error here is no reason to stop.
        let weigh_ins = match &health {
            None => Err(not_set_up("health")),
            Some(db) => weights(db, MAX_WEIGH_INS, now).map_err(|error| refusal(&error)),
        };
        let (weigh_ins, source, problem) = match weigh_ins {
            Ok(found) => {
                // No export is not the same as an export without a weight.
                let missing = found.newest.is_none().then(|| Problem {
                    code: "health_not_imported".into(),
                    say: "No Health export has been imported yet.".into(),
                    retry_after_s: None,
                });
                (found.newest, Some(found.source), missing)
            }
            Err(refusal) => (None, None, Some(refusal.1)),
        };
        let usable = weigh_ins.iter().flatten();
        let usable = usable.filter(|(_, grams)| BODY.contains(grams));
        let log = Log {
            sets: logged.iter().filter_map(|set| as_set(&set.entry)).collect(),
            weigh_ins: usable
                .filter_map(|(at, weight_g)| {
                    Some(WeighIn {
                        weight_g: *weight_g,
                        time: OffsetDateTime::from_unix_timestamp(*at).ok()?,
                    })
                })
                .collect(),
            ..Log::default()
        };
        let day = veta_fit::day(&log, at).map_err(|error| {
            let say = format!("The log cannot be counted: {error}.");
            Refusal::new(StatusCode::UNPROCESSABLE_ENTITY, "fit_refused", &say)
        })?;
        let used = log.weigh_ins.iter().map(|weigh_in| weigh_in.time);
        let newest = used.filter(|time| *time <= at).max();
        let body = FitBody {
            v: V,
            day: serde_json::Value::Null,
            sets: log.sets.len(),
            weigh_ins: weigh_ins.map(|_| log.weigh_ins.len()),
            newest_weigh_in: newest.and_then(|time| time.format(&Rfc3339).ok()),
            weigh_ins_from: source.map(|source| SourceState {
                state: match source.state {
                    "live" => State::Live,
                    "stale" => State::Stale,
                    _ => State::Unknown,
                },
                as_of: source.as_of,
                reason: source.reason,
            }),
            problem,
        };
        Ok((day, body))
    };
    blocking(place(app).await?, TIME, work).await?
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Part {
    before: Option<i64>,
    limit: Option<usize>,
}

pub async fn list(
    Shared(app): Shared<Arc<App>>,
    part: Result<Query<Part>, QueryRejection>,
) -> Result<Json<Page>, Refusal> {
    let bad = || bad_query("Use ?limit= with 1 to 500, and ?before= with the `next` of a page.");
    let Query(part) = part.map_err(|_| bad())?;
    let limit = part.limit.unwrap_or(100);
    if !(1..=MAX_PAGE).contains(&limit) {
        return Err(bad());
    }
    page(&app, part.before, limit).await.map(Json)
}

pub async fn page(app: &App, before: Option<i64>, limit: usize) -> Result<Page, Refusal> {
    on_disk(app, move |sets| sets.list(before, limit)).await
}

pub async fn add(
    Shared(app): Shared<Arc<App>>,
    request: Request,
) -> Result<(StatusCode, Json<Logged>), Refusal> {
    let entry: Entry = read_json(&app, request).await?;
    check(&entry)?;
    let set = change(&app, move |sets| sets.add(&entry)).await?;
    Ok((StatusCode::CREATED, Json(set)))
}

fn number(id: Result<Path<i64>, PathRejection>) -> Result<i64, Refusal> {
    id.map(|Path(id)| id).map_err(|_| wrong(&Error::NotFound))
}

pub async fn edit(
    Shared(app): Shared<Arc<App>>,
    id: Result<Path<i64>, PathRejection>,
    request: Request,
) -> Result<Json<Logged>, Refusal> {
    let id = number(id)?;
    let entry: Entry = read_json(&app, request).await?;
    check(&entry)?;
    change(&app, move |sets| sets.edit(id, &entry))
        .await
        .map(Json)
}

pub async fn delete(
    Shared(app): Shared<Arc<App>>,
    id: Result<Path<i64>, PathRejection>,
) -> Result<StatusCode, Refusal> {
    let id = number(id)?;
    change(&app, move |sets| sets.delete(id)).await?;
    Ok(StatusCode::NO_CONTENT)
}
