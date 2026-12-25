//! `veta`: the only way one harness reaches another (dispatch contract section 6).
//! It reads the pass of this run and calls only /agent/v1/* through the run's proxy. `hook` calls nothing.
//! Same behaviour as cli/veta.mjs, and cli/veta.test.mjs runs against both.
//! VETA_PASS_FILE and VETA_URL exist for tests; a run can read its own pass anyway.

mod hook;

use std::io::{Read, Write};
use std::time::{Duration, Instant};

use serde_json::{Map, Value, json};

const PASS_FILE: &str = "/run/veta/pass";
const PROXY_URL: &str = "http://proxy:3128";
const MAX_BODY_BYTES: u64 = 262_144; // the limit of the engine and of the proxy
const MAX_ANSWER_BYTES: u64 = 8 * 1024 * 1024;
const MAX_WAIT_SECONDS: u64 = 85; // with start-up and the last call, `veta wait` stays under 90 s
const POLL: Duration = Duration::from_secs(2);
const CALL: Duration = Duration::from_secs(30);

const USAGE: &str = "usage:
  veta dispatch <harness> [--kind K] --files P... (--task T | --task-file F) [--minutes M] [--retry-of R]
  veta wait [run...] [--for 90]
  veta result <run> [--patch]
  veta stop <run>
  veta status
  veta hook before|after < input.json
";

/// Exit code and what stderr says.
struct Exit(u8, String);

type Res<T> = Result<T, Exit>;

fn usage(message: impl std::fmt::Display) -> Exit {
    Exit(2, format!("{message}\n{USAGE}"))
}

fn refused(message: &str) -> Exit {
    Exit(3, format!("refused: {message}"))
}

fn read_pass() -> Res<String> {
    let file = std::env::var_os("VETA_PASS_FILE").unwrap_or_else(|| PASS_FILE.into());
    let text = std::fs::read_to_string(file).unwrap_or_default();
    let text = text.trim();
    if text.is_empty() || !text.bytes().all(|b| b.is_ascii_graphic()) {
        return Err(refused("pass_invalid: this run has no pass"));
    }
    Ok(text.to_owned())
}

/// The status and the body, when the body is JSON.
fn send(method: &str, route: &str, body: Option<&Value>, timeout: Duration) -> Res<(u16, Value)> {
    let pass = read_pass()?;
    let payload = body.map(Value::to_string).unwrap_or_default();
    if payload.len() as u64 > MAX_BODY_BYTES {
        return Err(refused(&format!(
            "payload_too_large: the request is over {MAX_BODY_BYTES} bytes"
        )));
    }
    let not_reached = |why: &dyn std::fmt::Display| Exit(1, format!("engine not reached: {why}"));
    let base = std::env::var("VETA_URL").unwrap_or_else(|_| PROXY_URL.into());
    let url = format!("{}/agent/v1/{route}", base.trim_end_matches('/'));
    let agent: ureq::Agent = ureq::Agent::config_builder()
        .proxy(None) // ignore any proxy variables of the run
        .max_redirects(0)
        .max_redirects_will_error(false)
        .http_status_as_error(false)
        .timeout_global(Some(timeout))
        .build()
        .into();
    let auth = format!("Bearer {pass}");
    let sent = if method == "POST" {
        let request = agent.post(&url).header("authorization", &auth);
        request
            .header("content-type", "application/json")
            .send(&payload)
    } else {
        agent.get(&url).header("authorization", &auth).call()
    };
    let mut response = sent.map_err(|e| not_reached(&e))?;
    let status = response.status().as_u16();
    let mut bytes = Vec::new();
    let reader = response.body_mut().as_reader();
    let read = reader.take(MAX_ANSWER_BYTES + 1).read_to_end(&mut bytes);
    read.map_err(|e| not_reached(&e))?;
    if bytes.len() as u64 > MAX_ANSWER_BYTES {
        return Err(not_reached(&"answer_too_large"));
    }
    Ok((
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    ))
}

/// JavaScript truthiness, so this port and cli/veta.mjs judge an answer alike.
fn truthy(data: &Value) -> bool {
    match data {
        Value::Null => false,
        Value::Bool(b) => *b,
        Value::Number(n) => n.as_f64() != Some(0.0),
        Value::String(s) => !s.is_empty(),
        _ => true,
    }
}

fn call(method: &str, route: &str, body: Option<&Value>, timeout: Duration) -> Res<Value> {
    let (status, data) = send(method, route, body, timeout)?;
    if (200..300).contains(&status) && truthy(&data) {
        return Ok(data);
    }
    let detail = match data.get("detail").and_then(Value::as_str) {
        Some(detail) => detail.replace(&read_pass()?, "[pass]"),
        None => format!("HTTP {status}"),
    };
    Err(match status {
        429 => Exit(75, format!("no room now: {detail}")),
        400..500 => refused(&detail),
        _ => Exit(1, format!("engine error {status}: {detail}")),
    })
}

struct Args {
    positionals: Vec<String>,
    options: Vec<(String, String)>,
}

impl Args {
    /// The last one wins.
    fn get(&self, name: &str) -> Option<&str> {
        let found = self.options.iter().rev().find(|(n, _)| n == name);
        found.map(|(_, value)| value.as_str())
    }
}

/// `text` options take a value, `flags` take none. `--task` may start with a dash, and `--files a b c`
/// takes every word up to the next option.
fn parse(words: &[String], text: &[&str], flags: &[&str]) -> Res<Args> {
    let mut args = Args {
        positionals: Vec::new(),
        options: Vec::new(),
    };
    let mut words = words.iter();
    let mut in_files = false;
    while let Some(word) = words.next() {
        if word == "--files" && text.contains(&"files") {
            in_files = true;
        } else if let Some(option) = word.strip_prefix("--") {
            in_files = false;
            let (name, inline) = match option.split_once('=') {
                Some((name, value)) => (name, Some(value)),
                None => (option, None),
            };
            let value = if flags.contains(&name) && inline.is_none() {
                String::new()
            } else if text.contains(&name) && name != "files" {
                match inline {
                    Some(value) => value.to_owned(),
                    None => match words.next() {
                        Some(value) if name == "task" || !value.starts_with('-') => value.clone(),
                        _ => return Err(usage(format!("--{name} needs a value"))),
                    },
                }
            } else {
                return Err(usage(format!("unknown option: {word}")));
            };
            args.options.push((name.to_owned(), value));
        } else if in_files {
            args.options.push(("files".to_owned(), word.clone()));
        } else if word.len() > 1 && word.starts_with('-') {
            return Err(usage(format!("unknown option: {word}")));
        } else {
            args.positionals.push(word.clone());
        }
    }
    Ok(args)
}

fn run_id(value: &str) -> Res<&str> {
    let plain = |b: u8| b.is_ascii_alphanumeric() || b == b'_' || b == b'-';
    if (1..=64).contains(&value.len()) && value.bytes().all(plain) {
        return Ok(value);
    }
    Err(usage(format!("not a run id: {value}")))
}

fn whole_number(value: Option<&str>, name: &str) -> Res<Option<u64>> {
    let Some(value) = value else { return Ok(None) };
    if (1..=6).contains(&value.len()) && value.bytes().all(|b| b.is_ascii_digit()) {
        return Ok(value.parse().ok());
    }
    Err(usage(format!("{name} needs a whole number")))
}

fn wait_seconds(asked: Option<u64>) -> u64 {
    asked.unwrap_or(MAX_WAIT_SECONDS).min(MAX_WAIT_SECONDS)
}

fn task_from_file(file: &str) -> Res<String> {
    let cannot = |e: std::io::Error| usage(format!("cannot read {file}: {}", e.kind()));
    let opened = std::fs::File::open(file).map_err(cannot)?;
    let mut bytes = Vec::new();
    let read = opened.take(MAX_BODY_BYTES + 1).read_to_end(&mut bytes);
    read.map_err(cannot)?;
    if bytes.len() as u64 > MAX_BODY_BYTES {
        return Err(refused("bad_task: the task file is too large"));
    }
    String::from_utf8(bytes).map_err(|_| usage(format!("{file} is not UTF-8 text")))
}

fn text_of(value: &Value) -> &str {
    value.as_str().unwrap_or_default()
}

fn dispatch(words: &[String], out: &mut dyn Write) -> Res<u8> {
    let args = parse(
        words,
        &["files", "kind", "task", "task-file", "minutes", "retry-of"],
        &[],
    )?;
    let files: Vec<&str> = (args.options.iter())
        .filter(|(name, _)| name == "files")
        .map(|(_, value)| value.as_str())
        .collect();
    let [harness] = args.positionals.as_slice() else {
        return Err(usage("dispatch needs one harness"));
    };
    if files.is_empty() {
        return Err(usage("dispatch needs --files"));
    }
    let task = match (args.get("task"), args.get("task-file")) {
        (Some(task), None) => task.to_owned(),
        (None, Some(file)) => task_from_file(file)?,
        _ => return Err(usage("dispatch needs --task or --task-file")),
    };
    let mut body = Map::new();
    body.insert("harness".into(), json!(harness));
    body.insert("files".into(), json!(files));
    body.insert("task".into(), json!(task));
    if let Some(kind) = args.get("kind") {
        body.insert("kind".into(), json!(kind));
    }
    if let Some(minutes) = whole_number(args.get("minutes"), "--minutes")? {
        body.insert("minutes".into(), json!(minutes));
    }
    if let Some(retry) = args.get("retry-of") {
        body.insert("retry_of".into(), json!(run_id(retry)?));
    }
    let answer = call("POST", "dispatch", Some(&Value::Object(body)), CALL)?;
    let _ = writeln!(out, "{}", text_of(&answer["run_id"]));
    Ok(0)
}

fn wait(words: &[String], out: &mut dyn Write) -> Res<u8> {
    let args = parse(words, &["for"], &[])?;
    let runs: Vec<&str> = args
        .positionals
        .iter()
        .map(|r| run_id(r))
        .collect::<Res<_>>()?;
    let seconds = wait_seconds(whole_number(args.get("for"), "--for")?);
    let end = Instant::now() + Duration::from_secs(seconds);
    let body = json!({ "runs": runs });
    let mut last = None;
    let mut failure = None;
    loop {
        let left = end.saturating_duration_since(Instant::now());
        let timeout = left.clamp(Duration::from_secs(1), Duration::from_secs(10));
        match call("POST", "wait", Some(&body), timeout) {
            Ok(answer) => {
                let finished = answer["finished"] == true;
                last = Some(answer);
                if finished {
                    break;
                }
            }
            Err(error) if error.0 == 1 => failure = Some(error),
            Err(error) => return Err(error), // refused: asking again will not help
        }
        let left = end.saturating_duration_since(Instant::now());
        if left.is_zero() {
            break;
        }
        std::thread::sleep(POLL.min(left));
    }
    let Some(last) = last else {
        return Err(failure.unwrap_or_else(|| Exit(1, "engine not reached".into())));
    };
    for run in last["runs"].as_array().into_iter().flatten() {
        let _ = writeln!(
            out,
            "{} {}",
            text_of(&run["run_id"]),
            text_of(&run["state"])
        );
    }
    Ok(if last["finished"] == true { 0 } else { 75 })
}

fn result(words: &[String], out: &mut dyn Write) -> Res<u8> {
    let args = parse(words, &[], &["patch"])?;
    let [run] = args.positionals.as_slice() else {
        return Err(usage("result needs one run"));
    };
    let run = call("GET", &format!("runs/{}/result", run_id(run)?), None, CALL)?;
    let state = text_of(&run["state"]);
    if !["succeeded", "failed", "cancelled"].contains(&state) {
        let id = text_of(&run["run_id"]);
        return Err(Exit(4, format!("run {id} has no result: {state}")));
    }
    let field = if args.get("patch").is_some() {
        "patch"
    } else {
        "report"
    };
    match run[field].as_str() {
        Some(text) => {
            let _ = out.write_all(text.as_bytes());
        }
        None => {
            let kept: Map<String, Value> = ["run_id", "state", "code", "patch_sha256"]
                .into_iter()
                .filter_map(|key| run.get(key).map(|v| (key.to_owned(), v.clone())))
                .collect();
            let _ = writeln!(out, "{}", Value::Object(kept));
        }
    }
    Ok(0)
}

fn stop(words: &[String], out: &mut dyn Write) -> Res<u8> {
    let args = parse(words, &[], &[])?;
    let [run] = args.positionals.as_slice() else {
        return Err(usage("stop needs one run"));
    };
    let answer = call("POST", &format!("runs/{}/stop", run_id(run)?), None, CALL)?;
    let _ = writeln!(out, "{answer}");
    Ok(0)
}

fn status(words: &[String], out: &mut dyn Write) -> Res<u8> {
    if !words.is_empty() {
        return Err(usage("status takes no argument"));
    }
    let _ = writeln!(out, "{}", call("GET", "status", None, CALL)?);
    Ok(0)
}

fn run(words: &[String], out: &mut dyn Write) -> Res<u8> {
    let (name, rest) = match words.split_first() {
        Some((name, rest)) => (name.as_str(), rest),
        None => ("", words),
    };
    match name {
        "dispatch" => dispatch(rest, out),
        "wait" => wait(rest, out),
        "result" => result(rest, out),
        "stop" => stop(rest, out),
        "status" => status(rest, out),
        "hook" => hook::run(rest, std::io::stdin().lock(), out),
        _ => Err(usage(format!("unknown command: {name}"))),
    }
}

fn main() -> std::process::ExitCode {
    let words: Result<Vec<String>, _> = std::env::args_os()
        .skip(1)
        .map(|a| a.into_string())
        .collect();
    let done = match words {
        Ok(words) => run(&words, &mut std::io::stdout().lock()),
        Err(_) => Err(usage("an argument is not UTF-8 text")),
    };
    std::process::ExitCode::from(done.unwrap_or_else(|Exit(code, message)| {
        let _ = writeln!(std::io::stderr(), "veta: {message}");
        code
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wait_never_asks_for_more_than_90_seconds() {
        assert!(wait_seconds(None) <= 90 && wait_seconds(Some(100_000)) <= 90);
        assert_eq!(wait_seconds(Some(5)), 5);
    }
}
