//! Ends every VetaOS run container through the docker CLI. Needs no engine, database or model.
//!
//! It first leaves a stop marker in the runner's state folder, so the runner starts nothing new.
use std::collections::{BTreeMap, BTreeSet};
use std::fs::{File, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::process::{ExitCode, Stdio};
use std::time::Duration;

use tokio::process::Command;
use tokio::time::{sleep, timeout};

/// Must match STOP_MARKER in runner/veta_runner/lifecycle.py.
const MARKER: &str = "STOP";
/// The roles the runner gives its containers. Only these, with a run id, are ever touched.
const ROLES: [&str; 3] = ["harness", "proxy", "check"];
const FORMAT: &str =
    "{{.ID}}|{{.State}}|{{.Names}}|{{.Label \"vetaos.role\"}}|{{.Label \"vetaos.run_id\"}}";
const GRACE_SECONDS: &str = "5";
const LIST_TIMEOUT: Duration = Duration::from_secs(5);
const END_TIMEOUT: Duration = Duration::from_secs(15);
// shortcut: a `docker run` whose container appears after the last look (one gap when nothing runs) is not seen here.
// The runner removes it as soon as `docker run` returns; upgrade when the runner holds a start lock.
const GAP: Duration = Duration::from_secs(2);
const CLEAN_LOOKS: u32 = 2;
const MAX_LOOKS: u32 = 6;

struct Container {
    id: String,
    name: String,
    created_only: bool,
    known_role: bool,
}

#[derive(Default)]
struct Sweep {
    /// Every run container that was seen alive, by id.
    seen: BTreeMap<String, String>,
    /// The ids alive at the last look that worked.
    alive: BTreeSet<String>,
    /// Carries a run id but a role this program does not know: named, never touched.
    unknown: BTreeSet<String>,
    clean: bool,
    docker_error: Option<String>,
}

async fn docker(args: &[&str], limit: Duration) -> Result<String, String> {
    let output = Command::new("docker")
        .args(args)
        .stdin(Stdio::null())
        .kill_on_drop(true)
        .output();
    let output = timeout(limit, output)
        .await
        .map_err(|_| format!("docker {} did not answer in {}s", args[0], limit.as_secs()))?
        .map_err(|err| format!("docker cannot be started: {err}"))?;
    if output.status.success() {
        return Ok(String::from_utf8_lossy(&output.stdout).into_owned());
    }
    let detail: String = String::from_utf8_lossy(&output.stderr)
        .trim()
        .chars()
        .take(400)
        .collect();
    Err(format!("docker {} failed: {detail}", args[0]))
}

/// One line of the listing. `None` means the container has already ended.
fn parse_line(line: &str) -> Result<Option<Container>, String> {
    let parts: Vec<&str> = line.splitn(5, '|').collect();
    let [id, state, name, role, run_id] = parts[..] else {
        return Err("docker ps gave a line that cannot be read".into());
    };
    if id.len() < 12 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("docker ps gave a container id that cannot be read".into());
    }
    if run_id.is_empty() || matches!(state, "exited" | "dead") {
        return Ok(None);
    }
    Ok(Some(Container {
        id: id.into(),
        name: name.into(),
        created_only: state == "created",
        known_role: ROLES.contains(&role),
    }))
}

async fn look() -> Result<Vec<Container>, String> {
    // -a: a container between "created" and "running" must be seen too
    let args = [
        "ps",
        "-a",
        "--no-trunc",
        "--filter",
        "label=vetaos.run_id",
        "--format",
        FORMAT,
    ];
    let listing = docker(&args, LIST_TIMEOUT).await?;
    listing
        .lines()
        .filter(|line| !line.is_empty())
        .filter_map(|line| parse_line(line).transpose())
        .collect()
}

async fn end(verb: &[&str], ids: &[&str]) {
    if ids.is_empty() {
        return;
    }
    // Only the next look decides who is gone: one id that already ended makes the whole command fail.
    if let Err(err) = docker(&[verb, ids].concat(), END_TIMEOUT).await {
        eprintln!("{err}");
    }
}

async fn sweep() -> Sweep {
    let mut result = Sweep::default();
    let mut clean = 0;
    for round in 0..MAX_LOOKS {
        if round > 0 {
            sleep(GAP).await;
        }
        let found = match look().await {
            Ok(found) => found,
            Err(err) => {
                result.docker_error = Some(err);
                clean = 0;
                // three silent looks in a row from the start: docker is down, do not keep a person waiting
                if round == 2 && result.seen.is_empty() {
                    break;
                }
                continue;
            }
        };
        result.docker_error = None;
        let (ours, unknown): (Vec<_>, Vec<_>) = found.into_iter().partition(|c| c.known_role);
        result.unknown = unknown.into_iter().map(|c| c.name).collect();
        result.alive = ours.iter().map(|c| c.id.clone()).collect();
        result
            .seen
            .extend(ours.iter().map(|c| (c.id.clone(), c.name.clone())));
        if ours.is_empty() {
            clean += 1;
            if clean == CLEAN_LOOKS {
                result.clean = true;
                break;
            }
            continue;
        }
        clean = 0;
        let ids = |created: bool| -> Vec<&str> {
            ours.iter()
                .filter(|c| c.created_only == created)
                .map(|c| c.id.as_str())
                .collect()
        };
        // a container that never ran cannot be stopped, only removed, and it holds no work
        end(&["rm", "-f"], &ids(true)).await;
        end(&["stop", "-t", GRACE_SECONDS], &ids(false)).await;
        if let Ok(left) = look().await {
            let left: Vec<&str> = left
                .iter()
                .filter(|c| c.known_role && !c.created_only)
                .map(|c| c.id.as_str())
                .collect();
            end(&["kill"], &left).await;
        } else {
            end(&["kill"], &ids(false)).await;
        }
    }
    result
}

/// Leaves the marker and makes it survive a power cut. A marker that is already there stays.
fn write_marker(state_dir: Option<PathBuf>) -> Result<PathBuf, String> {
    let dir = state_dir.ok_or("VETA_RUNNER_STATE_DIR is not set")?;
    // a wrong folder would look like success while the runner goes on claiming
    if !dir.is_absolute() || !dir.join("runs").is_dir() {
        return Err("VETA_RUNNER_STATE_DIR is not the state folder of a runner".into());
    }
    let path = dir.join(MARKER);
    let write = |path: &Path| -> std::io::Result<()> {
        match OpenOptions::new().write(true).create_new(true).open(path) {
            Ok(mut file) => {
                file.write_all(
                    b"veta-stop was used. The runner starts nothing until this file is removed.\n",
                )?;
                file.sync_all()?;
            }
            Err(err) if err.kind() == ErrorKind::AlreadyExists => {}
            Err(err) => return Err(err),
        }
        File::open(&dir)?.sync_all()
    };
    write(&path).map_err(|err| format!("the stop marker could not be saved: {err}"))?;
    Ok(path)
}

fn sentence(
    marker: &Result<PathBuf, String>,
    sweep: &Sweep,
    stopped: usize,
    alive: &[&String],
) -> String {
    let mut text = if let Some(err) = &sweep.docker_error {
        format!("NOT PROVEN STOPPED: {err}. Runs may still be going.")
    } else if !alive.is_empty() {
        let names: Vec<&str> = alive.iter().map(|name| name.as_str()).collect();
        format!("NOT ALL STOPPED: still alive: {}.", names.join(", "))
    } else if !sweep.clean {
        "NOT PROVEN STOPPED: run containers kept appearing.".into()
    } else {
        format!("All VetaOS runs are stopped ({stopped} ended now).")
    };
    match marker {
        Ok(path) => {
            text += &format!(
                " The runner starts nothing new until you remove {}.",
                path.display()
            )
        }
        Err(err) => text += &format!(" THE RUNNER CAN STILL START NEW RUNS: {err}."),
    }
    text
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    // any argument, --help included, must never stop anything
    if std::env::args_os().len() > 1 {
        eprintln!(
            "usage: veta-stop   (no arguments; ends all VetaOS runs; needs VETA_RUNNER_STATE_DIR)"
        );
        return ExitCode::from(2);
    }
    let marker = write_marker(std::env::var_os("VETA_RUNNER_STATE_DIR").map(PathBuf::from));
    let result = sweep().await;
    let (alive, stopped): (Vec<_>, Vec<_>) = result
        .seen
        .iter()
        .partition(|(id, _)| result.alive.contains(*id));
    let stopped: Vec<&String> = stopped.into_iter().map(|(_, name)| name).collect();
    let alive: Vec<&String> = alive
        .into_iter()
        .map(|(_, name)| name)
        .chain(&result.unknown)
        .collect();
    let ok = marker.is_ok() && result.clean && alive.is_empty();
    println!(
        "{}",
        serde_json::json!({
            "ok": ok,
            "stopped": stopped,
            "still_alive": alive,
            "not_touched": result.unknown,
            "docker_error": result.docker_error,
            "marker": marker.as_ref().ok(),
            "marker_error": marker.as_ref().err(),
        })
    );
    eprintln!("{}", sentence(&marker, &result, stopped.len(), &alive));
    if ok {
        ExitCode::SUCCESS
    } else {
        ExitCode::FAILURE
    }
}
