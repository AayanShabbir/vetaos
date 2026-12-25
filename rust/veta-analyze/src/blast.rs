use std::collections::{HashMap, HashSet, VecDeque};

use serde::{Deserialize, Serialize};

/// `caller` uses `callee`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Edge {
    pub caller: String,
    pub callee: String,
    /// Whether the caller is a test. Null: unknown.
    #[serde(default)]
    pub caller_is_test: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Reached {
    pub symbol: String,
    /// 0 for the changed symbols, 1 for what calls them, and so on.
    pub distance: usize,
    /// Whether a test calls it, directly or through others. Null: the edges do not say.
    pub tested: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct TestReach {
    pub symbol: String,
    pub distance: usize,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Blast {
    /// Nearest first, without the tests.
    pub reached: Vec<Reached>,
    /// The tests that reach the change: the ones to run.
    pub tests: Vec<TestReach>,
    /// How many of `reached` are known to be untested.
    pub untested: usize,
    /// How many of `reached` the edges do not judge.
    pub unknown: usize,
    /// Changed symbols that no edge names. Who calls them is unknown.
    pub not_in_graph: Vec<String>,
}

pub fn blast(edges: &[Edge], changed: &[String]) -> Blast {
    let mut index: HashMap<&str, usize> = HashMap::new();
    let mut names: Vec<&str> = Vec::new();
    let mut id = |name| {
        *index.entry(name).or_insert_with(|| {
            names.push(name);
            names.len() - 1
        })
    };
    let pairs: Vec<(usize, usize)> = edges
        .iter()
        .map(|edge| (id(&edge.caller), id(&edge.callee)))
        .collect();
    let mut callers = vec![Vec::new(); names.len()];
    let mut callees = vec![Vec::new(); names.len()];
    // One "yes" makes a caller a test; without it, one edge that does not know leaves it open.
    let mut is_test = vec![Some(false); names.len()];
    for (edge, (caller, callee)) in edges.iter().zip(pairs) {
        callers[callee].push(caller);
        callees[caller].push(callee);
        is_test[caller] = match (is_test[caller], edge.caller_is_test) {
            (Some(true), _) | (_, Some(true)) => Some(true),
            (None, _) | (_, None) => None,
            _ => Some(false),
        };
    }

    let given: HashSet<&str> = changed.iter().map(String::as_str).collect();
    let starts = given.iter().filter_map(|name| index.get(name).copied());
    let distance = walk(&callers, starts);
    let is_test = is_test.as_slice();
    let callers_where =
        |wanted: Option<bool>| (0..is_test.len()).filter(move |i| is_test[*i] == wanted);
    let by_test = walk(&callees, callers_where(Some(true)));
    let by_unknown = walk(&callees, callers_where(None));

    let mut reached = Vec::new();
    let mut tests = Vec::new();
    for (i, distance) in distance.into_iter().enumerate() {
        let Some(distance) = distance else { continue };
        let symbol = names[i].to_string();
        if is_test[i] == Some(true) {
            tests.push(TestReach { symbol, distance });
            continue;
        }
        let tested = match (by_test[i], by_unknown[i]) {
            (Some(_), _) => Some(true),
            (None, Some(_)) => None,
            (None, None) => Some(false),
        };
        reached.push(Reached {
            symbol,
            distance,
            tested,
        });
    }
    let mut not_in_graph: Vec<String> = given
        .into_iter()
        .filter(|name| !index.contains_key(name))
        .map(String::from)
        .collect();
    not_in_graph.sort();
    reached.extend(not_in_graph.iter().map(|symbol| Reached {
        symbol: symbol.clone(),
        distance: 0,
        tested: None,
    }));
    reached.sort_by(|a, b| (a.distance, &a.symbol).cmp(&(b.distance, &b.symbol)));
    tests.sort_by(|a, b| (a.distance, &a.symbol).cmp(&(b.distance, &b.symbol)));
    let count = |tested| reached.iter().filter(|r| r.tested == tested).count();
    Blast {
        untested: count(Some(false)),
        unknown: count(None),
        reached,
        tests,
        not_in_graph,
    }
}

/// The number of steps from the nearest start. `None`: not reachable.
fn walk(next: &[Vec<usize>], starts: impl Iterator<Item = usize>) -> Vec<Option<usize>> {
    let mut steps = vec![None; next.len()];
    let mut queue = VecDeque::new();
    for start in starts {
        steps[start] = Some(0);
        queue.push_back((start, 0));
    }
    while let Some((i, step)) = queue.pop_front() {
        for &n in &next[i] {
            if steps[n].is_none() {
                steps[n] = Some(step + 1);
                queue.push_back((n, step + 1));
            }
        }
    }
    steps
}
