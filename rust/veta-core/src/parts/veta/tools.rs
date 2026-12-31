//! What the model behind Veta can name: tools that read what the gateway serves, and actions to prepare.
//!
//! No tool here confirms anything, and none can: `actions::confirm` takes a proof that only a request of the
//! owner has. What a run, a title or a reason says is shown as one line of data, never as more than that.
use std::fmt::Write as _;
use std::sync::{Arc, Mutex, PoisonError};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use veta_mind::{Error, Evidence, Module, Registry, Source};

use crate::App;
use crate::actions::{self, is_id};
use crate::error::Refusal;
use crate::wire::{Item, Prepared, Problem, State, Topic};

/// Below the limit of veta-mind for one record, together with its name.
const MAX_TEXT: usize = 6000;
const MAX_LINE: usize = 400;
const MORE: &str = "There is more that is not listed here.";
const MAX_CHANGES: usize = 12;

/// What the last prepare tool of one question got. The model never sees it.
#[derive(Clone, Default)]
pub struct Shown(Arc<Mutex<Option<Result<Prepared, Problem>>>>);

impl Shown {
    fn put(&self, got: Result<Prepared, Problem>) {
        *self.0.lock().unwrap_or_else(PoisonError::into_inner) = Some(got);
    }

    pub fn take(&self) -> Option<Result<Prepared, Problem>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner).take()
    }
}

/// One line without anything that hides or reorders text, cut at `most` bytes.
fn clean(text: &str, most: usize) -> String {
    let hidden = |c: char| {
        matches!(c, '\u{ad}' | '\u{61c}' | '\u{180e}' | '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}'
            | '\u{2060}'..='\u{206f}' | '\u{feff}' | '\u{fff9}'..='\u{fffb}' | '\u{e0000}'..='\u{e007f}')
    };
    let mut line = String::new();
    for word in text.split_whitespace() {
        let gap = usize::from(!line.is_empty());
        let word: String = word
            .chars()
            .filter(|c| !c.is_control() && !hidden(*c))
            .collect();
        if word.is_empty() {
            continue;
        }
        if gap == 1 {
            line.push(' ');
        }
        line.push_str(&word);
        if line.len() > most {
            let mut end = most;
            while !line.is_char_boundary(end) {
                end -= 1;
            }
            line.truncate(end);
            line.push('…');
            break;
        }
    }
    line
}

/// What the data of the engine is worth, before anything it says.
fn origin(app: &App) -> String {
    let (sample, state) = app.engine.origin();
    let mut line = match (sample, state.state) {
        (true, State::Sample) => "SAMPLE: the engine runs with made-up data".to_owned(),
        (true, state) => format!(
            "SAMPLE: the engine ran with made-up data, and that is {}",
            word(&state)
        ),
        (false, State::Live) => "the engine's data is live".into(),
        (false, state) => format!("the engine's data is {}", word(&state)),
    };
    if let Some(at) = state.as_of {
        let _ = write!(line, ", the engine last answered at {at}");
    }
    if let Some(reason) = state.reason {
        let _ = write!(line, ", reason {reason}");
    }
    line
}

/// The first lines that fit. For a log it takes the last ones: those say how it ended.
fn page(lines: &[String], from_end: bool, most: usize) -> String {
    let mut kept = Vec::new();
    let mut left = most - MORE.len();
    let mut lines: Vec<_> = lines.iter().map(|line| clean(line, MAX_LINE)).collect();
    lines.retain(|line| !line.is_empty());
    if from_end {
        lines.reverse();
    }
    let all = lines.len();
    for line in lines {
        let Some(rest) = left.checked_sub(line.len() + 1) else {
            break;
        };
        left = rest;
        kept.push(line);
    }
    if kept.len() < all {
        kept.push(MORE.into());
    }
    if from_end {
        kept.reverse();
    }
    if kept.is_empty() {
        kept.push("Nothing is listed.".into());
    }
    kept.join("\n")
}

/// The name of a value as it is written in JSON.
fn word(value: &impl Serialize) -> String {
    match json!(value) {
        Value::String(word) => word,
        Value::Null => "unknown".into(),
        other => other.to_string(),
    }
}

trait Args: DeserializeOwned + Send + 'static {
    /// What a tool looks up, when it does not simply read all.
    fn key(&self) -> Option<&str> {
        None
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Nothing {}
impl Args for Nothing {}

#[cfg(feature = "analyze")]
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct OneRun {
    run_id: String,
}
#[cfg(feature = "analyze")]
impl Args for OneRun {
    fn key(&self) -> Option<&str> {
        Some(&self.run_id)
    }
}

#[cfg(feature = "analyze")]
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct OneTool {
    tool: String,
}
#[cfg(feature = "analyze")]
impl Args for OneTool {
    fn key(&self) -> Option<&str> {
        Some(&self.tool)
    }
}

/// How one read tool is called and shown. `{id}` in the path is what it looked up.
struct About {
    name: &'static str,
    module: Module,
    usage: &'static str,
    label: &'static str,
    path: &'static str,
    /// Which end of it stays when it is too long.
    from_end: bool,
    /// Asked from the engine for this record, so the record says first what the engine's data is.
    engine: bool,
}

/// Lines of plain text, one fact each.
type Lines = Result<Vec<String>, Refusal>;

/// A part that fails becomes a record that says so: the other tools of the question go on.
fn read<A: Args, Fut: Future<Output = Lines> + Send + 'static>(
    registry: &mut Registry,
    app: &Arc<App>,
    about: About,
    work: fn(Arc<App>, A) -> Fut,
) -> Result<(), Error> {
    let app = app.clone();
    let About {
        name,
        module,
        usage,
        label,
        path,
        from_end,
        engine,
    } = about;
    registry.read(name, module, usage, move |args: A| {
        let app = app.clone();
        async move {
            let key = args.key().map(ToOwned::to_owned);
            if key.as_deref().is_some_and(|key| !is_id(key)) {
                return Err(Error::Arguments);
            }
            let text = match work(app.clone(), args).await {
                Ok(lines) if engine => {
                    let page = page(&lines, from_end, MAX_TEXT - MAX_LINE);
                    format!("{}\n{page}", clean(&origin(&app), MAX_LINE - 4))
                }
                Ok(lines) => page(&lines, from_end, MAX_TEXT),
                Err(refusal) => format!(
                    "{label} cannot be read now. {}",
                    clean(&refusal.1.say, MAX_LINE)
                ),
            };
            // The owner reads the name of a source next to every claim, also when the model leaves the word out.
            let label = match app.engine.origin() {
                (true, _) if engine || matches!(name, "runs" | "tools") => {
                    format!("SAMPLE {label}")
                }
                _ => label.into(),
            };
            let source = match key {
                None => Source {
                    id: name.into(),
                    label,
                    path: path.into(),
                },
                Some(key) => Source {
                    id: format!("{name}:{}", short(&key)),
                    label: format!("{label} {key}"),
                    path: path.replace("{id}", &key),
                },
            };
            Ok(Some(Evidence { source, text }))
        }
    })
}

/// An id has up to 128 characters, all ASCII. The name of a source has fewer.
fn short(id: &str) -> String {
    match id.len() {
        0..=70 => id.into(),
        end => format!("{}..{}", &id[..34], &id[end - 34..]),
    }
}

fn prepare<A: Serialize + DeserializeOwned + Send + Sync + 'static>(
    registry: &mut Registry,
    app: &Arc<App>,
    shown: &Shown,
    name: &'static str,
    usage: &'static str,
) -> Result<(), Error> {
    let (app, shown) = (app.clone(), shown.clone());
    registry.prepare(name, Module::Engine, usage, move |args: A| {
        let (app, shown) = (app.clone(), shown.clone());
        async move {
            let input = json!(args);
            let prepared = match actions::prepare_action(&app, name.into(), input).await {
                Ok(prepared) => prepared,
                Err(refusal) => {
                    shown.put(Err(refusal.1));
                    return Err(Error::Tool);
                }
            };
            let target = prepared.target.as_object();
            let changes = target.into_iter().flatten();
            let mut changes: Vec<_> = changes
                .take(MAX_CHANGES)
                .map(|(key, value)| clean(&format!("{key}: {}", word(value)), MAX_LINE))
                .collect();
            if changes.is_empty() {
                changes.push(name.into());
            }
            let proposal = veta_mind::Prepared {
                confirm_id: prepared.confirm_id.clone(),
                say: clean(&prepared.will, MAX_LINE),
                changes,
            };
            // The frame `offer` shows the whole target.
            shown.put(Ok(prepared));
            Ok(proposal)
        }
    })
}

/// Left out on purpose: `approve_command` and `reconcile_command`. Their input is a command or a proof, and
/// neither may be written by a model.
pub fn registry(app: &Arc<App>, shown: &Shown) -> Result<Registry, Error> {
    use crate::wire::{BranchTarget, CommandTarget, EverythingTarget, RequestTarget};
    let mut all = Registry::default();
    let r = &mut all;
    #[cfg(feature = "health")]
    read(r, app, HEALTH, health)?;
    #[cfg(feature = "fit")]
    {
        read(r, app, BODY, body)?;
        read(r, app, SETS, sets)?;
    }
    #[cfg(feature = "github")]
    read(r, app, GITHUB, github)?;
    #[cfg(feature = "analyze")]
    {
        read(r, app, LOG, run_log)?;
        read(r, app, AUTOPSY, autopsy)?;
        read(r, app, FORECAST, forecast)?;
        read(r, app, HAPPENED, happened)?;
    }
    read(r, app, RUNS, runs)?;
    read(r, app, TOOLS, tools)?;
    read(r, app, MACHINES, machines)?;
    read(r, app, REQUESTS, requests)?;
    read(r, app, AUDIT, audit)?;

    let one = r#"Proposes to the owner to approve one draft request, with {"request_id":"..."}."#;
    prepare::<RequestTarget>(r, app, shown, "approve_request", one)?;
    let one = r#"Proposes to the owner to stop one request, with {"request_id":"..."}."#;
    prepare::<RequestTarget>(r, app, shown, "stop_request", one)?;
    let one = r#"Proposes to the owner to stop one run and all it started, with {"request_id":"...","run_id":"..."}."#;
    prepare::<BranchTarget>(r, app, shown, "stop_branch", one)?;
    let one = "Proposes to the owner to stop every unfinished request, with {}.";
    prepare::<EverythingTarget>(r, app, shown, "stop_all", one)?;
    let one =
        r#"Proposes to the owner to cancel one command under way, with {"command_id":"..."}."#;
    prepare::<CommandTarget>(r, app, shown, "cancel_command", one)?;
    Ok(all)
}

#[cfg(feature = "health")]
const HEALTH: About = About {
    name: "health_summary",
    module: Module::Fitness,
    usage: r#"Reads sleep, heart, activity, readiness and workouts from the Health import, with {} or {"days":30}."#,
    label: "Health summary",
    path: "/v1/health/summary",
    from_end: false,
    engine: false,
};

#[cfg(feature = "health")]
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Days {
    days: Option<u32>,
}
#[cfg(feature = "health")]
impl Args for Days {}

#[cfg(feature = "health")]
async fn health(app: Arc<App>, args: Days) -> Lines {
    let days = args.days.unwrap_or(30).clamp(1, veta_health::MAX_DAYS);
    let found = super::super::health::read(&app, days).await?;
    let or_unknown = |value: Option<String>| value.unwrap_or_else(|| "unknown".into());
    let mut lines = vec![format!(
        "The Health data is {}, as of {}",
        found.source.state,
        or_unknown(found.source.as_of)
    )];
    lines.extend(found.source.reason);
    lines.push(match found.readiness.score {
        Some(score) => format!("readiness: {score} of 100"),
        None => "readiness: unknown".into(),
    });
    for signal in found.signals {
        let mut line = match signal.latest {
            Some(latest) => format!(
                "{}: {} {} on {}, {}",
                signal.id, latest.value, signal.unit, latest.day, signal.state
            ),
            None => format!("{}: unknown", signal.id),
        };
        if let Some(usual) = signal.baseline {
            let _ = write!(line, ", usual {} to {}", usual.low, usual.high);
        }
        lines.push(line);
    }
    lines.extend(found.notes.into_iter().map(|note| note.say));
    let workouts = found.workouts.into_iter().rev().take(10);
    lines.extend(
        workouts.map(|w| format!("workout {}: {} for {} minutes", w.day, w.kind, w.minutes)),
    );
    Ok(lines)
}

#[cfg(feature = "fit")]
const BODY: About = About {
    name: "fit_body",
    module: Module::Fitness,
    usage: "Reads the training load, strain and recovery of each body region now, with {}.",
    label: "Body map",
    path: "/v1/fit/body",
    from_end: false,
    engine: false,
};

#[cfg(feature = "fit")]
async fn body(app: Arc<App>, _: Nothing) -> Lines {
    let (day, body) = super::super::fit::read(&app, time::OffsetDateTime::now_utc()).await?;
    let part = |value: Option<f64>, of: f64| {
        value.map_or("unknown".into(), |value| format!("{:.0}", value * of))
    };
    let mut lines = vec![format!("The log holds {} sets", body.sets)];
    lines.extend(
        body.problem
            .map(|problem| format!("Body weights are missing: {}", problem.say)),
    );
    if let (Some(count), Some(from)) = (body.weigh_ins, body.weigh_ins_from) {
        lines.push(format!(
            "Body weights: {count} from the Health export, which is {}, as of {}, the newest one that counts is from {}",
            word(&from.state),
            word(&from.as_of),
            word(&body.newest_weigh_in)
        ));
        lines.extend(from.reason);
    }
    let regions = day
        .regions
        .iter()
        .map(|(region, reading)| (word(region), reading));
    for (region, reading) in std::iter::once(("whole body".to_owned(), &day.overall)).chain(regions)
    {
        let mut line = format!(
            "{region}: recovery {} %, strain {} % (50 % is a usual week), load of 7 days {} kg x reps",
            part(reading.recovery, 100.0),
            part(reading.strain, 100.0),
            part(reading.load_7d, 1.0)
        );
        if let Some(reason) = reading.reason {
            let _ = write!(line, ", missing because of {}", word(&reason));
        }
        if reading.effort_missing {
            line.push_str(
                ", maximum effort was assumed for sets without one, so recovery may be too low",
            );
        }
        lines.push(line);
    }
    Ok(lines)
}

#[cfg(feature = "fit")]
const SETS: About = About {
    name: "workout_sets",
    module: Module::Fitness,
    usage: "Reads the newest 60 workout sets of the log, with {}.",
    label: "Workout sets",
    path: "/v1/fit/sets",
    from_end: false,
    engine: false,
};

#[cfg(feature = "fit")]
async fn sets(app: Arc<App>, _: Nothing) -> Lines {
    let page = super::super::fit::page(&app, None, 60).await?;
    let mut lines = vec![format!(
        "The log holds {} sets, the newest first",
        page.total
    )];
    lines.extend(page.sets.into_iter().map(|set| {
        let set = set.entry;
        let weight = set.weight_g.map_or("unknown weight".into(), |g| {
            format!("{} kg", f64::from(g) / 1000.0)
        });
        let effort = set
            .effort
            .map_or("unknown".into(), |effort| effort.to_string());
        format!(
            "{}: {} with {weight} x {} reps, effort {effort}",
            set.time, set.exercise, set.reps
        )
    }));
    Ok(lines)
}

#[cfg(feature = "github")]
const GITHUB: About = About {
    name: "github_deck",
    module: Module::Engine,
    usage: "Reads open pull requests, checks, issues, flaky jobs and unreleased commits on GitHub, with {}.",
    label: "GitHub deck",
    path: "/v1/github/deck",
    from_end: false,
    engine: false,
};

#[cfg(feature = "github")]
async fn github(app: Arc<App>, _: Nothing) -> Lines {
    let wait = std::time::Duration::from_secs(20);
    let deck = super::super::github::read(&app, wait).await?.deck;
    let count = |count: Option<usize>| count.map_or("unknown".into(), |count| count.to_string());
    let mut lines = vec![
        format!(
            "This deck was put together at {}, each part has its own age",
            word(&json!(*deck)["generated_at"])
        ),
        format!("open pull requests: {}", count(deck.pulls.open)),
        format!("open issues: {}", count(deck.issues.open)),
    ];
    let parts = [
        ("pull requests", &deck.pulls.source),
        ("issues", &deck.issues.source),
        ("actions", &deck.actions.source),
        ("releases", &deck.unreleased.source),
    ];
    for (name, source) in parts {
        let mut line = format!(
            "{name} are {}, last confirmed by GitHub at {}",
            word(&source.state),
            word(&json!(source)["as_of"])
        );
        if let Some(reason) = &source.reason {
            let _ = write!(line, ", reason {reason}");
        }
        lines.push(line);
    }
    for one in deck.unreleased.items.iter().flatten() {
        let count = one
            .count
            .map_or("unknown".into(), |count| count.to_string());
        lines.push(format!("{} has {count} unreleased commits", one.repo));
    }
    let open = deck.pulls.items.iter().flatten();
    lines.extend(
        open.filter(|pull| {
            matches!(
                pull.state,
                veta_github::PullState::Open | veta_github::PullState::Draft
            )
        })
        .map(|pull| {
            format!(
                "pull request {}#{} is {}, checks {}, review {}, titled \"{}\"",
                pull.repo,
                pull.number,
                word(&pull.state),
                word(&pull.checks_state),
                word(&pull.review),
                pull.title.as_str()
            )
        }),
    );
    lines.extend(deck.actions.flaky_tests.iter().flatten().map(|flaky| {
        format!(
            "job {} of {} failed {} times and then passed on one commit",
            flaky.job.as_str(),
            flaky.repo,
            flaky.failures
        )
    }));
    lines.extend(deck.issues.items.iter().flatten().map(|issue| {
        format!(
            "issue {}#{} is titled \"{}\"",
            issue.repo,
            issue.number,
            issue.title.as_str()
        )
    }));
    Ok(lines)
}

#[cfg(feature = "analyze")]
const LOG: About = About {
    name: "run_log",
    module: Module::Engine,
    usage: r#"Reads the last events and output of one run, with {"run_id":"..."}."#,
    label: "Log of run",
    path: "/v1/runs/{id}",
    from_end: true,
    engine: true,
};

#[cfg(feature = "analyze")]
async fn run_log(app: Arc<App>, args: OneRun) -> Lines {
    super::super::analyze::with_story(&app, &args.run_id, |story| {
        let head = format!(
            "run {} of {} is {}",
            story.run.run_id,
            story.run.harness,
            word(&story.run.state)
        );
        let events = story.events.iter().map(|event| {
            let mut line = format!("event {} {} at {}", event.seq, event.kind, event.at);
            if let Some(state) = event.state {
                let _ = write!(line, ", state {}", word(&state));
            }
            if let Some(payload) = &event.payload {
                let exit = payload.exit_code.map(|code| code.to_string());
                let texts = [
                    ("code", &payload.code),
                    ("exit code", &exit),
                    ("error", &payload.error),
                    ("output", &payload.data),
                ];
                for (name, text) in texts {
                    if let Some(text) = text {
                        // All output of a run was printed by somebody else.
                        let _ = write!(line, ", {name}: {text}");
                    }
                }
            }
            line
        });
        let more = (!story.complete).then(|| MORE_CAN_COME.to_owned());
        // Last, because the end is what stays.
        events.chain(more).chain([head]).collect()
    })
    .await
}

#[cfg(feature = "analyze")]
const MORE_CAN_COME: &str = "The request still works, so more events can follow.";

#[cfg(feature = "analyze")]
const AUTOPSY: About = About {
    name: "run_autopsy",
    module: Module::Engine,
    usage: r#"Reads why one run broke, with {"run_id":"..."}."#,
    label: "Autopsy of run",
    path: "/v1/runs/{id}/autopsy",
    from_end: false,
    engine: true,
};

#[cfg(feature = "analyze")]
async fn autopsy(app: Arc<App>, args: OneRun) -> Lines {
    let found = super::super::analyze::read_autopsy(&app, &args.run_id).await?;
    let autopsy = &found.autopsy;
    let mut lines = vec![format!(
        "run {} is {}",
        args.run_id,
        word(&autopsy["state"])
    )];
    if !found.complete {
        lines.push(MORE_CAN_COME.into());
    }
    if autopsy["cause"].is_null() {
        let succeeded = autopsy["state"] == "succeeded";
        lines.push(
            if succeeded {
                "it did not break"
            } else {
                "it has not ended"
            }
            .into(),
        );
        return Ok(lines);
    }
    for key in ["cause", "certainty", "stopped", "code", "exit_code"] {
        lines.push(format!("{key}: {}", word(&autopsy[key])));
    }
    for link in autopsy["chain"].as_array().into_iter().flatten() {
        let event = &link["event"];
        let (seq, kind) = (word(&event["seq"]), word(&event["type"]));
        lines.push(format!("event {seq} {kind}: {}", word(&link["why"])));
    }
    Ok(lines)
}

#[cfg(feature = "analyze")]
const FORECAST: About = About {
    name: "tool_forecast",
    module: Module::Engine,
    usage: r#"Reads how much one tool has used and when it runs out, with {"tool":"..."}."#,
    label: "Forecast for tool",
    path: "/v1/tools/{id}/forecast",
    from_end: false,
    engine: true,
};

#[cfg(feature = "analyze")]
async fn forecast(app: Arc<App>, args: OneTool) -> Lines {
    let found = super::super::analyze::read_forecast(&app, &args.tool).await?;
    let unit = word(&found.unit);
    let mut lines = vec![format!("{} is counted in {unit}", args.tool)];
    if let Some(limit) = found.limit {
        lines.push(format!("its limit is {limit} {unit}"));
    }
    lines.extend(found.resets_at.map(|at| format!("it resets at {at}")));
    if found.unknown_runs > 0 {
        lines.push(format!(
            "{} runs did not say what they used, or have not ended",
            found.unknown_runs
        ));
    }
    let Some(forecast) = found.forecast else {
        lines.push(match found.used_at_least {
            Some(used) => format!("known use since the last reset: at least {used} {unit}"),
            None => "known use since the last reset: unknown".into(),
        });
        let why = found.problem.map(|problem| problem.say);
        lines.push(format!("there is no forecast. {}", why.unwrap_or_default()));
        return Ok(lines);
    };
    lines.push(format!("used so far: {} {unit}", forecast["used"]));
    lines.push(format!(
        "likely use: {} {unit} an hour",
        forecast["burn_per_hour"]["likely"]
    ));
    lines.push(format!(
        "outlook: {}, sureness {}",
        word(&forecast["outlook"]),
        word(&forecast["sure"])
    ));
    if let Some(out) = forecast["runs_out"].as_object() {
        lines.push(format!(
            "it runs out between {} and {}",
            word(&out["earliest"]),
            word(&out["latest"])
        ));
    }
    Ok(lines)
}

#[cfg(feature = "analyze")]
const HAPPENED: About = About {
    name: "what_happened",
    module: Module::Engine,
    usage: "Reads what finished, broke and waits since the gateway began to listen, as far as it still knows, with {}.",
    label: "What happened",
    path: "/v1/since",
    from_end: false,
    engine: true,
};

#[cfg(feature = "analyze")]
async fn happened(app: Arc<App>, _: Nothing) -> Lines {
    // From the very start, so that what the gateway has let go since then is not passed over in silence.
    let from = app.hub.start;
    let found = super::super::analyze::read_since(&app, Topic::Runs, from).await?;
    let runs = found.runs.unwrap_or_default();
    let list = |key: &str| runs[key].as_array().cloned().unwrap_or_default();
    let mut lines = Vec::new();
    if !found.complete {
        lines.push(
            "This is not all: the gateway no longer has the oldest changes, so more may have finished or broken"
                .into(),
        );
    }
    if runs["needs_owner"].is_null() {
        lines.push(
            "It is unknown which requests wait for the owner, the engine's list was not read whole"
                .into(),
        );
    }
    lines.extend(list("facts").iter().map(word));
    lines.extend(list("broke").iter().map(|run| {
        format!(
            "run {} broke, cause {}",
            word(&run["run_id"]),
            word(&run["cause"])
        )
    }));
    lines.extend(list("needs_owner").iter().map(|request| {
        format!(
            "request {} waits for the owner, reason {}",
            word(&request["request_id"]),
            word(&request["reason"])
        )
    }));
    lines.extend(
        list("finished")
            .iter()
            .map(|run| format!("run {} finished", word(run))),
    );
    Ok(lines)
}

const RUNS: About = About {
    name: "runs",
    module: Module::Engine,
    usage: "Reads the newest runs of the engine and their state, with {}.",
    label: "Runs",
    path: "/v1/snapshot/runs",
    from_end: false,
    engine: false,
};

/// The items of a topic, after a line that says how sure they are.
fn topic(app: &App, topic: Topic) -> (Vec<String>, Vec<Item>) {
    let snapshot = app.hub.snapshot(topic);
    let state = snapshot.state.state;
    let of_engine = matches!(topic, Topic::Runs | Topic::Tools);
    let sample = state == State::Sample || of_engine && app.engine.origin().0;
    let mut line = match (sample, state) {
        (true, State::Sample) => "this list is SAMPLE, made-up data of the engine".to_owned(),
        (true, state) => format!(
            "this list is SAMPLE, made-up data of the engine, and {}",
            word(&state)
        ),
        (false, state) => format!("this list is {}", word(&state)),
    };
    if let Some(at) = snapshot.state.as_of {
        let _ = write!(line, ", read at {at}");
    }
    if let Some(reason) = snapshot.state.reason {
        let _ = write!(line, ", reason {reason}");
    }
    (vec![line], snapshot.items.unwrap_or_default())
}

async fn runs(app: Arc<App>, _: Nothing) -> Lines {
    let (mut lines, items) = topic(&app, Topic::Runs);
    let mut runs: Vec<_> = items
        .into_iter()
        .filter_map(|item| match item {
            Item::Run(run) => Some(run),
            _ => None,
        })
        .collect();
    let mut states = std::collections::BTreeMap::new();
    for run in &runs {
        *states.entry(word(&run.state)).or_insert(0) += 1;
    }
    lines.extend(
        states
            .into_iter()
            .map(|(state, count)| format!("{state}: {count} runs")),
    );
    runs.sort_by(|a, b| b.started_at.cmp(&a.started_at));
    lines.extend(runs.into_iter().map(|run| {
        format!(
            "run {} is {}, started {}, ended {}",
            run.run_id,
            word(&run.state),
            word(&run.started_at),
            word(&run.ended_at)
        )
    }));
    Ok(lines)
}

const TOOLS: About = About {
    name: "tools",
    module: Module::Engine,
    usage: "Reads which agent tools the engine has and how they do, with {}.",
    label: "Tools",
    path: "/v1/snapshot/tools",
    from_end: false,
    engine: false,
};

async fn tools(app: Arc<App>, _: Nothing) -> Lines {
    let (mut lines, items) = topic(&app, Topic::Tools);
    for item in items {
        if let Item::Tool(tool) = item {
            lines.push(format!(
                "tool {}: enabled {}, queued {}, last run {}, last run ok {}, last error {}",
                tool.harness,
                word(&tool.enabled),
                word(&tool.queued),
                word(&tool.last_run_at),
                word(&tool.last_run_ok),
                word(&tool.last_error)
            ));
        }
    }
    Ok(lines)
}

const MACHINES: About = About {
    name: "machines",
    module: Module::Engine,
    usage: "Reads what this machine is, with {}.",
    label: "Machines",
    path: "/v1/snapshot/machines",
    from_end: false,
    engine: false,
};

async fn machines(app: Arc<App>, _: Nothing) -> Lines {
    let (mut lines, items) = topic(&app, Topic::Machines);
    for item in items {
        if let Item::Machine(machine) = item {
            lines.push(format!(
                "machine {}: {} {}, processor {}, memory {} bytes, started {}",
                word(&machine.host),
                word(&machine.os),
                word(&machine.os_version),
                word(&machine.cpu),
                word(&machine.ram_total_bytes),
                word(&machine.booted_at)
            ));
        }
    }
    Ok(lines)
}

const REQUESTS: About = About {
    name: "requests",
    module: Module::Engine,
    usage: "Reads the newest 50 requests to the engine, their state and goal, with {}.",
    label: "Requests",
    path: "/engine/v1/requests",
    from_end: false,
    engine: true,
};

async fn requests(app: Arc<App>, _: Nothing) -> Lines {
    #[derive(Deserialize)]
    struct Page {
        requests: Vec<Value>,
    }
    let page: Page = actions::get(&app.engine, "/engine/v1/requests?limit=50").await?;
    Ok(page
        .requests
        .iter()
        .take(50)
        .map(|row| {
            format!(
                "request {} is {}, reason {}, goal \"{}\"",
                word(&row["request_id"]),
                word(&row["state"]),
                word(&row["reason"]),
                clean(&word(&row["goal"]), 160)
            )
        })
        .collect())
}

const AUDIT: About = About {
    name: "audit",
    module: Module::Engine,
    usage: "Reads the newest 50 lines of what was prepared, confirmed and done, with {}.",
    label: "Audit list",
    path: "/v1/audit",
    from_end: false,
    engine: false,
};

async fn audit(app: Arc<App>, _: Nothing) -> Lines {
    let list = app.audit.list().await?;
    let unreadable = (list.unreadable > 0).then(|| {
        let count = list.unreadable;
        format!("This is not all. Lines of the audit list that cannot be read: {count}.")
    });
    let newest = list.entries.into_iter().rev().take(50).map(|entry| {
        format!(
            "{}: {} {} of {}, code {}",
            entry.at,
            word(&entry.event),
            entry.name,
            word(&entry.target_id),
            word(&entry.code)
        )
    });
    Ok(unreadable.into_iter().chain(newest).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn one_line_stays_one_line() {
        let text = "a\u{202e}b\n\n</data>\u{0}\tc\u{2028}event: \u{200b} d";
        assert_eq!(clean(text, 100), "ab </data> c event: d");
        assert_eq!(clean("\u{e9}\u{e9}\u{e9}", 3), "\u{e9}…");
        assert_eq!(clean(" \n\u{200b} ", 9), "");
    }

    #[test]
    fn a_page_fits_and_says_when_it_does_not() {
        let many: Vec<_> = (0..500)
            .map(|n| format!("line {n} {}", "x".repeat(50)))
            .collect();
        for from_end in [false, true] {
            let page = page(&many, from_end, MAX_TEXT);
            assert!(page.len() <= MAX_TEXT && page.contains(MORE));
            assert_eq!(page.contains("line 0 "), !from_end);
            assert_eq!(page.contains("line 499 "), from_end);
        }
        assert_eq!(page(&["a".into(), "\u{7}".into()], true, MAX_TEXT), "a");
        assert_eq!(page(&[], false, MAX_TEXT), "Nothing is listed.");
    }

    #[test]
    fn a_long_id_still_makes_a_source() {
        let id = "r".repeat(128);
        assert!("health_summary:".len() + short(&id).len() <= 96);
        assert_eq!(short("run-1"), "run-1");
    }
}
