use std::collections::{BTreeMap, BTreeSet};

use futures_util::future::join_all;
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;

use super::{CheckState, check_state, seconds_between};
use crate::client::{Page, Reader};
use crate::transport::Transport;
use crate::{Error, Repo, Sha, Text};

const COLUMNS: usize = 20;
const SLOWEST: usize = 10;
const FLAKY: usize = 20;
const FAILURES: usize = 10;

/// Workflows down, commits across. Built from the newest runs only.
#[derive(Debug, Serialize)]
pub struct Matrix {
    pub repo: Repo,
    /// Newest first.
    pub columns: Vec<Column>,
    pub rows: Vec<Row>,
    /// How many runs GitHub listed, and for how many of the finished ones the jobs are known.
    /// Slow and flaky jobs of the others are not in the lists.
    pub runs_read: usize,
    pub runs_with_jobs: usize,
}

#[derive(Debug, Serialize)]
pub struct Column {
    pub sha: Sha,
    pub branch: Option<Text>,
    #[serde(with = "time::serde::rfc3339::option")]
    pub created_at: Option<OffsetDateTime>,
}

#[derive(Debug, Serialize)]
pub struct Row {
    pub workflow: Text,
    /// A push and a pull request test different code for the same commit, so each has its own row.
    pub event: Text,
    /// One for each column. Null: no run was seen.
    pub cells: Vec<Option<Cell>>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Cell {
    pub run_id: u64,
    pub attempt: u64,
    pub state: Option<CheckState>,
    /// Of the last attempt. Null while it runs.
    pub seconds: Option<i64>,
}

#[derive(Debug, Serialize)]
pub struct SlowJob {
    pub repo: Repo,
    pub workflow: Text,
    pub job: Text,
    pub median_seconds: i64,
    pub max_seconds: i64,
    /// How many finished jobs these numbers come from, and the run with the slowest.
    pub samples: usize,
    pub slowest_run_id: u64,
}

/// A job that failed and later passed on the same commit.
#[derive(Debug, Serialize)]
pub struct FlakyTest {
    pub repo: Repo,
    pub workflow: Text,
    pub job: Text,
    pub sha: Sha,
    pub failures: usize,
    pub failed_run_id: u64,
    pub passed_run_id: u64,
    #[serde(with = "time::serde::rfc3339")]
    pub failed_at: OffsetDateTime,
    #[serde(with = "time::serde::rfc3339")]
    pub passed_at: OffsetDateTime,
    pub failed_steps: Vec<Text>,
    /// The tests, if the test tool reported them to GitHub. Null when not read.
    pub failed_tests: Option<Vec<FailedTest>>,
}

#[derive(Debug, Serialize)]
pub struct FailedTest {
    pub path: Text,
    pub line: Option<u64>,
    pub text: Text,
}

pub(crate) struct Found {
    pub matrix: Matrix,
    pub slowest: Option<Vec<SlowJob>>,
    pub flaky: Option<Vec<FlakyTest>>,
    pub cut: Option<String>,
}

pub(crate) struct Depth {
    pub run_pages: u32,
    pub job_lists: usize,
    pub annotation_lists: usize,
}

#[derive(Deserialize)]
struct Runs {
    workflow_runs: Vec<Run>,
}

impl Page for Runs {
    type Item = Run;
    fn items(self) -> Vec<Run> {
        self.workflow_runs
    }
}

#[derive(Deserialize)]
struct Run {
    id: u64,
    name: Option<Text>,
    path: Option<Text>,
    workflow_id: u64,
    head_sha: Sha,
    head_branch: Option<Text>,
    event: Text,
    status: Option<String>,
    conclusion: Option<String>,
    #[serde(default = "first")]
    run_attempt: u64,
    #[serde(default, with = "time::serde::rfc3339::option")]
    created_at: Option<OffsetDateTime>,
    #[serde(default, with = "time::serde::rfc3339::option")]
    run_started_at: Option<OffsetDateTime>,
    #[serde(default, with = "time::serde::rfc3339::option")]
    updated_at: Option<OffsetDateTime>,
}

fn first() -> u64 {
    1
}

impl Run {
    fn done(&self) -> bool {
        self.status.as_deref() == Some("completed")
    }

    fn state(&self) -> Option<CheckState> {
        check_state(self.status.as_deref(), self.conclusion.as_deref())
    }

    fn workflow(&self) -> Text {
        let name = self.name.clone().or_else(|| self.path.clone());
        name.unwrap_or_else(|| Text::new(&self.workflow_id.to_string()))
    }

    /// Runs with the same key ran the same code. Two runs of a pull request can have another base
    /// under the same commit, so there only the attempts of one run count.
    fn same_code(&self) -> (u64, &Text, &Sha, u64) {
        let own = self.event.as_str().starts_with("pull_request");
        let run = if own { self.id } else { 0 };
        (self.workflow_id, &self.event, &self.head_sha, run)
    }
}

#[derive(Deserialize)]
struct Jobs {
    jobs: Vec<Job>,
}

impl Page for Jobs {
    type Item = Job;
    fn items(self) -> Vec<Job> {
        self.jobs
    }
}

#[derive(Deserialize)]
struct Job {
    id: u64,
    name: Text,
    conclusion: Option<String>,
    #[serde(default, with = "time::serde::rfc3339::option")]
    started_at: Option<OffsetDateTime>,
    #[serde(default, with = "time::serde::rfc3339::option")]
    completed_at: Option<OffsetDateTime>,
    #[serde(default)]
    steps: Vec<Step>,
}

#[derive(Deserialize)]
struct Step {
    name: Text,
    conclusion: Option<String>,
}

#[derive(Deserialize)]
struct Annotation {
    path: Text,
    start_line: Option<u64>,
    annotation_level: Option<String>,
    title: Option<Text>,
    message: Option<Text>,
}

/// The newest runs, then the jobs of the ones that can tell the most.
pub(crate) async fn read<T: Transport>(
    reader: &Reader<'_, T>,
    depth: &Depth,
) -> Result<Found, Error> {
    let path = "/actions/runs?per_page=100";
    let all = reader.pages::<Runs>(path, None, depth.run_pages).await?;
    let mut seen = BTreeSet::new();
    let mut runs = all.items;
    runs.retain(|run| seen.insert(run.id));
    // By number: a run that was started again keeps its place.
    runs.sort_by_key(|run| std::cmp::Reverse(run.id));

    let picked = pick(&runs, depth.job_lists);
    let lists = join_all(picked.iter().map(|run| async {
        let path = format!("/actions/runs/{}/jobs?filter=all&per_page=100", run.id);
        // What a finished attempt did can never change.
        let jobs = reader.pages::<Jobs>(&path, Some(run.run_attempt), 5).await;
        (*run, jobs)
    }))
    .await;
    let mut jobs: Vec<(&Run, Job)> = Vec::new();
    let mut runs_with_jobs = 0;
    let mut seen = BTreeSet::new();
    for (run, list) in lists {
        match list {
            Ok(list) => {
                if list.cut.is_some() {
                    reader.miss("some jobs of a run", None).await;
                }
                runs_with_jobs += 1;
                // A second attempt lists the jobs it did not repeat again: a new number, the old times.
                let new = list.items.into_iter().filter(|job| {
                    seen.insert((run.id, job.name.clone(), job.started_at, job.completed_at))
                });
                jobs.extend(new.map(|job| (run, job)));
            }
            Err(err) => reader.miss("jobs of a run", Some(&err)).await,
        }
    }
    // With finished runs but no job list, nothing is known. Without finished runs there is nothing to know.
    let known = runs_with_jobs > 0 || picked.is_empty();
    let slowest = known.then(|| slowest(reader.repo, &jobs));
    let mut flaky = known.then(|| flaky(reader.repo, &jobs));
    for (test, job_id) in flaky.iter_mut().flatten().take(depth.annotation_lists) {
        match annotations(reader, *job_id).await {
            Ok(tests) => test.failed_tests = Some(tests),
            Err(err) => reader.miss("tests of a flaky job", Some(&err)).await,
        }
    }
    let (columns, rows) = matrix(&runs);
    Ok(Found {
        matrix: Matrix {
            repo: reader.repo.clone(),
            columns,
            rows,
            runs_read: runs.len(),
            runs_with_jobs,
        },
        slowest,
        flaky: flaky.map(|list| list.into_iter().map(|(test, _)| test).collect()),
        cut: all.cut,
    })
}

/// Finished runs worth one call each: started again first, then failures that another run of the
/// same code can clear with that run, then the newest.
fn pick(runs: &[Run], most: usize) -> Vec<&Run> {
    let mut groups: BTreeMap<_, (bool, bool)> = BTreeMap::new();
    for run in runs.iter().filter(|run| run.done()) {
        let group = groups.entry(run.same_code()).or_default();
        group.0 |= run.state() == Some(CheckState::Fail);
        group.1 |= run.state() == Some(CheckState::Pass);
    }
    let rank = |run: &Run| {
        if run.run_attempt > 1 {
            0
        } else if groups.get(&run.same_code()) == Some(&(true, true)) {
            1
        } else {
            2
        }
    };
    let mut picked: Vec<&Run> = runs.iter().filter(|run| run.done()).collect();
    picked.sort_by_key(|run| rank(run));
    picked.truncate(most);
    picked
}

fn matrix(runs: &[Run]) -> (Vec<Column>, Vec<Row>) {
    let mut columns: Vec<Column> = Vec::new();
    let mut rows: BTreeMap<(Text, u64, &Text), Vec<Option<Cell>>> = BTreeMap::new();
    for run in runs {
        let known = columns.iter().position(|c| c.sha == run.head_sha);
        let column = match known {
            Some(at) => at,
            None if columns.len() < COLUMNS => {
                columns.push(Column {
                    sha: run.head_sha.clone(),
                    branch: run.head_branch.clone(),
                    created_at: run.created_at,
                });
                columns.len() - 1
            }
            None => continue,
        };
        let row = rows
            .entry((run.workflow(), run.workflow_id, &run.event))
            .or_insert_with(|| vec![None; COLUMNS]);
        // The newest run of that commit comes first and stays.
        row[column].get_or_insert_with(|| Cell {
            run_id: run.id,
            attempt: run.run_attempt,
            state: run.state(),
            seconds: run
                .done()
                .then(|| seconds_between(run.run_started_at, run.updated_at))
                .flatten(),
        });
    }
    let rows = rows.into_iter().map(|((workflow, _, event), mut cells)| {
        cells.truncate(columns.len());
        Row {
            workflow,
            event: event.clone(),
            cells,
        }
    });
    let rows = rows.collect();
    (columns, rows)
}

fn slowest(repo: &Repo, jobs: &[(&Run, Job)]) -> Vec<SlowJob> {
    let mut times: BTreeMap<(u64, &Text), Vec<(i64, &Run)>> = BTreeMap::new();
    for (run, job) in jobs {
        // A cancelled or skipped job says nothing about how long it takes.
        let ran = matches!(
            job.conclusion.as_deref(),
            Some("success" | "failure" | "timed_out")
        );
        if let (true, Some(seconds)) = (ran, seconds_between(job.started_at, job.completed_at)) {
            let key = (run.workflow_id, &job.name);
            times.entry(key).or_default().push((seconds, run));
        }
    }
    let mut list: Vec<SlowJob> = times
        .into_iter()
        .filter_map(|((_, job), mut times)| {
            times.sort_by_key(|(seconds, _)| *seconds);
            let (max_seconds, run) = *times.last()?;
            Some(SlowJob {
                repo: repo.clone(),
                workflow: run.workflow(),
                job: job.clone(),
                median_seconds: times[times.len() / 2].0,
                max_seconds,
                samples: times.len(),
                slowest_run_id: run.id,
            })
        })
        .collect();
    list.sort_by_key(|job| std::cmp::Reverse((job.median_seconds, job.max_seconds)));
    list.truncate(SLOWEST);
    list
}

/// Each flaky job with the number of its last failure.
fn flaky(repo: &Repo, jobs: &[(&Run, Job)]) -> Vec<(FlakyTest, u64)> {
    let mut groups: BTreeMap<_, Vec<(OffsetDateTime, &Run, &Job)>> = BTreeMap::new();
    for (run, job) in jobs {
        if let Some(end) = job.completed_at {
            let key = (run.same_code(), &job.name);
            groups.entry(key).or_default().push((end, run, job));
        }
    }
    let mut list = Vec::new();
    for mut group in groups.into_values() {
        group.sort_by_key(|(end, _, job)| (*end, job.id));
        let failed = |job: &Job| matches!(job.conclusion.as_deref(), Some("failure" | "timed_out"));
        let passed = |job: &Job| job.conclusion.as_deref() == Some("success");
        let Some(first) = group.iter().position(|(_, _, job)| failed(job)) else {
            continue;
        };
        let Some(pass) = group[first..].iter().position(|(_, _, job)| passed(job)) else {
            continue;
        };
        let failures: Vec<_> = group[first..first + pass]
            .iter()
            .filter(|(_, _, job)| failed(job))
            .collect();
        let (Some((failed_at, failed_run, job)), (passed_at, passed_run, _)) =
            (failures.last(), group[first + pass])
        else {
            continue;
        };
        let steps = job
            .steps
            .iter()
            .filter(|step| matches!(step.conclusion.as_deref(), Some("failure" | "timed_out")));
        let test = FlakyTest {
            repo: repo.clone(),
            workflow: failed_run.workflow(),
            job: job.name.clone(),
            sha: failed_run.head_sha.clone(),
            failures: failures.len(),
            failed_run_id: failed_run.id,
            passed_run_id: passed_run.id,
            failed_at: *failed_at,
            passed_at,
            failed_steps: steps.map(|step| step.name.clone()).collect(),
            failed_tests: None,
        };
        list.push((test, job.id));
    }
    list.sort_by_key(|(test, _)| std::cmp::Reverse(test.failed_at));
    list.truncate(FLAKY);
    list
}

/// A job is a check run with the same number, and test tools can leave notes there.
async fn annotations<T: Transport>(
    reader: &Reader<'_, T>,
    job_id: u64,
) -> Result<Vec<FailedTest>, Error> {
    let path = format!("/check-runs/{job_id}/annotations?per_page=100");
    let all = reader.pages::<Vec<Annotation>>(&path, Some(0), 1).await?;
    let failures = all.items.into_iter().filter_map(|note| {
        // GitHub's own "exit code 1" note names the folder instead of a test file.
        if note.annotation_level.as_deref() != Some("failure") || note.path.as_str() == ".github" {
            return None;
        }
        Some(FailedTest {
            path: note.path,
            line: note.start_line,
            text: note.title.or(note.message)?,
        })
    });
    Ok(failures.take(FAILURES).collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn run(id: u64, event: &str, sha: char, attempt: u64, conclusion: &str) -> Run {
        serde_json::from_value(json!({
            "id": id, "name": "CI", "workflow_id": 7, "head_sha": String::from(sha).repeat(40),
            "event": event, "status": "completed", "conclusion": conclusion, "run_attempt": attempt,
        }))
        .unwrap()
    }

    fn job(id: u64, conclusion: &str, minute: u8) -> Job {
        serde_json::from_value(json!({
            "id": id, "name": "unit", "conclusion": conclusion,
            "started_at": "2026-12-25T10:00:00Z",
            "completed_at": format!("2026-12-25T10:{minute:02}:00Z"),
        }))
        .unwrap()
    }

    fn found(jobs: &[(&Run, Job)]) -> Vec<(usize, u64)> {
        let list = flaky(&Repo::parse("o/n").unwrap(), jobs);
        list.iter().map(|(test, id)| (test.failures, *id)).collect()
    }

    #[test]
    fn flaky_means_failed_then_passed_on_the_same_code() {
        let a = run(1, "push", 'a', 2, "success");
        let b = run(2, "push", 'a', 1, "success");
        let other = run(3, "push", 'b', 1, "success");
        let fail = |id, minute| job(id, "failure", minute);
        let pass = |id, minute| job(id, "success", minute);
        assert_eq!(found(&[(&a, fail(1, 1)), (&a, pass(2, 2))]), [(1, 1)]);
        assert_eq!(found(&[(&a, fail(1, 1)), (&b, pass(2, 2))]), [(1, 1)]);
        let twice = [(&a, pass(3, 3)), (&a, fail(1, 1)), (&a, fail(2, 2))];
        assert_eq!(found(&twice), [(2, 2)]);
        // Passed first and then broke, another commit, or never passed: that is a real failure.
        assert_eq!(found(&[(&a, pass(1, 1)), (&a, fail(2, 2))]), []);
        assert_eq!(found(&[(&a, fail(1, 1)), (&other, pass(2, 2))]), []);
        assert_eq!(found(&[(&a, fail(1, 1)), (&a, job(2, "skipped", 2))]), []);
        assert_eq!(found(&[(&a, job(1, "cancelled", 1)), (&a, pass(2, 2))]), []);
        // Another run of a pull request may have merged another base.
        let p = run(4, "pull_request", 'a', 1, "failure");
        let q = run(5, "pull_request", 'a', 1, "success");
        assert_eq!(found(&[(&p, fail(1, 1)), (&q, pass(2, 2))]), []);
        assert_eq!(found(&[(&p, fail(1, 1)), (&p, pass(2, 2))]), [(1, 1)]);
    }

    #[test]
    fn calls_go_first_to_runs_that_can_show_a_flaky_job() {
        let runs = [
            run(9, "push", 'e', 1, "success"),
            run(8, "push", 'd', 1, "success"),
            run(7, "push", 'c', 1, "success"),
            run(6, "push", 'c', 1, "failure"),
            run(5, "push", 'b', 2, "success"),
        ];
        let ids = |most| -> Vec<u64> { pick(&runs, most).iter().map(|run| run.id).collect() };
        assert_eq!(ids(3), [5, 7, 6]);
        assert_eq!(ids(9), [5, 7, 6, 9, 8]);
    }
}
