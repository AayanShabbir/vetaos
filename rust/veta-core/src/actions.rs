//! Everything that approves, stops or decides goes through two steps: `prepare` says what will happen,
//! `confirm` looks at the target again and does it once.
use std::collections::HashMap;
use std::fmt::Write as _;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, SystemTime};

use axum::Json;
use axum::extract::{Path, Request, State};
use axum::http::StatusCode;
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tokio::sync::Semaphore;
use tokio::time::Instant;

use crate::audit::Subject;
use crate::engine::{Call, Engine, MAX_BODY};
use crate::error::Refusal;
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
const ALIVE_RUNS: [&str; 3] = ["queued", "running", "stopping"];

pub struct Actions {
    waiting: Mutex<HashMap<String, Waiting>>,
    running: Arc<Semaphore>,
}

impl Default for Actions {
    fn default() -> Self {
        Self {
            waiting: Mutex::default(),
            running: Arc::new(Semaphore::new(MAX_RUNNING as usize)),
        }
    }
}

struct Waiting {
    until: Instant,
    /// Taken by the first confirm.
    ready: Option<Ready>,
}

struct Ready {
    input: Value,
    plan: Plan,
    subject: Subject,
}

/// One engine call and what it was decided on. If either differs at `confirm`, the target changed.
#[derive(Debug, PartialEq)]
struct Plan {
    path: String,
    body: Option<Value>,
    seen: Value,
    /// These two are for people and may change without harm, for example a counter.
    will: String,
    target: Value,
    target_id: Option<String>,
}

impl Actions {
    /// Never held across an await.
    fn lock(&self) -> MutexGuard<'_, HashMap<String, Waiting>> {
        self.waiting.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn keep(&self, id: String, life: Duration, ready: Ready) -> Result<(), Refusal> {
        let mut waiting = self.lock();
        let now = Instant::now();
        waiting.retain(|_, w| w.until + REMEMBER > now);
        let open = waiting
            .values()
            .filter(|w| w.ready.is_some() && w.until > now);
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
        waiting.insert(id, Waiting { until, ready });
        Ok(())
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
        if found.until <= Instant::now() {
            found.ready = Some(ready);
            return Err(Refusal::new(
                StatusCode::GONE,
                "confirm_expired",
                "This confirmation is too old. Prepare the action again.",
            ));
        }
        Ok(ready)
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
    let plan = plan(&app.engine, &name, &input).await?;
    let confirm_id = random_hex::<16>().map_err(|_| {
        Refusal::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            "no_random_numbers",
            "The system gave no random numbers.",
        )
    })?;
    let subject = Subject {
        name: name.clone(),
        confirm_ref: confirm_id[..8].into(),
        target_id: plan.target_id.clone(),
    };
    let expires_at = SystemTime::now() + app.config.confirm_life;
    let prepared = Prepared {
        confirm_id: confirm_id.clone(),
        expires_at: humantime::format_rfc3339_millis(expires_at).to_string(),
        name,
        will: plan.will.clone(),
        target: plan.target.clone(),
    };
    app.audit.add(AuditEvent::Prepared, &subject, None).await?;
    let ready = Ready {
        input,
        plan,
        subject,
    };
    app.actions
        .keep(confirm_id, app.config.confirm_life, ready)?;
    Ok(Json(prepared))
}

pub async fn confirm(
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
    let ready = app.actions.take(&id)?;
    // A task of its own: a client that hangs up now must not cut the action in half.
    let work = tokio::spawn(async move {
        let _place = place;
        carry_out(&app, id, ready).await
    });
    work.await.unwrap_or_else(|_| Err(unknown())).map(Json)
}

fn unknown() -> Refusal {
    Refusal::new(
        StatusCode::BAD_GATEWAY,
        "outcome_unknown",
        "Nobody knows whether this was done. Look at the target before you try again.",
    )
}

async fn carry_out(app: &App, confirm_id: String, ready: Ready) -> Result<Done, Refusal> {
    let (event, result) = attempt(app, &ready).await;
    let code = result.as_ref().err().map(|refusal| refusal.1.code.as_str());
    // The answer stays true when this line cannot be written; `add` puts that into the log.
    let _ = app.audit.add(event, &ready.subject, code).await;
    result.map(|result| Done {
        confirm_id,
        name: ready.subject.name,
        at: now(),
        result,
    })
}

async fn attempt(app: &App, ready: &Ready) -> (AuditEvent, Result<Value, Refusal>) {
    let refused = |refusal| (AuditEvent::Refused, Err(refusal));
    let old = &ready.plan;
    match plan(&app.engine, &ready.subject.name, &ready.input).await {
        Ok(new) if (&new.path, &new.body, &new.seen) == (&old.path, &old.body, &old.seen) => {}
        // Also when the action is no longer possible at all: the target is not what was shown.
        Ok(_) => return refused(changed()),
        Err(refusal) if refusal.0.is_client_error() => return refused(changed()),
        Err(refusal) => return refused(refusal),
    }
    // Written first: nothing happens that is not in the list.
    let confirmed = AuditEvent::Confirmed;
    if let Err(refusal) = app.audit.add(confirmed, &ready.subject, None).await {
        return refused(refusal);
    }
    match app
        .engine
        .call(Call::post(&old.path, old.body.as_ref()))
        .await
    {
        Ok(answer) if answer.status.is_success() => match answer.json() {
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

fn conflict(code: &str, say: &str) -> Refusal {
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

async fn get<T: DeserializeOwned>(engine: &Engine, path: &str) -> Result<T, Refusal> {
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
        path: format!("/engine/v1/requests/{id}/approve"),
        body: Some(json!({ "digest": view.digest })),
        seen: json!([view.state, view.digest]),
        will: format!(
            "Starts request {id}: {} works on {}, with at most {} runs and {} minutes.",
            terms.lead_harness, terms.repo, terms.max_runs, terms.max_minutes
        ),
        target: json!({ "request_id": id, "digest": view.digest, "terms": view.terms }),
        target_id: Some(id),
    })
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
        path: format!("/engine/v1/requests/{id}/stop"),
        body: None,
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
        path: format!("/engine/v1/runs/{run_id}/stop-branch"),
        body: None,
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
        found.extend(
            rows.filter(|row| UNFINISHED.contains(&row.state.as_str()))
                .map(|row| row.request_id),
        );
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
    Ok(Plan {
        path: "/engine/v1/dispatch/stop-all".into(),
        body: None,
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
        path: format!("/engine/v1/commands/{id}/approval"),
        body: Some(json!({ "approved_digest": digest })),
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
        path: format!("/engine/v1/commands/{id}/cancel"),
        body: None,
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
        path: format!("/engine/v1/commands/{id}/reconcile"),
        body: Some(json!({
            "verdict": verdict,
            "evidence": evidence,
            "expected_run_id": run.run_id,
        })),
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
