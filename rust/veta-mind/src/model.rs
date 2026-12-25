use std::time::Duration;

use serde::Deserialize;
use serde_json::{Value, json};
use tokio::time::timeout;

use crate::{
    Backend, Delta, Error, Evidence, Pending, Screen, Spec,
    tools::{Call, identifier},
};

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
    question: String,
    /// The screen text, and the id, label and text of each record.
    data: (Option<String>, Vec<[String; 3]>),
    pub(crate) format: Value,
    pub phase: Phase,
    pub system: &'static str,
    pub input: String,
}

impl Request {
    pub(crate) fn plan(question: &str, screen: &Screen, tools: &[&Spec], max_calls: usize) -> Self {
        let names: Vec<_> = tools.iter().map(|tool| &tool.name).collect();
        Self {
            format: json!({
                "type":"object", "required":["calls"], "additionalProperties":false,
                "properties":{"calls":{"type":"array","maxItems":max_calls,"items":{
                    "type":"object","required":["name","args"],"additionalProperties":false,
                    "properties":{"name":{"type":"string","enum":names},"args":{}}
                }}}
            }),
            phase: Phase::Plan,
            approved: false,
            question: question.into(),
            data: Default::default(),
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
        let data = fenced(&json!({"screen": screen, "evidence": evidence}));
        let header = json!({"phase":"ANSWER", "question":question});
        // Constrain generation, then validate again in Rust. The untrusted body
        // never participates in the schema, only IDs supplied by the adapter.
        let format = if evidence.is_empty() {
            json!("json")
        } else {
            let mut ids: Vec<_> = evidence.iter().map(|e| Some(&e.source.id)).collect();
            ids.sort_unstable();
            ids.dedup();
            ids.push(None);
            json!({
                "type":"object","required":["claims"],"additionalProperties":false,
                "properties":{"claims":{"type":"array","maxItems":64,"items":{
                    "type":"object","required":["text","source"],"additionalProperties":false,
                    "properties":{"text":{"type":"string"},"source":{"enum":ids}}
                }}}
            })
        };
        Self {
            format,
            phase: Phase::Answer,
            approved,
            question: question.into(),
            data: (
                screen.text.clone(),
                evidence
                    .iter()
                    .map(|e| [&e.source.id, &e.source.label, &e.text].map(Clone::clone))
                    .collect(),
            ),
            system: PROMPT,
            input: format!("{header}\n<data>{data}</data>"),
        }
    }

    /// The question with its data in at most `most` characters, for a report engine with a short task.
    /// Data that does not fit is cut at the end of a line, every record by the same measure, and says so.
    /// `None` when not even the question fits. The data stays inside one fence, as in `input`.
    pub fn brief(&self, before: &str, most: usize) -> Option<String> {
        let (screen, records) = &self.data;
        let build = |share: usize| {
            let records: Vec<_> = records
                .iter()
                .map(|[id, label, text]| json!({"id":id, "label":label, "text":cut(text, share)}))
                .collect();
            let screen = screen.as_ref().map(|text| cut(text, share));
            let data = fenced(&json!({"screen":screen, "evidence":records}));
            format!(
                "{before}\nThe question: {}\n<data>{data}</data>",
                fence_free(&self.question)
            )
        };
        let fits = |share: &usize| build(*share).chars().count() <= most;
        // The longest share that fits. Growing it by one never makes the text shorter by much, so halving is enough.
        let (mut low, mut high) = (0, most);
        if !fits(&low) {
            return None;
        }
        while low < high {
            let middle = (low + high).div_ceil(2);
            if fits(&middle) {
                low = middle;
            } else {
                high = middle - 1;
            }
        }
        Some(build(low))
    }
}

const CUT: &str = "(the rest did not fit)";

fn cut(text: &str, most: usize) -> String {
    if text.chars().count() <= most {
        return text.into();
    }
    let mut kept = String::new();
    let mut left = most;
    for line in text.lines() {
        let Some(rest) = left.checked_sub(line.chars().count() + 1) else {
            break;
        };
        left = rest;
        kept.push_str(line);
        kept.push('\n');
    }
    kept + CUT
}

/// JSON without the characters that could open or close a fence.
fn fenced(data: &Value) -> String {
    data.to_string()
        .replace('<', "\\u003c")
        .replace('>', "\\u003e")
        .replace('`', "\\u0060")
}

fn fence_free(text: &str) -> String {
    text.replace(['<', '>', '`'], " ")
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
    let refusal = matches!(claims.as_slice(), [Claim { text, source: None }]
        if text.trim() == "I don't know.");
    for claim in claims {
        for sentence in sentences(&claim.text) {
            if deltas.len() >= 64 {
                return Err(Error::Limit);
            }
            let mut text = strip_references(sentence);
            let source_id = claim.source.as_ref().filter(|id| {
                text == sentence
                    && evidence.iter().any(|record| {
                        record.source.id == **id
                            && (!backend.requires_extract()
                                || sentences(&record.text).any(|line| same_extract(line, sentence)))
                    })
            });
            if source_id.is_none() && !refusal {
                text.push_str(" (not checked)");
            }
            deltas.push(Delta::Text {
                text,
                source_id: source_id.cloned(),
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

fn same_extract(line: &str, sentence: &str) -> bool {
    line.strip_suffix('.').unwrap_or(line) == sentence.strip_suffix('.').unwrap_or(sentence)
}

// A standalone trailing [id] looks like a citation. A UI label in a sentence,
// a subscript, a quoted code span or an unmatched bracket is ordinary prose.
// Only the separate source field can *grant* a citation.
fn strip_references(sentence: &str) -> String {
    let body = sentence.trim_end_matches(['.', '!', '?', '。', '！', '？']);
    let mut rest = body;
    while let Some((prefix, id)) = rest.strip_suffix(']').and_then(|s| s.rsplit_once('[')) {
        if !identifier(id) || !prefix.ends_with(char::is_whitespace) {
            break;
        }
        rest = prefix.trim_end();
    }
    format!("{rest}{}", &sentence[body.len()..])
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
