//! Why a run broke, with the events that prove it.
//!
//! What the engine and the runner wrote (`code`, `error`, exit code) decides first, then the error code that a
//! tool gave. The words of a tool only say why it gave up, and only near the end: an agent also prints the
//! files it reads.
use std::borrow::Cow;
use std::cmp::Reverse;

use serde::de::IgnoredAny;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::model::{Event, EventRef, RequestState, Run, RunState};
use crate::shape::shape;

/// How many lines of output before the end can explain it.
const TAIL: usize = 40;
/// The runner cuts a longer line, before the first character that does not fit.
const LINE_BYTES: usize = 8192;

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
    /// The engine or the runner recorded this cause, or the tool gave an error code that means it.
    Proven,
    /// Read from the words of the tool, or from an exit code that has more than one meaning.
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
    /// Somebody or something stopped the run. The cause says who, when that is known.
    #[serde(default)]
    pub stopped: bool,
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
        stopped: false,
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
    let recorded = ended.and_then(|event| recorded_cause(event, state, run));
    let mut tail: Vec<(usize, &'static str)> = Vec::new();
    let mut words = None;

    if let Some((cause, certainty, _)) = recorded {
        found.stopped = ended.is_some_and(|event| was_stopped(event, state));
        found.cause = Some(cause);
        found.certainty = certainty;
        if cause == Cause::TestFailed {
            let failed = failed_tests(&events[start..end]);
            words = Some(failed.names);
            tail.extend(failed.first.map(|i| (start + i, "the first failed test")));
        }
    } else if state == RunState::Failed || found.code.as_deref() == Some("harness_exit") {
        let spoken: Vec<(usize, Complaint<'_>)> = (start..end)
            .rev()
            .filter(|i| is_output(events[*i]))
            .take(TAIL)
            .filter_map(|i| Some((i, complaint(&events, i)?)))
            .collect();
        let signals: Vec<(usize, Signal, &Complaint<'_>)> = spoken
            .iter()
            .filter_map(|(i, said)| Some((*i, signal(said)?, said)))
            .collect();
        let killed = found.exit_code.is_some_and(is_signal);
        // The last one of the best kind counts. An error that no rule knows is still no crash.
        let winner = signals
            .iter()
            .filter(|(_, signal, _)| !(killed && signal.rank == Rank::Reported))
            .min_by_key(|(_, signal, _)| signal.rank);
        if let Some((_, best, said)) = winner {
            found.cause = Some(best.cause);
            found.certainty = match best.rank {
                _ if best.cause == Cause::Unknown => None,
                Rank::Code => Some(Certainty::Proven),
                _ => Some(Certainty::Likely),
            };
            words = Some(shape(&said.text));
            tail.extend(
                signals
                    .iter()
                    .filter(|(_, signal, _)| signal.cause == best.cause)
                    .map(|(i, signal, _)| (*i, signal.why)),
            );
        } else if found.code.is_some() || found.exit_code.is_some_and(|code| code != 0) {
            found.cause = Some(Cause::ToolCrash);
            found.certainty = Some(Certainty::Likely);
        }
        if found.cause == Some(Cause::ToolCrash) {
            // A stack trace starts with a fixed line; what went wrong stands last.
            // A plain line on stdout is progress, and that differs from run to run.
            words = spoken
                .iter()
                .find(|(i, said)| {
                    (events[*i].kind == "stderr" || said.reported) && !said.text.trim().is_empty()
                })
                .map(|(_, said)| shape(&said.text))
                .or(words);
        }
    }
    let cause = *found.cause.get_or_insert(Cause::Unknown);
    let crashed = cause == Cause::ToolCrash;
    if crashed && found.exit_code.is_some_and(is_signal) {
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
            why: if is_signal(code) {
                "the tool was ended by a signal"
            } else {
                "the tool ended with an error code"
            }
            .into(),
            proves: crashed,
        });
    }
    for (i, why) in tail {
        found.chain.push(Link {
            event: events[i].into(),
            why: why.into(),
            proves: cause != Cause::Unknown,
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
    // An autopsy that was saved before `stopped` existed says it with the cause.
    let stopped = autopsy.stopped || cause == Cause::StoppedByOwner;
    let own = cause != Cause::LostMachine && !stopped;
    let part = |text: &str| if own { shape(text) } else { String::new() };
    let key = [
        part(&autopsy.harness),
        part(&autopsy.kind),
        // A run stopped before it started has the code `stopped`, a running one has none.
        autopsy
            .code
            .as_deref()
            .filter(|_| !stopped)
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
fn recorded_cause(event: &Event, state: RunState, run: &Run) -> Option<Recorded> {
    use Certainty::Proven;
    if was_stopped(event, state) {
        return Some(stopped(run));
    }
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
        None | Some("harness_exit") => return None,
        Some(_) => (Cause::Unknown, None, "the run ended with this code"),
    };
    Some(recorded)
}

/// The runner gives a stopped run no code. For a tool that writes outside, the engine then stores `unknown`.
fn was_stopped(event: &Event, state: RunState) -> bool {
    match reason(event) {
        Some(code) => code == "stopped",
        None => {
            event.state == Some(RunState::Cancelled)
                || state == RunState::Cancelled
                || (event.kind == "finished" && event.state == Some(RunState::Unknown))
        }
    }
}

/// Who stops what in dispatch.py: the owner any run, an agent the runs below its own, and the engine the
/// runs that are left when a lead or a request ended. A lead has ended by then, and a check starts after it.
fn stopped(run: &Run) -> Recorded {
    let only_owner = run.parent_run_id.is_none() || run.kind == "check";
    match run.request_state {
        // A request whose lead was stopped is never done, so here the engine is the likelier one.
        Some(RequestState::Done) => (
            Cause::Unknown,
            None,
            "the run was stopped, by the owner or because its request ended",
        ),
        _ if only_owner => (
            Cause::StoppedByOwner,
            Some(Certainty::Proven),
            "the run was stopped, and only the owner can stop this one",
        ),
        Some(RequestState::Stopped) => (
            Cause::StoppedByOwner,
            Some(Certainty::Likely),
            "the run was stopped, and the owner stopped its request",
        ),
        _ => (
            Cause::Unknown,
            None,
            "the run was stopped, by the owner, an agent above it or the engine",
        ),
    }
}

/// A shell reports 128 plus the number of the signal.
fn is_signal(exit_code: i64) -> bool {
    (129..160).contains(&exit_code)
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

/// What a line of output says went wrong.
struct Complaint<'a> {
    text: Cow<'a, str>,
    /// The tool sent it as its own error, not as a line of text.
    reported: bool,
    /// What the error code in it means. `Unknown`: something that no cause stands for.
    code: Option<Cause>,
}

/// `None` when the line cannot say that something went wrong.
///
/// Tools answer in JSON lines. There only an error of the tool itself counts: the other lines carry what the
/// agent read and wrote.
fn complaint<'a>(events: &[&'a Event], at: usize) -> Option<Complaint<'a>> {
    let text = data(events[at])?;
    if is_rest_of_json(events, at) {
        return None;
    }
    if !is_json_line(text) {
        return Some(Complaint {
            text: text.into(),
            reported: false,
            code: dsh_code(text).and_then(meaning),
        });
    }
    let line: Value = serde_json::from_str(text).ok()?;
    let item = &line["item"];
    // DeepSeek Harness ends with `final`, and its `reason` holds the error.
    let ended = &line["reason"]["error"];
    let failed = match line["type"].as_str().unwrap_or_default() {
        "error" | "turn.failed" => true,
        "assistant" => line["error"].is_string(),
        "final" | "status" => ended.is_object(),
        _ => line["is_error"] == true || (item["type"] == "error" && item["severity"] != "warning"),
    };
    if !failed {
        return None;
    }
    let code = [
        &line["api_error_status"],
        &ended["code"],
        &line["error"]["code"],
        &line["error"]["type"],
        &line["error"],
    ]
    .into_iter()
    .filter_map(|code| match code {
        Value::String(code) => meaning(code),
        Value::Number(status) => meaning(&status.to_string()),
        _ => None,
    })
    // The status can be general where the code beside it is exact.
    .min_by_key(|cause| *cause == Cause::Unknown);
    let text = [
        &ended["message"],
        &line["error"]["message"],
        &line["message"],
        &line["result"],
        &line["errors"][0],
        &item["message"],
        &line["error"],
        &line["subtype"],
    ]
    .into_iter()
    .find_map(Value::as_str)
    .unwrap_or_default();
    Some(Complaint {
        text: text.to_string().into(),
        reported: true,
        code,
    })
}

/// `dsh: QUOTA: message` on stderr.
fn dsh_code(text: &str) -> Option<&str> {
    let (code, _) = text.strip_prefix("dsh: ")?.split_once(": ")?;
    code.bytes()
        .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit() || b == b'_')
        .then_some(code)
}

/// The error codes of the tools and of HTTP. `None`: the code says nothing.
///
/// Claude: `api_error_status` and `error` in https://code.claude.com/docs/en/agent-sdk/typescript.
/// DeepSeek Harness 0.3.0-rc.4: `LLM_FAILURE_CODES` in the npm package @deepseek-ai/dsh-llm.
/// Codex gives only a message: https://github.com/openai/codex/issues/68832.
fn meaning(code: &str) -> Option<Cause> {
    if !code.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_') {
        return None;
    }
    let code = code.to_ascii_lowercase();
    match code.strip_prefix("http_").unwrap_or(&code) {
        // 400 can be an empty balance and 403 a sign-in, a region or a network rule, so the words must decide.
        "" | "unknown" | "400" | "403" | "invalid_request" | "invalid_request_error" => None,
        "401"
        | "authentication_failed"
        | "authentication_error"
        | "oauth_org_not_allowed"
        | "account_on_hold"
        | "cloud_credential_error"
        | "auth"
        | "account_sign_in_required"
        | "account_token_invalid"
        | "invalid_credential"
        | "missing_credential"
        | "invalid_api_key"
        | "no_credential_store" => Some(Cause::SignIn),
        "402"
        | "429"
        | "rate_limit"
        | "rate_limit_error"
        | "billing_error"
        | "quota"
        | "account_quota"
        | "insufficient_quota"
        | "rate_limit_exceeded"
        | "usage_limit_reached" => Some(Cause::Quota),
        _ => Some(Cause::Unknown),
    }
}

/// Whether this line is the rest of a JSON line that the runner cut.
fn is_rest_of_json(events: &[&Event], at: usize) -> bool {
    let event = events[at];
    let mut rest = data(event).unwrap_or_default();
    let earlier = events[..at].iter().rev().filter(|e| e.kind == event.kind);
    for before in earlier.map(|e| data(e).unwrap_or_default()) {
        let next = rest.chars().next().map_or(0, char::len_utf8);
        // The engine takes the task text out of stored events, so a cut line can also be shorter.
        let cut = before.len() <= LINE_BYTES && before.len() + next > LINE_BYTES;
        if is_json_line(before) {
            let whole = serde_json::from_str::<IgnoredAny>(before);
            return whole.is_err_and(|err| err.is_eof()) && (cut || before.contains("[task]"));
        }
        if !cut {
            return false;
        }
        rest = before;
    }
    false
}

/// As a program writes it. A lone brace is a part of some printed text.
fn is_json_line(text: &str) -> bool {
    text.trim_start().starts_with("{\"")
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

/// Better first.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
enum Rank {
    Code,
    Words,
    Crash,
    /// The tool reported an error, but no rule knows it.
    Reported,
}

struct Signal {
    rank: Rank,
    cause: Cause,
    why: &'static str,
}

fn signal(said: &Complaint<'_>) -> Option<Signal> {
    let (rank, cause, why) = match said.code {
        Some(Cause::Quota) => (
            Rank::Code,
            Cause::Quota,
            "the tool gave the error code of a usage limit",
        ),
        Some(Cause::SignIn) => (
            Rank::Code,
            Cause::SignIn,
            "the tool gave the error code of a refused sign-in",
        ),
        Some(cause) => (Rank::Code, cause, "the tool gave another error code"),
        None => match words(&said.text) {
            Some((Cause::ToolCrash, why)) => (Rank::Crash, Cause::ToolCrash, why),
            Some((cause, why)) => (Rank::Words, cause, why),
            None if said.reported => (
                Rank::Reported,
                Cause::Unknown,
                "the tool reported an error that no rule knows",
            ),
            None => return None,
        },
    };
    Some(Signal { rank, cause, why })
}

fn words(text: &str) -> Option<(Cause, &'static str)> {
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
                        && complaint(events, *i).is_none_or(|said| signal(&said).is_none())
                }
                "stderr" => false,
                "container_exited" => exited(event) == Some(0),
                _ => true,
            };
            fine && !is_bad_end(event)
        })
        .map(|i| events[i].into())
}
