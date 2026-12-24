use std::fs;
use std::path::PathBuf;
use std::time::Duration;
use veta_jev::{LABELS, Score, append, area_rule, choose, grade, score};

const TASKS_MD: &str = include_str!("../../../engine/docs/test-tasks.md");

struct Task {
    id: String,
    job: String,
    area: &'static str,
    text: String,
}

fn parse_tasks(markdown: &str) -> Vec<Task> {
    let mut tasks = Vec::new();
    let mut section: Option<(usize, &'static str, String)> = None;
    let mut in_goal = false;
    for line in markdown.lines() {
        if let Some(heading) = line.strip_prefix("## ") {
            if let Some((n, area, text)) = section.take() {
                tasks.push(Task {
                    id: format!("task-{n}"),
                    job: format!("job-{n}"),
                    area,
                    text,
                });
            }
            in_goal = false;
            let Some((number, rest)) = heading.split_once(". ") else {
                continue;
            };
            let Ok(n) = number.parse::<usize>() else {
                continue;
            };
            let Some((area, _title)) = rest.split_once(':') else {
                continue;
            };
            let area = match area.trim().to_ascii_lowercase().as_str() {
                "engine" => "engine",
                "runner" => "runner",
                "desktop" => "desktop",
                "web" => "web",
                _ => continue,
            };
            section = Some((n, area, String::new()));
            continue;
        }
        let Some((_, _, text)) = section.as_mut() else {
            continue;
        };
        if let Some(goal) = line.strip_prefix("- Goal: ") {
            in_goal = true;
            text.push_str(goal.trim());
        } else if in_goal && line.starts_with("  ") {
            text.push(' ');
            text.push_str(line.trim());
        } else {
            in_goal = false;
        }
    }
    if let Some((n, area, text)) = section.take() {
        tasks.push(Task {
            id: format!("task-{n}"),
            job: format!("job-{n}"),
            area,
            text,
        });
    }
    tasks
}

#[derive(Clone, Copy)]
enum Fake {
    Down,
    Wrong,
    Right,
}

fn temp_path(label: &str) -> PathBuf {
    std::env::temp_dir().join(format!(
        "veta-jev-replay-{}-{label}.jsonl",
        std::process::id()
    ))
}

#[test]
fn replay_test_tasks() {
    let tasks = parse_tasks(TASKS_MD);
    assert_eq!(tasks.len(), 10, "expected 10 tasks");

    let expected_rule_right = tasks
        .iter()
        .filter(|task| area_rule(&task.text) == task.area)
        .count() as u64;

    let mut all_used: Vec<Vec<String>> = Vec::new();
    for (label, fake) in [
        ("down", Fake::Down),
        ("wrong", Fake::Wrong),
        ("right", Fake::Right),
    ] {
        let path = temp_path(label);
        let _ = fs::remove_file(&path);
        let mut used = Vec::new();
        for task in &tasks {
            let rule = area_rule(&task.text);
            let area = task.area;
            let ask = move |_text: String, labels: Vec<String>| -> Option<String> {
                match fake {
                    Fake::Down => None,
                    Fake::Wrong => labels.into_iter().find(|l| l.as_str() != area),
                    Fake::Right => Some(area.to_owned()),
                }
            };
            let choice = choose(
                &task.id,
                &task.job,
                &task.text,
                LABELS,
                rule,
                false,
                ask,
                Duration::from_secs(3),
            );
            assert_eq!(choice.used, rule);
            used.push(choice.used.clone());
            append(&path, &choice).unwrap();
            grade(&path, &task.id, area).unwrap();
        }
        let scores = score(&path).unwrap();
        let mut total = Score::default();
        for entry in scores.values() {
            total.graded += entry.graded;
            total.jev_right += entry.jev_right;
            total.rule_right += entry.rule_right;
            total.jev_silent_count += entry.jev_silent_count;
        }
        println!(
            "{label}: graded={} rule_right={} jev_right={} jev_silent={}",
            total.graded, total.rule_right, total.jev_right, total.jev_silent_count
        );
        assert_eq!(total.graded, 10);
        assert_eq!(total.rule_right, expected_rule_right);
        match fake {
            Fake::Down => {
                assert_eq!(total.jev_right, 0);
                assert_eq!(total.jev_silent_count, 10);
            }
            Fake::Wrong => {
                assert_eq!(total.jev_right, 0);
                assert_eq!(total.jev_silent_count, 0);
            }
            Fake::Right => {
                assert_eq!(total.jev_right, 10);
                assert_eq!(total.jev_silent_count, 0);
            }
        }
        all_used.push(used);
        let _ = fs::remove_file(&path);
    }
    assert_eq!(all_used[0], all_used[1]);
    assert_eq!(all_used[1], all_used[2]);
    for (task, used) in tasks.iter().zip(&all_used[0]) {
        assert_eq!(used, area_rule(&task.text));
    }
}
