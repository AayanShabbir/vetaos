//! The form of an agent's answer, and the check of every place it names.
//! All text in an answer is data: it is compared, stored and shown, never followed.
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::Agent;

/// How far a quote may be from the line the agent gave.
const NEAR: usize = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Verdict {
    Pass,
    Fail,
}

/// Ordered from the lightest to the heaviest.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    Minor,
    Later,
    Block,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Answer {
    pub agent: String,
    pub verdict: Verdict,
    pub sha: String,
    pub findings: Vec<Finding>,
    pub checked: Vec<String>,
    pub not_checked: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Finding {
    pub file: String,
    pub line: u32,
    pub quote: String,
    pub case: String,
    pub severity: Severity,
    pub fix: String,
}

pub fn schema(agent: Agent, sha: &str) -> Value {
    let text = json!({ "type": "string" });
    let texts = json!({ "type": "array", "items": text });
    json!({
        "type": "object",
        "additionalProperties": false,
        "required": ["agent", "verdict", "sha", "findings", "checked", "not_checked"],
        "properties": {
            "agent": { "type": "string", "enum": [agent.name()] },
            "verdict": { "type": "string", "enum": ["pass", "fail"] },
            "sha": { "type": "string", "enum": [sha] },
            "findings": {
                "type": "array",
                "items": {
                    "type": "object",
                    "additionalProperties": false,
                    "required": ["file", "line", "quote", "case", "severity", "fix"],
                    "properties": {
                        "file": text,
                        "line": { "type": "integer", "minimum": 1 },
                        "quote": text,
                        "case": text,
                        "severity": { "type": "string", "enum": ["block", "later", "minor"] },
                        "fix": text,
                    },
                },
            },
            "checked": texts,
            "not_checked": texts,
        },
    })
}

/// The whole output must be one JSON value: the answer itself, or agy's envelope around it.
/// The error says what is wrong in our own words and repeats nothing the agent wrote.
pub fn parse(output: &[u8], agent: Agent, sha: &str) -> Result<Answer, &'static str> {
    if output.trim_ascii().is_empty() {
        return Err("gave no answer");
    }
    let mut value: Value =
        serde_json::from_slice(output).map_err(|_| "the output is not one JSON value")?;
    if let Some(status) = value.get("status") {
        if status != "SUCCESS" {
            return Err("the tool reported that the run did not succeed");
        }
        value = value
            .get_mut("structured_output")
            .map(Value::take)
            .ok_or("the tool gave no structured answer")?;
    }
    let answer: Answer =
        serde_json::from_value(value).map_err(|_| "the answer does not have the asked form")?;
    if answer.agent != agent.name() {
        return Err("the answer is signed by another agent");
    }
    if answer.sha != sha {
        return Err("the answer is for another commit");
    }
    Ok(answer)
}

/// First and last line, from 1, of the place nearest to `line` that really holds `quote`.
///
/// Spaces around each quoted line do not count, everything else must be equal. A quote of several
/// lines may start and end inside a line.
pub fn locate(text: &str, line: u32, quote: &str) -> Result<(usize, usize), &'static str> {
    let quote: Vec<&str> = quote.trim().lines().map(str::trim).collect();
    let marks = || quote.iter().flat_map(|part| part.chars());
    // "}" is on nearly every page: it proves nothing.
    if marks().filter(|c| !c.is_whitespace()).count() < 3 || !marks().any(char::is_alphanumeric) {
        return Err("the quote is too short to prove anything");
    }
    let lines: Vec<&str> = text.lines().map(str::trim).collect();
    let holds = |start: usize| -> bool {
        let Some(part) = lines.get(start..start + quote.len()) else {
            return false;
        };
        match (&quote[..], part) {
            ([only], [line]) => line.contains(only),
            ([first, middle @ .., last], [top, between @ .., bottom]) => {
                top.ends_with(first) && between == middle && bottom.starts_with(last)
            }
            _ => false,
        }
    };
    let line = line as usize;
    let near = line.saturating_sub(NEAR).max(1)..=line.saturating_add(NEAR).min(lines.len());
    let found = near
        .filter(|number| holds(number - 1))
        .min_by_key(|number| number.abs_diff(line))
        .ok_or("the quote is not within 3 lines of that line")?;
    Ok((found, found + quote.len() - 1))
}

#[cfg(test)]
mod tests {
    use super::locate;

    const TEXT: &str =
        "fn one() {\n    let a = 1;\n}\n\nfn two() {\n    let a = 1;\n    let b = 2;\n}\n";

    #[test]
    fn quotes_are_found_only_near_their_line() {
        assert_eq!(locate(TEXT, 2, "let a = 1;"), Ok((2, 2)));
        assert_eq!(locate(TEXT, 5, "let a = 1;"), Ok((6, 6)), "the nearest one");
        assert_eq!(locate(TEXT, 4, "let b = 2;"), Ok((7, 7)));
        assert!(locate(TEXT, 3, "let b = 2;").is_err(), "4 lines away");
        assert_eq!(locate(TEXT, 0, "let a"), Ok((2, 2)));
        assert_eq!(locate(TEXT, 10, "let b"), Ok((7, 7)), "past the end");
        assert!(locate(TEXT, u32::MAX, "let b").is_err());
        assert!(locate("", 1, "let b").is_err());
    }

    #[test]
    fn quotes_of_several_lines() {
        let quote = "two() {\nlet a = 1;\r\n  let b";
        assert_eq!(locate(TEXT, 6, quote), Ok((5, 7)));
        assert!(locate(TEXT, 6, "two() {\nlet b = 2;").is_err());
        assert!(locate(TEXT, 7, "let b = 2;\n}\nmore").is_err());
    }

    #[test]
    fn empty_quotes_prove_nothing() {
        for quote in ["", " \n ", "}", "});", "a"] {
            assert!(locate(TEXT, 3, quote).is_err(), "{quote:?}");
        }
    }
}
