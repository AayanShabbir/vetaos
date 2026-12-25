use std::io::{self, Read, Write};
use std::process::ExitCode;

use veta_analyze::{COMMANDS, Error, answer};

const MAX_BYTES: u64 = 512 * 1024 * 1024;

fn main() -> ExitCode {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let command = match args.as_slice() {
        [one] => one.to_str().filter(|name| COMMANDS.contains(name)),
        _ => None,
    };
    // Arguments are never echoed.
    let Some(command) = command else {
        eprintln!(
            "usage: veta-analyze COMMAND < input.json\nCOMMAND: {}\n\
             exit: 0 ok, 1 system error, 2 usage, 3 bad input",
            COMMANDS.join(", ")
        );
        return ExitCode::from(2);
    };
    let input = match input() {
        Ok(text) => text,
        Err(err) if err.kind() == io::ErrorKind::InvalidData => {
            eprintln!("veta-analyze: bad input: not UTF-8 text, or too large");
            return ExitCode::from(3);
        }
        Err(err) => return system(&err),
    };
    match answer(command, &input) {
        Ok(line) => match writeln!(io::stdout(), "{line}") {
            Ok(()) => ExitCode::SUCCESS,
            Err(err) => system(&err),
        },
        Err(err) => {
            eprintln!("veta-analyze: {err}");
            ExitCode::from(match err {
                Error::UnknownCommand => 2,
                Error::BadJson { .. } | Error::BadInput(_) => 3,
            })
        }
    }
}

fn input() -> io::Result<String> {
    let mut text = String::new();
    io::stdin().take(MAX_BYTES + 1).read_to_string(&mut text)?;
    if text.len() as u64 > MAX_BYTES {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(text)
}

fn system(err: &io::Error) -> ExitCode {
    eprintln!("veta-analyze: system error: {err}");
    ExitCode::from(1)
}
