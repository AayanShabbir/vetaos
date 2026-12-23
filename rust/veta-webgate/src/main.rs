//! The web gate: the only way a container reads the web. Search and read only.
//!
//! `GET|HEAD /v1/fetch?url=...` and `GET /v1/search`, both with `Authorization: Bearer <pass>`.
//!
//! Settings, all required:
//! - `VETA_WEBGATE_LISTEN`: address and port to listen on.
//! - `VETA_WEBGATE_PASSES`: file with one `<run id> <sha256 hex of the pass>` per line.
//! - `VETA_WEBGATE_LOG`: file that gets one JSON line per opened page.

mod address;
mod gate;
#[cfg(test)]
mod tests;

use std::{env, error::Error};

fn setting(name: &str) -> Result<String, String> {
    env::var(name).map_err(|_| format!("{name} is not set"))
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn Error>> {
    let listen = setting("VETA_WEBGATE_LISTEN")?;
    let gate = gate::Gate::open(
        setting("VETA_WEBGATE_PASSES")?.into(),
        setting("VETA_WEBGATE_LOG")?.as_ref(),
    )
    .await?;
    let listener = tokio::net::TcpListener::bind(listen).await?;
    println!("veta-webgate listening on {}", listener.local_addr()?);
    axum::serve(listener, gate::router(gate)).await?;
    Ok(())
}
