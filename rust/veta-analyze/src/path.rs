use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap, VecDeque};

use serde::{Deserialize, Serialize};

use crate::Error;

/// Whole milliseconds, so that slack is exactly 0 where it is 0.
const MS: f64 = 60_000.0;
const MAX_MINUTES: f64 = 1e9;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Task {
    pub task_key: String,
    pub predecessors: Vec<String>,
    /// Null, negative or absurd: unknown.
    pub minutes: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Slack {
    pub task_key: String,
    /// How much later it may end without moving the end of all. Null while the plan has unknown parts.
    pub slack_minutes: Option<f64>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Saving {
    pub task_key: String,
    /// How much earlier all ends if this task took no time.
    pub minutes: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct CriticalPath {
    /// Null when a duration or a predecessor is unknown, or when tasks wait for each other in a circle.
    pub minutes: Option<f64>,
    /// The longest chain of the known durations. Null with a circle or without any known duration.
    pub at_least_minutes: Option<f64>,
    /// First task to last. Only the longest *known* chain while `minutes` is null.
    pub chain: Vec<String>,
    pub tasks: Vec<Slack>,
    /// Biggest first. Empty while `minutes` is null.
    pub savings: Vec<Saving>,
    /// One circle for each group of tasks that wait for each other, in waiting order.
    pub cycles: Vec<Vec<String>>,
    /// All tasks of each of those groups, in the order of the list. A group can hold more circles than one.
    pub cycle_groups: Vec<Vec<String>>,
    pub unknown_minutes: Vec<String>,
    /// Predecessors that are not in the list.
    pub missing: Vec<String>,
}

pub fn critical_path(tasks: &[Task]) -> Result<CriticalPath, Error> {
    let mut index = HashMap::with_capacity(tasks.len());
    for (i, task) in tasks.iter().enumerate() {
        if index.insert(task.task_key.as_str(), i).is_some() {
            return Err(Error::BadInput("two tasks have the same key"));
        }
    }
    let key = |i: usize| tasks[i].task_key.clone();
    let lengths: Vec<Option<i128>> = tasks.iter().map(|task| to_ms(task.minutes)).collect();
    let mut before = vec![Vec::new(); tasks.len()];
    let mut after = vec![Vec::new(); tasks.len()];
    let mut missing = Vec::new();
    for (i, task) in tasks.iter().enumerate() {
        for name in &task.predecessors {
            match index.get(name.as_str()) {
                Some(p) => before[i].push(*p),
                None => missing.push(name.clone()),
            }
        }
        before[i].sort_unstable();
        before[i].dedup();
        for p in &before[i] {
            after[*p].push(i);
        }
    }
    missing.sort();
    missing.dedup();

    let mut answer = CriticalPath {
        minutes: None,
        at_least_minutes: None,
        chain: Vec::new(),
        tasks: (0..tasks.len())
            .map(|i| Slack {
                task_key: key(i),
                slack_minutes: None,
            })
            .collect(),
        savings: Vec::new(),
        cycles: Vec::new(),
        cycle_groups: Vec::new(),
        unknown_minutes: (0..tasks.len())
            .filter(|i| lengths[*i].is_none())
            .map(key)
            .collect(),
        missing,
    };
    let order = in_order(&before, &after);
    if order.len() < tasks.len() {
        for (circle, group) in cycles(&before, &after) {
            answer.cycles.push(circle.into_iter().map(key).collect());
            answer
                .cycle_groups
                .push(group.into_iter().map(key).collect());
        }
        return Ok(answer);
    }
    if lengths.iter().all(Option::is_none) {
        return Ok(answer);
    }

    // An unknown duration adds nothing here, and only `at_least` is told.
    let length: Vec<i128> = lengths.iter().map(|ms| ms.unwrap_or(0)).collect();
    let mut head = vec![0; tasks.len()]; // longest chain up to the end of the task
    let mut rest = vec![0; tasks.len()]; // longest chain from its start
    for &i in &order {
        head[i] = length[i] + before[i].iter().map(|p| head[*p]).max().unwrap_or(0);
    }
    for &i in order.iter().rev() {
        rest[i] = length[i] + after[i].iter().map(|s| rest[*s]).max().unwrap_or(0);
    }
    let total = rest.iter().copied().max().unwrap_or(0);
    answer.at_least_minutes = Some(to_minutes(total));

    let mut next = (0..tasks.len()).find(|i| before[*i].is_empty() && rest[*i] == total);
    while let Some(i) = next {
        answer.chain.push(key(i));
        let left = rest[i] - length[i];
        next = after[i].iter().copied().find(|s| rest[*s] == left);
    }
    if !answer.unknown_minutes.is_empty() || !answer.missing.is_empty() {
        return Ok(answer);
    }

    answer.minutes = Some(to_minutes(total));
    for (i, slack) in answer.tasks.iter_mut().enumerate() {
        slack.slack_minutes = Some(to_minutes(total - (head[i] + rest[i] - length[i])));
    }
    let around = longest_without(&order, &after, &head, &rest);
    let mut savings: Vec<(i128, usize)> = (0..tasks.len())
        .map(|i| {
            let through = head[i] + rest[i] - 2 * length[i];
            (total - around[i].max(through), i)
        })
        .filter(|(ms, _)| *ms > 0)
        .collect();
    savings.sort_by_key(|(ms, i)| (Reverse(*ms), *i));
    answer.savings = savings
        .into_iter()
        .map(|(ms, i)| Saving {
            task_key: key(i),
            minutes: to_minutes(ms),
        })
        .collect();
    Ok(answer)
}

fn to_ms(minutes: Option<f64>) -> Option<i128> {
    minutes
        .filter(|m| (0.0..=MAX_MINUTES).contains(m))
        .map(|m| (m * MS).round() as i128)
}

fn to_minutes(ms: i128) -> f64 {
    ms as f64 / MS
}

/// Every task after its predecessors. Shorter than the list when there is a circle.
fn in_order(before: &[Vec<usize>], after: &[Vec<usize>]) -> Vec<usize> {
    let mut waits: Vec<usize> = before.iter().map(Vec::len).collect();
    let mut ready: VecDeque<usize> = (0..waits.len()).filter(|i| waits[*i] == 0).collect();
    let mut order = Vec::with_capacity(waits.len());
    while let Some(i) = ready.pop_front() {
        order.push(i);
        for &s in &after[i] {
            waits[s] -= 1;
            if waits[s] == 0 {
                ready.push_back(s);
            }
        }
    }
    order
}

/// For each task, the longest chain that does not use it.
///
/// Such a chain ends before the task in `order`, starts after it, or has one step that jumps over it.
fn longest_without(
    order: &[usize],
    after: &[Vec<usize>],
    head: &[i128],
    rest: &[i128],
) -> Vec<i128> {
    let mut place = vec![0; order.len()];
    for (at, &i) in order.iter().enumerate() {
        place[i] = at;
    }
    let mut later = vec![0; order.len() + 1];
    for (at, &i) in order.iter().enumerate().rev() {
        later[at] = later[at + 1].max(rest[i]);
    }
    let mut longest = vec![0; order.len()];
    let mut earlier = 0;
    let mut jumps: BinaryHeap<(i128, usize)> = BinaryHeap::new();
    for (at, &i) in order.iter().enumerate() {
        while jumps.peek().is_some_and(|(_, end)| *end <= at) {
            jumps.pop();
        }
        let jump = jumps.peek().map_or(0, |(ms, _)| *ms);
        longest[i] = jump.max(earlier).max(later[at + 1]);
        earlier = earlier.max(head[i]);
        jumps.extend(after[i].iter().map(|s| (head[i] + rest[*s], place[*s])));
    }
    longest
}

/// One circle and all members for each strongly connected group (Kosaraju, without recursion).
fn cycles(before: &[Vec<usize>], after: &[Vec<usize>]) -> Vec<(Vec<usize>, Vec<usize>)> {
    let count = before.len();
    let mut seen = vec![false; count];
    let mut finished = Vec::with_capacity(count);
    for root in 0..count {
        if std::mem::replace(&mut seen[root], true) {
            continue;
        }
        let mut stack = vec![(root, 0)];
        while let Some((i, step)) = stack.last_mut() {
            if let Some(&s) = after[*i].get(*step) {
                *step += 1;
                if !std::mem::replace(&mut seen[s], true) {
                    stack.push((s, 0));
                }
            } else {
                finished.push(*i);
                stack.pop();
            }
        }
    }
    let mut group = vec![usize::MAX; count];
    let mut place = vec![usize::MAX; count];
    let mut found = Vec::new();
    for &root in finished.iter().rev() {
        if group[root] != usize::MAX {
            continue;
        }
        group[root] = root;
        let mut stack = vec![root];
        let mut members = Vec::new();
        while let Some(i) = stack.pop() {
            members.push(i);
            for &p in &before[i] {
                if group[p] == usize::MAX {
                    group[p] = root;
                    stack.push(p);
                }
            }
        }
        members.sort_unstable();
        // Inside a group every task has a successor in it, so walking on must come back.
        let mut walk = Vec::new();
        let mut next = members.first().copied();
        while let Some(i) = next {
            if place[i] != usize::MAX {
                found.push((walk.split_off(place[i]), members));
                break;
            }
            place[i] = walk.len();
            walk.push(i);
            next = after[i].iter().copied().find(|s| group[*s] == root);
        }
    }
    found.sort();
    found
}
