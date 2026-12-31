//! Everything that approves, stops or decides goes through two steps: `prepare` says what will happen,
//! `confirm` looks at the target again and does it once.
use std::collections::HashMap;
use std::fmt::Write as _;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime};

use axum::Json;
use axum::extract::{Path, Request, State};
use axum::http::StatusCode;
use futures_util::StreamExt;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tokio::sync::Semaphore;
#[cfg(feature = "veta")]
use tokio::sync::{OwnedSemaphorePermit, oneshot};
use tokio::time::Instant;

use crate::audit::Subject;
use crate::engine::{Call, Engine, MAX_BODY};
use crate::error::Refusal;
use crate::guard::Owner;
use crate::secret::random_hex;
use crate::wire::{
    AuditEvent, BranchTarget, CommandApproval, CommandTarget, Done, EverythingTarget, Prepared,
    Reconcile, RequestTarget, Verdict,
};
use crate::{App, now, proxy};

const MAX_WAITING: usize = 256;
const MAX_RUNNING: u32 = 64;
/// How long a used or expired id is remembered, to say what became of it.
const REMEMBER: Duration = Duration::from_secs(600);
/// 100 pages of 100 requests.
const MAX_PAGES: usize = 100;
/// The desktop app's limits.
const MAX_COMMAND_CHARS: usize = 4000;
const MAX_EVIDENCE_BYTES: usize = 4096;
/// Requests that `stop` ends. A draft has not begun, and the others have ended.
const UNFINISHED: [&str; 3] = ["active", "checking", "needs_owner"];
/// How many requests `stop_all` stops at the same time.
const STOPS_AT_ONCE: usize = 8;
const ALIVE_RUNS: [&str; 3] = ["queued", "running", "stopping"];

pub struct Actions {
    waiting: Mutex<HashMap<String, Waiting>>,
    running: Arc<Semaphore>,
    closed: AtomicBool,
}

impl Default for Actions {
    fn default() -> Self {
        Self {
            waiting: Mutex::default(),
            running: Arc::new(Semaphore::new(MAX_RUNNING as usize)),
            closed: AtomicBool::new(false),
        }
    }
}

struct Waiting {
    until: Instant,
    /// The moment that was shown. The clock above stands still while a laptop sleeps, this one
    /// can be set by hand, so the first of the two counts.
    shown: SystemTime,
    /// Taken by the first confirm.
    ready: Option<Ready>,
}

impl Waiting {
    fn is_over(&self) -> bool {
        self.until <= Instant::now() || self.shown <= SystemTime::now()
    }
}

struct Ready {
    work: Work,
    subject: Subject,
}

enum Work {
    /// Boxed, because a plan is large.
    Engine(Box<(Value, Plan)>),
    /// The question of Veta that waits for the owner's yes to one report.
    #[cfg(feature = "veta")]
    Report(oneshot::Sender<Grant>),
}

/// The owner's yes to one report of the engine. Only a confirmed action makes one, and it is used up by it.
#[cfg(feature = "veta")]
pub struct Grant {
    subject: Subject,
    /// So that a stop of the gateway waits until the report is told to stop too.
    _place: OwnedSemaphorePermit,
}

/// One engine call.
#[derive(Clone, Debug, PartialEq)]
struct Step {
    path: String,
    body: Option<Value>,
    target_id: Option<String>,
}

/// The engine calls and what they were decided on. If either differs at `confirm`, the target changed.
#[derive(Debug)]
struct Plan {
    steps: Vec<Step>,
    seen: Value,
    /// True for a list of targets that were all shown: those that ended by themselves may be missing
    /// at `confirm`, but no new one may be there.
    may_shrink: bool,
    /// These two are for people and may change without harm, for example a counter.
    will: String,
    target: Value,
    target_id: Option<String>,
}

impl Plan {
    /// Whether `new`, made at `confirm`, does nothing that this one did not show.
    fn covers(&self, new: &Self) -> bool {
        if self.may_shrink {
            new.steps.iter().all(|step| self.steps.contains(step))
        } else {
            self.steps == new.steps && self.seen == new.seen
        }
    }
}

impl Actions {
    /// Never held across an await.
    fn lock(&self) -> MutexGuard<'_, HashMap<String, Waiting>> {
        self.waiting.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Returns the moment when it expires.
    fn keep(&self, id: String, life: Duration, ready: Ready) -> Result<SystemTime, Refusal> {
        let mut waiting = self.lock();
        let (now, shown) = (Instant::now(), SystemTime::now() + life);
        waiting.retain(|_, w| w.until + REMEMBER > now);
        let open = waiting
            .values()
            .filter(|w| w.ready.is_some() && !w.is_over());
        if open.count() >= MAX_WAITING {
            return Err(Refusal::new(
                StatusCode::TOO_MANY_REQUESTS,
                "too_many_waiting",
                "Too many actions wait for a confirmation.",
            )
            .retry(30));
        }
        let until = now + life;
        let ready = Some(ready);
        waiting.insert(
            id,
            Waiting {
                until,
                shown,
                ready,
            },
        );
        Ok(shown)
    }

    #[cfg(test)]
    pub fn pass_shown_end(&self, id: &str) {
        self.lock().get_mut(id).unwrap().shown = SystemTime::now();
    }

    fn forget(&self, id: &str) {
        self.lock().remove(id);
    }

    /// Takes back an action that nobody has confirmed yet.
    #[cfg(feature = "veta")]
    pub fn withdraw(&self, id: &str) {
        let mut waiting = self.lock();
        if waiting.get(id).is_some_and(|found| found.ready.is_some()) {
            waiting.remove(id);
        }
    }

    /// Gives each id away once, whatever happens to it then.
    fn take(&self, id: &str) -> Result<Ready, Refusal> {
        let mut waiting = self.lock();
        let Some(found) = waiting.get_mut(id) else {
            return Err(Refusal::new(
                StatusCode::NOT_FOUND,
                "confirm_unknown",
                "This confirmation is not known. Prepare the action again.",
            ));
        };
        let Some(ready) = found.ready.take() else {
            return Err(Refusal::new(
                StatusCode::CONFLICT,
                "already_confirmed",
                "This was confirmed before and is not done twice. The audit list says how it ended.",
            ));
        };
        if found.is_over() {
            found.ready = Some(ready);
            return Err(Refusal::new(
                StatusCode::GONE,
                "confirm_expired",
                "This confirmation is too old. Prepare the action again.",
            ));
        }
        Ok(ready)
    }

    /// From now on no action begins.
    pub fn close(&self) {
        self.closed.store(true, Ordering::SeqCst);
    }

    /// Waits until no action is under way. False when that took too long.
    pub async fn finish(&self, time: Duration) -> bool {
        let all = self.running.acquire_many(MAX_RUNNING);
        tokio::time::timeout(time, all).await.is_ok()
    }
}

pub async fn prepare(
    State(app): State<Arc<App>>,
    Path(name): Path<String>,
    request: Request,
) -> Result<Json<Prepared>, Refusal> {
    let body = proxy::read_body(request, app.engine.call_time).await?;
    let input: Value = if body.is_empty() {
        json!({})
    } else {
        serde_json::from_slice(&body).map_err(|_| bad_input())?
    };
    prepare_action(&app, name, input).await.map(Json)
}

/// Says what the action will do, and does nothing. Also what Veta's tools call.
pub async fn prepare_action(app: &App, name: String, input: Value) -> Result<Prepared, Refusal> {
    let plan = plan(&app.engine, &name, &input).await?;
    let (will, target) = (plan.will.clone(), plan.target.clone());
    let target_id = plan.target_id.clone();
    let work = Work::Engine(Box::new((input, plan)));
    show(app, name, will, target, target_id, work).await
}

/// Asks the owner for one report. The receiver gets the yes when it is confirmed, and ends when it is not.
#[cfg(feature = "veta")]
pub async fn offer_report(
    app: &App,
    ask_id: &str,
    will: String,
    target: Value,
) -> Result<(Prepared, oneshot::Receiver<Grant>), Refusal> {
    let (yes, answer) = oneshot::channel();
    let (name, work) = ("veta_report".into(), Work::Report(yes));
    let shown = show(app, name, will, target, Some(ask_id.into()), work).await?;
    Ok((shown, answer))
}

/// Keeps the action for its confirmation and gives what the owner needs to see.
async fn show(
    app: &App,
    name: String,
    will: String,
    target: Value,
    target_id: Option<String>,
    work: Work,
) -> Result<Prepared, Refusal> {
    let confirm_id = new_id()?;
    let subject = Subject {
        name: name.clone(),
        confirm_ref: confirm_id[..8].into(),
        target_id,
    };
    let ready = Ready {
        work,
        subject: subject.clone(),
    };
    // Kept first, so that the list never names a preparation that did not get a place. Nobody knows
    // the id before the answer.
    let life = app.config.confirm_life;
    let expires_at = app.actions.keep(confirm_id.clone(), life, ready)?;
    if let Err(refusal) = app.audit.add(AuditEvent::Prepared, &subject, None).await {
        app.actions.forget(&confirm_id);
        return Err(refusal);
    }
    Ok(Prepared {
        confirm_id,
        expires_at: humantime::format_rfc3339_millis(expires_at).to_string(),
        name,
        will,
        target,
    })
}

pub fn new_id() -> Result<String, Refusal> {
    random_hex::<16>().map_err(|_| {
        Refusal::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            "no_random_numbers",
            "The system gave no random numbers.",
        )
    })
}

/// The one door to every effect. `Owner` comes only with a request over HTTP that had the token.
pub async fn confirm(
    _owner: Owner,
    State(app): State<Arc<App>>,
    Path(id): Path<String>,
) -> Result<Json<Done>, Refusal> {
    let busy = || {
        Refusal::new(
            StatusCode::SERVICE_UNAVAILABLE,
            "too_many_running",
            "Too many actions are under way.",
        )
        .retry(5)
    };
    let place = app.actions.running.clone();
    let place = place.try_acquire_owned().map_err(|_| busy())?;
    // Looked at with the place in hand: `finish` waits for this one, or this one sees the end.
    if app.actions.closed.load(Ordering::SeqCst) {
        return Err(stopping());
    }
    let ready = app.actions.take(&id)?;
    // A task of its own: a client that hangs up now must not cut the action in half.
    let work = tokio::spawn(async move {
        let _place = place;
        carry_out(&app, id, ready).await
    });
    work.await.unwrap_or_else(|_| Err(unknown())).map(Json)
}

fn stopping() -> Refusal {
    Refusal::new(
        StatusCode::SERVICE_UNAVAILABLE,
        "gateway_stopping",
        "The gateway is stopping. Nothing was done.",
    )
}

fn unknown() -> Refusal {
    Refusal::new(
        StatusCode::BAD_GATEWAY,
        "outcome_unknown",
        "Nobody knows whether this was done. Look at the target before you try again.",
    )
}

async fn carry_out(app: &App, confirm_id: String, ready: Ready) -> Result<Done, Refusal> {
    let subject = ready.subject.clone();
    let (event, result) = attempt(app, ready).await;
    let code = result.as_ref().err().map(|refusal| refusal.1.code.as_str());
    // The answer stays true when this line cannot be written; `add` puts that into the log.
    let _ = app.audit.add(event, &subject, code).await;
    result.map(|result| Done {
        confirm_id,
        name: subject.name,
        at: now(),
        result,
    })
}

async fn attempt(app: &App, ready: Ready) -> (AuditEvent, Result<Value, Refusal>) {
    let refused = |refusal| (AuditEvent::Refused, Err(refusal));
    let (input, plan_shown) = match ready.work {
        Work::Engine(work) => *work,
        #[cfg(feature = "veta")]
        Work::Report(yes) => return grant(app, &ready.subject, yes).await,
    };
    let new = match plan(&app.engine, &ready.subject.name, &input).await {
        Ok(new) if plan_shown.covers(&new) => new,
        // Also when the action is no longer possible at all: the target is not what was shown.
        Ok(_) => return refused(changed()),
        Err(refusal) if refusal.0.is_client_error() => return refused(changed()),
        Err(refusal) => return refused(refusal),
    };
    // Written first: nothing happens that is not in the list.
    let confirmed = AuditEvent::Confirmed;
    if let Err(refusal) = app.audit.add(confirmed, &ready.subject, None).await {
        return refused(refusal);
    }
    match &new.steps[..] {
        [step] if !new.may_shrink => act(&app.engine, step).await,
        steps => act_on_each(app, &ready.subject, steps).await,
    }
}

/// Lets the waiting question go on. Its request to the engine has its own lines in the list.
#[cfg(feature = "veta")]
async fn grant(
    app: &App,
    subject: &Subject,
    yes: oneshot::Sender<Grant>,
) -> (AuditEvent, Result<Value, Refusal>) {
    let refused = |refusal| (AuditEvent::Refused, Err(refusal));
    let Ok(place) = app.actions.running.clone().try_acquire_owned() else {
        return refused(conflict(
            "too_many_running",
            "Too many actions are under way.",
        ));
    };
    if let Err(refusal) = app.audit.add(AuditEvent::Confirmed, subject, None).await {
        return refused(refusal);
    }
    let grant = Grant {
        subject: subject.clone(),
        _place: place,
    };
    match yes.send(grant) {
        Ok(()) => (
            AuditEvent::Done,
            Ok(json!({ "ask_id": subject.target_id, "state": "goes_on" })),
        ),
        Err(_) => refused(conflict(
            "ask_over",
            "This question has ended. Nothing was sent to the engine.",
        )),
    }
}

/// Makes the one request that the owner said yes to, and starts it. `body` has every term that was shown,
/// and the goal. With an error comes the id of a request that may run all the same: stop it.
#[cfg(feature = "veta")]
pub async fn start_report(
    app: &App,
    grant: &Grant,
    body: Value,
) -> Result<String, (Option<String>, Refusal)> {
    let path = "/engine/v1/requests";
    let nothing = |refusal: Refusal| (None, refusal);
    let made = app.engine.call(Call::post(path, Some(&body))).await;
    let made = made.map_err(|trouble| nothing(trouble.into()))?;
    if !made.status.is_success() {
        return Err(nothing(made.refusal()));
    }
    #[derive(Deserialize)]
    struct Draft {
        request_id: String,
        digest: String,
        terms: Value,
    }
    let draft: Draft = serde_json::from_slice(&made.body).map_err(|_| nothing(malformed()))?;
    let same = |(key, value): (&String, &Value)| draft.terms.get(key) == Some(value);
    let as_shown = body.as_object().is_some_and(|body| body.iter().all(same));
    if !is_id(&draft.request_id) || !as_shown || terms_digest(&draft.terms) != draft.digest {
        return Err(nothing(conflict(
            "digest_mismatch",
            "The engine made another request than the one that was confirmed. It stays a draft.",
        )));
    }
    if app.actions.closed.load(Ordering::SeqCst) {
        return Err(nothing(stopping()));
    }
    let id = draft.request_id;
    let subject = Subject {
        target_id: Some(id.clone()),
        ..grant.subject.clone()
    };
    let confirmed = AuditEvent::Confirmed;
    let listed = app.audit.add(confirmed, &subject, None).await;
    listed.map_err(nothing)?;
    let step = Step {
        path: format!("/engine/v1/requests/{id}/approve"),
        body: Some(json!({ "digest": draft.digest })),
        target_id: Some(id.clone()),
    };
    let (event, result) = act(&app.engine, &step).await;
    let code = result.as_ref().err().map(|refusal| refusal.1.code.as_str());
    let _ = app.audit.add(event, &subject, code).await;
    match result {
        Ok(_) => Ok(id),
        Err(refusal) => Err(((event == AuditEvent::Unknown).then_some(id), refusal)),
    }
}

/// The owner's yes was for one question. When that ends early, so does its request, and no other.
#[cfg(feature = "veta")]
pub async fn stop_report(app: &App, grant: &Grant, id: &str) {
    let (event, result) = act(&app.engine, &stop_step(id)).await;
    let code = result.err().map(|refusal| refusal.1.code);
    let subject = Subject {
        name: "stop_request".into(),
        confirm_ref: grant.subject.confirm_ref.clone(),
        target_id: Some(id.into()),
    };
    let _ = app.audit.add(event, &subject, code.as_deref()).await;
}

async fn act(engine: &Engine, step: &Step) -> (AuditEvent, Result<Value, Refusal>) {
    let refused = |refusal| (AuditEvent::Refused, Err(refusal));
    match engine
        .call(Call::post(&step.path, step.body.as_ref()))
        .await
    {
        Ok(answer) if answer.status.is_success() => match answer.json() {
            Some(result) if stopped_nothing(&result) => refused(conflict(
                "nothing_stopped",
                "Nothing was left to stop: it had ended, or was stopping already.",
            )),
            Some(result) => (AuditEvent::Done, Ok(result)),
            None => (AuditEvent::Unknown, Err(unknown())),
        },
        // 503 with a name is the engine's own "not now", before it did anything.
        Ok(answer)
            if answer.status.is_client_error()
                || (answer.status == StatusCode::SERVICE_UNAVAILABLE && answer.is_named()) =>
        {
            refused(answer.refusal())
        }
        Err(trouble) if trouble.is_unsent() => refused(trouble.into()),
        Ok(_) | Err(_) => (AuditEvent::Unknown, Err(unknown())),
    }
}

/// The engine answers a stop with 200 also when the target ended a moment before. Only the two stop
/// routes list `stopped` and `cancelled` runs.
fn stopped_nothing(result: &Value) -> bool {
    let is_empty = |key: &str| {
        let runs = result.get(key).and_then(Value::as_array);
        runs.is_some_and(Vec::is_empty)
    };
    is_empty("stopped") && is_empty("cancelled") && result.get("state") != Some(&json!("stopped"))
}

/// One call for each target, so that nothing else is touched, and one line in the list for each.
async fn act_on_each(
    app: &App,
    subject: &Subject,
    steps: &[Step],
) -> (AuditEvent, Result<Value, Refusal>) {
    let all = futures_util::stream::iter(steps.to_vec()).map(|step| async move {
        let (event, result) = act(&app.engine, &step).await;
        let code = result.err().map(|refusal| refusal.1.code);
        let subject = Subject {
            target_id: step.target_id.clone(),
            ..subject.clone()
        };
        let _ = app.audit.add(event, &subject, code.as_deref()).await;
        (step.target_id.clone().unwrap_or_default(), event, code)
    });
    let mut all: Vec<_> = all.buffer_unordered(STOPS_AT_ONCE).collect().await;
    all.sort_unstable_by(|a, b| a.0.cmp(&b.0));
    let (mut stopped, mut ended, mut open) = (Vec::new(), Vec::new(), Vec::new());
    for (id, event, code) in all {
        match (event, code.as_deref()) {
            (AuditEvent::Done, _) => stopped.push(id),
            (_, Some("nothing_stopped")) => ended.push(id),
            _ => open.push(id),
        }
    }
    if open.is_empty() {
        let result = json!({ "stopped_requests": stopped, "ended_before": ended });
        return (AuditEvent::Done, Ok(result));
    }
    let say = format!(
        "{} requests were stopped, but {} may still run: {}. Prepare it again.",
        stopped.len(),
        open.len(),
        open[..open.len().min(10)].join(", ")
    );
    let refusal = Refusal::new(StatusCode::BAD_GATEWAY, "partly_done", &say);
    (AuditEvent::Unknown, Err(refusal))
}

fn changed() -> Refusal {
    Refusal::new(
        StatusCode::CONFLICT,
        "target_changed",
        "The target changed since this was prepared. Nothing was done. Prepare it again.",
    )
}

fn bad_input() -> Refusal {
    Refusal::bad("bad_input", "The action does not take this input.")
}

pub fn conflict(code: &str, say: &str) -> Refusal {
    Refusal::new(StatusCode::CONFLICT, code, say)
}

fn malformed() -> Refusal {
    Refusal::new(
        StatusCode::BAD_GATEWAY,
        "engine_answer_malformed",
        "The engine's answer cannot be understood.",
    )
}

/// `ID_RE` of the desktop app. Such an id is safe in a path as it is.
pub fn is_id(text: &str) -> bool {
    text.len() <= 128
        && text.starts_with(|c: char| c.is_ascii_alphanumeric())
        && text
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"._:-".contains(&b))
}

fn is_digest(text: &str) -> bool {
    text.len() == 64 && text.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

fn check(ok: bool) -> Result<(), Refusal> {
    ok.then_some(()).ok_or_else(bad_input)
}

fn take<T: DeserializeOwned>(input: &Value) -> Result<T, Refusal> {
    // serde would also take a list, with the fields in order.
    check(input.is_object())?;
    T::deserialize(input).map_err(|_| bad_input())
}

/// `command_content_sha256` of the engine: Python's JSON with sorted keys, no spaces and
/// `ensure_ascii=False`. serde_json writes the same.
fn command_digest(value: &Value) -> String {
    format!("{:x}", Sha256::digest(value.to_string()))
}

/// `_digest` of the engine's requests: the same with `ensure_ascii=True`.
fn terms_digest(value: &Value) -> String {
    let mut text = String::new();
    for c in value.to_string().chars() {
        if c < '\u{7f}' {
            text.push(c);
        } else {
            for unit in c.encode_utf16(&mut [0; 2]) {
                let _ = write!(text, "\\u{unit:04x}");
            }
        }
    }
    format!("{:x}", Sha256::digest(text))
}

#[derive(Deserialize)]
struct RequestView {
    request_id: String,
    state: String,
    digest: String,
    terms: Value,
    runs: Vec<RunView>,
}

#[derive(Deserialize)]
struct RunView {
    run_id: String,
    harness: String,
    state: String,
}

#[derive(Deserialize)]
struct Terms {
    repo: String,
    lead_harness: String,
    max_runs: u64,
    max_minutes: u64,
}

#[derive(Deserialize)]
struct Page {
    requests: Vec<Row>,
    next: Option<String>,
}

#[derive(Deserialize)]
struct Row {
    request_id: String,
    state: String,
    run_states: Option<Vec<String>>,
}

impl Row {
    /// Also an ended request whose runs still live.
    fn can_be_stopped(&self) -> bool {
        let mut runs = self.run_states.iter().flatten();
        UNFINISHED.contains(&self.state.as_str()) || runs.any(|r| r == "queued" || r == "running")
    }
}

#[derive(Deserialize)]
struct CommandView {
    run: CommandRun,
}

#[derive(Deserialize)]
struct CommandRun {
    run_id: String,
    command_id: String,
    state: String,
}

#[derive(Deserialize)]
struct ProtocolView {
    protocol_digest: String,
    state: String,
    tasks: Vec<TaskView>,
}

#[derive(Deserialize)]
struct TaskView {
    task_key: String,
}

pub async fn get<T: DeserializeOwned>(engine: &Engine, path: &str) -> Result<T, Refusal> {
    let answer = engine.call(Call::get(path)).await?;
    if answer.status != StatusCode::OK {
        return Err(answer.refusal());
    }
    serde_json::from_slice(&answer.body).map_err(|_| malformed())
}

async fn get_request(engine: &Engine, id: &str) -> Result<RequestView, Refusal> {
    check(is_id(id))?;
    let view: RequestView = get(engine, &format!("/engine/v1/requests/{id}")).await?;
    if view.request_id == id {
        Ok(view)
    } else {
        Err(malformed())
    }
}

async fn get_command(engine: &Engine, id: &str) -> Result<CommandRun, Refusal> {
    check(is_id(id) && !id.starts_with("content:"))?;
    let view: CommandView = get(engine, &format!("/engine/v1/commands/{id}")).await?;
    if view.run.command_id == id {
        Ok(view.run)
    } else {
        Err(malformed())
    }
}

/// Reads the target and works out the one call. `prepare` and `confirm` both use this.
async fn plan(engine: &Engine, name: &str, input: &Value) -> Result<Plan, Refusal> {
    match name {
        "approve_request" => approve_request(engine, take(input)?).await,
        "stop_request" => stop_request(engine, take(input)?).await,
        "stop_branch" => stop_branch(engine, take(input)?).await,
        "stop_all" => stop_all(engine, take(input)?).await,
        "approve_command" => approve_command(engine, take(input)?).await,
        "cancel_command" => cancel_command(engine, take(input)?).await,
        "reconcile_command" => reconcile_command(engine, take(input)?).await,
        _ => Err(Refusal::new(
            StatusCode::NOT_FOUND,
            "action_unknown",
            "There is no such action.",
        )),
    }
}

async fn approve_request(engine: &Engine, input: RequestTarget) -> Result<Plan, Refusal> {
    let id = input.request_id;
    let view = get_request(engine, &id).await?;
    if view.state != "draft" {
        return Err(conflict(
            "not_draft",
            "Only a draft can be approved, and this request is none.",
        ));
    }
    // The person must see exactly what the digest stands for.
    if terms_digest(&view.terms) != view.digest {
        return Err(conflict(
            "digest_mismatch",
            "The terms of this request changed after it was made. Make a new request.",
        ));
    }
    let terms = Terms::deserialize(&view.terms).map_err(|_| malformed())?;
    Ok(Plan {
        steps: vec![Step {
            path: format!("/engine/v1/requests/{id}/approve"),
            body: Some(json!({ "digest": view.digest })),
            target_id: Some(id.clone()),
        }],
        may_shrink: false,
        seen: json!([view.state, view.digest]),
        will: format!(
            "Starts request {id}: {} works on {}, with at most {} runs and {} minutes.",
            terms.lead_harness, terms.repo, terms.max_runs, terms.max_minutes
        ),
        target: json!({ "request_id": id, "digest": view.digest, "terms": view.terms }),
        target_id: Some(id),
    })
}

fn stop_step(id: &str) -> Step {
    Step {
        path: format!("/engine/v1/requests/{id}/stop"),
        body: None,
        target_id: Some(id.into()),
    }
}

async fn stop_request(engine: &Engine, input: RequestTarget) -> Result<Plan, Refusal> {
    let id = input.request_id;
    let view = get_request(engine, &id).await?;
    let alive: Vec<_> = view
        .runs
        .iter()
        .filter(|run| ALIVE_RUNS.contains(&run.state.as_str()))
        .map(|run| json!({ "run_id": run.run_id, "harness": run.harness, "state": run.state }))
        .collect();
    if alive.is_empty() && !UNFINISHED.contains(&view.state.as_str()) {
        return Err(conflict(
            "not_stoppable",
            "This request has not started or has ended, so there is nothing to stop.",
        ));
    }
    Ok(Plan {
        steps: vec![stop_step(&id)],
        may_shrink: false,
        // Not its runs: they come and go while it works, and all of them are to stop anyway.
        seen: json!([view.state, view.digest]),
        will: format!(
            "Stops request {id}, now {}. Unfinished runs: {}.",
            view.state,
            alive.len()
        ),
        target: json!({ "request_id": id, "state": view.state, "unfinished_runs": alive }),
        target_id: Some(id),
    })
}

async fn stop_branch(engine: &Engine, input: BranchTarget) -> Result<Plan, Refusal> {
    let BranchTarget { request_id, run_id } = input;
    check(is_id(&run_id))?;
    let view = get_request(engine, &request_id).await?;
    let Some(run) = view.runs.iter().find(|run| run.run_id == run_id) else {
        return Err(Refusal::new(
            StatusCode::NOT_FOUND,
            "run_not_found",
            "This request has no such run.",
        ));
    };
    Ok(Plan {
        steps: vec![Step {
            path: format!("/engine/v1/runs/{run_id}/stop-branch"),
            body: None,
            target_id: Some(run_id.clone()),
        }],
        may_shrink: false,
        seen: json!([request_id, run.state]),
        will: format!(
            "Stops run {run_id} of {}, now {}, and every run it started.",
            run.harness, run.state
        ),
        target: json!({
            "request_id": request_id,
            "run_id": run_id,
            "harness": run.harness,
            "state": run.state,
        }),
        target_id: Some(run_id),
    })
}

async fn stop_all(engine: &Engine, EverythingTarget {}: EverythingTarget) -> Result<Plan, Refusal> {
    let mut found = Vec::new();
    let mut before = String::new();
    let mut complete = false;
    for _ in 0..MAX_PAGES {
        let page: Page = get(engine, &format!("/engine/v1/requests?limit=100{before}")).await?;
        let rows = page.requests.into_iter();
        found.extend(rows.filter(Row::can_be_stopped).map(|row| row.request_id));
        match page.next {
            Some(next) if is_id(&next) => before = format!("&before={next}"),
            Some(_) => return Err(malformed()),
            None => {
                complete = true;
                break;
            }
        }
    }
    if !complete {
        return Err(Refusal::new(
            StatusCode::BAD_GATEWAY,
            "too_many_requests",
            "The engine lists too many requests to show them all. Use veta-stop to stop everything.",
        ));
    }
    // A page can move while the next one is read.
    found.sort_unstable();
    found.dedup();
    if !found.iter().all(|id| is_id(id)) {
        return Err(malformed());
    }
    if found.is_empty() {
        return Err(conflict(
            "nothing_to_stop",
            "No request of this workspace is unfinished.",
        ));
    }
    Ok(Plan {
        // Not the engine's own stop-all: it takes no list, so it would also stop what began after this.
        steps: found.iter().map(|id| stop_step(id)).collect(),
        may_shrink: true,
        seen: json!(found),
        will: format!(
            "Stops every unfinished request of this workspace, now {}.",
            found.len()
        ),
        target: json!({ "request_ids": found }),
        target_id: None,
    })
}

async fn approve_command(engine: &Engine, input: CommandApproval) -> Result<Plan, Refusal> {
    let id = &input.command_id;
    check(
        is_id(&input.protocol_id)
            && is_digest(&input.protocol_digest)
            && (1..=128).contains(&input.task_key.chars().count())
            && (1..=MAX_COMMAND_CHARS).contains(&input.command.chars().count()),
    )?;
    match get_command(engine, id).await {
        Err(refusal) if refusal.0 == StatusCode::NOT_FOUND => {}
        Err(refusal) => return Err(refusal),
        Ok(_) => {
            return Err(conflict(
                "command_already_claimed",
                "This command has a run already, so it cannot be approved again.",
            ));
        }
    }
    let path = format!("/engine/v1/protocols/{}", input.protocol_id);
    let protocol: ProtocolView = get(engine, &path).await?;
    if protocol.protocol_digest != input.protocol_digest
        || !protocol.tasks.iter().any(|t| t.task_key == input.task_key)
    {
        return Err(conflict(
            "protocol_mismatch",
            "The engine's protocol is another one, or has no such task.",
        ));
    }
    let digest = command_digest(&json!({
        "task_key": input.task_key,
        "command": input.command,
        "protocol_id": input.protocol_id,
        "protocol_digest": input.protocol_digest,
    }));
    Ok(Plan {
        steps: vec![Step {
            path: format!("/engine/v1/commands/{id}/approval"),
            body: Some(json!({ "approved_digest": digest })),
            target_id: Some(id.clone()),
        }],
        may_shrink: false,
        seen: json!([protocol.state]),
        will: format!(
            "Lets command {id} run once, for task {} of protocol {}.",
            input.task_key, input.protocol_id
        ),
        target: json!({
            "command_id": id,
            "task_key": input.task_key,
            "command": input.command,
            "protocol_id": input.protocol_id,
            "protocol_digest": input.protocol_digest,
            "protocol_state": protocol.state,
            "digest": digest,
        }),
        target_id: Some(id.clone()),
    })
}

fn command_target(run: &CommandRun) -> Value {
    json!({ "command_id": run.command_id, "run_id": run.run_id, "state": run.state })
}

async fn cancel_command(engine: &Engine, input: CommandTarget) -> Result<Plan, Refusal> {
    let id = input.command_id;
    let run = get_command(engine, &id).await?;
    if !ALIVE_RUNS.contains(&run.state.as_str()) {
        return Err(conflict(
            "not_cancellable",
            "The run of this command is not under way.",
        ));
    }
    Ok(Plan {
        steps: vec![Step {
            path: format!("/engine/v1/commands/{id}/cancel"),
            body: None,
            target_id: Some(id.clone()),
        }],
        may_shrink: false,
        seen: json!([run.run_id, run.state]),
        will: format!("Cancels command {id}, now {}.", run.state),
        target: command_target(&run),
        target_id: Some(id),
    })
}

async fn reconcile_command(engine: &Engine, input: Reconcile) -> Result<Plan, Refusal> {
    let id = input.command_id;
    let evidence = input.evidence;
    check(!evidence.trim().is_empty() && evidence.len() <= MAX_EVIDENCE_BYTES)?;
    let run = get_command(engine, &id).await?;
    if run.run_id != input.run_id {
        return Err(conflict(
            "run_mismatch",
            "This command has another run than the one named.",
        ));
    }
    let verdict = match input.verdict {
        Verdict::Succeeded => "succeeded",
        Verdict::Failed => "failed",
        Verdict::NotApplied => "not_applied",
    };
    let mut target = command_target(&run);
    target["verdict"] = verdict.into();
    target["evidence"] = evidence.as_str().into();
    Ok(Plan {
        steps: vec![Step {
            path: format!("/engine/v1/commands/{id}/reconcile"),
            body: Some(json!({
                "verdict": verdict,
                "evidence": evidence,
                "expected_run_id": run.run_id,
            })),
            target_id: Some(id.clone()),
        }],
        may_shrink: false,
        seen: json!([run.run_id, run.state]),
        will: format!(
            "Records the run of command {id}, now {}, as {verdict}.",
            run.state
        ),
        target,
        target_id: Some(id),
    })
}

const _: () = assert!(MAX_COMMAND_CHARS * 4 + MAX_EVIDENCE_BYTES < MAX_BODY);

#[cfg(test)]
mod tests {
    use super::*;

    /// The expected values were made with Python's json and hashlib.
    #[test]
    fn digests_are_those_of_python() {
        for (value, expected) in [
            (
                json!({"b": 1, "a": ["x", null, true]}),
                "8ceb0641e6e1c1616fb86a8f375f277d89652aabcd2e9d2637db215d1de40494",
            ),
            (
                json!({"goal": "h\u{e9} \u{1f600} \u{7f}\n\t\u{1}\"\\/"}),
                "996b7c7dc64e186fa6864d047a279eb0666e4bd8f2dbcd035257cedb1bbdd339",
            ),
            (
                json!({"\u{ffff}": 1, "\u{1f600}": 2, "Z": {"b": {}, "a": []}}),
                "d34e5023e7c6eece020dab4492c6469b7cad5ab9c57b36cabe65fb8e2352c0d0",
            ),
        ] {
            assert_eq!(terms_digest(&value), expected, "{value}");
        }
        let command = json!({
            "task_key": "build \u{7f}", "command": "make \u{e9} \u{1f600}\n\u{1}\"\\/",
        });
        assert_eq!(
            command_digest(&command),
            "a7efba522dfe622e95976954d6123aaea419b1ce3e5e1df66001c96cf3dd02d1"
        );
    }

    #[test]
    fn ids_are_safe_in_a_path() {
        for id in ["req-1", "a.b_c:d-e", "0"] {
            assert!(is_id(id), "{id}");
        }
        for id in ["", ".", "..", "-a", "a/b", "a%2Fb", "a?b", "a b", "\u{e9}"] {
            assert!(!is_id(id), "{id}");
        }
        assert!(!is_id(&"a".repeat(129)));
    }
}
