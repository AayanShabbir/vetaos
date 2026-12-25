use std::ffi::OsString;
use std::process::ExitCode;

use tokio::signal::unix::{SignalKind, signal};
use veta_review::{Agent, Config, DEFAULT_CONFIG, Error, Overall, Request, review};

const USAGE: &str = "usage:
  veta-review run --repo PATH --base SHA --head SHA --agents LIST --out DIR [--config FILE]
LIST is any of design,security,performance,correctness,accessibility,truth. DIR is new or empty.
Without --config the built-in config is used.
exit: 0 pass, 1 system error, 2 usage or config, 3 fail, 4 not reviewed";

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    let Some((request, config)) = arguments(std::env::args_os().skip(1)) else {
        eprintln!("{USAGE}");
        return ExitCode::from(2);
    };
    // When this stops waiting, the review is dropped, and that kills everything it started.
    let result = tokio::select! {
        result = run(&request, config) => result,
        result = stopped() => Err(result),
    };
    match result {
        Ok(overall) => {
            let (word, code) = match overall {
                Overall::Pass => ("pass", 0),
                Overall::Fail => ("fail", 3),
                Overall::NotReviewed => ("not reviewed", 4),
            };
            println!("{word}: {}", request.out.join("result.md").display());
            ExitCode::from(code)
        }
        Err(err) => {
            eprintln!("veta-review: {err}");
            let usage = matches!(err, Error::Config(_) | Error::Request(_));
            ExitCode::from(if usage { 2 } else { 1 })
        }
    }
}

async fn run(request: &Request, config: Option<OsString>) -> Result<Overall, Error> {
    let config = match config {
        Some(path) => Config::parse(&std::fs::read_to_string(path)?)?,
        None => Config::parse(DEFAULT_CONFIG)?,
    };
    Ok(review(request, &config).await?.overall)
}

async fn stopped() -> Error {
    let wait = async {
        let mut term = signal(SignalKind::terminate())?;
        let mut hangup = signal(SignalKind::hangup())?;
        tokio::select! {
            done = tokio::signal::ctrl_c() => done?,
            _ = term.recv() => {}
            _ = hangup.recv() => {}
        }
        Ok(())
    };
    match wait.await {
        Ok(()) => std::io::Error::other("stopped from outside, there is no result").into(),
        Err(err) => Error::Io(err),
    }
}

/// `None` means the arguments are wrong. They are never echoed.
fn arguments(mut args: impl Iterator<Item = OsString>) -> Option<(Request, Option<OsString>)> {
    if args.next()? != "run" {
        return None;
    }
    const NAMES: [&str; 6] = [
        "--repo", "--base", "--head", "--agents", "--out", "--config",
    ];
    let mut values: [Option<OsString>; 6] = Default::default();
    while let Some(name) = args.next() {
        let slot = &mut values[NAMES.iter().position(|known| name == *known)?];
        if slot.replace(args.next()?).is_some() {
            return None;
        }
    }
    let [repo, base, head, agents, out, config] = values;
    let agents = agents?.into_string().ok()?;
    let request = Request {
        repo: repo?.into(),
        base: base?.into_string().ok()?,
        head: head?.into_string().ok()?,
        agents: agents
            .split(',')
            .map(Agent::from_name)
            .collect::<Option<_>>()?,
        out: out?.into(),
    };
    Some((request, config))
}
