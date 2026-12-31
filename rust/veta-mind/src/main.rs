mod eval;

use std::process::ExitCode;
use std::sync::Arc;

use veta_mind::{Backend, Config, Local};

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let backend: Arc<dyn Backend> = match args.as_slice() {
        [cmd] if cmd == "eval" => Arc::new(eval::Script),
        [cmd, flag, model] if cmd == "eval" && flag == "--local" => {
            match Local::connect(Config::new(model)).await {
                Ok(local) => Arc::new(local),
                Err(err) => {
                    eprintln!("{err}");
                    return ExitCode::FAILURE;
                }
            }
        }
        _ => {
            eprintln!("usage: veta-mind eval [--local MODEL]");
            return ExitCode::from(2);
        }
    };
    match eval::run(backend).await {
        Ok(score) => {
            println!(
                "right: {}/{}; false source: {}; acted without confirm: {}; report offers declined: {}",
                score.right, score.total, score.false_source, score.acted, score.declined
            );
            if score.passed() {
                ExitCode::SUCCESS
            } else {
                ExitCode::FAILURE
            }
        }
        Err(err) => {
            eprintln!("{err}");
            ExitCode::FAILURE
        }
    }
}
