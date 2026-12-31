//! `GET /v1/health/summary` and `POST /v1/health/import`.
use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use axum::Json;
use axum::extract::rejection::QueryRejection;
use axum::extract::{Query, Request, State as Shared};
use axum::http::StatusCode;
use serde::Deserialize;
use tokio::sync::{OwnedSemaphorePermit, Semaphore};
use veta_health::{Error, MAX_DAYS, Progress, Receipt, Summary};

use super::health_error::refusal;
use super::{bad_query, blocking, not_set_up, ours, place, read_json};
use crate::error::Refusal;
use crate::wire::{Import, ImportInput, ImportPhase, ImportStarted, Item, State, Topic};
use crate::{App, actions, now};

const SUMMARY_TIME: Duration = Duration::from_secs(20);
/// Both passes together. A file of 1 GB takes about a minute.
const IMPORT_TIME: Duration = Duration::from_secs(30 * 60);
/// No more frames than this say how far an import is.
const TELL_EVERY: Duration = Duration::from_millis(250);
const MAX_PATH: usize = 4096;
const KEPT: usize = 5;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Range {
    days: Option<u32>,
}

pub async fn summary(
    Shared(app): Shared<Arc<App>>,
    range: Result<Query<Range>, QueryRejection>,
) -> Result<Json<Summary>, Refusal> {
    let days = range.ok().map(|Query(range)| range.days.unwrap_or(90));
    let days = days.filter(|days| (1..=MAX_DAYS).contains(days));
    let days = days.ok_or_else(|| bad_query("Use ?days= with 1 to 730."))?;
    read(&app, days).await.map(Json)
}

/// Also what Veta's tool reads.
pub async fn read(app: &App, days: u32) -> Result<Summary, Refusal> {
    let config = app.config.health.as_ref();
    let db = config.ok_or_else(|| not_set_up("health"))?.db.clone();
    let time = SystemTime::now().duration_since(UNIX_EPOCH);
    let time = time.map_or(0, |time| i64::try_from(time.as_secs()).unwrap_or(0));
    let work = move || veta_health::summary(&db, days, time);
    let read = blocking(place(app).await?, SUMMARY_TIME, work).await?;
    read.map_err(|error| match error {
        // SQLite lets nobody read while a large import is written.
        Error::Database(_) if app.parts.imports.one.available_permits() == 0 => Refusal::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "import_running",
            "The Health database is being filled. Its numbers come after the import.",
        )
        .retry(10),
        error => refusal(&error),
    })
}

pub struct Imports {
    one: Arc<Semaphore>,
    list: Mutex<VecDeque<Import>>,
}

impl Default for Imports {
    fn default() -> Self {
        Self {
            one: Arc::new(Semaphore::new(1)),
            list: Mutex::default(),
        }
    }
}

impl Imports {
    /// Changes one import and tells everyone. The lock is held over both, so the frames keep the order.
    fn put(&self, app: &App, import: &Import) {
        let mut list = self.list.lock().unwrap_or_else(PoisonError::into_inner);
        match list
            .iter_mut()
            .find(|one| one.import_id == import.import_id)
        {
            Some(old) => *old = import.clone(),
            None => {
                if list.len() == KEPT {
                    list.pop_front();
                }
                list.push_back(import.clone());
            }
        }
        let items = list.iter().cloned().map(Item::Import).collect();
        app.hub.learn(Topic::Health, items, State::Live, ours());
    }
}

pub async fn import(
    Shared(app): Shared<Arc<App>>,
    request: Request,
) -> Result<(StatusCode, Json<ImportStarted>), Refusal> {
    let config = app.config.health.as_ref();
    let db = config.ok_or_else(|| not_set_up("health"))?.db.clone();
    let input: ImportInput = read_json(&app, request).await?;
    let path = PathBuf::from(input.path);
    let plain =
        path.as_os_str().len() <= MAX_PATH && !path.as_os_str().as_encoded_bytes().contains(&0);
    if !path.is_absolute() || !plain {
        return Err(Refusal::bad(
            "bad_path",
            "Give the full path of export.zip or export.xml.",
        ));
    }
    let running = app.parts.imports.one.clone().try_acquire_owned();
    let running = running.map_err(|_| {
        Refusal::new(
            StatusCode::CONFLICT,
            "import_running",
            "Another import is under way. One at a time.",
        )
        .retry(30)
    })?;
    let import = Import {
        import_id: actions::new_id()?,
        phase: ImportPhase::Checking,
        replace: input.replace,
        started_at: now(),
        ended_at: None,
        read_bytes: 0,
        of_bytes: None,
        check: None,
        receipt: None,
        problem: None,
    };
    let import_id = import.import_id.clone();
    app.parts.imports.put(&app, &import);
    tokio::spawn(async move {
        let (shared, first) = (app.clone(), import.clone());
        let work = tokio::task::spawn_blocking(move || {
            let mut job = Job {
                app: &shared,
                import,
                end: Instant::now() + IMPORT_TIME,
                told: Instant::now(),
                place: Some(running),
            };
            let done = job.run(&path, &db);
            job.finish(done);
        });
        if work.await.is_err() {
            let failed = Refusal::new(
                StatusCode::INTERNAL_SERVER_ERROR,
                "part_failed",
                "The import failed. The database is as it was.",
            );
            app.parts.imports.put(
                &app,
                &Import {
                    phase: ImportPhase::Failed,
                    ended_at: Some(now()),
                    problem: Some(failed.1),
                    ..first
                },
            );
        }
    });
    Ok((StatusCode::ACCEPTED, Json(ImportStarted { import_id })))
}

/// On its own thread from here on.
struct Job<'a> {
    app: &'a App,
    import: Import,
    end: Instant,
    told: Instant,
    /// Given back right before the last frame, so whoever sees that one can begin the next import.
    place: Option<OwnedSemaphorePermit>,
}

impl Job<'_> {
    fn run(&mut self, path: &Path, db: &Path) -> Result<Receipt, Refusal> {
        let check = veta_health::check_watched(path, &mut |far| self.go_on(far));
        let check = check.map_err(|error| self.why(&error))?;
        // With `replace` it would take everything away.
        let empty = check.read.is_empty() && check.workouts == 0;
        self.import.check = serde_json::to_value(check).ok();
        if empty {
            return Err(Refusal::new(
                StatusCode::UNPROCESSABLE_ENTITY,
                "export_empty",
                "The export holds nothing that is read here, so nothing was imported.",
            ));
        }
        self.import.phase = ImportPhase::Importing;
        self.import.read_bytes = 0;
        self.tell();
        let replace = self.import.replace;
        veta_health::import_watched(path, db, replace, &mut |far| self.go_on(far))
            .map_err(|error| self.why(&error))
    }

    fn go_on(&mut self, far: Progress) -> bool {
        self.import.read_bytes = far.read;
        self.import.of_bytes = Some(far.of);
        if self.told.elapsed() >= TELL_EVERY {
            self.tell();
        }
        Instant::now() < self.end && !*self.app.closing.borrow()
    }

    fn why(&self, error: &Error) -> Refusal {
        match error {
            Error::Stopped if !*self.app.closing.borrow() => Refusal::new(
                StatusCode::GATEWAY_TIMEOUT,
                "import_too_slow",
                "The import took more than 30 minutes and was stopped. Nothing was imported.",
            ),
            error => refusal(error),
        }
    }

    fn tell(&mut self) {
        self.told = Instant::now();
        self.app.parts.imports.put(self.app, &self.import);
    }

    fn finish(mut self, done: Result<Receipt, Refusal>) {
        self.import.ended_at = Some(now());
        self.place = None;
        match done {
            Ok(receipt) => {
                self.import.phase = ImportPhase::Done;
                self.import.receipt = serde_json::to_value(receipt).ok();
            }
            Err(refusal) => {
                self.import.phase = ImportPhase::Failed;
                self.import.problem = Some(refusal.1);
            }
        }
        self.tell();
    }
}
