use std::ffi::OsString;
use std::path::Path;
use std::process::ExitCode;

use veta_keeper::{Error, Renewed, copy, renew};

const USAGE: &str = "usage:
  veta-keeper copy  ROOT FILE RUN_HOME                prints the hash that renew needs
  veta-keeper renew ROOT FILE RUN_HOME RUN_UID HASH   prints stored or unchanged
FILE is relative, and the same below ROOT and RUN_HOME.
exit: 0 ok, 1 system error, 2 usage, 3 changed meanwhile, 4 not found, 5 unsafe path, 6 bad sign-in file";

fn main() -> ExitCode {
    let args: Vec<OsString> = std::env::args_os().skip(1).collect();
    let Some(result) = run(&args) else {
        eprintln!("{USAGE}");
        return ExitCode::from(2);
    };
    match result {
        Ok(line) => {
            println!("{line}");
            ExitCode::SUCCESS
        }
        Err(err) => {
            eprintln!("veta-keeper: {err}");
            ExitCode::from(match err {
                Error::Io(_) => 1,
                Error::Changed => 3,
                Error::NotFound => 4,
                Error::Unsafe(_) => 5,
                Error::BadContent(_) => 6,
            })
        }
    }
}

/// `None` means the arguments are wrong. They are never echoed.
fn run(args: &[OsString]) -> Option<Result<String, Error>> {
    match args {
        [cmd, root, file, home] if cmd == "copy" => {
            Some(copy(Path::new(root), Path::new(file), Path::new(home)))
        }
        [cmd, root, file, home, uid, hash] if cmd == "renew" => {
            let uid = uid.to_str()?.parse().ok()?;
            let hash = hash.to_str().filter(|h| {
                h.len() == 64 && h.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
            })?;
            let done = renew(Path::new(root), Path::new(file), Path::new(home), uid, hash);
            Some(done.map(|state| {
                match state {
                    Renewed::Stored => "stored",
                    Renewed::Unchanged => "unchanged",
                }
                .to_string()
            }))
        }
        _ => None,
    }
}
