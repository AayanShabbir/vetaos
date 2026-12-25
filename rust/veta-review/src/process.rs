//! Starts one program with limits: no shell, no input, only the environment it is given.
use std::collections::{BTreeMap, BTreeSet};
use std::ffi::OsString;
use std::io;
use std::os::unix::process::ExitStatusExt;
use std::path::Path;
use std::pin::pin;
use std::process::{Output, Stdio};
use std::time::{Duration, Instant};

use rustix::io::Errno;
use rustix::process::{
    Pid, Signal, WaitId, WaitIdOptions, kill_process, kill_process_group, waitid,
};
use tokio::io::{AsyncRead, AsyncReadExt};
use tokio::process::Command;
use tokio::signal::unix::{Signal as Changes, SignalKind, signal};
use tokio::time::{interval_at, timeout};

/// How long to wait for something that should be there at once after a kill.
const DRAIN: Duration = Duration::from_secs(2);
/// How often a running program is searched for processes that leave its group.
const LOOK: Duration = Duration::from_secs(1);
/// The same place on Linux and macOS.
const PS: &str = "/bin/ps";
const PS_ARGS: [&str; 9] = [
    "-A", "-o", "pid=", "-o", "ppid=", "-o", "pgid=", "-o", "stat=",
];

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
    /// `None` when it never started.
    pub seconds: Option<f64>,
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

#[derive(Debug, PartialEq, Eq)]
struct Entry {
    pid: i32,
    parent: i32,
    group: i32,
}

/// The program and everything it started.
struct Family {
    /// Set until the leader is collected. Until then its number, and so the group's, is not given away.
    leader: Option<Pid>,
    /// Process and group numbers of descendants that left the group, as of the last look.
    apart: BTreeMap<i32, i32>,
}

impl Family {
    /// Replaces what is known about descendants outside the group. One that is no longer listed is
    /// forgotten at once, because its number can be given to a stranger.
    fn update(&mut self, list: &[Entry]) {
        let Some(leader) = self.leader.map(|leader| leader.as_raw_nonzero().get()) else {
            return;
        };
        let known = |entry: &&Entry| {
            entry.group == leader || self.apart.get(&entry.pid) == Some(&entry.group)
        };
        let mut family: BTreeSet<i32> = list.iter().filter(known).map(|entry| entry.pid).collect();
        family.insert(leader);
        loop {
            let before = family.len();
            let children = list.iter().filter(|entry| family.contains(&entry.parent));
            let children: Vec<i32> = children.map(|entry| entry.pid).collect();
            family.extend(children);
            if family.len() == before {
                break;
            }
        }
        self.apart = list
            .iter()
            .filter(|entry| family.contains(&entry.pid) && entry.group != leader)
            .map(|entry| (entry.pid, entry.group))
            .collect();
    }

    async fn look(&mut self) {
        let listing = Command::new(PS)
            .args(PS_ARGS)
            .env_clear()
            .stdin(Stdio::null())
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .output();
        let listing = timeout(DRAIN, listing).await;
        self.update(&listing.map_or_else(|_| Vec::new(), |listing| parse_list(listing.ok())));
    }

    /// Stops the group before the last look, so that nobody can leave it between that look and the kill.
    fn freeze(&self) {
        if let Some(leader) = self.leader {
            let _ = kill_process_group(leader, Signal::STOP);
        }
    }

    /// False means that the group did not exist any more: its number was already given away.
    fn kill(&self) -> bool {
        let Some(leader) = self.leader else {
            return false;
        };
        let killed = kill_process_group(leader, Signal::KILL);
        for pid in self.apart.keys().filter_map(|pid| Pid::from_raw(*pid)) {
            // It may have ended by itself.
            let _ = kill_process(pid, Signal::KILL);
        }
        killed != Err(Errno::SRCH)
    }
}

/// The future that owns the family was dropped before the end.
impl Drop for Family {
    fn drop(&mut self) {
        if self.leader.is_some() {
            self.freeze();
            let listing = std::process::Command::new(PS)
                .args(PS_ARGS)
                .env_clear()
                .stdin(Stdio::null())
                .stderr(Stdio::null())
                .output();
            self.update(&parse_list(listing.ok()));
            self.kill();
        }
    }
}

/// Zombies are left out: they are dead already. Without a list only the group is killed.
fn parse_list(listing: Option<Output>) -> Vec<Entry> {
    let text = listing.map(|listing| listing.stdout).unwrap_or_default();
    let entry = |line: &str| {
        let mut words = line.split_whitespace();
        let mut number = || words.next()?.parse().ok();
        let (pid, parent, group) = (number()?, number()?, number()?);
        let alive = !words.next()?.starts_with('Z');
        alive.then_some(Entry { pid, parent, group })
    };
    String::from_utf8_lossy(&text)
        .lines()
        .filter_map(entry)
        .collect()
}

/// Waits for the end of the leader without collecting it.
async fn ended(leader: Pid, changes: &mut Changes) {
    let options = WaitIdOptions::EXITED | WaitIdOptions::NOWAIT | WaitIdOptions::NOHANG;
    loop {
        match waitid(WaitId::Pid(leader), options) {
            Ok(None) => {
                changes.recv().await;
            }
            Err(Errno::INTR) => {}
            Ok(Some(_)) | Err(_) => return,
        }
    }
}

/// Whatever the program left running is killed when this returns, also what left its process group.
// shortcut: a process that leaves the group and loses its parent between two looks is not seen. Give the
// program its own PID namespace (see the README) when that matters.
pub async fn run(job: &Job<'_>) -> Ran {
    let start = Instant::now();
    let mut stdout = Tail::new(job.max_bytes);
    let mut stderr = Tail::new(job.max_bytes);
    let end = run_into(job, &mut stdout, &mut stderr).await;
    stdout.trim();
    stderr.trim();
    let seconds = (start.elapsed().as_secs_f64() * 10.0).round() / 10.0;
    Ran {
        seconds: (!matches!(end, End::NotStarted(_))).then_some(seconds),
        end,
        stdout,
        stderr,
    }
}

async fn run_into(job: &Job<'_>, stdout: &mut Tail, stderr: &mut Tail) -> End {
    let Some((program, args)) = job.argv.split_first() else {
        return End::NotStarted(io::ErrorKind::InvalidInput);
    };
    // Before the start, so that no end is missed.
    let mut changes = match signal(SignalKind::child()) {
        Ok(changes) => changes,
        Err(err) => return End::NotStarted(err.kind()),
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
    let Some(leader) = leader.and_then(Pid::from_raw) else {
        return End::NotStarted(io::ErrorKind::Other);
    };
    // Declared after `child`, so it is dropped first, while the leader is not collected.
    let mut family = Family {
        leader: Some(leader),
        apart: BTreeMap::new(),
    };
    let (out, err) = (child.stdout.take(), child.stderr.take());

    let mut drain = pin!(async { tokio::join!(stdout.fill(out), stderr.fill(err)) });
    let mut drained = false;
    let mut looks = interval_at(tokio::time::Instant::now() + LOOK, LOOK);
    let mut looked = false;
    let in_time = {
        let mut wait = pin!(timeout(job.limit, ended(leader, &mut changes)));
        loop {
            tokio::select! {
                end = &mut wait => break end.is_ok(),
                _ = &mut drain, if !drained => drained = true,
                _ = looks.tick() => {
                    family.look().await;
                    looked = true;
                }
            }
        }
    };
    // Again, because a process can start another one just before it is killed.
    for round in 0..3 {
        if looked || !in_time {
            family.freeze();
            family.look().await;
        }
        if round > 0 && family.apart.is_empty() {
            break;
        }
        let ours = family.kill();
        debug_assert!(ours, "the leader was collected before its group was killed");
    }
    if !drained {
        let _ = timeout(DRAIN, drain).await;
    }
    // From here on the number of the leader can belong to somebody else.
    family.leader = None;
    let status = timeout(DRAIN, child.wait()).await;
    match status {
        _ if !in_time => End::TimedOut,
        Ok(Ok(status)) => match (status.code(), status.signal()) {
            (Some(code), _) => End::Exit(code),
            (None, signal) => End::Signal(signal.unwrap_or_default()),
        },
        // It ended, but nobody can tell how. That must not look like a success.
        Ok(Err(_)) | Err(_) => End::Signal(0),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The check is the assertion after `Family::kill`.
    #[tokio::test]
    async fn the_leader_is_not_collected_before_its_group_is_killed() {
        for (script, end) in [
            ("exit 0", End::Exit(0)),
            ("exit 7", End::Exit(7)),
            ("kill -9 $$", End::Signal(9)),
            ("sleep 300", End::TimedOut),
        ] {
            let argv = ["/bin/sh".into(), "-c".into(), script.into()];
            let job = Job {
                argv: &argv,
                dir: Path::new("/"),
                env: &[],
                limit: Duration::from_secs(if end == End::TimedOut { 1 } else { 20 }),
                max_bytes: 10,
            };
            assert_eq!(run(&job).await.end, end, "{script}");
        }
    }

    #[test]
    fn descendants_are_followed_and_strangers_are_not() {
        let list = |text: &str| -> Vec<Entry> {
            let entry = |part: &str| {
                let numbers: Vec<i32> = part.split(' ').map(|n| n.parse().unwrap()).collect();
                Entry {
                    pid: numbers[0],
                    parent: numbers[1],
                    group: numbers[2],
                }
            };
            text.split(", ").map(entry).collect()
        };
        let mut family = Family {
            leader: Pid::from_raw(10),
            apart: BTreeMap::new(),
        };
        // 12 left the group, 13 is its child, 14 is a child of an orphan that is still in the group.
        family.update(&list(
            "13 12 12, 10 1 10, 12 10 12, 11 1 10, 14 11 14, 99 1 99",
        ));
        assert_eq!(family.apart, [(12, 12), (13, 12), (14, 14)].into());
        // 12 lost its parent but is still known. 13 is gone and its number has a new owner.
        family.update(&list("12 1 12, 13 1 77, 99 1 99"));
        assert_eq!(family.apart, [(12, 12)].into());
        family.update(&[]);
        assert!(family.apart.is_empty());
        // Nothing here may be killed for real.
        family.leader = None;
    }
}
