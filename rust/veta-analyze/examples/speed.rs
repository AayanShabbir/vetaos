//! cargo run --release --locked --example speed
use std::fmt::Write;
use std::hint::black_box;
use std::time::Instant;

use veta_analyze::answer;

const EVENTS: usize = 100_000;

/// The events of `runs` runs, mixed as they come in. Every third run fails at its end.
fn events(runs: usize) -> String {
    let mut events = String::from("[");
    for i in 0..EVENTS {
        let (run, seq) = (i % runs, i / runs + 1);
        let last = seq == EVENTS / runs;
        let (kind, state, payload) = if last && run % 3 == 0 {
            (
                "finished",
                "\"failed\"",
                r#"{"code":"harness_exit","exit_code":1,"outcome":"failed"}"#,
            )
        } else {
            (
                "stdout",
                "null",
                r#"{"data":"{\"type\":\"item.completed\",\"item\":{\"type\":\"agent_message\",\"text\":\"read 40 lines\"}}"}"#,
            )
        };
        let comma = if i == 0 { "" } else { "," };
        let _ = write!(
            events,
            r#"{comma}{{"run_id":"run-{run:016x}","seq":{seq},"type":"{kind}","state":{state},"at":"2026-12-24T{:02}:{:02}:{:02}.{:03}Z","payload":{payload}}}"#,
            i / 36_000,
            i / 600 % 60,
            i / 10 % 60,
            i % 10 * 100
        );
    }
    events.push(']');
    events
}

fn main() {
    let many = events(100);
    let one = events(1);
    println!("{EVENTS} events, {} bytes of JSON", many.len());
    let run = r#"{"run_id":"run-0000000000000000","parent_run_id":null,"harness":"codex","kind":"core","state":"failed","retry_of":null}"#;
    for (command, input) in [
        ("waterfall", format!(r#"{{"events":{many},"width":1200}}"#)),
        ("since", format!(r#"{{"last_seen":null,"events":{many}}}"#)),
        ("autopsy", format!(r#"{{"run":{run},"events":{one}}}"#)),
    ] {
        let mut times: Vec<f64> = (0..11)
            .map(|_| {
                let start = Instant::now();
                black_box(answer(command, black_box(&input)).unwrap());
                start.elapsed().as_secs_f64() * 1000.0
            })
            .collect();
        times.sort_by(f64::total_cmp);
        println!(
            "{command:10} JSON to JSON: median {:.1} ms, slowest {:.1} ms",
            times[5], times[10]
        );
    }
}
