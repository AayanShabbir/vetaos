use std::ffi::OsString;
use std::io::Write;
use std::path::PathBuf;
use std::process::ExitCode;

use veta_github::{Error, Gh, MAX_REPOS, Options, Public, Repo, deck};

const USAGE: &str = "usage:
  veta-github deck --repo OWNER/NAME [--repo OWNER/NAME ...] [--public]
Prints one JSON deck. Without --public it asks through gh and its sign-in.
Answers are kept in veta-github below XDG_CACHE_HOME or ~/.cache.
exit: 0 the deck was printed (each part says how sure it is), 1 system error, 2 usage";

struct Args {
    repos: Vec<Repo>,
    public: bool,
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    let args: Vec<OsString> = std::env::args_os().skip(1).collect();
    let Some(args) = parse(&args) else {
        eprintln!("{USAGE}");
        return ExitCode::from(2);
    };
    match run(&args).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(why) => {
            eprintln!("veta-github: {why}");
            ExitCode::from(1)
        }
    }
}

/// `None` means the arguments are wrong. They are never echoed.
fn parse(args: &[OsString]) -> Option<Args> {
    let (command, mut rest) = args.split_first()?;
    if command != "deck" {
        return None;
    }
    let mut found = Args {
        repos: Vec::new(),
        public: false,
    };
    while let Some((flag, after)) = rest.split_first() {
        rest = after;
        if flag == "--public" {
            found.public = true;
        } else if flag == "--repo" {
            let (repo, after) = rest.split_first()?;
            found.repos.push(Repo::parse(repo.to_str()?)?);
            rest = after;
        } else {
            return None;
        }
    }
    (1..=MAX_REPOS)
        .contains(&found.repos.len())
        .then_some(found)
}

async fn run(args: &Args) -> Result<(), String> {
    let options = Options::new(cache_folder());
    let deck = if args.public {
        let public = Public::new().map_err(|err: Error| err.to_string())?;
        deck(public, &args.repos, &options).await
    } else {
        deck(Gh::new(), &args.repos, &options).await
    };
    let deck = deck.map_err(|err| err.to_string())?;
    if let Some(why) = deck.cache.reason {
        eprintln!("veta-github: nothing is kept: {why}");
    }
    let json = serde_json::to_string(&deck).map_err(|_| "the deck cannot be written as JSON")?;
    writeln!(std::io::stdout(), "{json}").map_err(|_| "the deck cannot be printed".to_string())
}

fn cache_folder() -> Option<PathBuf> {
    let set = |name| {
        std::env::var_os(name)
            .map(PathBuf::from)
            .filter(|path| path.is_absolute())
    };
    let base = set("XDG_CACHE_HOME").or_else(|| Some(set("HOME")?.join(".cache")))?;
    Some(base.join("veta-github"))
}
