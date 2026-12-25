//! Veta's per-turn tool loop. The host owns all effects and all owner decisions.
#![doc = include_str!("../README.md")]

mod local;
mod model;
mod tools;

use std::fmt;
use std::future::Future;
use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::Duration;

use futures_core::Stream;
use serde::Serialize;
use tokio::sync::{mpsc, oneshot};
use tokio::task::JoinHandle;

pub use local::{Config, Local};
pub use model::{Engine, Phase, ReportGateway, Request};
pub use tools::{Evidence, Kind, Module, Prepared, Registry, Source, Spec};

pub type Pending<'a, T> = Pin<Box<dyn Future<Output = Result<T, Error>> + Send + 'a>>;

/// Implementations must yield cooperatively and cancel on drop, not detach work.
pub trait Backend: Send + Sync {
    fn complete(&self, request: Request) -> Pending<'_, String>;

    /// Lookup backends can require exact extracts. Reviewed reports may paraphrase.
    fn requires_extract(&self) -> bool {
        false
    }
}

#[derive(Default, Serialize)]
pub struct Screen {
    pub module: Option<Module>,
    pub text: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "VetaState"))]
#[serde(rename_all = "snake_case")]
pub enum State {
    Listening,
    Thinking,
    Speaking,
}

/// A host quote for a single report. Unknown fields serialize as null.
#[derive(Clone, Copy, Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "VetaEstimate"))]
pub struct Estimate {
    pub seconds: Option<u32>,
    pub cost_microusd: Option<u64>,
}

/// Render text as plain text; source_id alone is a citation, never parse the prose.
#[derive(Clone, Debug, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "VetaDelta"))]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Delta {
    State {
        state: State,
    },
    Text {
        text: String,
        source_id: Option<String>,
    },
    Source(Source),
    ToolStart {
        name: String,
        module: Module,
    },
    ToolEnd {
        name: String,
        module: Module,
        ok: bool,
    },
    Prepared(Prepared),
    EngineOffer {
        estimate: Estimate,
        say: &'static str,
    },
    Done,
    Error {
        code: Error,
        say: &'static str,
    },
}

/// Closed vocabulary only: no request, adapter error, raw model output or path.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "VetaError"))]
#[serde(rename_all = "snake_case")]
pub enum Error {
    BackendMissing,
    ModelMissing,
    EngineMissing,
    BadReply,
    BadPlan,
    Registry,
    UnknownTool,
    Arguments,
    Tool,
    Limit,
    Timeout,
    Cancelled,
}

impl Error {
    pub fn say(self) -> &'static str {
        match self {
            Self::BackendMissing => "The assistant backend is unavailable.",
            Self::ModelMissing => "The configured local model is not installed or is not local.",
            Self::EngineMissing => "The report engine is unavailable.",
            Self::BadReply => "The backend returned an invalid answer.",
            Self::BadPlan => "That tool plan is not allowed.",
            Self::Registry => "Invalid or duplicate tool registration.",
            Self::UnknownTool => "That tool is not registered.",
            Self::Arguments => "Invalid tool arguments.",
            Self::Tool => "The tool failed or returned invalid evidence.",
            Self::Limit => "This turn exceeds a size or call limit.",
            Self::Timeout => "The request timed out.",
            Self::Cancelled => "Cancelled.",
        }
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.say())
    }
}

impl std::error::Error for Error {}

#[derive(Clone, Copy)]
pub struct Limits {
    pub calls: usize,
    pub bytes: usize,
    pub tool_time: Duration,
    pub backend_time: Duration,
    /// For the one report of the engine, which takes minutes and not seconds.
    pub report_time: Duration,
}

impl Default for Limits {
    fn default() -> Self {
        Self {
            calls: 6,
            bytes: 8192,
            tool_time: Duration::from_secs(5),
            backend_time: Duration::from_secs(120),
            report_time: Duration::from_secs(120),
        }
    }
}

#[derive(Clone)]
pub struct Mind {
    local: Arc<dyn Backend>,
    engine: Option<Arc<Engine>>,
    tools: Arc<Registry>,
    limits: Limits,
}

impl Mind {
    pub fn new(local: Arc<dyn Backend>, tools: Registry) -> Self {
        Self {
            local,
            tools: Arc::new(tools),
            engine: None,
            limits: Limits::default(),
        }
    }

    pub fn with_engine(mut self, engine: Engine) -> Self {
        self.engine = Some(Arc::new(engine));
        self
    }

    pub fn with_limits(mut self, limits: Limits) -> Self {
        self.limits = limits;
        self
    }

    /// Must be called in a Tokio runtime. No conversation state is shared between turns.
    pub fn ask(&self, text: impl Into<String>, screen: Screen) -> Turn {
        let (tx, rx) = mpsc::channel(16);
        let (approval, decision) = oneshot::channel();
        let mind = self.clone();
        let question = text.into();
        let task = tokio::spawn(async move {
            let outcome = mind.run(&question, screen, &tx, decision).await;
            if let Err(code) = outcome {
                let _ = emit(
                    &tx,
                    Delta::Error {
                        code,
                        say: code.say(),
                    },
                )
                .await;
            }
            let _ = emit(&tx, Delta::Done).await;
        });
        Turn {
            rx,
            task,
            approval: Some(approval),
            offered: false,
        }
    }

    async fn run(
        &self,
        question: &str,
        screen: Screen,
        tx: &mpsc::Sender<Delta>,
        decision: oneshot::Receiver<bool>,
    ) -> Result<(), Error> {
        let limits = self.limits;
        emit(
            tx,
            Delta::State {
                state: State::Listening,
            },
        )
        .await?;
        if question.len() > limits.bytes
            || screen.text.as_ref().is_some_and(|s| s.len() > limits.bytes)
        {
            return Err(Error::Limit);
        }
        emit(
            tx,
            Delta::State {
                state: State::Thinking,
            },
        )
        .await?;
        let hard = needs_report(question);
        let backend: &dyn Backend = if hard {
            let engine = self.engine.as_deref().ok_or(Error::EngineMissing)?;
            emit(
                tx,
                Delta::EngineOffer {
                    estimate: engine.estimate,
                    say: "Send the question, screen and read results to Engine for one report?",
                },
            )
            .await?;
            if !decision.await.unwrap_or(false) {
                return Ok(());
            }
            engine
        } else {
            self.local.as_ref()
        };

        // Freeze the entire plan before exposing any untrusted text. Even the
        // gateway receives only one answer request, never a planning capability.
        let specs = self.tools.specs(hard);
        let mut evidence: Vec<Evidence> = Vec::new();
        if !specs.is_empty() {
            let plan: model::Plan = model::query(
                self.local.as_ref(),
                Request::plan(question, &screen, &specs, limits.calls),
                limits.backend_time,
            )
            .await?;
            if plan.calls.len() > limits.calls {
                return Err(Error::Limit);
            }
            let allow_prepare = !hard && plan.calls.len() == 1;
            for call in plan.calls {
                match self.tools.run(call, allow_prepare, limits, tx).await? {
                    tools::Output::Read(Some(record)) => {
                        if evidence
                            .iter()
                            .any(|e| e.source.id == record.source.id && e.source != record.source)
                        {
                            return Err(Error::Tool);
                        }
                        if !evidence.iter().any(|e| e.source == record.source) {
                            emit(tx, Delta::Source(record.source.clone())).await?;
                        }
                        evidence.push(record);
                    }
                    tools::Output::Read(None) => {}
                    tools::Output::Prepare(action) => {
                        emit(
                            tx,
                            Delta::State {
                                state: State::Speaking,
                            },
                        )
                        .await?;
                        return emit(tx, Delta::Prepared(action)).await;
                    }
                }
            }
        }
        let request = Request::answer(question, &screen, &evidence, hard);
        let time = if hard {
            limits.report_time
        } else {
            limits.backend_time
        };
        let sentences = model::answer(backend, request, time, &evidence).await?;
        emit(
            tx,
            Delta::State {
                state: State::Speaking,
            },
        )
        .await?;
        for sentence in sentences {
            emit(tx, sentence).await?;
        }
        Ok(())
    }
}

/// Only owner text can request a report. Distinguish verbs from document names
/// ("research this" versus "where is my research paper?").
pub fn needs_report(question: &str) -> bool {
    let lower = question.to_lowercase();
    let words: Vec<_> = lower
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect();
    let mut request = words.as_slice();
    while let ["please" | "veta", rest @ ..]
    | ["can" | "could" | "would" | "will", "you", rest @ ..] = request
    {
        request = rest;
    }
    if request.iter().any(|word| {
        matches!(
            *word,
            "analyze"
                | "analyse"
                | "compare"
                | "optimize"
                | "optimise"
                | "synthesize"
                | "synthesise"
                | "investigate"
                | "evaluate"
                | "prioritize"
                | "diagnose"
                | "versus"
                | "vs"
        )
    }) {
        return true;
    }
    match request {
        [
            "why" | "research" | "forecast" | "report" | "plan" | "predict",
            ..,
        ]
        | ["how" | "what" | "which", "should", ..] => true,
        [
            "show" | "read" | "open" | "find" | "list" | "when" | "where",
            ..,
        ]
        | ["what", "is" | "s" | "was" | "are", ..] => false,
        _ => {
            request.len() > 60
                || request.iter().any(|word| {
                    matches!(
                        *word,
                        "analysis"
                            | "report"
                            | "strategy"
                            | "plan"
                            | "forecast"
                            | "research"
                            | "why"
                            | "tradeoffs"
                            | "comparison"
                    )
                })
        }
    }
}

async fn emit(tx: &mpsc::Sender<Delta>, delta: Delta) -> Result<(), Error> {
    tx.send(delta).await.map_err(|_| Error::Cancelled)
}

/// One live turn is also its consent capability. Only the host has this handle.
pub struct Turn {
    rx: mpsc::Receiver<Delta>,
    task: JoinHandle<()>,
    approval: Option<oneshot::Sender<bool>>,
    offered: bool,
}

impl Turn {
    pub async fn recv(&mut self) -> Option<Delta> {
        std::future::poll_fn(|cx| Pin::new(&mut *self).poll_next(cx)).await
    }

    /// False if no offer has been delivered yet or it has already been answered.
    pub fn decide_engine(&mut self, yes: bool) -> bool {
        self.offered && self.approval.take().is_some_and(|tx| tx.send(yes).is_ok())
    }

    /// Discard queued deltas too. No need to drain or poll the stream to cancel.
    pub fn cancel(&mut self) {
        self.task.abort();
        self.approval.take();
        self.rx.close();
        while self.rx.try_recv().is_ok() {}
    }
}

impl Stream for Turn {
    type Item = Delta;

    fn poll_next(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Delta>> {
        let next = self.rx.poll_recv(cx);
        if matches!(next, Poll::Ready(Some(Delta::EngineOffer { .. }))) {
            self.offered = true;
        }
        next
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        self.task.abort();
    }
}
