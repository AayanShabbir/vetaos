use std::collections::{BTreeMap, HashMap};
use std::fmt::Write;

use serde::{Deserialize, Deserializer, Serialize, de};

use crate::autopsy::{Cause, Certainty, examine};
use crate::model::{Event, RequestRow, RequestState, Run, RunState, RunUsage};
use crate::time::Instant;

/// Up to where the owner has read.
#[derive(Clone, Debug, Default, PartialEq)]
pub enum LastSeen {
    #[default]
    Nothing,
    Time(Instant),
    /// The `after` of a request stream: the last `seq` read of each run.
    Cursor(HashMap<String, u64>),
}

impl LastSeen {
    /// A UTC time or `run:seq,run:seq`.
    pub fn parse(text: &str) -> Option<Self> {
        if let Some(at) = Instant::parse(text) {
            return Some(Self::Time(at));
        }
        text.split(',')
            .map(|item| {
                let (run, seq) = item.split_once(':')?;
                let plain = |b: u8| b.is_ascii_alphanumeric() || b == b'_' || b == b'-';
                ((1..=64).contains(&run.len())
                    && run.bytes().all(plain)
                    && (1..=9).contains(&seq.len())
                    && seq.bytes().all(|b| b.is_ascii_digit()))
                .then(|| Some((run.to_string(), seq.parse().ok()?)))?
            })
            .collect::<Option<_>>()
            .map(Self::Cursor)
    }

    fn is_new(&self, event: &Event) -> bool {
        match self {
            Self::Nothing => true,
            Self::Time(at) => event.at > *at,
            Self::Cursor(read) => read.get(&event.run_id).is_none_or(|seq| event.seq > *seq),
        }
    }
}

impl<'de> Deserialize<'de> for LastSeen {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        match Option::<String>::deserialize(deserializer)? {
            None => Ok(Self::Nothing),
            Some(text) => {
                Self::parse(&text).ok_or_else(|| de::Error::custom("not a time or a cursor"))
            }
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Broke {
    pub run_id: String,
    pub cause: Cause,
    pub certainty: Option<Certainty>,
    pub code: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Waiting {
    pub run_id: String,
    /// Null when none of the given events says it.
    pub state: Option<RunState>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct NeedsOwner {
    pub request_id: String,
    pub reason: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Since {
    pub finished: Vec<String>,
    pub broke: Vec<Broke>,
    /// Stopped runs neither finished nor broke.
    pub stopped: Vec<String>,
    /// Runs without an end, also when they have no new event.
    pub waits: Vec<Waiting>,
    /// Null when no request list was given: events do not show it.
    pub needs_owner: Option<Vec<NeedsOwner>>,
    /// Finished, broke, waits, and how much is new.
    pub facts: [String; 4],
}

pub fn since(last_seen: &LastSeen, events: &[Event]) -> Since {
    since_with_requests(last_seen, events, None)
}

pub fn since_with_requests(
    last_seen: &LastSeen,
    events: &[Event],
    requests: Option<&[RequestRow]>,
) -> Since {
    let mut runs: BTreeMap<&str, Vec<&Event>> = BTreeMap::new();
    for event in events {
        runs.entry(&event.run_id).or_default().push(event);
    }
    let (mut finished, mut broke, mut stopped, mut waits) = (vec![], vec![], vec![], vec![]);
    let (mut fresh, mut fresh_runs) = (0, 0);
    let mut span: Option<(Instant, Instant)> = None;
    for (run_id, mut own) in runs {
        own.sort_by_key(|event| event.seq);
        own.dedup_by_key(|event| event.seq);
        let mut any = false;
        for event in own.iter().filter(|event| last_seen.is_new(event)) {
            any = true;
            fresh += 1;
            let (from, to) = span.unwrap_or((event.at, event.at));
            span = Some((from.min(event.at), to.max(event.at)));
        }
        fresh_runs += usize::from(any);

        let run_id = run_id.to_string();
        let ended = own
            .iter()
            .rev()
            .find_map(|event| Some((event, event.state.filter(|s| s.is_end())?)));
        let Some((end, state)) = ended else {
            waits.push(Waiting {
                run_id,
                state: own.iter().rev().find_map(|event| event.state),
            });
            continue;
        };
        if !last_seen.is_new(end) {
            continue;
        }
        if state == RunState::Succeeded {
            finished.push(run_id);
            continue;
        }
        let run = Run {
            run_id,
            parent_run_id: None,
            harness: String::new(),
            kind: String::new(),
            state,
            retry_of: None,
            usage: RunUsage::default(),
            request_state: None,
        };
        let found = examine(&run, own);
        match found.cause.unwrap_or(Cause::Unknown) {
            Cause::StoppedByOwner => stopped.push(found.run_id),
            cause => broke.push(Broke {
                run_id: found.run_id,
                cause,
                certainty: found.certainty,
                code: found.code,
            }),
        }
    }
    let needs_owner: Option<Vec<NeedsOwner>> = requests.map(|rows| {
        rows.iter()
            .filter(|row| row.state == RequestState::NeedsOwner)
            .map(|row| NeedsOwner {
                request_id: row.request_id.clone(),
                reason: row.reason.clone(),
            })
            .collect()
    });

    let mut second = format!("Broke: {}", runs_text(broke.len()));
    let mut by_cause: Vec<(usize, &str)> = CAUSES
        .iter()
        .map(|(cause, name)| (broke.iter().filter(|b| b.cause == *cause).count(), *name))
        .filter(|(count, _)| *count > 0)
        .collect();
    by_cause.sort_by_key(|(count, _)| std::cmp::Reverse(*count));
    for (i, (count, name)) in by_cause.iter().enumerate() {
        let _ = write!(second, "{} {count} {name}", if i == 0 { ":" } else { "," });
    }
    let owner = match &needs_owner {
        Some(rows) => format!("{} for the owner", counted(rows.len(), "request")),
        None => "requests for the owner unknown".into(),
    };
    let facts = [
        format!(
            "Finished: {}, {} stopped.",
            runs_text(finished.len()),
            stopped.len()
        ),
        format!("{second}."),
        format!("Waits: {} without an end, {owner}.", runs_text(waits.len())),
        match span {
            Some((from, to)) => format!(
                "New: {} from {}, {from} to {to}.",
                counted(fresh, "event"),
                runs_text(fresh_runs)
            ),
            None => "New: nothing.".into(),
        },
    ];
    Since {
        finished,
        broke,
        stopped,
        waits,
        needs_owner,
        facts,
    }
}

const CAUSES: [(Cause, &str); 8] = [
    (Cause::TimeLimit, "time limit"),
    (Cause::SignIn, "sign-in"),
    (Cause::Quota, "quota"),
    (Cause::TestFailed, "test failed"),
    (Cause::ToolCrash, "tool crash"),
    (Cause::StoppedByOwner, "stopped"),
    (Cause::LostMachine, "lost machine"),
    (Cause::Unknown, "unknown cause"),
];

fn runs_text(count: usize) -> String {
    counted(count, "run")
}

fn counted(count: usize, name: &str) -> String {
    format!("{count} {name}{}", if count == 1 { "" } else { "s" })
}
