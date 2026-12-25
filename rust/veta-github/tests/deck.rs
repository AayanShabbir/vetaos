//! A made-up GitHub on this machine, and a made-up `gh`. No test leaves the machine.
use std::fs;
use std::os::unix::fs::{MetadataExt, PermissionsExt, symlink};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};
use time::OffsetDateTime;
use time::macros::datetime;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use veta_github::{Gh, MAX_BODY, Options, Public, Repo, deck};

const NOW: OffsetDateTime = datetime!(2026-12-25 12:00 UTC);
const PARTS: [&str; 5] = ["pulls", "issues", "actions", "commits", "unreleased"];
const GITHUB: &str = "https://api.github.com/";

#[derive(Clone)]
struct Answer {
    status: u16,
    headers: Vec<(String, String)>,
    body: String,
}

fn answer(status: u16, headers: &[(&str, &str)], body: impl ToString) -> Answer {
    let own = |(key, value): &(&str, &str)| ((*key).to_string(), (*value).to_string());
    Answer {
        status,
        headers: headers.iter().map(own).collect(),
        body: body.to_string(),
    }
}

fn sha(n: u32) -> String {
    format!("{n:040x}")
}

fn commit(n: u32, date: &str, message: &str) -> Value {
    json!({
        "sha": sha(n),
        "commit": {"message": message, "committer": {"date": date}},
        "author": {"login": "someone", "type": "User"},
    })
}

fn pull(number: u32, title: &str, more: &Value) -> Value {
    let mut pull = json!({
        "number": number, "title": title, "state": "open", "draft": false,
        "user": {"login": "someone"},
        "head": {"ref": format!("work/{number}"), "sha": sha(number)},
        "base": {"ref": "main", "sha": sha(0)},
        "created_at": "2026-12-20T12:00:00Z", "updated_at": "2026-12-24T12:00:00Z",
        "merged_at": null,
    });
    let pull_fields = pull.as_object_mut().unwrap();
    pull_fields.extend(more.as_object().unwrap().clone());
    pull
}

fn run(id: u32, n: u32, attempt: u32, status: &str, conclusion: Value) -> Value {
    json!({
        "id": id, "name": "CI", "path": ".github/workflows/ci.yml", "workflow_id": 7,
        "head_sha": sha(n), "head_branch": "main", "event": "push",
        "status": status, "conclusion": conclusion, "run_attempt": attempt,
        "created_at": "2026-12-24T10:00:00Z", "run_started_at": "2026-12-24T10:00:00Z",
        "updated_at": "2026-12-24T10:05:00Z",
    })
}

fn job(id: u32, name: &str, conclusion: &str, from: &str, to: &str) -> Value {
    let step = json!({"name": "Run tests", "conclusion": conclusion});
    json!({
        "id": id, "name": name, "conclusion": conclusion, "steps": [step],
        "started_at": format!("2026-12-24T10:{from}Z"), "completed_at": format!("2026-12-24T10:{to}Z"),
    })
}

/// One healthy repository `o/n`, as GitHub would describe it.
fn world(path: &str, base: &str) -> Answer {
    let ok = |body: Value| answer(200, &[], body);
    let rest = path.strip_prefix("repos/o/n").unwrap_or("/none");
    let (plain, query) = rest.split_once('?').unwrap_or((rest, ""));
    match plain {
        "" => ok(json!({"default_branch": "main"})),
        "/pulls" if query.contains("state=closed") => ok(json!([
            pull(
                1,
                "Old",
                &json!({"state": "closed", "merged_at": "2026-12-21T12:00:00Z"})
            ),
            pull(2, "Dropped", &json!({"state": "closed"})),
        ])),
        "/pulls" => ok(json!([
            pull(12, "Fix \u{202e}txt.exe\u{1b}[31m\nnow", &json!({})),
            pull(11, "Try", &json!({"draft": true})),
        ])),
        "/pulls/12" => ok(json!({"mergeable": false})),
        "/pulls/11" => ok(json!({"mergeable": null})),
        "/pulls/12/reviews" => ok(json!([
            {"user": {"login": "boss"}, "state": "APPROVED", "author_association": "OWNER"},
            {"user": {"login": "stranger"}, "state": "CHANGES_REQUESTED", "author_association": "NONE"},
        ])),
        "/pulls/11/reviews" => ok(json!([])),
        p if p.ends_with("/check-runs") && p.contains(&sha(12)) => ok(json!({"check_runs": [
            {"name": "unit", "status": "completed", "conclusion": "failure"},
            {"name": "lint", "status": "completed", "conclusion": "a_new_word"},
        ]})),
        p if p.ends_with("/check-runs") => ok(json!({"check_runs": []})),
        p if p.ends_with("/status") && p.contains(&sha(12)) => ok(json!({"statuses": [
            {"context": "deploy", "state": "pending"},
        ]})),
        p if p.ends_with("/status") => ok(json!({"statuses": []})),
        "/issues" => ok(json!([
            {"number": 12, "title": "is a pull request", "labels": [], "pull_request": {}},
            {"number": 5, "title": "Fresh", "labels": [{"name": "bug"}], "user": {"login": "a"},
             "created_at": "2026-12-01T12:00:00Z", "updated_at": "2026-12-24T12:00:00Z"},
            {"number": 4, "title": "Marked", "labels": [{"name": "Stale"}], "user": null,
             "created_at": "2026-12-01T12:00:00Z", "updated_at": "2026-12-24T12:00:00Z"},
            {"number": 3, "title": "Quiet", "labels": [],
             "created_at": "2026-01-01T12:00:00Z", "updated_at": "2026-11-25T12:00:00Z"},
            {"number": 2, "title": "No dates", "labels": []},
        ])),
        "/actions/runs" => ok(json!({"workflow_runs": [
            run(103, 3, 1, "in_progress", Value::Null),
            run(102, 2, 2, "completed", json!("success")),
            run(101, 1, 1, "completed", json!("failure")),
        ]})),
        "/actions/runs/102/jobs" => ok(json!({"jobs": [
            job(1, "unit", "failure", "00:00", "01:00"),
            job(2, "unit", "success", "02:00", "04:00"),
            job(3, "lint", "success", "00:00", "00:10"),
            job(6, "lint", "success", "00:00", "00:10"),
        ]})),
        "/actions/runs/101/jobs" => ok(json!({"jobs": [
            job(4, "unit", "failure", "00:00", "03:00"),
            job(5, "slow but cancelled", "cancelled", "00:00", "59:00"),
        ]})),
        "/check-runs/1/annotations" => ok(json!([
            {"path": ".github", "annotation_level": "failure", "message": "exit code 1"},
            {"path": "tests/a.py", "start_line": 9, "annotation_level": "failure", "title": "test_a"},
            {"path": "tests/a.py", "start_line": 1, "annotation_level": "warning", "title": "old"},
        ])),
        "/commits" if query.contains("since=") && !query.contains("page=2") => {
            let next =
                format!("<{base}{path}&page=2>; rel=\"next\", <{base}{path}&page=2>; rel=\"last\"");
            let list = json!([
                commit(
                    3,
                    "2026-12-25T01:00:00Z",
                    "Three\n\nCo-Authored-By: Claude <noreply@anthropic.com>"
                ),
                commit(
                    2,
                    "2026-12-24T23:30:00-05:00",
                    "Two\n\nCo-authored-by: A Friend <friend@example.org>"
                ),
            ]);
            answer(200, &[("Link", &next)], list)
        }
        // A commit pushed between the two pages moves one onto both.
        "/commits" => ok(json!([
            commit(2, "2026-12-24T23:30:00-05:00", "Two"),
            commit(1, "2025-12-26T00:00:00Z", "One"),
        ])),
        "/releases/latest" => {
            ok(json!({"tag_name": "v1/a", "published_at": "2026-12-01T12:00:00Z"}))
        }
        "/compare/v1%2Fa...main" => ok(json!({"total_commits": 2, "files": [], "commits": [
            commit(2, "2026-12-24T12:00:00Z", "Two"),
            commit(3, "2026-12-25T01:00:00Z", "Three\n\nCo-Authored-By: Claude <noreply@anthropic.com>"),
        ]})),
        _ => answer(404, &[], json!({"message": "Not Found"})),
    }
}

type Rule = Box<dyn Fn(&str) -> Option<Answer> + Send>;

/// The fake server. `rule` answers first, then [`world`].
struct Fake {
    base: String,
    log: Arc<Mutex<Vec<String>>>,
    rule: Arc<Mutex<Rule>>,
    task: tokio::task::JoinHandle<()>,
}

impl Fake {
    async fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let base = format!("http://{}/", listener.local_addr().unwrap());
        let log = Arc::new(Mutex::new(Vec::new()));
        let rule: Arc<Mutex<Rule>> = Arc::new(Mutex::new(Box::new(|_| None)));
        let shared = (base.clone(), log.clone(), rule.clone());
        let task = tokio::spawn(async move {
            while let Ok((mut socket, _)) = listener.accept().await {
                let (base, log, rule) = shared.clone();
                tokio::spawn(async move {
                    let mut request = Vec::new();
                    while !request.ends_with(b"\r\n\r\n") {
                        let mut byte = [0; 1024];
                        match socket.read(&mut byte).await {
                            Ok(n) if n > 0 => request.extend_from_slice(&byte[..n]),
                            _ => return,
                        }
                    }
                    let request = String::from_utf8(request).unwrap();
                    let path = request.split(' ').nth(1).unwrap()[1..].to_string();
                    log.lock().unwrap().push(request.clone());
                    let ruled = rule.lock().unwrap()(&path);
                    let mut answer = ruled.unwrap_or_else(|| world(&path, &base));
                    if answer.status == 200 {
                        let etag = format!("W/\"{}\"", answer.body.len());
                        let asked = format!("if-none-match: {etag}\r\n");
                        if request
                            .to_ascii_lowercase()
                            .contains(&asked.to_ascii_lowercase())
                        {
                            // Like GitHub: a 304 says nothing about further pages.
                            answer = self::answer(304, &[], "");
                        }
                        answer.headers.push(("ETag".into(), etag));
                        answer
                            .headers
                            .push(("Cache-Control".into(), "public, max-age=60".into()));
                    }
                    let mut head = format!("HTTP/1.1 {} X\r\nConnection: close\r\n", answer.status);
                    for (key, value) in &answer.headers {
                        head += &format!("{key}: {value}\r\n");
                    }
                    if answer.status != 304 {
                        head += &format!("Content-Length: {}\r\n", answer.body.len());
                    }
                    let _ = socket
                        .write_all(format!("{head}\r\n{}", answer.body).as_bytes())
                        .await;
                });
            }
        });
        Self {
            base,
            log,
            rule,
            task,
        }
    }

    fn rule(&self, rule: impl Fn(&str) -> Option<Answer> + Send + 'static) {
        *self.rule.lock().unwrap() = Box::new(rule);
    }

    /// The requests since the last look.
    fn requests(&self) -> Vec<String> {
        std::mem::take(&mut *self.log.lock().unwrap())
    }

    async fn deck(&self, cache: Option<&Path>, now: OffsetDateTime) -> Value {
        self.deck_of(&["o/n"], cache, now).await
    }

    async fn deck_of(&self, repos: &[&str], cache: Option<&Path>, now: OffsetDateTime) -> Value {
        let mut options = Options::new(cache.map(Into::into));
        options.now = now;
        let repos: Vec<Repo> = repos.iter().map(|r| Repo::parse(r).unwrap()).collect();
        let deck = deck(Public::at(&self.base).unwrap(), &repos, &options).await;
        serde_json::to_value(deck.unwrap()).unwrap()
    }
}

fn folder(test: &str) -> PathBuf {
    let path = Path::new(env!("CARGO_TARGET_TMPDIR")).join(test);
    let _ = fs::remove_dir_all(&path);
    fs::create_dir_all(&path).unwrap();
    path
}

fn states(deck: &Value) -> [&str; 5] {
    PARTS.map(|part| deck[part]["source"]["state"].as_str().unwrap())
}

fn reason<'a>(deck: &'a Value, part: &str) -> &'a str {
    deck[part]["source"]["reason"].as_str().unwrap_or("")
}

#[tokio::test]
async fn a_healthy_repository_fills_every_part() {
    let fake = Fake::start().await;
    let deck = fake.deck(None, NOW).await;
    assert_eq!(states(&deck), ["live"; 5], "{deck}");

    let pulls = &deck["pulls"];
    assert_eq!(pulls["open"], 2);
    let first = &pulls["items"][0];
    assert_eq!(first["title"], "Fix txt.exe[31m now");
    assert_eq!(first["state"], "open");
    assert_eq!(
        first["review"], "approved",
        "a stranger's veto does not count"
    );
    assert_eq!(first["conflicts"], true);
    assert_eq!(first["age_days"], 5);
    assert_eq!(first["checks_state"], "fail");
    assert_eq!(
        first["checks"],
        json!([
            {"name": "unit", "state": "fail"},
            {"name": "lint", "state": null},
            {"name": "deploy", "state": "running"},
        ])
    );
    let second = &pulls["items"][1];
    assert_eq!(second["state"], "draft");
    assert_eq!(second["conflicts"], Value::Null, "GitHub still works on it");
    assert_eq!(second["checks_state"], "none");
    assert_eq!(second["review"], "none");
    assert_eq!(pulls["items"][2]["state"], "merged");
    assert_eq!(
        pulls["items"][2]["checks"],
        Value::Null,
        "not read, so not empty"
    );
    assert_eq!(pulls["items"][3]["state"], "closed");

    let issues = deck["issues"]["items"].as_array().unwrap();
    let marks: Vec<_> = issues.iter().map(|i| (&i["number"], &i["stale"])).collect();
    let want = [
        json!([5, false]),
        json!([4, true]),
        json!([3, true]),
        json!([2, null]),
    ];
    assert_eq!(json!(marks), json!(want));
    assert_eq!(deck["issues"]["open"], 4);

    let actions = &deck["actions"];
    let matrix = &actions["matrix"][0];
    let cells = matrix["rows"][0]["cells"].as_array().unwrap();
    let cells: Vec<_> = cells.iter().map(|c| (&c["state"], &c["seconds"])).collect();
    assert_eq!(
        json!(cells),
        json!([["running", null], ["pass", 300], ["fail", 300]])
    );
    assert_eq!(matrix["columns"][0]["sha"], sha(3));
    assert_eq!(
        (&matrix["runs_read"], &matrix["runs_with_jobs"]),
        (&json!(3), &json!(2))
    );
    let slow = &actions["slowest_jobs"];
    assert_eq!(
        slow.as_array().unwrap().len(),
        2,
        "a cancelled job is not slow: {slow}"
    );
    assert_eq!(slow[0]["job"], "unit");
    assert_eq!(
        (&slow[0]["median_seconds"], &slow[0]["max_seconds"]),
        (&json!(120), &json!(180))
    );
    assert_eq!(
        slow[1]["samples"], 1,
        "listed again by the second attempt, but run once"
    );
    let flaky = &actions["flaky_tests"];
    assert_eq!(flaky.as_array().unwrap().len(), 1);
    assert_eq!(
        (&flaky[0]["job"], &flaky[0]["sha"]),
        (&json!("unit"), &json!(sha(2)))
    );
    assert_eq!(flaky[0]["failed_steps"], json!(["Run tests"]));
    let tests = json!([{"path": "tests/a.py", "line": 9, "text": "test_a"}]);
    assert_eq!(flaky[0]["failed_tests"], tests);

    let year = &deck["commits"]["by_repo"][0];
    let days = year["days"].as_array().unwrap();
    assert_eq!(days.len(), 365);
    let day = |date, total, person, agent| json!({"date": date, "total": total, "person": person, "agent": agent});
    assert_eq!(days[0], day("2025-12-26", 1, 1, 0));
    assert_eq!(
        days[1],
        day("2025-12-27", 0, 0, 0),
        "a day that was read and had none"
    );
    // 23:30 in New York is the next day in UTC, and the commit on both pages counts once.
    assert_eq!(days[364], day("2026-12-25", 2, 1, 1));
    assert_eq!((&year["total"], &year["agent"]), (&json!(3), &json!(1)));
    assert_eq!(&deck["commits"]["days"], &year["days"]);

    let unreleased = &deck["unreleased"]["items"][0];
    assert_eq!(
        (&unreleased["count"], &unreleased["has_release"]),
        (&json!(2), &json!(true))
    );
    assert_eq!(unreleased["release"]["tag"], "v1/a");
    assert_eq!(unreleased["commits"][0]["title"], "Three", "newest first");
    assert_eq!(unreleased["commits"][0]["kind"], "agent");

    for request in fake.requests() {
        assert!(request.starts_with("GET /repos/o/n"), "{request}");
        let request = request.to_ascii_lowercase();
        assert!(!request.contains("authorization"), "{request}");
        assert!(request.contains("user-agent: veta-github/"));
    }
}

#[tokio::test]
async fn one_failing_part_never_empties_the_others() {
    let fake = Fake::start().await;
    for (n, broken) in [
        "/pulls?state=open",
        "/issues?",
        "/actions/runs?",
        "/commits?since",
        "/releases/",
    ]
    .into_iter()
    .enumerate()
    {
        for bad in [
            answer(500, &[], "secret-in-body"),
            answer(200, &[], "<html>secret-in-body"),
        ] {
            fake.rule(move |path| path.contains(broken).then(|| bad.clone()));
            let deck = fake.deck(None, NOW).await;
            let mut want = ["live"; 5];
            want[n] = "unknown";
            assert_eq!(states(&deck), want, "{broken}");
            let part = &deck[PARTS[n]];
            assert_eq!(part["source"]["as_of"], Value::Null);
            assert_eq!(part["repos"][0]["truncated"], Value::Null);
            for list in [
                "items",
                "matrix",
                "slowest_jobs",
                "flaky_tests",
                "days",
                "by_repo",
                "open",
            ] {
                assert!(part.get(list).is_none_or(Value::is_null), "{broken} {list}");
            }
            assert!(!deck.to_string().contains("secret-in-body"));
        }
    }
}

#[tokio::test]
async fn a_missing_detail_is_null_and_named() {
    let fake = Fake::start().await;
    fake.rule(|path| {
        let gone = ["/pulls/12?", "/reviews", "/status", "/jobs", "/compare/"];
        let gone = gone.iter().any(|g| format!("{path}?").contains(g));
        gone.then(|| answer(502, &[], ""))
    });
    let deck = fake.deck(None, NOW).await;
    assert_eq!(states(&deck), ["live", "live", "live", "live", "unknown"]);
    let items = &deck["pulls"]["items"];
    assert_eq!(items[0]["conflicts"], Value::Null);
    assert_eq!(items[0]["review"], Value::Null);
    assert_eq!(
        items[0]["checks_state"], "fail",
        "one known failure is enough"
    );
    assert_eq!(
        items[1]["checks_state"],
        Value::Null,
        "no checks seen, but half was not read"
    );
    assert!(
        reason(&deck, "pulls")
            .contains("unknown for 2: review state (GitHub answered with status 502)")
    );
    assert!(deck["actions"]["matrix"][0]["rows"][0].is_object());
    assert_eq!(deck["actions"]["slowest_jobs"], Value::Null);
    assert_eq!(deck["actions"]["flaky_tests"], Value::Null);
}

#[tokio::test]
async fn unchanged_answers_are_asked_with_their_etag() {
    let fake = Fake::start().await;
    let cache = folder("etag");
    let first = fake.deck(Some(&cache), NOW).await;
    let all = fake.requests().len();

    let soon = fake.deck(Some(&cache), NOW + Duration::from_secs(30)).await;
    // The missing answers are not kept, and there are none here.
    assert_eq!(
        fake.requests().len(),
        0,
        "GitHub allows a minute without asking"
    );
    assert_eq!(soon["pulls"], first["pulls"]);
    assert_eq!(soon["rate"]["calls_made"], 0);

    let later = fake
        .deck(Some(&cache), NOW + Duration::from_secs(120))
        .await;
    let requests = fake.requests();
    assert!(
        requests
            .iter()
            .all(|r| r.to_ascii_lowercase().contains("if-none-match: w/\""))
    );
    assert_eq!(
        requests.len(),
        all - 3,
        "finished jobs and their notes are never asked again"
    );
    assert!(
        !requests
            .iter()
            .any(|r| r.contains("/jobs?") || r.contains("/annotations?"))
    );
    assert_eq!(states(&later), ["live"; 5]);
    assert_eq!(
        later["commits"]["days"], first["commits"]["days"],
        "the 304 kept the next page"
    );
    let as_of = later["pulls"]["source"]["as_of"].as_str().unwrap();
    assert!(as_of.starts_with("2026-12-25T12:02:"), "{as_of}");
}

#[tokio::test]
async fn without_github_a_kept_copy_is_stale_and_without_a_copy_it_is_unknown() {
    let fake = Fake::start().await;
    let cache = folder("offline");
    let first = fake.deck(Some(&cache), NOW).await;
    fake.task.abort();
    tokio::task::yield_now().await;
    let hour = NOW + Duration::from_secs(3600);
    let later = fake.deck(Some(&cache), hour).await;
    assert_eq!(states(&later), ["stale"; 5]);
    assert_eq!(
        later["pulls"]["source"]["as_of"],
        first["pulls"]["source"]["as_of"]
    );
    assert!(reason(&later, "pulls").contains("could not be reached"));
    assert_eq!(later["commits"]["by_repo"][0]["total"], 3);
    assert_eq!(states(&fake.deck(None, hour).await), ["unknown"; 5]);
}

#[tokio::test]
async fn retry_after_also_holds_for_the_next_run() {
    let fake = Fake::start().await;
    let cache = folder("retry");
    fake.deck(Some(&cache), NOW).await;
    fake.requests();
    fake.rule(|_| Some(answer(429, &[("Retry-After", "600")], "")));
    let limited = NOW + Duration::from_secs(120);
    let deck = fake.deck(Some(&cache), limited).await;
    assert_eq!(states(&deck), ["stale"; 5]);
    let asked = fake.requests().len();
    assert!(
        (1..=4).contains(&asked),
        "only calls that were already under way: {asked}"
    );
    let until = deck["rate"]["blocked_until"].as_str().unwrap();
    assert!(until.starts_with("2026-12-25T12:12:0"), "{until}");

    // GitHub is fine again, but the time is not over. Another process must know that too.
    fake.rule(|_| None);
    let deck = fake
        .deck(Some(&cache), limited + Duration::from_secs(500))
        .await;
    assert_eq!(fake.requests().len(), 0);
    assert_eq!(states(&deck), ["stale"; 5]);
    assert!(reason(&deck, "issues").contains("no calls to GitHub before 2026-12-25T12:12:0"));
    let deck = fake
        .deck(Some(&cache), limited + Duration::from_secs(700))
        .await;
    assert_eq!(states(&deck), ["live"; 5]);
    assert_eq!(deck["rate"]["blocked_until"], Value::Null);
}

/// What the world says, with GitHub's three headers about calls.
fn counted(path: &str, base: &str, left: u32) -> Answer {
    let mut answer = world(path, base);
    let reset = NOW.unix_timestamp() + 1800;
    let mut add = |key: &str, value: String| answer.headers.push((key.to_string(), value));
    add("X-RateLimit-Limit", "60".into());
    add("X-RateLimit-Remaining", left.to_string());
    add("X-RateLimit-Reset", reset.to_string());
    answer
}

#[tokio::test]
async fn calls_left_are_reported_and_never_overdrawn() {
    let fake = Fake::start().await;
    let base = fake.base.clone();
    let left = Mutex::new(6_u32);
    fake.rule(move |path| {
        let mut left = left.lock().unwrap();
        *left = left.saturating_sub(1);
        Some(counted(path, &base, *left))
    });
    let deck = fake.deck(None, NOW).await;
    let made = fake.requests().len();
    // How many of the last ones are used depends on which answer comes first.
    assert!((1..=6).contains(&made), "{made}");
    assert_eq!(deck["rate"]["left"], 6 - made);
    assert_eq!(deck["rate"]["calls_made"], made);
    assert_eq!(deck["rate"]["limit"], 60);
    assert_eq!(deck["rate"]["resets_at"], "2026-12-25T12:30:00Z");
    assert_eq!(deck["rate"]["source"]["state"], "live");
}

#[tokio::test]
async fn without_a_call_left_the_next_run_asks_nothing_until_the_reset() {
    let fake = Fake::start().await;
    let base = fake.base.clone();
    fake.rule(move |path| Some(counted(path, &base, 0)));
    let cache = folder("rate");
    fake.deck(Some(&cache), NOW).await;
    let made = fake.requests().len();
    assert!(
        (1..=4).contains(&made),
        "only calls already under way: {made}"
    );

    let later = fake
        .deck(Some(&cache), NOW + Duration::from_secs(600))
        .await;
    assert_eq!(fake.requests().len(), 0);
    assert_eq!(later["rate"]["left"], 0);
    assert_eq!(later["rate"]["source"]["state"], "stale");
    fake.rule(|_| None);
    let after = fake
        .deck(Some(&cache), NOW + Duration::from_secs(1900))
        .await;
    assert_eq!(
        after["rate"]["left"],
        Value::Null,
        "a new hour, and nothing said about it"
    );
    assert_eq!(states(&after), ["live"; 5]);
}

#[tokio::test]
async fn what_may_no_longer_be_seen_is_not_shown_from_the_cache() {
    let fake = Fake::start().await;
    let cache = folder("gone");
    fake.deck(Some(&cache), NOW).await;
    fake.rule(|_| Some(answer(404, &[], "{}")));
    let later = NOW + Duration::from_secs(120);
    let deck = fake.deck(Some(&cache), later).await;
    assert_eq!(states(&deck), ["unknown"; 5]);
    // It was removed, so it does not come back when GitHub is away either.
    fake.rule(|_| Some(answer(500, &[], "")));
    assert_eq!(
        states(&fake.deck(Some(&cache), later).await),
        ["unknown"; 5]
    );
}

#[tokio::test]
async fn long_histories_stop_and_leave_the_rest_unknown() {
    let fake = Fake::start().await;
    let base = fake.base.clone();
    fake.rule(move |path| {
        let page: u32 = match path.split_once("&page=") {
            _ if !path.contains("/commits?since") => return None,
            Some((_, page)) => page.parse().unwrap(),
            None => 1,
        };
        let day = NOW - Duration::from_secs(86_400 * u64::from(page));
        let date = format!("{}T12:00:00Z", day.date());
        let first = path.split("&page=").next().unwrap();
        let next = format!("<{base}{first}&page={}>; rel=\"next\"", page + 1);
        Some(answer(
            200,
            &[("Link", &next)],
            json!([commit(page, &date, "x")]),
        ))
    });
    let deck = fake.deck(None, NOW).await;
    let commits = &deck["commits"];
    assert_eq!(commits["source"]["state"], "live");
    assert_eq!(commits["repos"][0]["truncated"], true);
    assert!(
        reason(&deck, "commits").contains("page 13 is missing"),
        "{}",
        commits["source"]
    );
    let days = commits["by_repo"][0]["days"].as_array().unwrap();
    // Twelve pages, one day each. The last of them may be half read.
    assert_eq!(days[364 - 11]["total"], 1);
    assert_eq!(days[364 - 12]["total"], Value::Null);
    assert_eq!(days[0]["agent"], Value::Null);
    assert_eq!(commits["by_repo"][0]["total"], Value::Null);
}

#[tokio::test]
async fn links_and_redirects_to_elsewhere_are_not_followed() {
    let (fake, elsewhere) = (Fake::start().await, Fake::start().await);
    let other = elsewhere.base.clone();
    fake.rule(move |path| {
        let next = format!("<{other}repos/o/n/issues?page=2>; rel=\"next\"");
        if path.contains("/issues?") {
            return Some(answer(200, &[("Link", &next)], "[]"));
        }
        let to = format!("{other}{path}");
        path.contains("/releases/")
            .then(|| answer(302, &[("Location", &to)], ""))
    });
    let deck = fake.deck(None, NOW).await;
    assert_eq!(elsewhere.requests().len(), 0);
    assert_eq!(deck["issues"]["repos"][0]["truncated"], true);
    assert_eq!(
        deck["issues"]["open"],
        Value::Null,
        "there are more, so no number"
    );
    assert_eq!(deck["unreleased"]["source"]["state"], "unknown");
    assert_eq!(
        reason(&deck, "unreleased"),
        "GitHub answered with status 302"
    );

    // A renamed repository stays on the same host.
    let base = fake.base.clone();
    fake.rule(move |path| {
        let rest = path.strip_prefix("repositories/7");
        let to = format!(
            "{base}repositories/7{}",
            path.strip_prefix("repos/o/n").unwrap_or("")
        );
        Some(rest.map_or(answer(301, &[("Location", &to)], ""), |rest| {
            world(&format!("repos/o/n{rest}"), &base)
        }))
    });
    assert_eq!(states(&fake.deck(None, NOW).await), ["live"; 5]);
}

#[tokio::test]
async fn an_answer_that_is_too_large_is_refused() {
    let fake = Fake::start().await;
    fake.rule(move |path| {
        let huge = || answer(200, &[], format!("[{}]", " ".repeat(MAX_BODY)));
        if path.contains("/issues?") || path.contains("/compare/") && path.ends_with("page=1") {
            return Some(huge());
        }
        let list = json!({"total_commits": 9, "commits": []});
        path.contains("/compare/").then(|| answer(200, &[], list))
    });
    let deck = fake.deck(None, NOW).await;
    assert_eq!(states(&deck), ["live", "unknown", "live", "live", "live"]);
    assert_eq!(reason(&deck, "issues"), "the answer is too large");
    let unreleased = &deck["unreleased"]["items"][0];
    assert_eq!(
        (&unreleased["count"], &unreleased["commits"]),
        (&json!(9), &Value::Null)
    );
}

#[tokio::test]
async fn a_repository_without_a_release_or_without_a_commit() {
    let fake = Fake::start().await;
    let base = fake.base.clone();
    fake.rule(move |path| {
        if path.contains("/releases/") {
            return Some(answer(404, &[], "{}"));
        }
        let link =
            format!("<{base}{path}&page=2>; rel=\"next\", <{base}{path}&page=477>; rel=\"last\"");
        let list = json!([commit(9, "2026-12-25T01:00:00Z", "Nine")]);
        path.contains("/commits?sha=main")
            .then(|| answer(200, &[("Link", &link)], list))
    });
    let deck = fake.deck(None, NOW).await;
    let found = &deck["unreleased"]["items"][0];
    assert_eq!(
        (&found["has_release"], &found["count"]),
        (&json!(false), &json!(477))
    );
    assert_eq!(found["commits"].as_array().unwrap().len(), 1);

    fake.rule(|path| {
        let empty = path.contains("/commits?").then(|| answer(409, &[], "{}"));
        empty.or_else(|| path.contains("/releases/").then(|| answer(404, &[], "{}")))
    });
    let deck = fake.deck(None, NOW).await;
    assert_eq!(states(&deck), ["live"; 5]);
    assert_eq!(deck["commits"]["by_repo"][0]["total"], 0);
    assert_eq!(deck["unreleased"]["items"][0]["count"], 0);
}

#[tokio::test]
async fn the_newest_of_many_unreleased_commits_are_on_the_last_pages() {
    let fake = Fake::start().await;
    fake.rule(|path| {
        let page: u32 = path
            .split_once("/compare/")?
            .1
            .split_once("&page=")?
            .1
            .parse()
            .ok()?;
        let numbers = (page - 1) * 100 + 1..=(page * 100).min(250);
        let list: Vec<Value> = numbers
            .map(|n| commit(n, "2026-12-25T01:00:00Z", "x"))
            .collect();
        Some(answer(
            200,
            &[],
            json!({"total_commits": 250, "commits": list}),
        ))
    });
    let deck = fake.deck(None, NOW).await;
    let found = &deck["unreleased"]["items"][0];
    let commits = found["commits"].as_array().unwrap();
    assert_eq!((&found["count"], commits.len()), (&json!(250), 100));
    assert_eq!(
        (&commits[0]["sha"], &commits[99]["sha"]),
        (&json!(sha(250)), &json!(sha(151)))
    );
    assert_eq!(deck["unreleased"]["repos"][0]["truncated"], true);
}

#[tokio::test]
async fn one_unknown_repository_leaves_the_other_but_no_false_sum() {
    let fake = Fake::start().await;
    let deck = fake.deck_of(&["o/n", "o/missing", "O/N"], None, NOW).await;
    assert_eq!(
        states(&deck),
        ["unknown"; 5],
        "the worst one names the part"
    );
    assert_eq!(
        deck["pulls"]["repos"].as_array().unwrap().len(),
        2,
        "O/N is o/n"
    );
    assert_eq!(deck["pulls"]["repos"][0]["source"]["state"], "live");
    assert_eq!(
        reason(&deck, "pulls"),
        "o/missing: not found, or not visible to this reader"
    );
    assert_eq!(deck["pulls"]["open"], Value::Null);
    assert_eq!(deck["pulls"]["items"].as_array().unwrap().len(), 4);
    assert_eq!(deck["commits"]["by_repo"][0]["total"], 3);
    assert_eq!(deck["commits"]["days"][364]["total"], Value::Null);
}

#[tokio::test]
async fn the_cache_is_private_and_trusts_nothing() {
    let fake = Fake::start().await;
    let base = folder("private");
    let cache = base.join("cache");
    fake.deck(Some(&cache), NOW).await;
    let own = cache.join("public");
    let mode = |path: &Path| fs::symlink_metadata(path).unwrap().mode() & 0o777;
    assert_eq!(mode(&own), 0o700);
    let files: Vec<PathBuf> = fs::read_dir(&own)
        .unwrap()
        .map(|f| f.unwrap().path())
        .collect();
    assert!(
        files.len() > 10 && files.iter().all(|f| mode(f) == 0o600),
        "{files:?}"
    );

    // Damaged, readable by others, or a link: none is used, and a link is not written through.
    let outside = base.join("outside");
    fs::write(&outside, "keep").unwrap();
    for (n, file) in files.iter().enumerate() {
        match n % 3 {
            0 => fs::write(file, "{\"cut").unwrap(),
            1 => fs::set_permissions(file, fs::Permissions::from_mode(0o644)).unwrap(),
            _ => {
                fs::remove_file(file).unwrap();
                symlink(&outside, file).unwrap();
            }
        }
    }
    fake.requests();
    let deck = fake.deck(Some(&cache), NOW).await;
    assert_eq!(states(&deck), ["live"; 5]);
    assert!(
        !fake
            .requests()
            .iter()
            .any(|r| r.to_ascii_lowercase().contains("if-none-match"))
    );
    assert_eq!(fs::read_to_string(&outside).unwrap(), "keep");
    assert!(files.iter().all(|f| mode(f) == 0o600));

    fs::set_permissions(&own, fs::Permissions::from_mode(0o755)).unwrap();
    let deck = fake.deck(Some(&cache), NOW).await;
    assert_eq!(states(&deck), ["live"; 5], "it works without");
    assert_eq!(deck["cache"]["on"], false);
    assert_eq!(
        deck["cache"]["reason"],
        "the cache folder is open to other users"
    );
}

#[tokio::test]
async fn the_time_for_one_deck_is_limited() {
    let silent = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let base = format!("http://{}/", silent.local_addr().unwrap());
    let mut options = Options::new(None);
    options.time_limit = Duration::from_millis(300);
    let repos = [Repo::parse("o/n").unwrap()];
    let work = deck(Public::at(&base).unwrap(), &repos, &options);
    // A server built on this can hold it in a task.
    fn sendable<F: Future + Send>(future: F) -> F {
        future
    }
    let deck = tokio::time::timeout(Duration::from_secs(5), sendable(work)).await;
    let deck = serde_json::to_value(deck.unwrap().unwrap()).unwrap();
    assert_eq!(states(&deck), ["unknown"; 5]);
}

/// A folder with a fake `gh` that knows the same repository as the fake server.
async fn fake_gh(test: &str) -> PathBuf {
    let fake = Fake::start().await;
    fake.deck(None, NOW).await;
    let dir = folder(test);
    // A link to a file that already exists: one just written could still be busy.
    let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fake-gh");
    symlink(script, dir.join("gh")).unwrap();
    for request in fake.requests() {
        let path = &request.split(' ').nth(1).unwrap()[1..];
        let answer = world(path, GITHUB);
        let plain = |c: char| if c.is_ascii_alphanumeric() { c } else { '_' };
        let mut text = "HTTP/2.0 200 OK\nEtag: \"fake\"\r\nX-Ratelimit-Limit: 5000\r\n\
            X-Ratelimit-Remaining: 4321\r\nX-Ratelimit-Reset: 99999999999\r\n"
            .to_string();
        for (key, value) in &answer.headers {
            text += &format!("{key}: {value}\r\n");
        }
        let file = dir.join(path.chars().map(plain).collect::<String>());
        fs::write(file, format!("{text}\r\n{}", answer.body)).unwrap();
    }
    dir
}

async fn deck_from(dir: &Path, now: OffsetDateTime) -> Value {
    let mut options = Options::new(Some(dir.join("cache")));
    options.now = now;
    let deck = deck(
        Gh::at(dir.join("gh")),
        &[Repo::parse("o/n").unwrap()],
        &options,
    )
    .await;
    serde_json::to_value(deck.unwrap()).unwrap()
}

#[tokio::test]
async fn gh_gives_the_same_deck_with_fixed_arguments() {
    let dir = fake_gh("gh").await;
    let fake = Fake::start().await;
    let (from_gh, public) = (deck_from(&dir, NOW).await, fake.deck(None, NOW).await);
    assert_eq!(states(&from_gh), ["live"; 5], "{from_gh}");
    for (part, list) in [
        ("pulls", "items"),
        ("issues", "items"),
        ("actions", "matrix"),
    ] {
        assert_eq!(from_gh[part][list], public[part][list]);
    }
    assert_eq!(from_gh["commits"]["days"], public["commits"]["days"]);
    assert_eq!(
        from_gh["actions"]["flaky_tests"],
        public["actions"]["flaky_tests"]
    );
    assert_eq!(from_gh["rate"]["left"], 4321);

    let log = fs::read_to_string(dir.join("log")).unwrap();
    let start = "api --method GET --include --hostname github.com --header Accept: \
        application/vnd.github+json --header X-GitHub-Api-Version: 2022-11-28 repos/o/n";
    assert!(log.lines().all(|line| line.starts_with(start)), "{log}");

    // gh ends with 1 on a 304. That is still a good answer.
    fs::remove_file(dir.join("log")).unwrap();
    let later = deck_from(&dir, NOW + Duration::from_secs(120)).await;
    assert_eq!(states(&later), ["live"; 5]);
    assert_eq!(later["commits"]["days"], from_gh["commits"]["days"]);
    let log = fs::read_to_string(dir.join("log")).unwrap();
    assert!(
        log.lines()
            .all(|line| line.contains("--header If-None-Match: \"fake\" repos/"))
    );
}

#[tokio::test]
async fn gh_that_fails_says_why_and_nothing_else() {
    let dir = fake_gh("gh-fails").await;
    let now = NOW;
    fs::write(dir.join("cut-off"), "").unwrap();
    let got = deck_from(&dir, now).await;
    assert_eq!(states(&got), ["unknown"; 5], "half an answer is none");
    fs::write(dir.join("signed-out"), "").unwrap();
    let got = deck_from(&dir, now).await;
    assert_eq!(reason(&got, "pulls"), "gh is not signed in to GitHub");
    assert!(!got.to_string().contains("ghx_fake") && !got.to_string().contains("/private"));
    fs::remove_file(dir.join("signed-out")).unwrap();
    fs::write(dir.join("hang"), "").unwrap();
    let mut options = Options::new(None);
    options.time_limit = Duration::from_millis(500);
    let repos = [Repo::parse("o/n").unwrap()];
    let work = deck(Gh::at(dir.join("gh")), &repos, &options);
    let hung = tokio::time::timeout(Duration::from_secs(10), work).await;
    let hung = serde_json::to_value(hung.unwrap().unwrap()).unwrap();
    assert_eq!(reason(&hung, "pulls"), "GitHub did not answer in time");
    fs::remove_file(dir.join("gh")).unwrap();
    let got = deck_from(&dir, now).await;
    assert_eq!(reason(&got, "pulls"), "gh cannot be started");
}

#[tokio::test]
async fn the_command_prints_one_deck() {
    let dir = fake_gh("command").await;
    let run = |args: &[&str]| {
        let path = format!("{}:{}", dir.display(), std::env::var("PATH").unwrap());
        Command::new(env!("CARGO_BIN_EXE_veta-github"))
            .args(args)
            .env("PATH", path)
            .env("XDG_CACHE_HOME", dir.join("xdg"))
            .output()
            .unwrap()
    };
    let out = run(&["deck", "--repo", "o/n"]);
    assert!(out.status.success());
    // Nothing that gh wrote on its error output comes through.
    assert_eq!(String::from_utf8(out.stderr).unwrap(), "");
    let deck: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(
        (&deck["transport"], &deck["version"]),
        (&json!("gh"), &json!(1))
    );
    assert_eq!(deck["issues"]["source"]["state"], "live");
    assert!(dir.join("xdg/veta-github/gh").is_dir());

    for bad in [
        &["deck"][..],
        &["deck", "--repo"],
        &["deck", "--repo", "o/n;id"],
        &["deck", "--repo", "o/n", "--write"],
        &["--repo", "o/n"],
        &[],
    ] {
        let out = run(bad);
        assert_eq!(out.status.code(), Some(2), "{bad:?}");
        assert!(out.stdout.is_empty());
        let said = String::from_utf8(out.stderr).unwrap();
        assert!(said.starts_with("usage:") && !said.contains(";id"));
    }
}
