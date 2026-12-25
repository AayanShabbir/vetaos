//! Starts one program with limits: no shell, no input, only the environment it is given.
use std::ffi::OsString;
use std::io;
use std::os::unix::process::ExitStatusExt;
use std::path::Path;
use std::pin::pin;
use std::process::Stdio;
use std::time::{Duration, Instant};

use rustix::process::{Pid, Signal, kill_process_group};
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::Command;
use tokio::time::timeout;

/// How long the pipes may stay open after the whole group was killed.
const DRAIN: Duration = Duration::from_secs(2);

pub struct Job<'a> {
    pub argv: &'a [OsString],
    pub dir: &'a Path,
    pub env: &'a [(OsString, OsString)],
    pub limit: Duration,
    pub max_bytes: usize,
}

#[derive(Debug, PartialEq, Eq)]
pub enum End {
    NotStarted(io::ErrorKind),
    Exit(i32),
    Signal(i32),
    TimedOut,
}

#[derive(Debug)]
pub struct Ran {
    pub end: End,
    pub seconds: f64,
    pub stdout: Tail,
    pub stderr: Tail,
}

/// The last `max` bytes of a stream: the end of a log holds its summary.
#[derive(Debug)]
pub struct Tail {
    pub bytes: Vec<u8>,
    pub cut: bool,
    max: usize,
}

impl Tail {
    fn new(max: usize) -> Self {
        Self {
            bytes: Vec::new(),
            cut: false,
            max,
        }
    }

    /// Reads to the end even past the limit, so that a full pipe never blocks the program.
    async fn fill(&mut self, from: Option<impl AsyncRead + Unpin>) {
        let Some(mut from) = from else { return };
        let mut buffer = vec![0; 16 * 1024];
        while let Ok(count @ 1..) = from.read(&mut buffer).await {
            self.bytes.extend_from_slice(&buffer[..count]);
            if self.bytes.len() > self.max.saturating_mul(2) {
                self.trim();
            }
        }
    }

    fn trim(&mut self) {
        if let Some(extra @ 1..) = self.bytes.len().checked_sub(self.max) {
            self.bytes.drain(..extra);
            self.cut = true;
        }
    }
}

/// Kills the group once, also when the future that owns it is dropped.
struct Group(Option<Pid>);

impl Group {
    fn kill(&mut self) {
        if let Some(leader) = self.0.take() {
            // The group may already be empty.
            let _ = kill_process_group(leader, Signal::KILL);
        }
    }
}

impl Drop for Group {
    fn drop(&mut self) {
        self.kill();
    }
}

/// Whatever the program left running in its process group is killed when this returns.
// shortcut: a child that starts its own session leaves the group and survives. Run agents in a container
// or a cgroup when that matters.
pub async fn run(job: &Job<'_>) -> Ran {
    let start = Instant::now();
    let mut stdout = Tail::new(job.max_bytes);
    let mut stderr = Tail::new(job.max_bytes);
    let end = run_into(job, &mut stdout, &mut stderr).await;
    stdout.trim();
    stderr.trim();
    Ran {
        end,
        seconds: (start.elapsed().as_secs_f64() * 10.0).round() / 10.0,
        stdout,
        stderr,
    }
}

async fn run_into(job: &Job<'_>, stdout: &mut Tail, stderr: &mut Tail) -> End {
    let Some((program, args)) = job.argv.split_first() else {
        return End::NotStarted(io::ErrorKind::InvalidInput);
    };
    let started = Command::new(program)
        .args(args)
        .current_dir(job.dir)
        .env_clear()
        .envs(job.env.iter().map(|(name, value)| (name, value)))
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .process_group(0)
        .kill_on_drop(true)
        .spawn();
    let mut child = match started {
        Ok(child) => child,
        Err(err) => return End::NotStarted(err.kind()),
    };
    let leader = child.id().and_then(|id| i32::try_from(id).ok());
    let mut group = Group(leader.and_then(Pid::from_raw));
    let (out, err) = (child.stdout.take(), child.stderr.take());

    let mut drain = pin!(async { tokio::join!(stdout.fill(out), stderr.fill(err)) });
    let mut drained = false;
    let end = {
        let mut wait = pin!(timeout(job.limit, child.wait()));
        loop {
            tokio::select! {
                end = &mut wait => break end,
                _ = &mut drain, if !drained => drained = true,
            }
        }
    };
    group.kill();
    if !drained {
        let _ = timeout(DRAIN, drain).await;
    }
    match end {
        Err(_) => {
            let _ = timeout(DRAIN, child.wait()).await;
            End::TimedOut
        }
        Ok(Err(err)) => End::NotStarted(err.kind()),
        Ok(Ok(status)) => match (status.code(), status.signal()) {
            (Some(code), _) => End::Exit(code),
            (None, signal) => End::Signal(signal.unwrap_or_default()),
        },
    }
}
