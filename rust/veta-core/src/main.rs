use std::process::ExitCode;

use tokio::signal::unix::{SignalKind, signal};
use veta_core::{config::Config, handover, secret::Secret};

const USAGE: &str = "usage: veta-core CONFIG.toml
exit: 0 stopped by a signal, 1 could not start or serve, 2 usage";

fn main() -> ExitCode {
    let args: Vec<_> = std::env::args_os().skip(1).collect();
    let [config] = &args[..] else {
        eprintln!("{USAGE}");
        return ExitCode::from(2);
    };
    match start(config.as_ref()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(why) => {
            eprintln!("veta-core: {why}");
            ExitCode::FAILURE
        }
    }
}

fn start(config: &std::path::Path) -> Result<(), String> {
    let config = Config::read(config)?;
    // Before anything else is opened: later, the number could belong to a file of our own.
    config.handover.check()?;
    let listener = std::net::TcpListener::bind(config.listen)
        .map_err(|err| format!("cannot listen on {}: {}", config.listen, err.kind()))?;
    let address = listener.local_addr().map_err(|err| err.to_string())?;
    let token = Secret::random()?;
    // The socket is open already, so whoever gets the token can connect at once.
    handover::hand_over(&config.handover, &token)?;

    let runtime = tokio::runtime::Runtime::new().map_err(|err| err.to_string())?;
    runtime.block_on(async {
        let failed = |err: std::io::Error| err.to_string();
        let mut term = signal(SignalKind::terminate()).map_err(failed)?;
        let mut int = signal(SignalKind::interrupt()).map_err(failed)?;
        println!("veta-core listening on {address}");
        let stop = async {
            tokio::select! {
                _ = term.recv() => {}
                _ = int.recv() => {}
            }
        };
        veta_core::run(listener, config, token, stop)
            .await
            .map_err(failed)
    })
}
