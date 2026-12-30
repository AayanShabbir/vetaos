//! Silent choice record for JEV (J1). JEV only picks one label from a list,
//! and the simple rule's answer is always the one used, so JEV being down,
//! slow or wrong changes nothing.

use std::collections::BTreeMap;
use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::Path;
use std::sync::mpsc;
use std::thread;
use std::time::Duration;

pub const LABELS: &[&str] = &["engine", "runner", "desktop", "web"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Choice {
    pub id: String,
    pub job: String,
    pub jev: Option<String>,
    /// Why `jev` is empty: "private", "slow", "down" or "off_list".
    pub silent: Option<&'static str>,
    pub rule: String,
    pub used: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Score {
    pub graded: u64,
    pub jev_right: u64,
    pub rule_right: u64,
    pub jev_silent_count: u64,
}

/// Asks JEV on a thread for at most `limit`. `used` is always `rule_answer`.
#[allow(clippy::too_many_arguments)]
pub fn choose<F>(
    id: &str,
    job: &str,
    text: &str,
    labels: &[&str],
    rule_answer: &str,
    private: bool,
    ask: F,
    limit: Duration,
) -> Choice
where
    F: FnOnce(String, Vec<String>) -> Option<String> + Send + 'static,
{
    let answer: Result<String, &'static str> = if private {
        Err("private")
    } else {
        let (tx, rx) = mpsc::channel();
        let input = text.to_owned();
        let options: Vec<String> = labels.iter().map(|l| (*l).to_owned()).collect();
        let accepted = options.clone();
        thread::spawn(move || {
            let _ = tx.send(ask(input, options));
        });
        match rx.recv_timeout(limit) {
            Ok(Some(answer)) if accepted.contains(&answer) => Ok(answer),
            Ok(Some(_)) => Err("off_list"),
            Err(mpsc::RecvTimeoutError::Timeout) => Err("slow"),
            // A panicked ask drops the sender.
            Ok(None) | Err(mpsc::RecvTimeoutError::Disconnected) => Err("down"),
        }
    };
    let (jev, silent) = match answer {
        Ok(answer) => (Some(answer), None),
        Err(why) => (None, Some(why)),
    };
    Choice {
        id: id.to_owned(),
        job: job.to_owned(),
        jev,
        silent,
        rule: rule_answer.to_owned(),
        used: rule_answer.to_owned(),
    }
}

// shortcut: a JSONL file; move into the Engine's database when J2 connects it
pub fn append(path: &Path, choice: &Choice) -> io::Result<()> {
    let line = serde_json::json!({
        "id": &choice.id,
        "job": &choice.job,
        "jev": &choice.jev,
        "silent": choice.silent,
        "rule": &choice.rule,
        "used": &choice.used,
    });
    append_line(path, &line)
}

// The whole line in one call: short lines from two writers do not interleave.
fn append_line(path: &Path, line: &serde_json::Value) -> io::Result<()> {
    let mut file = OpenOptions::new().create(true).append(true).open(path)?;
    file.write_all(format!("{line}\n").as_bytes())
}

/// The right answer is only known later, so it is a second line.
pub fn grade(path: &Path, id: &str, job: &str, right_label: &str) -> io::Result<()> {
    // A grade with no matching choice would be dropped by `score` without a word.
    let found = fs::read_to_string(path)?
        .lines()
        .filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok())
        .any(|v| {
            str_field(&v, "used").is_some()
                && str_field(&v, "id") == Some(id)
                && str_field(&v, "job") == Some(job)
        });
    if !found {
        let missing = format!("no {job} choice for id {id}");
        return Err(io::Error::new(io::ErrorKind::NotFound, missing));
    }
    append_line(
        path,
        &serde_json::json!({"id": id, "job": job, "right": right_label}),
    )
}

/// Returns scores per job. Garbage and half-written lines are skipped, and the
/// last grade for an (id, job) wins.
pub fn score(path: &Path) -> io::Result<BTreeMap<String, Score>> {
    let text = fs::read_to_string(path)?;
    let mut choices: BTreeMap<(String, String), (Option<String>, String)> = BTreeMap::new();
    let mut grades: BTreeMap<(String, String), String> = BTreeMap::new();
    for line in text.lines() {
        let Ok(value) = serde_json::from_str::<serde_json::Value>(line) else {
            continue;
        };
        let (Some(id), Some(job)) = (str_field(&value, "id"), str_field(&value, "job")) else {
            continue;
        };
        let key = (id.to_owned(), job.to_owned());
        if let Some(used) = str_field(&value, "used") {
            let jev = value.get("jev").and_then(|v| v.as_str()).map(str::to_owned);
            choices.insert(key, (jev, used.to_owned()));
        } else if let Some(right) = str_field(&value, "right") {
            grades.insert(key, right.to_owned());
        }
    }
    let mut scores: BTreeMap<String, Score> = BTreeMap::new();
    for (key, right) in &grades {
        let Some((jev, used)) = choices.get(key) else {
            continue;
        };
        let entry = scores.entry(key.1.clone()).or_default();
        entry.graded += 1;
        if used == right {
            entry.rule_right += 1;
        }
        match jev {
            None => entry.jev_silent_count += 1,
            Some(answer) if answer == right => entry.jev_right += 1,
            Some(_) => {}
        }
    }
    Ok(scores)
}

fn str_field<'a>(value: &'a serde_json::Value, name: &str) -> Option<&'a str> {
    value.get(name).and_then(|v| v.as_str())
}

/// Naive rule: the label whose name is a whole word earliest in the text,
/// else "engine".
pub fn area_rule(text: &str) -> &'static str {
    let lowered = text.to_ascii_lowercase();
    let boundary = |c: Option<char>| c.is_none_or(|c| !(c.is_alphanumeric() || c == '_'));
    let mut best: Option<(usize, &'static str)> = None;
    for label in LABELS {
        let mut from = 0;
        while let Some(found) = lowered[from..].find(label) {
            let start = from + found;
            let end = start + label.len();
            if boundary(lowered[..start].chars().next_back())
                && boundary(lowered[end..].chars().next())
            {
                if best.is_none_or(|(pos, _)| start < pos) {
                    best = Some((start, label));
                }
                break;
            }
            from = start + 1;
        }
    }
    best.map_or("engine", |(_, label)| label)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::Instant;

    fn temp_path(name: &str) -> std::path::PathBuf {
        std::env::temp_dir().join(format!("veta-jev-{}-{name}", std::process::id()))
    }

    #[test]
    fn private_text_never_calls_ask() {
        let called = Arc::new(AtomicBool::new(false));
        let flag = Arc::clone(&called);
        let choice = choose(
            "1",
            "job",
            "school grade",
            LABELS,
            "engine",
            true,
            move |_, _| {
                flag.store(true, Ordering::SeqCst);
                Some("runner".to_owned())
            },
            Duration::from_secs(3),
        );
        assert!(!called.load(Ordering::SeqCst));
        assert_eq!(choice.jev, None);
        assert_eq!(choice.silent, Some("private"));
        assert_eq!(choice.rule, "engine");
        assert_eq!(choice.used, "engine");
    }

    #[test]
    fn slow_ask_gives_none_and_returns_promptly() {
        let start = Instant::now();
        let choice = choose(
            "1",
            "job",
            "text",
            LABELS,
            "engine",
            false,
            |_, _| {
                thread::sleep(Duration::from_millis(500));
                Some("runner".to_owned())
            },
            Duration::from_millis(50),
        );
        let elapsed = start.elapsed();
        assert_eq!(choice.jev, None);
        assert_eq!(choice.silent, Some("slow"));
        assert_eq!(choice.used, "engine");
        assert!(elapsed < Duration::from_millis(400), "took {elapsed:?}");
    }

    #[test]
    fn panicking_ask_gives_none() {
        let choice = choose(
            "1",
            "job",
            "text",
            LABELS,
            "engine",
            false,
            |_, _| panic!("jev broke"),
            Duration::from_secs(3),
        );
        assert_eq!(choice.jev, None);
        assert_eq!(choice.silent, Some("down"));
        assert_eq!(choice.used, "engine");
    }

    #[test]
    fn off_list_answer_gives_none() {
        let choice = choose(
            "1",
            "job",
            "text",
            LABELS,
            "engine",
            false,
            |_, _| Some("bogus".to_owned()),
            Duration::from_secs(3),
        );
        assert_eq!(choice.jev, None);
        assert_eq!(choice.silent, Some("off_list"));
        assert_eq!(choice.used, "engine");
    }

    #[test]
    fn garbage_lines_are_skipped_by_score() {
        let path = temp_path("garbage.jsonl");
        let _ = fs::remove_file(&path);
        let choice = choose(
            "1",
            "job",
            "text",
            LABELS,
            "engine",
            false,
            |_, _| Some("runner".to_owned()),
            Duration::from_secs(3),
        );
        append(&path, &choice).unwrap();
        {
            let mut file = OpenOptions::new().append(true).open(&path).unwrap();
            file.write_all(b"{broken\n{\"id\":\"1\"\n").unwrap();
        }
        let typo = grade(&path, "1", "jbo", "engine").unwrap_err();
        assert_eq!(typo.kind(), io::ErrorKind::NotFound);
        grade(&path, "1", "job", "engine").unwrap();
        let scores = score(&path).unwrap();
        let entry = &scores["job"];
        assert_eq!(entry.graded, 1);
        assert_eq!(entry.rule_right, 1);
        assert_eq!(entry.jev_right, 0);
        assert_eq!(entry.jev_silent_count, 0);
        let _ = fs::remove_file(&path);
    }
}
