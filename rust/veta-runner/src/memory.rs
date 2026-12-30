//! Memory arithmetic for claim decisions. Mirrors runner/veta_runner/memory.py.
use crate::config::{ConfigError, DEFAULT_LIMIT_BYTES, GIB};

pub fn claim_allowance(available_bytes: u64, limit_bytes: u64, young_bytes: u64) -> (bool, bool) {
    let effective = i128::from(available_bytes) - i128::from(young_bytes);
    let gap = 2 * i128::from(GIB);
    let limit = i128::from(limit_bytes);
    (effective >= gap + limit, effective >= gap + 2 * limit)
}

pub fn read_mem_available_bytes(path: &str) -> Result<u64, ConfigError> {
    let text = std::fs::read_to_string(path)
        .map_err(|exc| ConfigError(format!("cannot read {path}: {exc}")))?;
    for line in text.lines() {
        if let Some(rest) = line.strip_prefix("MemAvailable:") {
            let parts: Vec<&str> = rest.split_whitespace().collect();
            if let Some(value) = parts.first() {
                let number: u64 = value
                    .parse()
                    .map_err(|_| ConfigError(format!("MemAvailable not found in {path}")))?;
                return Ok(number * 1024);
            }
        }
    }
    Err(ConfigError(format!("MemAvailable not found in {path}")))
}

pub struct YoungRun {
    pub started: Option<f64>,
    pub limit_bytes: u64,
}

pub fn young_limit_bytes(runs: &[YoungRun], now: f64) -> u64 {
    runs.iter()
        .filter(|run| run.started.is_none_or(|started| now - started < 60.0))
        .map(|run| run.limit_bytes)
        .sum()
}

pub fn default_limit() -> u64 {
    DEFAULT_LIMIT_BYTES
}
