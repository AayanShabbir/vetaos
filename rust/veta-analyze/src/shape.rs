//! The wording of a message without what changes from run to run.

/// Units, months and weekdays: they come with a number and change with it.
const WITH_NUMBERS: &str = " ms s sec secs second seconds m min mins minute minutes h hour hours day days utc am pm \
    jan feb mar apr may jun jul aug sep oct nov dec mon tue wed thu fri sat sun \
    january february march april june july august september october november december ";
const ID_STARTS: [&str; 8] = [
    "run", "req", "msg", "task", "session", "thread", "request", "toolu",
];

/// Lower-case words; a run of times, ids, paths and numbers becomes one `#`.
pub fn shape(text: &str) -> String {
    let mut words: Vec<String> = Vec::new();
    for token in tokens(&without_colour(text)) {
        let word = word(&token);
        if word.is_empty() || (word == "#" && words.last().is_some_and(|last| last == "#")) {
            continue;
        }
        words.push(word);
    }
    words.join(" ")
}

/// Splits at spaces, but keeps a quoted path with spaces in one piece.
fn tokens(text: &str) -> Vec<String> {
    let mut found = Vec::new();
    let mut rest = text.trim_start();
    while let Some(first) = rest.chars().next() {
        let quoted = matches!(first, '"' | '\'' | '`')
            .then(|| rest[1..].find(first).map(|end| end + 2))
            .flatten()
            .filter(|end| rest[..*end].contains(['/', '\\']));
        let end = quoted
            .or_else(|| rest.find(char::is_whitespace))
            .unwrap_or(rest.len());
        found.push(rest[..end].to_string());
        rest = rest[end..].trim_start();
    }
    found
}

fn word(token: &str) -> String {
    // `tests/a.py::test_name` keeps the name of the test.
    let (path, name) = match token.split_once("::") {
        Some((path, name)) if path.contains(['/', '\\', '.']) => (path, name),
        _ => ("", token),
    };
    if !path.is_empty() {
        return shape(&name.replace("::", " "));
    }
    let bare = token
        .trim_matches(|c: char| !c.is_alphanumeric() && !matches!(c, '/' | '\\' | '~'))
        .to_lowercase();
    if bare.is_empty() {
        return String::new();
    }
    if bare.contains(['/', '\\', '~']) || is_file(&bare) || is_id(&bare) {
        return "#".into();
    }
    if bare.contains(|c: char| c.is_numeric()) {
        // `test_e1_scope_gate` is a name with a number in it, `a1_b2` is an id.
        let kept: Vec<&str> = bare
            .split('_')
            .filter(|part| part.chars().all(char::is_alphabetic) && part.chars().count() >= 3)
            .collect();
        return if kept.len() >= 2 {
            kept.join("_")
        } else {
            "#".into()
        };
    }
    if WITH_NUMBERS.contains(&format!(" {bare} ")) {
        return "#".into();
    }
    bare
}

fn is_file(word: &str) -> bool {
    word.rsplit_once('.').is_some_and(|(name, end)| {
        !name.is_empty()
            && (1..=5).contains(&end.len())
            && end.bytes().all(|b| b.is_ascii_alphanumeric())
    })
}

fn is_id(word: &str) -> bool {
    let hex = word.bytes().filter(|b| *b != b'-').count() >= 7
        && word.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-');
    let named = word
        .split_once(['-', '_'])
        .is_some_and(|(start, rest)| ID_STARTS.contains(&start) && !rest.is_empty());
    hex || named
}

/// Takes terminal colour codes out.
fn without_colour(text: &str) -> String {
    let mut clean = String::with_capacity(text.len());
    let mut chars = text.chars();
    while let Some(c) = chars.next() {
        if c != '\u{1b}' {
            clean.push(c);
        } else if chars.next() == Some('[') {
            chars.by_ref().find(|c| ('@'..='~').contains(c));
        }
    }
    clean
}

#[cfg(test)]
mod tests {
    use super::shape;

    #[test]
    fn keeps_the_wording_only() {
        for (first, second, want) in [
            (
                "You've hit your limit, try again at Nov 2nd, 2026 12:13 AM.",
                "You've hit your limit, try again at December 25, 2026 3:00 PM.",
                "you've hit your limit try again at #",
            ),
            (
                "retry in 1 minute (request req_AbC)",
                "retry in 45 seconds (request req_zz9)",
                "retry in # request #",
            ),
            (
                "Error: cannot open '/tmp/my dir/a.txt'",
                "Error: cannot open \"C:\\b c\\d\"",
                "error cannot open #",
            ),
            (
                "\u{1b}[31mpanicked at src/main.rs:10:5\u{1b}[0m",
                "panicked at lib/x.rs:7:1",
                "panicked at #",
            ),
            (
                "session deadbeef lost",
                "session 0199a213-81c0-7800-8aa1-bbab2a035a53 lost",
                "session # lost",
            ),
            (
                "tests/a.py::test_e1_scope_gate",
                "engine/tests/b.py::test_e2_scope_gate",
                "test_scope_gate",
            ),
        ] {
            assert_eq!(shape(first), want);
            assert_eq!(shape(second), want);
        }
        assert_ne!(shape("module not found"), shape("permission denied"));
    }
}
