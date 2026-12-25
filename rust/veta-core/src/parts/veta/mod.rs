//! `POST /v1/veta/ask` and its cancel. The answer comes as frames on the topic `veta`.
//!
//! The model behind Veta can do two things here: name a read tool, and name an action to prepare. Both are in
//! `tools`. It never sees a `confirm_id`, and `actions::confirm` wants a proof that only a request over HTTP
//! with the token has. A report of the engine begins in `report`, with a `Grant` that only a confirmed action
//! makes.
mod report;
mod tools;

use std::collections::VecDeque;
use std::pin::pin;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::Duration;

use axum::Json;
use axum::extract::{Path, Request, State as Shared};
use axum::http::StatusCode;
use serde_json::json;
use tokio::sync::{OwnedSemaphorePermit, Semaphore, oneshot};
use veta_mind::{Delta, Engine, Error, Estimate, Limits, Local, Mind, Module, Screen};

use super::{not_set_up, ours, read_json};
use crate::error::Refusal;
use crate::wire::{
    Ask, AskInput, AskStarted, AskState, Body, Item, Prepared, Problem, State, Topic,
};
use crate::{App, actions, now};

/// A local model works on one or two questions at a time.
const AT_ONCE: usize = 2;
const KEPT: usize = 20;
/// The limit of veta-mind for the question and for the screen.
const MAX_TEXT: usize = 8192;
/// Longer than any tool here takes to say by itself that it is late.
const TOOL_TIME: Duration = Duration::from_secs(25);

pub struct Asks {
    places: Arc<Semaphore>,
    list: Mutex<VecDeque<Held>>,
}

struct Held {
    ask: Ask,
    /// There while the question can be cancelled.
    cancel: Option<oneshot::Sender<()>>,
}

impl Default for Asks {
    fn default() -> Self {
        Self {
            places: Arc::new(Semaphore::new(AT_ONCE)),
            list: Mutex::default(),
        }
    }
}

impl Asks {
    /// Changes one question and tells everyone. The lock is held over both, so the frames keep the order.
    fn change<T>(&self, app: &App, change: impl FnOnce(&mut VecDeque<Held>) -> T) -> T {
        let mut list = self.list.lock().unwrap_or_else(PoisonError::into_inner);
        let done = change(&mut list);
        let items = list.iter().map(|held| Item::Ask(held.ask.clone()));
        app.hub
            .learn(Topic::Veta, items.collect(), State::Live, ours());
        done
    }

    fn update(&self, app: &App, ask_id: &str, change: impl FnOnce(&mut Ask)) {
        self.change(app, |list| {
            if let Some(held) = list.iter_mut().find(|held| held.ask.ask_id == ask_id) {
                change(&mut held.ask);
            }
        });
    }
}

fn no_model(error: Error) -> Refusal {
    let (code, say) = match error {
        Error::ModelMissing => (
            "veta_model_missing",
            "The local model in the config is not installed, or it is not local. Veta cannot answer.",
        ),
        Error::BadReply => (
            "veta_backend_malformed",
            "What answers in the place of Ollama is not Ollama. Veta cannot answer.",
        ),
        _ => (
            "veta_backend_missing",
            "Ollama does not run on this machine. Without a local model Veta cannot answer.",
        ),
    };
    Refusal::new(StatusCode::SERVICE_UNAVAILABLE, code, say).retry(10)
}

pub async fn ask(
    Shared(app): Shared<Arc<App>>,
    request: Request,
) -> Result<(StatusCode, Json<AskStarted>), Refusal> {
    let input: AskInput = read_json(&app, request).await?;
    let module = input.module.filter(|module| !module.is_null());
    let module: Option<Module> = module
        .map(serde_json::from_value)
        .transpose()
        .map_err(|_| Refusal::bad("bad_input", "There is no such module."))?;
    let screen = input.screen.unwrap_or_default();
    if input.text.trim().is_empty() || input.text.len() > MAX_TEXT || screen.len() > MAX_TEXT {
        return Err(Refusal::bad(
            "bad_question",
            "A question needs 1 to 8192 bytes, and the screen at most 8192.",
        ));
    }
    let config = app.config.veta.as_ref();
    let config = config.ok_or_else(|| {
        let mut refusal = not_set_up("veta");
        refusal.1.code = "veta_not_set_up".into();
        refusal.1.say = "No local model is set up, so Veta cannot answer.".into();
        refusal
    })?;
    let place = app.parts.asks.places.clone().try_acquire_owned();
    let place = place.map_err(|_| {
        Refusal::new(
            StatusCode::TOO_MANY_REQUESTS,
            "veta_busy",
            "Veta still works on two questions. Cancel one or wait.",
        )
        .retry(10)
    })?;
    let local = Local::connect(veta_mind::Config {
        address: config.ollama,
        model: config.model.clone(),
    });
    let local = local.await.map_err(no_model)?;

    let shown = tools::Shown::default();
    let registry = tools::registry(&app, &shown).map_err(|_| {
        Refusal::new(
            StatusCode::INTERNAL_SERVER_ERROR,
            "part_failed",
            "Veta's tools could not be made. The other parts go on.",
        )
    })?;
    let ask_id = actions::new_id()?;
    let (cancel, cancelled) = oneshot::channel();
    let ask = Ask {
        ask_id: ask_id.clone(),
        state: AskState::Working,
        asked_at: now(),
        ended_at: None,
        request_id: None,
        problem: None,
    };
    app.parts.asks.change(&app, |list| {
        if list.len() == KEPT {
            // At most two of them are not over, and those are never the oldest of twenty for long.
            let over = list.iter().position(|held| held.ask.ended_at.is_some());
            list.remove(over.unwrap_or(0));
        }
        let cancel = Some(cancel);
        list.push_back(Held { ask, cancel });
    });

    let mut mind = Mind::new(Arc::new(local), registry);
    let mut reporter = None;
    let mut limits = Limits {
        tool_time: TOOL_TIME,
        ..Limits::default()
    };
    if let Some(terms) = &config.report {
        let made = Arc::new(report::Reporter::new(app.clone(), ask_id.clone(), terms));
        limits.report_time = made.time();
        // Nobody knows them before, so they are null and not a guess.
        let quote = Estimate {
            seconds: None,
            cost_microusd: None,
        };
        mind = mind.with_engine(Engine::new(made.clone(), quote));
        reporter = Some(made);
    }
    let turn = Turn {
        app,
        ask_id: ask_id.clone(),
        question: input.text,
        screen: Screen {
            module,
            text: (!screen.is_empty()).then_some(screen),
        },
        shown,
        reporter,
        place: Some(place),
    };
    tokio::spawn(turn.run(mind.with_limits(limits), cancelled));
    Ok((StatusCode::ACCEPTED, Json(AskStarted { ask_id })))
}

pub async fn cancel(
    Shared(app): Shared<Arc<App>>,
    Path(ask_id): Path<String>,
) -> Result<Json<Ask>, Refusal> {
    let known = app.parts.asks.change(&app, |list| {
        let held = list.iter_mut().find(|held| held.ask.ask_id == ask_id)?;
        let cancel = held.cancel.take().filter(|_| held.ask.ended_at.is_none());
        let sent = cancel.is_some_and(|cancel| cancel.send(()).is_ok());
        if sent {
            held.ask.state = AskState::Cancelled;
            held.ask.ended_at = Some(now());
        }
        Some((sent, held.ask.clone()))
    });
    match known {
        Some((true, ask)) => Ok(Json(ask)),
        Some((false, _)) => Err(actions::conflict(
            "ask_over",
            "This question has ended already.",
        )),
        None => Err(Refusal::new(
            StatusCode::NOT_FOUND,
            "ask_not_found",
            "There is no such question.",
        )),
    }
}

/// One question on its way.
struct Turn {
    app: Arc<App>,
    ask_id: String,
    question: String,
    screen: Screen,
    /// What the tool that prepares has shown, for the frame `offer`.
    shown: tools::Shown,
    reporter: Option<Arc<report::Reporter>>,
    /// Given back right before `done`, so whoever sees that can ask again.
    place: Option<OwnedSemaphorePermit>,
}

impl Turn {
    fn tell(&self, delta: &Delta) {
        let ask_id = self.ask_id.clone();
        let delta = json!(delta);
        self.app
            .hub
            .tell(Topic::Veta, Body::Delta { ask_id, delta });
    }

    fn offer(&self, prepared: Prepared) {
        let ask_id = self.ask_id.clone();
        let offer = Body::Offer { ask_id, prepared };
        self.app.hub.tell(Topic::Veta, offer);
    }

    async fn run(mut self, mind: Mind, cancelled: oneshot::Receiver<()>) {
        let mut turn = mind.ask(
            std::mem::take(&mut self.question),
            std::mem::take(&mut self.screen),
        );
        let mut state = AskState::Done;
        let mut said_done = false;
        let mut stop = pin!(async {
            tokio::select! {
                // Also when the sender is gone.
                _ = cancelled => {}
                () = crate::closed(self.app.closing.subscribe()) => {}
            }
        });
        loop {
            let delta = tokio::select! {
                biased;
                () = &mut stop => {
                    // This also drops a report under way, and that stops its request.
                    turn.cancel();
                    state = AskState::Cancelled;
                    break;
                }
                delta = turn.recv() => delta,
            };
            let Some(delta) = delta else { break };
            if matches!(delta, Delta::Done) {
                self.place = None;
            }
            self.tell(&delta);
            match delta {
                Delta::Error { .. } => {
                    state = AskState::Failed;
                    if let Some(Err(problem)) = self.shown.take() {
                        self.problem(problem);
                    }
                }
                Delta::Done => said_done = true,
                Delta::Prepared(prepared) => {
                    if let Some(Ok(shown)) = self.shown.take()
                        && shown.confirm_id == prepared.confirm_id
                    {
                        self.offer(shown);
                    }
                }
                Delta::EngineOffer { .. } => {
                    let yes = tokio::select! {
                        biased;
                        () = &mut stop => {
                            turn.cancel();
                            state = AskState::Cancelled;
                            break;
                        }
                        yes = self.ask_owner() => yes,
                    };
                    if !yes {
                        state = AskState::Declined;
                    }
                    turn.decide_engine(yes);
                }
                _ => {}
            }
        }
        if !said_done {
            let code = match state {
                AskState::Cancelled => Some(Error::Cancelled),
                AskState::Failed => None,
                // The task of the turn ended without a word.
                _ => Some(Error::BadReply),
            };
            if let Some(code) = code {
                let say = code.say();
                self.tell(&Delta::Error { code, say });
            }
            if state != AskState::Cancelled {
                state = AskState::Failed;
            }
            self.place = None;
            self.tell(&Delta::Done);
        }
        self.app.parts.asks.update(&self.app, &self.ask_id, |ask| {
            if ask.ended_at.is_none() {
                ask.state = state;
                ask.ended_at = Some(now());
            }
        });
    }

    fn problem(&self, problem: Problem) {
        self.app.parts.asks.update(&self.app, &self.ask_id, |ask| {
            ask.problem = Some(problem);
        });
    }

    fn set(&self, state: AskState) {
        self.app.parts.asks.update(&self.app, &self.ask_id, |ask| {
            if ask.ended_at.is_none() {
                ask.state = state;
            }
        });
    }

    /// Puts the report in front of the owner as an action of the gateway, and waits for its confirmation.
    async fn ask_owner(&self) -> bool {
        let Some(reporter) = &self.reporter else {
            return false;
        };
        let (will, target) = reporter.terms();
        let offered = actions::offer_report(&self.app, &self.ask_id, will, target).await;
        let (prepared, yes) = match offered {
            Ok(offered) => offered,
            Err(refusal) => {
                self.problem(refusal.1);
                return false;
            }
        };
        // Dropped with this future, so an offer of a cancelled question can no longer be confirmed.
        let _withdrawn = Withdraw(&self.app, prepared.confirm_id.clone());
        self.offer(prepared);
        self.set(AskState::Waiting);
        let granted = tokio::time::timeout(self.app.config.confirm_life, yes).await;
        let Ok(Ok(grant)) = granted else {
            return false;
        };
        reporter.give(grant);
        self.set(AskState::Working);
        true
    }
}

struct Withdraw<'a>(&'a App, String);

impl Drop for Withdraw<'_> {
    fn drop(&mut self) {
        self.0.actions.withdraw(&self.1);
    }
}
