use std::ffi::{OsStr, OsString};
use std::path::Path;
use std::process::ExitCode;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use veta_health::{Error, MAX_DAYS, check, import, summary};

const USAGE: &str = "usage:
  veta-health import EXPORT --db FILE          EXPORT is the export.zip of the Health app, or its export.xml
  veta-health import EXPORT --db FILE --replace
                                               the same, and what is no longer in the export goes
  veta-health import EXPORT --check            says what would be read, writes nothing
  veta-health summary --db FILE [--days 90]    1 to 730 days, as JSON
FILE is a database in a folder that only you can read. All of this stays on this computer.
The numbers compare you with your own past. They are not medical advice.
exit: 0 ok, 1 system error, 2 usage, 4 not found, 5 refused, 6 damaged file or not a Health export";

fn main() -> ExitCode {
    let args: Vec<OsString> = std::env::args_os().skip(1).collect();
    let Some(result) = run(&args) else {
        eprintln!("{USAGE}");
        return ExitCode::from(2);
    };
    match result {
        Ok(json) => {
            println!("{json}");
            ExitCode::SUCCESS
        }
        Err(err) => {
            eprintln!("veta-health: {err}");
            ExitCode::from(match err {
                Error::Io(_) | Error::Database(_) | Error::Stopped => 1,
                Error::NotFound => 4,
                Error::Unsafe(_) | Error::BadSet(_) => 5,
                Error::Broken { .. } | Error::NotHealth(_) => 6,
            })
        }
    }
}

/// `None` means the arguments are wrong. They are never echoed.
fn run(args: &[OsString]) -> Option<Result<String, Error>> {
    let (command, rest) = args.split_first()?;
    let (mut source, mut db, mut days) = (None, None, None);
    let (mut dry, mut replace) = (false, false);
    let mut rest = rest.iter();
    while let Some(arg) = rest.next() {
        if arg == "--check" && !dry {
            dry = true;
        } else if arg == "--replace" && !replace {
            replace = true;
        } else if arg == "--db" && db.is_none() {
            db = Some(Path::new(rest.next()?));
        } else if arg == "--days" && days.is_none() {
            let number: u32 = rest.next()?.to_str()?.parse().ok()?;
            days = Some(number).filter(|days| (1..=MAX_DAYS).contains(days));
            days?;
        } else if source.is_none() && !arg.as_encoded_bytes().starts_with(b"-") {
            source = Some(Path::new(arg));
        } else {
            return None;
        }
    }
    match (command.as_os_str(), source, db, days, dry) {
        (cmd, Some(source), _, None, true) if cmd == OsStr::new("import") && !replace => {
            Some(check(source).and_then(|receipt| json(&receipt)))
        }
        (cmd, Some(source), Some(db), None, false) if cmd == OsStr::new("import") => {
            Some(import(source, db, replace).and_then(|receipt| json(&receipt)))
        }
        (cmd, None, Some(db), days, false) if cmd == OsStr::new("summary") && !replace => {
            let now = SystemTime::now().duration_since(UNIX_EPOCH);
            let now = now.map_or(0, |time| time.as_secs() as i64);
            Some(summary(db, days.unwrap_or(90), now).and_then(|summary| json(&summary)))
        }
        _ => None,
    }
}

fn json(value: &impl Serialize) -> Result<String, Error> {
    serde_json::to_string_pretty(value).map_err(|err| Error::Io(err.into()))
}
