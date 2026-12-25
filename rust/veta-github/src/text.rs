//! Everything GitHub sends is text from strangers. These types make it safe to show and to put in a path.
use std::fmt::{self, Write as _};

use serde::{Deserialize, Deserializer, Serialize, de};

const MAX_CHARS: usize = 300;

/// Text to show: one line, no control, bidi or invisible characters, at most 300 characters.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "GithubText"))]
pub struct Text(String);

impl Text {
    pub fn new(raw: &str) -> Self {
        let mut out = String::new();
        let mut gap = false;
        let mut left = MAX_CHARS;
        for c in raw.chars() {
            if c.is_whitespace() {
                gap = !out.is_empty();
                continue;
            }
            if c.is_control() || is_hidden(c) {
                continue;
            }
            if left <= usize::from(gap) {
                out.push('…');
                break;
            }
            if std::mem::take(&mut gap) {
                out.push(' ');
                left -= 1;
            }
            out.push(c);
            left -= 1;
        }
        Self(out)
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

/// Characters that reorder or hide text. The joiners U+200C and U+200D stay: scripts and emoji need them.
fn is_hidden(c: char) -> bool {
    matches!(c,
        '\u{ad}' | '\u{61c}' | '\u{180e}' | '\u{200b}' | '\u{200e}' | '\u{200f}'
        | '\u{202a}'..='\u{202e}' | '\u{2060}'..='\u{206f}' | '\u{feff}'
        | '\u{fff9}'..='\u{fffb}' | '\u{e0000}'..='\u{e007f}')
}

impl<'de> Deserialize<'de> for Text {
    fn deserialize<D: Deserializer<'de>>(input: D) -> Result<Self, D::Error> {
        Ok(Self::new(&String::deserialize(input)?))
    }
}

/// A commit id: 40 or 64 hex digits, so it can go into a path as it is.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "GithubSha"))]
pub struct Sha(String);

impl fmt::Display for Sha {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl<'de> Deserialize<'de> for Sha {
    fn deserialize<D: Deserializer<'de>>(input: D) -> Result<Self, D::Error> {
        let raw = String::deserialize(input)?;
        if matches!(raw.len(), 40 | 64) && raw.bytes().all(|b| b.is_ascii_hexdigit()) {
            Ok(Self(raw))
        } else {
            Err(de::Error::custom("not a commit id"))
        }
    }
}

/// `owner/name`, checked once.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "GithubRepo"))]
pub struct Repo(String);

impl Repo {
    pub fn parse(raw: &str) -> Option<Self> {
        let (owner, name) = raw.split_once('/')?;
        let plain = |part: &str, max: usize| {
            (1..=max).contains(&part.len())
                && !part.starts_with('-')
                && !matches!(part, "." | "..")
                && part
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.'))
        };
        (plain(owner, 60) && plain(name, 100)).then(|| Self(raw.to_string()))
    }

    pub(crate) fn same(&self, other: &Self) -> bool {
        self.0.eq_ignore_ascii_case(&other.0)
    }
}

impl fmt::Display for Repo {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// A branch or tag name as one piece of a path.
pub(crate) fn encode(raw: &str) -> String {
    let mut out = String::new();
    for b in raw.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b.into());
        } else {
            let _ = write!(out, "%{b:02X}");
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn text_loses_what_could_fool_a_reader() {
        let shown = |raw: &str| Text::new(raw).0;
        assert_eq!(shown("a\u{202e}b\u{2066}c\u{200f}\u{61c}"), "abc");
        assert_eq!(shown("\u{1b}[31mred\u{7}\u{9b}0m\0"), "[31mred0m");
        assert_eq!(shown("a\rb"), "a b", "not the same as ab");
        assert_eq!(shown("  one\r\n\ttwo\u{2028}three  "), "one two three");
        assert_eq!(shown("tag\u{e0041}\u{feff}\u{200b}"), "tag");
        assert_eq!(shown("👩\u{200d}🚀 é"), "👩\u{200d}🚀 é");
        assert_eq!(shown(&"é".repeat(300)).chars().count(), 300);
        let long = shown(&"é ".repeat(900));
        assert!(long.chars().count() <= 301 && long.ends_with('…'));
    }

    #[test]
    fn only_plain_names_reach_a_path() {
        for good in ["o/n", "Some-Org/repo.rs", "user_corp/.github"] {
            assert!(Repo::parse(good).is_some(), "{good}");
        }
        for bad in [
            "", "o", "/n", "o/", "o/..", "../n", "o/n/x", "o/n?x", "o/{repo}", "-o/n", "o/n m",
            "ö/n",
        ] {
            assert!(Repo::parse(bad).is_none(), "{bad}");
        }
        assert_eq!(encode("release/1.0 #é"), "release%2F1.0%20%23%C3%A9");
        assert!(serde_json::from_str::<Sha>("\"../../user\"").is_err());
        assert!(serde_json::from_str::<Sha>(&format!("\"{}\"", "a1".repeat(20))).is_ok());
    }
}
