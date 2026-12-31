use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum Verdict {
    Pass,
    Fail,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct Review {
    pub reviewer: String,
    /// Null: the review gave no usable verdict.
    pub verdict: Option<Verdict>,
}

/// What is known about a change. Null means unknown, an empty list means none.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct ChangeFacts {
    pub changed_files: Option<Vec<String>>,
    /// Files and folders as in `protected` of the publisher's config.
    pub protected: Option<Vec<String>>,
    pub changed_lines: Option<u64>,
    pub reviews: Option<Vec<Review>>,
    pub new_dependencies: Option<Vec<String>>,
    /// Null: judged by the file names. Rust keeps unit tests inside the source, so names can miss them.
    pub test_touched: Option<bool>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Reason {
    pub name: &'static str,
    pub weight: u32,
    pub why: &'static str,
    /// The files, reviewers or packages that gave this reason.
    pub proof: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct Risk {
    /// 0 to 100, the sum of the weights. Null while a fact is unknown.
    pub score: Option<u32>,
    pub at_least: u32,
    pub at_most: u32,
    /// Heaviest first.
    pub reasons: Vec<Reason>,
    /// The names of the reasons that could not be judged.
    pub unknown: Vec<&'static str>,
}

/// The weights add up to 100, so no score is ever cut off.
struct Rule(&'static str, u32, &'static str);
const PROTECTED: Rule = Rule("protected_path", 20, "it changes a protected path");
const AUTH: Rule = Rule(
    "auth_file",
    20,
    "it changes a sign-in, session or secret file",
);
const WORKFLOW: Rule = Rule("workflow_file", 15, "it changes what CI runs");
const DISAGREE: Rule = Rule("reviewers_disagree", 15, "the reviewers do not agree");
const NO_TEST: Rule = Rule("no_test_touched", 10, "it changes code and no test");
const DEPENDENCY: Rule = Rule("new_dependency", 10, "it adds a dependency");
const SIZE: Rule = Rule("size", 10, "it changes many lines");

const DOCS: [&str; 7] = ["md", "txt", "png", "jpg", "jpeg", "svg", "webp"];
const MANIFESTS: [&str; 12] = [
    "cargo.toml",
    "cargo.lock",
    "package.json",
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "pyproject.toml",
    "requirements.txt",
    "uv.lock",
    "poetry.lock",
    "go.mod",
    "dockerfile",
];
const AUTH_WORDS: [&str; 19] = [
    "auth",
    "authn",
    "authz",
    "oauth",
    "authentication",
    "authorization",
    "login",
    "logout",
    "signin",
    "session",
    "sessions",
    "credential",
    "credentials",
    "secret",
    "secrets",
    "password",
    "passkey",
    "jwt",
    "apikey",
];

pub fn risk(facts: &ChangeFacts) -> Risk {
    let files = facts.changed_files.as_deref();
    let matching = |test: &dyn Fn(&str) -> bool| {
        files.map(|files| {
            files
                .iter()
                .filter(|f| test(f))
                .cloned()
                .collect::<Vec<_>>()
        })
    };
    let mut reasons = Vec::new();
    let mut unknown = Vec::new();
    let mut open = 0;
    // `proof`: null is unknown, empty means the reason does not hold.
    let mut judge =
        |Rule(name, full, why): Rule, weight: u32, proof: Option<Vec<String>>| match proof {
            None => {
                unknown.push(name);
                open += full;
            }
            Some(proof) if proof.is_empty() || weight == 0 => {}
            Some(proof) => reasons.push(Reason {
                name,
                weight,
                why,
                proof,
            }),
        };

    judge(
        PROTECTED,
        PROTECTED.1,
        match &facts.protected {
            Some(protected) => matching(&|file| is_protected(file, protected)),
            None => files.filter(|files| files.is_empty()).map(<[_]>::to_vec),
        },
    );
    judge(AUTH, AUTH.1, matching(&is_auth));
    judge(WORKFLOW, WORKFLOW.1, matching(&is_workflow));
    judge(DISAGREE, DISAGREE.1, disagreement(facts.reviews.as_deref()));
    judge(NO_TEST, NO_TEST.1, {
        let code = matching(&|file| !is_test(file) && !is_docs(file));
        let touched = facts
            .test_touched
            .or_else(|| matching(&is_test).map(|tests| !tests.is_empty()));
        match (touched, code) {
            (Some(true), _) => Some(Vec::new()),
            (_, Some(code)) if code.is_empty() => Some(code),
            (Some(false), code) => code,
            (None, _) => None,
        }
    });
    judge(
        DEPENDENCY,
        DEPENDENCY.1,
        // Without a list, a change that touches no package file adds nothing.
        facts
            .new_dependencies
            .clone()
            .or_else(|| matching(&is_manifest).filter(Vec::is_empty)),
    );
    let weight = match facts.changed_lines.unwrap_or(0) {
        0..=50 => 0,
        51..=200 => 3,
        201..=1000 => 6,
        _ => SIZE.1,
    };
    judge(
        SIZE,
        weight,
        facts
            .changed_lines
            .map(|lines| vec![format!("{lines} lines")]),
    );

    reasons.sort_by_key(|reason| std::cmp::Reverse(reason.weight));
    let at_least = reasons.iter().map(|reason| reason.weight).sum();
    Risk {
        score: unknown.is_empty().then_some(at_least),
        at_least,
        at_most: at_least + open,
        reasons,
        unknown,
    }
}

/// The reviewers, when one passed the change and another failed it.
fn disagreement(reviews: Option<&[Review]>) -> Option<Vec<String>> {
    let reviews = reviews?;
    let gave = |verdict| reviews.iter().any(|review| review.verdict == verdict);
    if gave(Some(Verdict::Pass)) && gave(Some(Verdict::Fail)) {
        let voted = reviews.iter().filter(|review| review.verdict.is_some());
        Some(voted.map(|review| review.reviewer.clone()).collect())
    } else if gave(None) && reviews.len() > 1 {
        None
    } else {
        Some(Vec::new())
    }
}

/// Same rule as `is_protected` in rust/veta-publisher/src/main.rs.
fn is_protected(path: &str, entries: &[String]) -> bool {
    entries.iter().any(|entry| {
        path.strip_prefix(entry.trim_end_matches('/'))
            .is_some_and(|rest| rest.is_empty() || rest.starts_with('/'))
    })
}

fn is_workflow(path: &str) -> bool {
    path.starts_with(".github/")
        || path.starts_with(".circleci/")
        || matches!(path, ".gitlab-ci.yml" | "Jenkinsfile")
}

/// Two words count together too: `SignIn`, `log_in`, `api-key`.
fn is_auth(path: &str) -> bool {
    path.split('/').map(words).any(|words| {
        let pairs = words.windows(2).map(|pair| pair.concat());
        let mut all = words.iter().cloned().chain(pairs);
        all.any(|word| AUTH_WORDS.contains(&word.as_str()))
    })
}

fn is_test(path: &str) -> bool {
    let (folders, name) = path.rsplit_once('/').unwrap_or(("", path));
    folders.split('/').any(|folder| {
        matches!(folder, "test" | "tests" | "__tests__") || folder.starts_with("tests_")
    }) || name.starts_with("test_")
        || name == "conftest.py"
        || [".test.", ".spec.", "_test."]
            .iter()
            .any(|mark| name.contains(mark))
}

fn is_docs(path: &str) -> bool {
    !is_manifest(path)
        && path
            .rsplit_once('.')
            .is_some_and(|(_, end)| DOCS.contains(&end.to_lowercase().as_str()))
}

fn is_manifest(path: &str) -> bool {
    let name = path.rsplit('/').next().unwrap_or(path).to_lowercase();
    MANIFESTS.contains(&name.as_str())
}

/// `JWTAuthGate2.tsx` gives jwt, auth, gate, 2, tsx.
fn words(name: &str) -> Vec<String> {
    let chars: Vec<char> = name.chars().collect();
    let mut found = vec![String::new()];
    for (i, &c) in chars.iter().enumerate() {
        if !c.is_alphanumeric() {
            found.push(String::new());
            continue;
        }
        let before = i.checked_sub(1).map(|i| chars[i]);
        let next_is_small = chars.get(i + 1).is_some_and(|c| c.is_lowercase());
        let starts = before.is_some_and(|before| {
            before.is_numeric() != c.is_numeric()
                || (c.is_uppercase() && (before.is_lowercase() || next_is_small))
        });
        if starts {
            found.push(String::new());
        }
        let word = found.last_mut().expect("it starts with one word");
        word.extend(c.to_lowercase());
    }
    found.retain(|word| !word.is_empty());
    found
}
