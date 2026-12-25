use std::time::Duration;

use serde::Deserialize;
use serde_json::json;
use tokio::time::timeout;

use crate::{Backend, Delta, Error, Evidence, Pending, Screen, Spec, tools::Call};

const PROMPT: &str = include_str!("prompt.txt");
const MAX_REPLY: usize = 16 * 1024;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Phase {
    Plan,
    Answer,
}

/// A new, stateless exchange. Do not append chat history or log these fields.
pub struct Request {
    approved: bool,
    pub phase: Phase,
    pub system: &'static str,
    pub input: String,
}

impl Request {
    pub(crate) fn plan(question: &str, screen: &Screen, tools: &[&Spec], max_calls: usize) -> Self {
        Self {
            phase: Phase::Plan,
            approved: false,
            system: PROMPT,
            input: json!({
                "phase":"PLAN", "question":question, "module":screen.module,
                "tools":tools, "max_calls":max_calls
            })
            .to_string(),
        }
    }

    pub(crate) fn answer(
        question: &str,
        screen: &Screen,
        evidence: &[Evidence],
        approved: bool,
    ) -> Self {
        // Escape fence characters after JSON encoding. Neither values nor metadata
        // can close this block. This phase has no tool dispatch capability.
        let data = json!({"screen": screen, "evidence": evidence})
            .to_string()
            .replace('<', "\\u003c")
            .replace('>', "\\u003e")
            .replace('`', "\\u0060");
        let header = json!({"phase":"ANSWER", "question":question});
        Self {
            phase: Phase::Answer,
            approved,
            system: PROMPT,
            input: format!("{header}\n<data>{data}</data>"),
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Plan {
    pub calls: Vec<Call>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Answer {
    claims: Vec<Claim>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Claim {
    text: String,
    source: Option<String>,
}

pub(crate) async fn query<T: serde::de::DeserializeOwned>(
    backend: &dyn Backend,
    request: Request,
    duration: Duration,
) -> Result<T, Error> {
    let raw = timeout(duration, backend.complete(request))
        .await
        .map_err(|_| Error::Timeout)??;
    if raw.len() > MAX_REPLY {
        return Err(Error::Limit);
    }
    serde_json::from_str(&raw).map_err(|_| Error::BadReply)
}

pub(crate) async fn answer(
    backend: &dyn Backend,
    request: Request,
    duration: Duration,
    evidence: &[Evidence],
) -> Result<Vec<Delta>, Error> {
    let Answer { claims } = query(backend, request, duration).await?;
    let mut deltas = Vec::new();
    for claim in claims {
        // Inline citations have no authority. Don't let an invented [id] survive
        // in prose, even alongside a real id in the typed field.
        let mut text = String::new();
        let mut depth = 0_usize;
        let mut inline = false;
        for c in claim.text.chars() {
            match c {
                '[' => {
                    depth += 1;
                    inline = true;
                }
                ']' => {
                    depth = depth.saturating_sub(1);
                    inline = true;
                }
                _ if depth == 0 => text.push(c),
                _ => {}
            }
        }
        let source_id = claim
            .source
            .filter(|id| !inline && evidence.iter().any(|e| e.source.id == *id));
        for sentence in sentences(&text) {
            if deltas.len() >= 64 {
                return Err(Error::Limit);
            }
            let mut text = sentence.to_owned();
            if source_id.is_none() {
                text.push_str(" (not checked)");
            }
            deltas.push(Delta::Text {
                text,
                source_id: source_id.clone(),
            });
        }
    }
    if deltas.is_empty() {
        deltas.push(Delta::Text {
            text: "I don't know.".into(),
            source_id: None,
        });
    }
    Ok(deltas)
}

// Keep decimal points and times intact. Every fragment inherits its claim's provenance.
fn sentences(mut text: &str) -> impl Iterator<Item = &str> {
    std::iter::from_fn(move || {
        text = text.trim_start();
        if text.is_empty() {
            return None;
        }
        let end = text
            .match_indices(['.', '!', '?', '\n', '。', '！', '？'])
            .map(|(i, c)| (i + c.len(), c))
            .find(|(i, c)| {
                !matches!(*c, "." | "!" | "?") || text[*i..].starts_with(char::is_whitespace)
            })
            .map_or(text.len(), |(i, _)| i);
        let (sentence, rest) = text.split_at(end);
        text = rest;
        Some(sentence.trim_end())
    })
}

/// Implemented by the gateway. One approved request, read-only report only.
/// Return the claims JSON, not free-form report text. Drop must cancel the request.
pub trait ReportGateway: Send + Sync {
    fn report(&self, request: Request) -> Pending<'_, String>;
}

pub struct Engine {
    gateway: std::sync::Arc<dyn ReportGateway>,
    pub(crate) estimate: crate::Estimate,
}

impl Engine {
    pub fn new(gateway: std::sync::Arc<dyn ReportGateway>, estimate: crate::Estimate) -> Self {
        Self { gateway, estimate }
    }
}

impl Backend for Engine {
    fn complete(&self, request: Request) -> Pending<'_, String> {
        if request.phase != Phase::Answer || !request.approved {
            return Box::pin(async { Err(Error::BadPlan) });
        }
        self.gateway.report(request)
    }
}
