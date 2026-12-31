//! Events that stay between questions, so that a long list is sent and read only once.
use std::collections::{HashMap, HashSet};

use serde::Deserialize;

use crate::answer::{read, write};
use crate::*;

/// The input of `autopsy`, `since` and `waterfall` without the events.
#[derive(Deserialize)]
struct AutopsyQuestion {
    run: Run,
}

#[derive(Deserialize)]
struct SinceQuestion {
    #[serde(default)]
    last_seen: LastSeen,
    requests: Option<Vec<RequestRow>>,
}

#[derive(Deserialize)]
struct WaterfallQuestion {
    #[serde(default)]
    lanes: Vec<String>,
    width: usize,
}

#[derive(Debug, Default)]
pub struct EventList {
    events: Vec<Event>,
    /// The `seq` numbers of each run.
    seen: HashMap<String, HashSet<u64>>,
}

impl EventList {
    pub fn len(&self) -> usize {
        self.events.len()
    }

    pub fn is_empty(&self) -> bool {
        self.events.is_empty()
    }

    /// Takes a JSON list of events and says how many of them are new. A second copy of an event is left out,
    /// because a waterfall counts each one. After an error nothing of the text was taken.
    pub fn add(&mut self, events: &str) -> Result<usize, Error> {
        let events: Vec<Event> = read(events)?;
        let before = self.events.len();
        self.events.reserve(events.len());
        for event in events {
            let new = match self.seen.get_mut(&event.run_id) {
                Some(seen) => seen.insert(event.seq),
                None => {
                    self.seen
                        .insert(event.run_id.clone(), HashSet::from([event.seq]));
                    true
                }
            };
            if new {
                self.events.push(event);
            }
        }
        Ok(self.events.len() - before)
    }

    /// Like [`answer`], for the commands that need events. The input is the same without `events`.
    pub fn answer(&self, command: &str, input: &str) -> Result<String, Error> {
        match command {
            "autopsy" => {
                let asked: AutopsyQuestion = read(input)?;
                write(&autopsy(&asked.run, &self.events))
            }
            "since" => {
                let asked: SinceQuestion = read(input)?;
                write(&since_with_requests(
                    &asked.last_seen,
                    &self.events,
                    asked.requests.as_deref(),
                ))
            }
            "waterfall" => {
                let asked: WaterfallQuestion = read(input)?;
                write(&waterfall(&self.events, &asked.lanes, asked.width)?)
            }
            _ => Err(Error::UnknownCommand),
        }
    }
}
