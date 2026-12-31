//! A kept list must answer like the plain functions do.
use std::fs;
use std::path::Path;

use serde_json::{Value, json};
use veta_analyze::{Error, EventList, answer};

/// Every golden case with events: the same answer, however the list was cut into pieces.
#[test]
fn answers_like_the_command() {
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/golden");
    let mut used = 0;
    for entry in fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        let case: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
        let mut input = case["input"].clone();
        let Some(events) = input.as_object_mut().unwrap().remove("events") else {
            continue;
        };
        let events = events.as_array().unwrap();
        for piece in [1, 2, events.len() + 1] {
            let mut list = EventList::default();
            for part in events.chunks(piece) {
                assert_eq!(list.add(&json!(part).to_string()).unwrap(), part.len());
                // A second copy changes nothing.
                assert_eq!(list.add(&json!(part).to_string()).unwrap(), 0);
            }
            assert_eq!(list.len(), events.len());
            let got = list
                .answer(case["command"].as_str().unwrap(), &input.to_string())
                .unwrap();
            let got: Value = serde_json::from_str(&got).unwrap();
            assert_eq!(got, case["output"], "{}", path.display());
        }
        used += 1;
    }
    assert!(used >= 10);
}

#[test]
fn a_bad_piece_leaves_the_list_as_it_was() {
    let good = r#"{"run_id":"a","seq":1,"type":"stdout","state":null,"at":"2026-12-24T10:00:00Z","payload":null}"#;
    let bad = good.replace("10:00:00Z", "10 o'clock");
    let mut list = EventList::default();
    assert!(list.is_empty());
    assert!(matches!(
        list.add(&format!("[{good},{bad}]")),
        Err(Error::BadJson { .. })
    ));
    assert!(list.is_empty());
    assert_eq!(list.add(&format!("[{good}]")), Ok(1));
}

#[test]
fn only_the_commands_that_need_events() {
    let list = EventList::default();
    assert_eq!(list.answer("risk", "{}"), Err(Error::UnknownCommand));
    // Without a run there is nothing to look at. `events` left out of the plain command stays an error.
    assert!(matches!(
        list.answer("autopsy", "{}"),
        Err(Error::BadJson { .. })
    ));
    assert!(matches!(
        answer("waterfall", r#"{"width":10}"#),
        Err(Error::BadJson { .. })
    ));
}
