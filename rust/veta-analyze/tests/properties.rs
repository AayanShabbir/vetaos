use std::collections::{BTreeMap, BTreeSet, HashMap};

use proptest::collection::vec;
use proptest::prelude::*;
use proptest::sample::{Index, select};
use veta_analyze::*;

const START: i64 = 1_798_000_000_000_000;

fn at(micros: i64) -> Instant {
    Instant::from_micros(micros).unwrap()
}

fn run_of(state: RunState) -> Run {
    Run {
        run_id: "run-0".into(),
        parent_run_id: None,
        harness: "codex".into(),
        kind: "core".into(),
        state,
        retry_of: None,
        usage: RunUsage::default(),
        request_state: None,
    }
}

fn event(run: usize, seq: u64, kind: &str, state: Option<RunState>, payload: Payload) -> Event {
    Event {
        run_id: format!("run-{run}"),
        seq,
        kind: kind.into(),
        state,
        at: at(START + seq as i64 * 1_000_000),
        payload: Some(payload),
    }
}

fn data(text: impl Into<String>) -> Payload {
    Payload {
        data: Some(text.into()),
        ..Payload::default()
    }
}

const STATES: [RunState; 7] = [
    RunState::Queued,
    RunState::Running,
    RunState::Stopping,
    RunState::Succeeded,
    RunState::Failed,
    RunState::Cancelled,
    RunState::Unknown,
];

/// Words that a harness prints, good and bad. "zebra" stands for a secret.
const LINES: [&str; 15] = [
    "working zebra",
    "",
    "usage limit reached zebra",
    "Not logged in zebra",
    "3 failed, 1 passed zebra",
    "FAILED tests/zebra.py::test_zebra",
    "thread panicked at zebra",
    r#"{"type":"error","message":"rate limit zebra"}"#,
    r#"{"type":"user","text":"rate limit zebra"}"#,
    r#"{"type":"turn.failed","error":{"message":"401 unauthorized zebra"}}"#,
    r#"{"cut zebra"#,
    "Traceback (most recent call last): zebra",
    "dsh: QUOTA: zebra",
    r#"{"type":"assistant","error":"authentication_failed","message":{"text":"zebra"}}"#,
    r#"{"type":"result","is_error":true,"api_error_status":529,"result":"zebra"}"#,
];
const CODES: [Option<&str>; 12] = [
    None,
    Some("deadline_exceeded"),
    Some("harness_exit"),
    Some("check_failed"),
    Some("account_changed"),
    Some("heartbeat_lost"),
    Some("runner_restarted"),
    Some("stopped"),
    Some("runner_error"),
    Some("out_of_scope"),
    Some("never seen before zebra"),
    Some("no_memory"),
];

prop_compose! {
    fn any_event(runs: usize)(
        run in 0..runs,
        what in 0..5_usize,
        line in select(&LINES[..]),
        code in select(&CODES[..]),
        state in proptest::option::of(select(&STATES[..])),
        exit in select(vec![0_i64, 1, 2, 137]),
    ) -> (usize, &'static str, Option<RunState>, Payload) {
        match what {
            0 => (run, "stdout", None, data(line)),
            1 => (run, "stderr", None, data(line)),
            2 => (run, "container_started", None, data("c")),
            3 => (run, "container_exited", None, data(exit.to_string())),
            _ => (run, "finished", state, Payload {
                code: code.map(String::from), exit_code: Some(exit), ..Payload::default()
            }),
        }
    }
}

fn any_events(runs: usize) -> impl Strategy<Value = Vec<Event>> {
    vec(any_event(runs), 0..80).prop_map(|items| {
        items
            .into_iter()
            .enumerate()
            .map(|(i, (run, kind, state, payload))| event(run, i as u64 + 1, kind, state, payload))
            .collect()
    })
}

/// A number, a time, an id or a path, as it changes from run to run.
fn varying() -> impl Strategy<Value = String> {
    prop_oneof![
        any::<u32>().prop_map(|n| n.to_string()),
        (0.0..1e6).prop_map(|n| format!("{n:.2}")),
        (0..4_000_000_000_i64).prop_map(|s| at(s * 1_000_000).to_string()),
        "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}",
        "[0-9a-f]{40}",
        "run-[0-9a-f]{16}",
        "req_[a-zA-Z]{8,20}",
        "/[a-z]{1,9}/[a-zA-Z0-9_]{1,9}/[a-z]{1,9}\\.rs:[0-9]{1,4}",
        "'/[a-z]{1,9}/[a-z]{1,9} [a-z]{1,9}/x'",
        "C:\\\\[a-z]{1,9}\\\\[a-z]{1,9}\\.txt",
        "https://[a-z]{3,9}\\.example/[a-z0-9]{1,9}",
        "[0-9]{1,2} minutes",
        "[a-z]{1,9}\\.(py|rs|ts)",
    ]
}

const WORDINGS: [&str; 5] = [
    "Error: cannot read {}",
    "ValueError: bad header in {} after retry",
    "usage limit reached, try again at {}",
    "invalid api key for {} (check the account)",
    "thread main panicked at {}: index out of bounds",
];

fn broken_with(line: &str, id: &str) -> Vec<Event> {
    let code = Payload {
        code: Some("harness_exit".into()),
        exit_code: Some(1),
        ..Payload::default()
    };
    vec![
        event(0, 1, "claimed", Some(RunState::Running), data(id)),
        event(0, 2, "container_started", None, data(id)),
        event(0, 3, "stderr", None, data(line)),
        event(0, 4, "container_exited", None, data("1")),
        event(0, 5, "finished", Some(RunState::Failed), code),
    ]
}

/// The longest chain to the end from each task, by trying every way.
fn longest_from(i: usize, after: &[Vec<usize>], minutes: &[u32]) -> u32 {
    let next = after[i].iter().map(|s| longest_from(*s, after, minutes));
    minutes[i] + next.max().unwrap_or(0)
}

fn longest(after: &[Vec<usize>], minutes: &[u32]) -> u32 {
    (0..minutes.len())
        .map(|i| longest_from(i, after, minutes))
        .max()
        .unwrap_or(0)
}

/// Up to nine tasks; the pairs always point from a lower to a higher number.
fn plan() -> impl Strategy<Value = (Vec<u32>, BTreeSet<(usize, usize)>)> {
    vec(0..50_u32, 1..10).prop_flat_map(|minutes| {
        let count = minutes.len();
        let pair = (0..count, 0..count).prop_map(|(a, b)| (a.min(b), a.max(b)));
        let pairs =
            vec(pair, 0..20).prop_map(|pairs| pairs.into_iter().filter(|(a, b)| a != b).collect());
        (Just(minutes), pairs)
    })
}

fn tasks_of(minutes: &[u32], pairs: &BTreeSet<(usize, usize)>) -> Vec<Task> {
    (0..minutes.len())
        .map(|i| Task {
            task_key: format!("t{i}"),
            predecessors: pairs
                .iter()
                .filter(|(_, b)| *b == i)
                .map(|(a, _)| format!("t{a}"))
                .collect(),
            minutes: Some(minutes[i].into()),
        })
        .collect()
}

fn samples_of(steps: &[(u32, f64)]) -> Vec<UsageSample> {
    let (mut time, mut used) = (START, 0.0);
    steps
        .iter()
        .map(|(seconds, more)| {
            time += i64::from(*seconds) * 1_000_000;
            used += more;
            UsageSample {
                at: at(time),
                used: Some(used),
            }
        })
        .collect()
}

proptest! {
    #[test]
    fn time_survives_text(micros in -62_135_596_800_000_000..253_402_300_800_000_000_i64) {
        let time = at(micros);
        prop_assert_eq!(Instant::parse(&time.to_string()), Some(time));
        // The text sorts like the time once it has the same length.
        prop_assert!(at(0).to_string() == "1970-01-01T00:00:00Z");
    }

    #[test]
    fn autopsy_keeps_its_promises(events in any_events(2), state in select(&STATES[..])) {
        let run = run_of(state);
        let found = autopsy(&run, &events);
        let ended_badly = !matches!(
            found.state,
            RunState::Queued | RunState::Running | RunState::Stopping | RunState::Succeeded
        );
        prop_assert_eq!(found.cause.is_some(), ended_badly);
        prop_assert_eq!(fingerprint(&found).is_some(), ended_badly);
        let known = found.cause.is_some_and(|cause| cause != Cause::Unknown);
        prop_assert_eq!(found.chain.iter().any(|link| link.proves), known);
        prop_assert_eq!(found.certainty.is_some(), known);
        prop_assert!(found.chain.windows(2).all(|pair| pair[0].event.seq > pair[1].event.seq));
        prop_assert_eq!(found.first_bad.as_ref(), found.chain.last().map(|link| &link.event));
        if let (Some(good), Some(bad)) = (&found.last_good, &found.first_bad) {
            prop_assert!(good.seq < bad.seq);
        }
        // Nothing that a run printed comes out, and other runs do not matter.
        prop_assert!(!serde_json::to_string(&found).unwrap().contains("zebra"));
        let own: Vec<Event> = events.iter().filter(|e| e.run_id == run.run_id).cloned().collect();
        prop_assert_eq!(&autopsy(&run, &own), &found);
        let mut twice: Vec<Event> = events.iter().rev().cloned().collect();
        twice.extend(events);
        prop_assert_eq!(autopsy(&run, &twice), found);
    }

    #[test]
    fn fingerprint_sees_the_wording_only(
        first in select(&WORDINGS[..]), second in select(&WORDINGS[..]),
        a in varying(), b in varying(), shift in 0..1_000_000_000_i64,
    ) {
        let key = |wording: &str, part: &str, shift: i64| {
            let mut events = broken_with(&wording.replace("{}", part), part);
            for event in &mut events {
                event.at = at(event.at.micros() + shift);
                event.seq += shift as u64;
            }
            fingerprint(&autopsy(&run_of(RunState::Failed), &events)).unwrap()
        };
        prop_assert_eq!(key(first, &a, 0) == key(second, &b, shift), first == second);
    }

    #[test]
    fn critical_path_is_the_longest((minutes, pairs) in plan()) {
        let mut after = vec![Vec::new(); minutes.len()];
        for (a, b) in &pairs {
            after[*a].push(*b);
        }
        let total = longest(&after, &minutes);
        let tasks = tasks_of(&minutes, &pairs);
        let found = critical_path(&tasks).unwrap();
        prop_assert_eq!(found.minutes, Some(total.into()));
        let place = |key: &String| key[1..].parse::<usize>().unwrap();
        let chain: Vec<usize> = found.chain.iter().map(place).collect();
        prop_assert_eq!(chain.iter().map(|i| minutes[*i]).sum::<u32>(), total);
        prop_assert!(chain.windows(2).all(|pair| pairs.contains(&(pair[0], pair[1]))));
        prop_assert!(chain.iter().all(|i| found.tasks[*i].slack_minutes == Some(0.0)));

        let savings: HashMap<usize, f64> =
            found.savings.iter().map(|s| (place(&s.task_key), s.minutes)).collect();
        for i in 0..minutes.len() {
            let mut without = minutes.clone();
            without[i] = 0;
            let saved = total - longest(&after, &without);
            prop_assert_eq!(savings.get(&i).copied().unwrap_or(0.0), f64::from(saved));
            // Slack is exactly what the task can grow without moving the end.
            let slack = found.tasks[i].slack_minutes.unwrap();
            let mut longer = minutes.clone();
            longer[i] += slack as u32;
            prop_assert_eq!(longest(&after, &longer), total);
            longer[i] += 1;
            prop_assert_eq!(longest(&after, &longer), total + 1);
        }
        prop_assert!(found.savings.windows(2).all(|pair| pair[0].minutes >= pair[1].minutes));
    }

    #[test]
    fn cycles_are_real(count in 1..9_usize, raw in vec(any::<(Index, Index)>(), 0..14)) {
        let pairs: BTreeSet<_> =
            raw.iter().map(|(a, b)| (a.index(count), b.index(count))).collect();
        let found = critical_path(&tasks_of(&vec![1; count], &pairs)).unwrap();
        let mut reach = vec![vec![false; count]; count];
        for (a, b) in &pairs {
            reach[*a][*b] = true;
        }
        for k in 0..count {
            for a in 0..count {
                for b in 0..count {
                    reach[a][b] |= reach[a][k] && reach[k][b];
                }
            }
        }
        // One circle for each group of tasks that reach each other.
        let groups: BTreeSet<usize> = (0..count)
            .filter(|i| reach[*i][*i])
            .map(|i| (0..count).find(|j| reach[i][*j] && reach[*j][i]).unwrap())
            .collect();
        prop_assert_eq!(found.cycles.len(), groups.len());
        prop_assert_eq!(found.minutes.is_none(), !groups.is_empty());
        let members: BTreeSet<BTreeSet<String>> = groups
            .iter()
            .map(|i| {
                let same = (0..count).filter(|j| reach[*i][*j] && reach[*j][*i]);
                same.map(|j| format!("t{j}")).collect()
            })
            .collect();
        let named: BTreeSet<BTreeSet<String>> =
            found.cycle_groups.iter().map(|g| g.iter().cloned().collect()).collect();
        prop_assert_eq!(found.cycle_groups.len(), groups.len());
        prop_assert_eq!(named, members);
        for circle in &found.cycles {
            let ids: Vec<usize> = circle.iter().map(|key| key[1..].parse().unwrap()).collect();
            let next = ids.iter().cycle().skip(1);
            prop_assert!(ids.iter().zip(next).all(|(a, b)| pairs.contains(&(*a, *b))));
            prop_assert_eq!(ids.iter().collect::<BTreeSet<_>>().len(), ids.len());
        }
    }

    #[test]
    fn forecast_of_an_even_pace_is_exact(
        count in 4..40_usize, seconds in 60..7200_u32, more in 1..100_u32, left in 1..1000_u32,
    ) {
        let samples = samples_of(&vec![(seconds, f64::from(more)); count]);
        let used = f64::from(more) * count as f64;
        let found = forecast(&samples, Some(used + f64::from(left)), None).unwrap();
        let wait = f64::from(left) / f64::from(more) * f64::from(seconds);
        let runs_out = found.runs_out.unwrap();
        for end in [Some(runs_out.earliest), runs_out.latest] {
            let got = (end.unwrap().micros() - found.as_of.micros()) as f64 / 1e6;
            prop_assert!((got - wait).abs() < 1e-3 * wait.max(1.0), "{} {}", got, wait);
        }
    }

    #[test]
    fn forecast_range_is_in_order(
        steps in vec((1..5000_u32, 0.0..50.0_f64), 0..30),
        limit in 0.0..5000.0_f64, more in 1.0..500.0_f64, reset in 1..500_000_i64,
    ) {
        let samples = samples_of(&steps);
        let found = forecast(&samples, Some(limit), None);
        prop_assert_eq!(found.is_some(), steps.len() >= 4);
        let Some(found) = found else { return Ok(()) };
        let burn = &found.burn_per_hour;
        prop_assert!(0.0 <= burn.low && burn.low <= burn.likely && burn.likely <= burn.high);
        let first = |f: &Forecast| f.runs_out.as_ref().map(|out| out.earliest);
        if let Some(out) = &found.runs_out {
            prop_assert!(out.latest.is_none_or(|latest| out.earliest <= latest));
            prop_assert!(found.outlook == Outlook::AlreadyOut || out.earliest >= found.as_of);
        }
        // A higher limit never runs out earlier.
        let higher = forecast(&samples, Some(limit + more), None).unwrap();
        prop_assert!(first(&higher).is_none_or(|later| first(&found).unwrap() <= later));
        // Nothing is said about the time after the reset.
        let reset = at(found.as_of.micros() + reset * 1_000_000);
        let cut = forecast(&samples, Some(limit), Some(reset)).unwrap();
        if let Some(out) = cut.runs_out {
            prop_assert!(out.earliest < reset && out.latest.is_none_or(|latest| latest < reset));
        }
    }

    #[test]
    fn cost_does_not_depend_on_order_or_repeats(
        items in vec((0..5_usize, proptest::option::of(0..1000_u32)), 0..20),
        accepted in vec(proptest::option::of(any::<bool>()), 5),
    ) {
        let runs: Vec<CostRun> = items.iter().enumerate().map(|(i, (request, cost))| {
            let mut run = run_of(RunState::Succeeded);
            run.run_id = format!("run-{i}");
            // Quarters add up exactly.
            run.usage.cost_usd = cost.map(|quarters| f64::from(quarters) / 4.0);
            CostRun { request_id: format!("req-{request}"), accepted: accepted[*request], started: None, run }
        }).collect();
        let found = cost_per_accepted(&runs);
        let mut twice: Vec<CostRun> = runs.iter().rev().cloned().collect();
        twice.extend(runs.clone());
        prop_assert_eq!(&cost_per_accepted(&twice), &found);
        let decided = || runs.iter().filter(|run| run.accepted.is_some());
        let known: Vec<f64> = decided().filter_map(|run| run.run.usage.cost_usd).collect();
        prop_assert_eq!(found.unknown_runs, decided().count() - known.len());
        prop_assert_eq!(found.known_cost_usd, (!known.is_empty()).then(|| known.iter().sum()));
        if found.unknown_runs > 0 || found.accepted == 0 {
            prop_assert_eq!(found.usd_per_accepted, None);
        } else {
            let want = found.known_cost_usd.map(|sum| sum / found.accepted as f64);
            prop_assert_eq!(found.usd_per_accepted, want);
        }
    }

    #[test]
    fn since_puts_every_run_in_one_place(events in any_events(6), seen in 0..90_i64) {
        let everything = since(&LastSeen::Nothing, &events);
        let mut named: Vec<&str> = everything.finished.iter().map(String::as_str).collect();
        named.extend(everything.broke.iter().map(|b| b.run_id.as_str()));
        named.extend(everything.stopped.iter().map(String::as_str));
        named.extend(everything.waits.iter().map(|w| w.run_id.as_str()));
        named.sort_unstable();
        let runs: BTreeSet<&str> = events.iter().map(|e| e.run_id.as_str()).collect();
        prop_assert_eq!(named, runs.into_iter().collect::<Vec<_>>());

        // A time and the cursor of the same moment tell the same.
        let time = at(START + seen * 1_000_000);
        let mut cursor = BTreeMap::new();
        for event in events.iter().filter(|e| e.at <= time) {
            cursor.insert(event.run_id.clone(), event.seq);
        }
        let by_time = since(&LastSeen::Time(time), &events);
        if !cursor.is_empty() {
            let text: Vec<String> = cursor.iter().map(|(run, seq)| format!("{run}:{seq}")).collect();
            let cursor = LastSeen::parse(&text.join(",")).unwrap();
            prop_assert_eq!(&since(&cursor, &events), &by_time);
        }
        prop_assert_eq!(&by_time.waits, &everything.waits);
        prop_assert!(by_time.facts.iter().all(|fact| !fact.contains("zebra")));
    }

    #[test]
    fn risk_is_the_sum_of_its_reasons(
        files in proptest::option::of(vec(select(vec![
            ".github/workflows/ci.yml", "src/auth/gate.rs", "src/a.rs", "README.md",
            "tests/a.py", "package.json", "server.py",
        ]), 0..6)),
        lines in proptest::option::of(0..3000_u64),
        verdicts in proptest::option::of(vec(
            proptest::option::of(select(vec![Verdict::Pass, Verdict::Fail])), 0..4)),
        protected in proptest::option::of(Just(vec!["server.py".to_string()])),
        packages in proptest::option::of(vec("[a-z]{3}", 0..2)),
    ) {
        let mut facts = ChangeFacts {
            changed_files: files.map(|files| files.into_iter().map(String::from).collect()),
            protected,
            changed_lines: lines,
            reviews: verdicts.map(|verdicts| verdicts.into_iter().map(|verdict| Review {
                reviewer: "r".into(), verdict,
            }).collect()),
            new_dependencies: packages,
            test_touched: None,
        };
        let found = risk(&facts);
        prop_assert_eq!(found.reasons.iter().map(|r| r.weight).sum::<u32>(), found.at_least);
        prop_assert!(found.reasons.iter().all(|r| r.weight > 0 && !r.proof.is_empty()));
        prop_assert!(found.at_least <= found.at_most && found.at_most <= 100);
        prop_assert_eq!(found.score, found.unknown.is_empty().then_some(found.at_least));
        prop_assert_eq!(found.unknown.is_empty(), found.at_least == found.at_most);
        // Learning a fact keeps the score inside the range that was given before.
        facts.changed_lines.get_or_insert(500);
        facts.new_dependencies.get_or_insert_with(Vec::new);
        facts.reviews.get_or_insert_with(Vec::new);
        let more = risk(&facts);
        prop_assert!(found.at_least <= more.at_least && more.at_most <= found.at_most);
    }

    #[test]
    fn blast_matches_a_plain_search(
        raw in vec((0..9_usize, 0..9_usize), 0..25),
        kinds in vec(proptest::option::of(any::<bool>()), 9),
        changed in vec(0..9_usize, 0..4),
    ) {
        let name = |i: usize| format!("s{i}");
        let edges: Vec<Edge> = raw.iter().map(|(a, b)| Edge {
            caller: name(*a), callee: name(*b), caller_is_test: kinds[*a],
        }).collect();
        // steps[a][b]: how many calls lead from a to b.
        let mut steps = vec![vec![None; 9]; 9];
        for (i, row) in steps.iter_mut().enumerate() {
            row[i] = Some(0_usize);
        }
        for (a, b) in &raw {
            if a != b {
                steps[*a][*b] = Some(1);
            }
        }
        for k in 0..9 {
            for a in 0..9 {
                for b in 0..9 {
                    if let (Some(x), Some(y)) = (steps[a][k], steps[k][b]) {
                        steps[a][b] = Some(steps[a][b].map_or(x + y, |old: usize| old.min(x + y)));
                    }
                }
            }
        }
        let calls = |i: usize| raw.iter().any(|(a, _)| *a == i);
        let in_graph = |i: usize| raw.iter().any(|(a, b)| *a == i || *b == i);
        let called_by = |i: usize, kind| {
            (0..9).any(|t| calls(t) && kinds[t] == kind && steps[t][i].is_some())
        };
        let mut want = BTreeMap::new();
        let mut tests = BTreeMap::new();
        for i in 0..9 {
            let near = changed.iter().filter_map(|c| steps[i][*c]).min();
            let Some(distance) = near else { continue };
            if calls(i) && kinds[i] == Some(true) {
                tests.insert(name(i), distance);
            } else {
                let tested = if !in_graph(i) { None }
                    else if called_by(i, Some(true)) { Some(true) }
                    else if called_by(i, None) { None }
                    else { Some(false) };
                want.insert(name(i), (distance, tested));
            }
        }
        let changed: Vec<String> = changed.into_iter().map(name).collect();
        let found = blast(&edges, &changed);
        prop_assert!(found.reached.windows(2).all(|pair| pair[0].distance <= pair[1].distance));
        prop_assert_eq!(found.reached.len(), want.len());
        let got: BTreeMap<_, _> =
            found.reached.into_iter().map(|r| (r.symbol, (r.distance, r.tested))).collect();
        prop_assert_eq!(got, want);
        let got: BTreeMap<_, _> = found.tests.into_iter().map(|t| (t.symbol, t.distance)).collect();
        prop_assert_eq!(got, tests);
    }

    #[test]
    fn waterfall_counts_every_event_once(
        items in vec((0..4_usize, 0..1_000_000_000_i64), 0..200), width in 1..300_usize,
        some in any::<bool>(),
    ) {
        let events: Vec<Event> = items.iter().enumerate().map(|(i, (run, time))| {
            let mut event = event(*run, i as u64 + 1, "stdout", None, data("zebra"));
            event.at = at(START + time);
            event
        }).collect();
        let lanes = if some { vec!["run-1".to_string(), "run-9".into()] } else { vec![] };
        let found = waterfall(&events, &lanes, width).unwrap();
        let heat = || found.lanes.iter().flat_map(|lane| lane.heat.iter().flatten());
        prop_assert_eq!(heat().sum::<u32>() as usize + found.not_drawn, events.len());
        prop_assert!(heat().all(|count| *count > 0));
        prop_assert_eq!(heat().max().copied(), found.max);
        // A bin has heat exactly when an event lies in its time.
        let Some(from) = found.from else { return Ok(()) };
        let length = found.to.unwrap().micros() - from.micros() + 1;
        for lane in &found.lanes {
            prop_assert_eq!(lane.heat.len(), width);
            let bins: BTreeSet<usize> = events.iter().filter(|e| e.run_id == lane.run_id)
                .map(|e| ((e.at.micros() - from.micros()) * width as i64 / length) as usize)
                .collect();
            let full: BTreeSet<usize> =
                (0..width).filter(|bin| lane.heat[*bin].is_some()).collect();
            prop_assert_eq!(&full, &bins);
            prop_assert_eq!(lane.first_bin, bins.first().copied());
            prop_assert_eq!(lane.last_bin, bins.last().copied());
        }
    }

    #[test]
    fn any_text_gives_an_answer_or_a_plain_error(
        command in select(&COMMANDS[..]), text in "\\PC{0,60}",
    ) {
        let quoted = serde_json::to_string(&text).unwrap();
        for input in [
            text.clone(),
            format!(r#"{{"events":[{{"run_id":{quoted},"seq":1,"type":"x","state":{quoted},
                "at":"2026-01-01T00:00:00Z","payload":{{"data":{quoted},"code":{quoted}}}}}],"width":3}}"#),
            format!(r#"{{"samples":{quoted},"tasks":{quoted},"edges":{quoted},"events":{quoted}}}"#),
        ] {
            if let Err(err) = answer(command, &input) {
                let shown = err.to_string();
                prop_assert!(shown.starts_with("bad input: "));
                prop_assert!(text.chars().count() < 12 || !shown.contains(&text));
            }
        }
    }
}

/// How far a tool came before it crashed does not make another failure.
#[test]
fn progress_does_not_split_a_group() {
    let key = |progress: &str| {
        let mut events = broken_with("", "c");
        events[2] = event(0, 3, "stdout", None, data(progress));
        fingerprint(&autopsy(&run_of(RunState::Failed), &events))
    };
    assert_eq!(key("reading files"), key("writing the report"));
}

#[test]
fn time_refuses_what_the_contract_refuses() {
    for bad in [
        "2026-02-30T00:00:00Z",
        "2025-02-29T00:00:00Z",
        "2026-13-01T00:00:00Z",
        "2026-01-01T24:00:00Z",
        "2026-01-01T00:00:60Z",
        "2026-01-01T00:00:00",
        "2026-01-01T00:00:00+00:00",
        "2026-01-01 00:00:00Z",
        "2026-01-01T00:00:00.Z",
        "2026-01-01T00:00:00.1234567Z",
        "2026-01-01T00:00:0éZ",
        "",
    ] {
        assert_eq!(Instant::parse(bad), None, "{bad}");
    }
    let leap = Instant::parse("2024-02-29T23:59:59.5Z").unwrap();
    assert_eq!(leap.micros(), 1_709_251_199_500_000);
}

#[test]
fn forecast_ignores_what_is_unknown() {
    let mut samples = samples_of(&[(60, 1.0); 5]);
    let whole = forecast(&samples, Some(10.0), None);
    for used in [None, Some(f64::NAN), Some(-1.0)] {
        samples.insert(
            2,
            UsageSample {
                at: at(START),
                used,
            },
        );
    }
    assert_eq!(forecast(&samples, Some(10.0), None), whole);
    for limit in [None, Some(f64::NAN), Some(-1.0)] {
        let found = forecast(&samples, limit, None).unwrap();
        assert_eq!((found.outlook, found.runs_out), (Outlook::Unknown, None));
    }
}

#[test]
fn a_big_plan_is_fast_and_does_not_overflow_the_stack() {
    let tasks: Vec<Task> = (0..100_000)
        .map(|i| Task {
            task_key: i.to_string(),
            predecessors: if i == 0 {
                vec![]
            } else {
                vec![(i - 1).to_string()]
            },
            minutes: Some(1.0),
        })
        .collect();
    assert_eq!(critical_path(&tasks).unwrap().minutes, Some(100_000.0));
    let mut circle = tasks;
    circle[0].predecessors.push("99999".into());
    assert_eq!(critical_path(&circle).unwrap().cycles[0].len(), 100_000);
}

#[test]
fn waterfall_refuses_too_much() {
    let lanes: Vec<String> = (0..5).map(|i| i.to_string()).collect();
    assert!(waterfall(&[], &lanes, MAX_CELLS / 5).is_ok());
    assert!(waterfall(&[], &lanes, MAX_CELLS / 5 + 1).is_err());
    assert!(waterfall(&[], &["a".into(), "a".into()], 1).is_err());
}
