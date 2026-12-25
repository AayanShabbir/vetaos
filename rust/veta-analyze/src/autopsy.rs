//! Why a run broke, with the events that prove it.
//!
//! What the engine and the runner wrote (`code`, `error`, exit code) decides first. The words of a tool only
//! say why the tool gave up, and only near the end: an agent also prints the files it reads.
use std::borrow::Cow;
use std::cmp::Reverse;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::model::{Event, EventRef, RequestState, Run, RunState};
use crate::shape::shape;

/// How many lines of output before the end can explain it.
const TAIL: usize = 40;
/// The runner splits a longer line into events of this many bytes, less at most one character.
const SPLIT_BYTES: usize = 8192 - 3;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Cause {
    TimeLimit,
    SignIn,
    Quota,
    TestFailed,
    ToolCrash,
    StoppedByOwner,
    LostMachine,
    Unknown,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Certainty {
    /// The engine or the runner recorded this cause.
    Proven,
    /// Read from what the tool printed, or from an exit code that has more than one meaning.
    Likely,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Link {
    pub event: EventRef,
    /// Our own words, never the text of the event.
    pub why: Cow<'static, str>,
    /// This event proves the cause. False: it only belongs to the end.
    pub proves: bool,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Autopsy {
    pub run_id: String,
    pub harness: String,
    pub kind: String,
    pub state: RunState,
    /// Null when the run did not break: it succeeded or has not ended.
    pub cause: Option<Cause>,
    /// Null when the cause is unknown or null.
    pub certainty: Option<Certainty>,
    /// The code of the engine or the runner, when it gave one.
    pub code: Option<String>,
    pub exit_code: Option<i64>,
    /// The earliest event of the chain.
    pub first_bad: Option<EventRef>,
    /// From the end back to the first bad event.
    pub chain: Vec<Link>,
    pub last_good: Option<EventRef>,
    /// Hash of the wording of the failure, for `fingerprint`.
    pub shape: Option<String>,
}

/// `events` may hold other runs too, in any order and more than once.
pub fn autopsy(run: &Run, events: &[Event]) -> Autopsy {
    let own: Vec<&Event> = events.iter().filter(|e| e.run_id == run.run_id).collect();
    examine(run, own)
}

pub(crate) fn examine(run: &Run, mut events: Vec<&Event>) -> Autopsy {
    events.sort_by_key(|e| e.seq);
    events.dedup_by_key(|e| e.seq);
    let state = final_state(run.state, &events);
    let mut found = Autopsy {
        run_id: run.run_id.clone(),
        harness: run.harness.clone(),
        kind: run.kind.clone(),
        state,
        cause: None,
        certainty: None,
        code: None,
        exit_code: None,
        first_bad: None,
        chain: Vec::new(),
        last_good: None,
        shape: None,
    };
    if !state.is_end() || state == RunState::Succeeded {
        found.last_good = last_good(&events);
        return found;
    }

    // An owner's verdict can follow the event that broke the run, so look at every bad end.
    let ends: Vec<usize> = (0..events.len())
        .rev()
        .filter(|i| is_bad_end(events[*i]))
        .collect();
    let end = ends.last().copied().unwrap_or(events.len());
    let reasoned = ends
        .iter()
        .copied()
        .find(|i| reason(events[*i]).is_some())
        .or(ends.last().copied());
    found.code = reasoned.and_then(|i| reason(events[i])).map(String::from);
    let start = (0..end)
        .rev()
        .find(|i| events[*i].kind == "container_started")
        .unwrap_or(0);
    let exit = (start..end)
        .rev()
        .find_map(|i| Some((i, exited(events[i])?)));
    found.exit_code = reasoned
        .and_then(|i| events[i].payload.as_ref()?.exit_code)
        .or(exit.map(|(_, code)| code));

    let ended = reasoned.map(|i| events[i]);
    let recorded = ended.and_then(|event| recorded_cause(event, state, run.request_state));
    let mut tail: Vec<(usize, &'static str)> = Vec::new();
    let mut words = None;

    if let Some((cause, certainty, _)) = recorded {
        found.cause = Some(cause);
        found.certainty = certainty;
        if cause == Cause::TestFailed {
            let failed = failed_tests(&events[start..end]);
            words = Some(failed.names);
            tail.extend(failed.first.map(|i| (start + i, "the first failed test")));
        }
    } else if state == RunState::Failed || found.code.as_deref() == Some("harness_exit") {
        let spoken: Vec<(usize, Cow<'_, str>)> = (start..end)
            .rev()
            .filter(|i| is_output(events[*i]))
            .take(TAIL)
            .filter_map(|i| Some((i, complaint(&events, i)?)))
            .collect();
        let signals: Vec<_> = spoken
            .iter()
            .filter_map(|(i, text)| signal(text).map(|(cause, why)| (*i, cause, why, text)))
            .collect();
        // The last clear word counts. A crash is only the form in which a tool gives up.
        let winner = signals
            .iter()
            .find(|(_, cause, ..)| *cause != Cause::ToolCrash)
            .or(signals.first());
        if let Some((_, cause, _, text)) = winner {
            found.cause = Some(*cause);
            found.certainty = Some(Certainty::Likely);
            words = Some(shape(text));
            tail.extend(
                signals
                    .iter()
                    .filter(|(_, other, ..)| other == cause)
                    .map(|(i, _, why, _)| (*i, *why)),
            );
        } else if found.code.is_some() || found.exit_code.is_some_and(|code| code != 0) {
            found.cause = Some(Cause::ToolCrash);
            found.certainty = Some(Certainty::Likely);
        }
        if found.cause == Some(Cause::ToolCrash) {
            // A stack trace starts with a fixed line; what went wrong stands last.
            words = spoken
                .iter()
                .find(|(i, text)| {
                    // A plain line on stdout is progress, and that differs from run to run.
                    let line = data(events[*i]).unwrap_or_default();
                    (events[*i].kind == "stderr" || is_json_line(line)) && !text.trim().is_empty()
                })
                .map(|(_, text)| shape(text))
                .or(words);
        }
    }
    let cause = *found.cause.get_or_insert(Cause::Unknown);
    let crashed = cause == Cause::ToolCrash;
    if crashed
        && found
            .exit_code
            .is_some_and(|code| (129..160).contains(&code))
    {
        found.certainty = Some(Certainty::Proven);
    }

    for i in ends {
        let (why, proves) = match recorded {
            _ if reasoned != Some(i) => ("the run ended here", false),
            Some((cause, _, why)) => (why, cause != Cause::Unknown),
            None if found.code.is_some() => ("the tool gave up", crashed),
            None => ("the run ended here", crashed),
        };
        found.chain.push(Link {
            event: events[i].into(),
            why: why.into(),
            proves,
        });
    }
    if let Some((i, code)) = exit.filter(|(_, code)| *code != 0) {
        found.chain.push(Link {
            event: events[i].into(),
            why: match code {
                129..160 => "the tool was ended by a signal",
                _ => "the tool ended with an error code",
            }
            .into(),
            proves: crashed,
        });
    }
    for (i, why) in tail {
        found.chain.push(Link {
            event: events[i].into(),
            why: why.into(),
            proves: true,
        });
    }
    // The last output can be stored after the exit code.
    found.chain.sort_by_key(|link| Reverse(link.event.seq));
    found.first_bad = found.chain.last().map(|link| link.event.clone());
    let before = found.first_bad.as_ref().map_or(events.len(), |bad| {
        events.partition_point(|event| event.seq < bad.seq)
    });
    found.last_good = last_good(&events[..before]);
    found.shape = words
        .filter(|words| !words.is_empty())
        .map(|words| hash(&words));
    found
}

/// Groups the same failure. Blind to times, ids, paths and numbers. `None` when nothing broke.
pub fn fingerprint(autopsy: &Autopsy) -> Option<String> {
    let cause = autopsy.cause?;
    let name = serde_json::to_value(cause).ok()?;
    // Which tool ran does not matter when its machine went away or somebody stopped it.
    let own = !matches!(cause, Cause::LostMachine | Cause::StoppedByOwner);
    let part = |text: &str| if own { shape(text) } else { String::new() };
    let key = [
        part(&autopsy.harness),
        part(&autopsy.kind),
        // A run stopped before it started has the code `stopped`, a running one has none.
        autopsy
            .code
            .as_deref()
            .filter(|_| cause != Cause::StoppedByOwner)
            .map(shape)
            .unwrap_or_default(),
        autopsy.shape.clone().unwrap_or_default(),
    ]
    .join("\n");
    Some(format!("{}-{}", name.as_str()?, hash(&key)))
}

fn hash(text: &str) -> String {
    let full = format!("{:x}", Sha256::digest(text.as_bytes()));
    full[..16].to_string()
}

/// The run row is written after the event, so an end in the row counts first.
fn final_state(row: RunState, events: &[&Event]) -> RunState {
    let ended = || {
        events
            .iter()
            .rev()
            .filter_map(|e| e.state)
            .find(|s| s.is_end())
    };
    if row.is_end() {
        row
    } else {
        ended().unwrap_or(row)
    }
}

fn is_bad_end(event: &Event) -> bool {
    event
        .state
        .is_some_and(|s| s.is_end() && s != RunState::Succeeded)
}

/// The code of an end event. Other text than a plain code is not repeated.
fn reason(event: &Event) -> Option<&str> {
    let payload = event.payload.as_ref()?;
    payload
        .code
        .as_deref()
        .or(payload.error.as_deref())
        .filter(|code| {
            (1..=64).contains(&code.len())
                && code.bytes().all(|b| b.is_ascii_lowercase() || b == b'_')
        })
}

type Recorded = (Cause, Option<Certainty>, &'static str);

/// The codes of engine/veta_engine/dispatch.py and runner/veta_runner/lifecycle.py.
fn recorded_cause(
    event: &Event,
    state: RunState,
    request: Option<RequestState>,
) -> Option<Recorded> {
    use Certainty::Proven;
    let recorded = match reason(event) {
        Some("deadline_exceeded") => (Cause::TimeLimit, Some(Proven), "the time limit was reached"),
        Some("account_changed") => (
            Cause::SignIn,
            Some(Proven),
            "the signed-in account is not the approved one",
        ),
        Some("check_failed" | "tests_changed") => (
            Cause::TestFailed,
            Some(Proven),
            "the check run found failed tests",
        ),
        Some("heartbeat_lost") => (Cause::LostMachine, Some(Proven), "the runner went silent"),
        Some("runner_restarted") => (Cause::LostMachine, Some(Proven), "the runner restarted"),
        Some("stop_unproven") => (
            Cause::LostMachine,
            Some(Proven),
            "the runner never confirmed the stop",
        ),
        Some("stopped") => stopped(request),
        // The runner gives a stopped run no code. For a tool that writes outside, the engine stores `unknown`.
        None if event.state == Some(RunState::Cancelled) || state == RunState::Cancelled => {
            stopped(request)
        }
        None if event.kind == "finished" && event.state == Some(RunState::Unknown) => {
            stopped(request)
        }
        None | Some("harness_exit") => return None,
        Some(_) => (Cause::Unknown, None, "the run ended with this code"),
    };
    Some(recorded)
}

fn stopped(request: Option<RequestState>) -> Recorded {
    match request {
        Some(RequestState::Stopped) => (
            Cause::StoppedByOwner,
            Some(Certainty::Proven),
            "the owner stopped the request",
        ),
        // The engine stops what is left when a request ends, and an owner can stop one run before that.
        Some(RequestState::Done | RequestState::NeedsOwner) => (
            Cause::Unknown,
            None,
            "the run was stopped, by the owner or because its request ended",
        ),
        _ => (
            Cause::StoppedByOwner,
            Some(Certainty::Likely),
            "the run was stopped",
        ),
    }
}

fn data(event: &Event) -> Option<&str> {
    event.payload.as_ref()?.data.as_deref()
}

fn is_output(event: &Event) -> bool {
    matches!(event.kind.as_str(), "stdout" | "stderr")
}

fn exited(event: &Event) -> Option<i64> {
    (event.kind == "container_exited").then(|| data(event)?.trim().parse().ok())?
}

/// What a line of output says went wrong, if it can say so at all.
///
/// Tools answer in JSON lines. There only an error of the tool itself counts: the other lines carry what the
/// agent read and wrote. Shapes: https://github.com/openai/codex/issues/68832 and the `result` line of Claude.
fn complaint<'a>(events: &[&'a Event], at: usize) -> Option<Cow<'a, str>> {
    let event = events[at];
    let text = data(event)?;
    let split = events[..at]
        .iter()
        .rev()
        .find(|e| e.kind == event.kind)
        .and_then(|before| data(before))
        .is_some_and(|before| {
            before.len() >= SPLIT_BYTES || (is_json_line(before) && json(before).is_none())
        });
    if split || text.len() >= SPLIT_BYTES {
        return None;
    }
    if !is_json_line(text) {
        return Some(text.into());
    }
    let line = json(text)?;
    let kind = line["type"].as_str().unwrap_or_default();
    let item = &line["item"];
    let failed = matches!(kind, "error" | "turn.failed")
        || line["is_error"] == true
        || (item["type"] == "error" && item["severity"] != "warning");
    if !failed {
        return None;
    }
    [
        &line["error"]["message"],
        &line["message"],
        &line["error"],
        &line["result"],
        &item["message"],
    ]
    .into_iter()
    .find_map(Value::as_str)
    .map(|text| text.to_string().into())
}

fn is_json_line(text: &str) -> bool {
    text.trim_start().starts_with('{')
}

fn json(text: &str) -> Option<Value> {
    serde_json::from_str(text).ok()
}

const QUOTA: [&str; 15] = [
    "usage limit",
    "rate limit",
    "rate_limit",
    "session limit",
    "weekly limit",
    "spend limit",
    "opus limit",
    "sonnet limit",
    "too many requests",
    "request rejected (429)",
    "quota exceeded",
    "exceeded your current quota",
    "insufficient_quota",
    "credit balance is too low",
    "out of usage credits",
];
const SIGN_IN: [&str; 16] = [
    "run /login",
    "not logged in",
    "login expired",
    "login required",
    "sign in again",
    "failed to authenticate",
    "authentication_error",
    "authentication required",
    "invalid authentication credentials",
    "invalid api key",
    "incorrect api key",
    "invalid auth token",
    "401 unauthorized",
    "oauth token",
    "refresh your login",
    "could not resolve authentication method",
];
const CRASH: [&str; 8] = [
    "panicked at",
    "traceback (most recent call last)",
    "segmentation fault",
    "core dumped",
    "out of memory",
    "fatal error:",
    "uncaught exception",
    "unhandled exception",
];

fn signal(text: &str) -> Option<(Cause, &'static str)> {
    if failed_test(text).is_some() {
        return Some((Cause::TestFailed, "the tool says tests failed"));
    }
    let text = text.to_lowercase();
    let has = |phrases: &[&str]| phrases.iter().any(|phrase| text.contains(phrase));
    if has(&QUOTA) {
        Some((Cause::Quota, "the tool says a usage limit was hit"))
    } else if has(&SIGN_IN) {
        Some((Cause::SignIn, "the tool says its sign-in was refused"))
    } else if has(&["test result: failed", "tests failed"]) || counts_failed(&text) {
        Some((Cause::TestFailed, "the tool says tests failed"))
    } else if has(&CRASH) {
        Some((Cause::ToolCrash, "the tool printed a crash"))
    } else {
        None
    }
}

/// `3 failed, 10 passed`, but not `0 failed`.
fn counts_failed(text: &str) -> bool {
    let words: Vec<&str> = text.split_whitespace().collect();
    words.windows(2).any(|pair| {
        pair[1].trim_end_matches([',', ';']) == "failed"
            && pair[0].parse::<u64>().is_ok_and(|count| count > 0)
    })
}

/// The name in the line that a test tool prints for one failed test.
fn failed_test(line: &str) -> Option<&str> {
    let line = line.trim();
    let name = line
        .strip_prefix("FAILED ")
        .or_else(|| line.strip_prefix("FAIL "))
        .or_else(|| line.strip_prefix("test ")?.strip_suffix(" ... FAILED"))?;
    name.split(" - ").next()
}

struct FailedTests {
    first: Option<usize>,
    /// Sorted, so that the order of the tests does not matter.
    names: String,
}

fn failed_tests(events: &[&Event]) -> FailedTests {
    let mut first = None;
    let mut names = Vec::new();
    for (i, event) in events.iter().enumerate().filter(|(_, e)| is_output(e)) {
        if let Some(name) = data(event).and_then(failed_test) {
            first.get_or_insert(i);
            names.push(shape(name));
        }
    }
    names.sort();
    names.dedup();
    FailedTests {
        first,
        names: names.join("\n"),
    }
}

fn last_good(events: &[&Event]) -> Option<EventRef> {
    (0..events.len())
        .rev()
        .find(|i| {
            let event = events[*i];
            let fine = match event.kind.as_str() {
                "stdout" => {
                    data(event).is_some_and(|text| !text.trim().is_empty())
                        && complaint(events, *i).is_none_or(|text| signal(&text).is_none())
                }
                "stderr" => false,
                "container_exited" => exited(event) == Some(0),
                _ => true,
            };
            fine && !is_bad_end(event)
        })
        .map(|i| events[i].into())
}
