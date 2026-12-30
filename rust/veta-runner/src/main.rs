//! veta-runner entry point. Mirrors runner/veta_runner/__main__.py.
use std::collections::HashMap;
use std::process::ExitCode;
use std::sync::Arc;

use veta_runner::config::load_config;
use veta_runner::lifecycle::Runner;

fn main() -> ExitCode {
    let env: HashMap<String, String> = std::env::vars().collect();
    let config = match load_config(&env) {
        Ok(config) => config,
        Err(exc) => {
            eprintln!("{exc}");
            return ExitCode::from(2);
        }
    };
    let runner = match Runner::new(config) {
        Ok(runner) => Arc::new(runner),
        Err(exc) => {
            eprintln!("{exc}");
            return ExitCode::from(1);
        }
    };
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .expect("tokio runtime");
    runtime.block_on(runner.run());
    ExitCode::SUCCESS
}
