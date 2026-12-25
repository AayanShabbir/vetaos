use std::fmt;

use serde::{Deserialize, Deserializer, Serialize, Serializer, de};

const DAY: i64 = 86_400_000_000;

/// Microseconds since 1970, read and written as the UTC text of the request contract.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Instant(i64);

impl Instant {
    /// `None` outside the years 1 to 9999, which the text form cannot hold.
    pub fn from_micros(micros: i64) -> Option<Self> {
        let first = days_before(1, 1)? * DAY;
        let end = days_before(9999, 12)? * DAY + 31 * DAY;
        (first..end).contains(&micros).then_some(Self(micros))
    }

    pub fn micros(self) -> i64 {
        self.0
    }

    /// Same rule as `isUtcInstant` in web/src/requests/requestContract.ts.
    pub fn parse(text: &str) -> Option<Self> {
        let body = text.strip_suffix('Z')?.as_bytes();
        let (head, fraction) = body.split_at_checked(19)?;
        for (at, mark) in [(4, b'-'), (7, b'-'), (10, b'T'), (13, b':'), (16, b':')] {
            if head[at] != mark {
                return None;
            }
        }
        let year = digits(&head[0..4])?;
        let month = digits(&head[5..7])?;
        let day = digits(&head[8..10])?;
        let hour = digits(&head[11..13])?;
        let minute = digits(&head[14..16])?;
        let second = digits(&head[17..19])?;
        if day < 1 || day > month_length(year, month)? || hour > 23 || minute > 59 || second > 59 {
            return None;
        }
        let micros = match fraction {
            [] => 0,
            [b'.', rest @ ..] if (1..=6).contains(&rest.len()) => {
                digits(rest)? * 10_i64.pow(6 - rest.len() as u32)
            }
            _ => return None,
        };
        let days = days_before(year, month)? + day - 1;
        let seconds = (hour * 60 + minute) * 60 + second;
        Self::from_micros(days * DAY + seconds * 1_000_000 + micros)
    }
}

fn digits(text: &[u8]) -> Option<i64> {
    text.iter().try_fold(0, |sum, b| {
        b.is_ascii_digit().then(|| sum * 10 + i64::from(b - b'0'))
    })
}

fn leap(year: i64) -> bool {
    year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)
}

fn month_length(year: i64, month: i64) -> Option<i64> {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => Some(31),
        4 | 6 | 9 | 11 => Some(30),
        2 => Some(if leap(year) { 29 } else { 28 }),
        _ => None,
    }
}

/// Days from 1970-01-01 to the first day of this month.
fn days_before(year: i64, month: i64) -> Option<i64> {
    let past = year - 1;
    let mut days = past * 365 + past / 4 - past / 100 + past / 400 - 719_162;
    for earlier in 1..month {
        days += month_length(year, earlier)?;
    }
    Some(days)
}

impl fmt::Display for Instant {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let mut day = self.0.div_euclid(DAY);
        let micros = self.0.rem_euclid(DAY);
        // The guess is at most one year off.
        let mut year = 1970 + day * 400 / 146_097;
        while days_before(year, 1).is_some_and(|start| start > day) {
            year -= 1;
        }
        while days_before(year + 1, 1).is_some_and(|start| start <= day) {
            year += 1;
        }
        day -= days_before(year, 1).unwrap_or(day);
        let mut month = 1;
        while let Some(length) = month_length(year, month).filter(|length| *length <= day) {
            day -= length;
            month += 1;
        }
        let seconds = micros / 1_000_000;
        write!(
            f,
            "{year:04}-{month:02}-{:02}T{:02}:{:02}:{:02}",
            day + 1,
            seconds / 3600,
            seconds / 60 % 60,
            seconds % 60
        )?;
        match micros % 1_000_000 {
            0 => f.write_str("Z"),
            rest if rest % 1000 == 0 => write!(f, ".{:03}Z", rest / 1000),
            rest => write!(f, ".{rest:06}Z"),
        }
    }
}

impl Serialize for Instant {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}

impl<'de> Deserialize<'de> for Instant {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Text;
        impl de::Visitor<'_> for Text {
            type Value = Instant;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("a UTC time")
            }
            fn visit_str<E: de::Error>(self, text: &str) -> Result<Instant, E> {
                Instant::parse(text).ok_or_else(|| E::custom("not a UTC time"))
            }
        }
        deserializer.deserialize_str(Text)
    }
}
