//! One channel for each topic: what is known now, the last frames, and everyone who listens.
use std::collections::{BTreeMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{SystemTime, UNIX_EPOCH};

use axum::extract::ws::Utf8Bytes;
use tokio::sync::broadcast;

use crate::now;
use crate::wire::{
    Body, Frame, Item, LastAnswer, ResyncWhy, RunState, Snapshot, SourceHealth, SourceState, State,
    Topic, V,
};

/// A frame as it goes to every client: made once, shared by all.
#[derive(Clone)]
pub struct Sent {
    seq: u64,
    pub text: Utf8Bytes,
    #[cfg_attr(not(feature = "analyze"), allow(dead_code))]
    mark: Arc<Mark>,
}

/// What a frame was about, for `GET /v1/since`.
#[cfg_attr(not(feature = "analyze"), allow(dead_code))]
pub enum Mark {
    Put(String),
    Remove(String),
    Event(Happened),
    Other,
}

/// A change of state of a run, with the codes that the frame leaves out.
#[cfg_attr(not(feature = "analyze"), allow(dead_code))]
#[derive(Clone)]
pub struct Happened {
    pub run_id: String,
    pub run_seq: u64,
    pub kind: String,
    pub state: RunState,
    pub at: String,
    pub code: Option<String>,
    pub error: Option<String>,
    pub exit_code: Option<i64>,
}

/// The frames that are still here, as marks.
#[cfg(feature = "analyze")]
pub struct Past {
    /// The `seq` right before the oldest one.
    pub floor: u64,
    pub seq: u64,
    pub marks: Vec<(u64, Arc<Mark>)>,
}

/// What is known about one source.
pub struct Source {
    pub state: SourceState,
    pub last_answer: Option<LastAnswer>,
    /// The last read that worked was of made-up data. It stays so while the source is stale.
    #[cfg_attr(not(feature = "veta"), allow(dead_code))]
    pub sample: bool,
}

impl Source {
    pub fn new() -> Self {
        Self {
            state: SourceState {
                state: State::Unknown,
                as_of: None,
                reason: Some("not_asked_yet".into()),
            },
            last_answer: None,
            sample: false,
        }
    }

    /// A read worked. `state` is live or sample.
    pub fn good(&mut self, state: State, reason: Option<&str>) {
        self.sample = state == State::Sample;
        self.state = SourceState {
            state,
            as_of: Some(now()),
            reason: reason.map(Into::into),
        };
    }

    /// A read failed. Without access nothing read earlier may be shown either.
    pub fn failed(&mut self, reason: &str) {
        if reason == "engine_denied" {
            self.state.as_of = None;
        }
        self.state.state = match self.state.as_of {
            Some(_) => State::Stale,
            None => State::Unknown,
        };
        self.state.reason = Some(reason.into());
    }

    pub fn health(&self, source: &str) -> SourceHealth {
        SourceHealth {
            source: source.into(),
            state: self.state.clone(),
            last_answer: self.last_answer.clone(),
        }
    }
}

struct Inner {
    seq: u64,
    ring: VecDeque<Sent>,
    items: Option<BTreeMap<String, Item>>,
    source: Source,
}

struct Channel {
    topic: Topic,
    inner: Mutex<Inner>,
    sender: broadcast::Sender<Sent>,
}

pub struct Hub {
    ring: usize,
    /// The number before the first frame of every topic.
    #[cfg_attr(not(all(feature = "analyze", feature = "veta")), allow(dead_code))]
    pub start: u64,
    channels: [Channel; Topic::ALL.len()],
}

fn source_of(topic: Topic) -> &'static str {
    match topic {
        // The name the engine itself gives in /api/ledger/runs.
        Topic::Runs => "engine_ledger",
        Topic::Tools => "engine_tools",
        Topic::Machines => "local_machine",
        Topic::Health => "health_import",
        Topic::Veta => "veta",
    }
}

fn frame(topic: Topic, seq: u64, body: Body) -> Sent {
    let mark = match &body {
        Body::Put { id, .. } => Mark::Put(id.clone()),
        Body::Remove { id } => Mark::Remove(id.clone()),
        _ => Mark::Other,
    };
    marked(topic, seq, body, mark)
}

fn marked(topic: Topic, seq: u64, body: Body, mark: Mark) -> Sent {
    let frame = Frame {
        v: V,
        topic,
        seq,
        at: now(),
        source: source_of(topic).into(),
        body,
    };
    let text = serde_json::to_string(&frame).expect("a frame has only string keys");
    Sent {
        seq,
        text: text.into(),
        mark: Arc::new(mark),
    }
}

impl Channel {
    /// Never held across an await. After a panic elsewhere the data is still whole enough to read.
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn push(&self, inner: &mut Inner, ring: usize, body: Body) {
        let sent = frame(self.topic, inner.seq + 1, body);
        self.send(inner, ring, sent);
    }

    fn send(&self, inner: &mut Inner, ring: usize, sent: Sent) {
        inner.seq = sent.seq;
        if inner.ring.len() == ring {
            inner.ring.pop_front();
        }
        inner.ring.push_back(sent.clone());
        // An error only says that nobody listens now.
        let _ = self.sender.send(sent);
    }

    /// Runs `change` on the source and tells everyone when its state or reason is another one.
    fn change_state(&self, inner: &mut Inner, ring: usize, change: impl FnOnce(&mut Source)) {
        let before = inner.source.state.clone();
        change(&mut inner.source);
        let after = inner.source.state.clone();
        // A new `as_of` alone is no frame: it would push everything else out of the ring.
        if (before.state, before.reason) != (after.state, after.reason.clone()) {
            self.push(inner, ring, Body::State(after));
        }
    }
}

impl Hub {
    pub fn new(ring: usize) -> Self {
        // Numbers start at the time of this start in microseconds. So they never repeat those of an
        // earlier start, and a client that comes back from one gets a resync instead of a silent gap.
        // They stay below 2^53, the largest exact number in JavaScript, until the year 2255.
        let start = SystemTime::now().duration_since(UNIX_EPOCH);
        let start = u64::try_from(start.unwrap_or_default().as_micros()).unwrap_or_default();
        Self {
            ring,
            start,
            channels: Topic::ALL.map(|topic| Channel {
                topic,
                inner: Mutex::new(Inner {
                    seq: start,
                    ring: VecDeque::new(),
                    items: None,
                    source: Source::new(),
                }),
                sender: broadcast::Sender::new(ring),
            }),
        }
    }

    fn channel(&self, topic: Topic) -> &Channel {
        &self.channels[topic as usize]
    }

    /// The source answered with its whole list. Everyone gets only what is different.
    pub fn learn(&self, topic: Topic, items: Vec<Item>, state: State, answer: LastAnswer) {
        let channel = self.channel(topic);
        let mut guard = channel.lock();
        let inner = &mut *guard;
        inner.source.last_answer = Some(answer);
        let mut old = inner.items.take().unwrap_or_default();
        let mut new = BTreeMap::new();
        for item in items {
            let id = item.id().to_owned();
            if old.remove(&id).as_ref() != Some(&item) {
                let body = Body::Put {
                    id: id.clone(),
                    item: item.clone(),
                };
                channel.push(inner, self.ring, body);
            }
            new.insert(id, item);
        }
        for id in old.into_keys() {
            channel.push(inner, self.ring, Body::Remove { id });
        }
        inner.items = Some(new);
        channel.change_state(inner, self.ring, |source| source.good(state, None));
    }

    /// The source gave no usable list. What was known stays, and is called stale.
    pub fn lose(&self, topic: Topic, reason: &str, answer: Option<LastAnswer>) {
        let channel = self.channel(topic);
        let mut guard = channel.lock();
        let inner = &mut *guard;
        if answer.is_some() {
            inner.source.last_answer = answer;
        }
        channel.change_state(inner, self.ring, |source| source.failed(reason));
        if inner.source.state.state == State::Unknown {
            inner.items = None;
        }
    }

    /// Something that happened. The items stay as they are.
    #[cfg(feature = "veta")]
    pub fn tell(&self, topic: Topic, body: Body) {
        let channel = self.channel(topic);
        channel.push(&mut channel.lock(), self.ring, body);
    }

    /// A run changed its state.
    pub fn tell_run(&self, event: Happened) {
        let channel = self.channel(Topic::Runs);
        let mut inner = channel.lock();
        let body = Body::Event {
            run_id: event.run_id.clone(),
            run_seq: event.run_seq,
            kind: event.kind.clone(),
            state: event.state,
            at: event.at.clone(),
        };
        let sent = marked(Topic::Runs, inner.seq + 1, body, Mark::Event(event));
        channel.send(&mut inner, self.ring, sent);
    }

    #[cfg(feature = "analyze")]
    pub fn past(&self, topic: Topic) -> Past {
        let inner = self.channel(topic).lock();
        let marks = inner.ring.iter().map(|sent| (sent.seq, sent.mark.clone()));
        Past {
            floor: inner.ring.front().map_or(inner.seq, |sent| sent.seq - 1),
            seq: inner.seq,
            marks: marks.collect(),
        }
    }

    pub fn snapshot(&self, topic: Topic) -> Snapshot {
        let inner = self.channel(topic).lock();
        Snapshot {
            v: V,
            topic,
            seq: inner.seq,
            at: now(),
            source: source_of(topic).into(),
            state: inner.source.state.clone(),
            items: inner.items.as_ref().map(|i| i.values().cloned().collect()),
        }
    }

    pub fn health(&self, topic: Topic) -> SourceHealth {
        let inner = self.channel(topic).lock();
        inner.source.health(source_of(topic))
    }

    /// The frames after `last`, or a resync, and then everything that comes. Taken in one step,
    /// so nothing can fall between the two.
    pub fn join(&self, topic: Topic, last: Option<u64>) -> (Vec<Sent>, broadcast::Receiver<Sent>) {
        self.join_as(topic, last.ok_or(ResyncWhy::First))
    }

    /// For a client that read too slowly: it goes on from the newest frame.
    pub fn rejoin(&self, topic: Topic) -> (Vec<Sent>, broadcast::Receiver<Sent>) {
        self.join_as(topic, Err(ResyncWhy::Slow))
    }

    fn join_as(
        &self,
        topic: Topic,
        last: Result<u64, ResyncWhy>,
    ) -> (Vec<Sent>, broadcast::Receiver<Sent>) {
        let channel = self.channel(topic);
        let inner = channel.lock();
        let receiver = channel.sender.subscribe();
        // The `seq` right before the oldest frame that is still here.
        let floor = inner.ring.front().map_or(inner.seq, |sent| sent.seq - 1);
        let first = match last {
            Ok(last) if (floor..=inner.seq).contains(&last) => {
                let skip = usize::try_from(last - floor).unwrap_or(usize::MAX);
                inner.ring.iter().skip(skip).cloned().collect()
            }
            other => {
                let why = other.err().unwrap_or(ResyncWhy::Gone);
                vec![frame(topic, inner.seq, Body::Resync { why })]
            }
        };
        (first, receiver)
    }
}

/// Two items with one id would hide each other.
pub fn ids_are_unique(items: &[Item]) -> bool {
    let mut seen = HashSet::new();
    items
        .iter()
        .all(|item| !item.id().is_empty() && seen.insert(item.id()))
}
