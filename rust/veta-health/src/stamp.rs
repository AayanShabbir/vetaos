//! Moments with their own offset. A day is a count of days since 1970-01-01 on the local calendar.
use time::format_description::well_known::Rfc3339;
use time::{Date, Month, OffsetDateTime, UtcOffset};

pub const DAY: i64 = 86_400;
const JULIAN_1970: i32 = 2_440_588;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Stamp {
    /// Seconds since 1970 in UTC.
    pub at: i64,
    /// Minutes east of UTC, as written in the export.
    pub offset: i32,
}

impl Stamp {
    /// `2026-03-08 01:59:59 -0500`, the only form the Health app writes.
    pub fn parse(text: &str) -> Option<Self> {
        let b = text.as_bytes();
        let marks = [(4, b'-'), (7, b'-'), (10, b' '), (13, b':'), (16, b':')];
        if b.len() != 25 || b[19] != b' ' || marks.iter().any(|&(i, mark)| b[i] != mark) {
            return None;
        }
        let num = |from: usize, to: usize| {
            b[from..to].iter().try_fold(0i32, |sum, c| {
                c.is_ascii_digit().then(|| sum * 10 + i32::from(c - b'0'))
            })
        };
        let month = Month::try_from(u8::try_from(num(5, 7)?).ok()?).ok()?;
        let date = Date::from_calendar_date(num(0, 4)?, month, u8::try_from(num(8, 10)?).ok()?);
        let day = date.ok()?.to_julian_day() - JULIAN_1970;
        let (hour, minute, second) = (num(11, 13)?, num(14, 16)?, num(17, 19)?);
        let (off_hour, off_minute) = (num(21, 23)?, num(23, 25)?);
        if hour > 23 || minute > 59 || second > 60 || off_hour > 15 || off_minute > 59 {
            return None;
        }
        let offset = match b[20] {
            b'+' => off_hour * 60 + off_minute,
            b'-' => -(off_hour * 60 + off_minute),
            _ => return None,
        };
        let local = i64::from(day) * DAY + i64::from(hour * 3600 + minute * 60 + second);
        Some(Self {
            at: local - i64::from(offset) * 60,
            offset,
        })
    }

    fn local(self) -> i64 {
        self.at + i64::from(self.offset) * 60
    }

    pub fn day(self) -> i32 {
        i32::try_from(self.local().div_euclid(DAY)).unwrap_or(i32::MAX)
    }

    pub fn hour(self) -> i64 {
        self.local().rem_euclid(DAY) / 3600
    }

    pub fn rfc3339(self) -> Option<String> {
        let offset = UtcOffset::from_whole_seconds(self.offset * 60).ok()?;
        let at = OffsetDateTime::from_unix_timestamp(self.at).ok()?;
        at.checked_to_offset(offset)?.format(&Rfc3339).ok()
    }
}

/// `YYYY-MM-DD`
pub fn iso(day: i32) -> String {
    match Date::from_julian_day(day.saturating_add(JULIAN_1970)) {
        Ok(date) => date.to_string(),
        Err(_) => "0000-00-00".to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_only_the_form_of_the_health_app() {
        let stamp = Stamp::parse("2026-03-08 01:59:59 -0500").unwrap();
        assert_eq!(stamp.at, 1_772_953_199);
        assert_eq!((iso(stamp.day()), stamp.hour()), ("2026-03-08".into(), 1));
        assert_eq!(stamp.rfc3339().unwrap(), "2026-03-08T01:59:59-05:00");
        for bad in [
            "",
            "2026-02-30 01:00:00 +0000",
            "2026-13-01 01:00:00 +0000",
            "2026-01-01 24:00:00 +0000",
            "2026-01-01T01:00:00 +0000",
            "2026-01-01 01:00:00 00000",
            "2026-01-01 01:00:00 +9900",
            "2026-01-01 01:00:00",
            "2026-01-0é 01:00:00 +000",
        ] {
            assert_eq!(Stamp::parse(bad), None, "{bad}");
        }
    }

    #[test]
    fn the_day_is_the_one_on_the_clock_there() {
        // The same moment, seen from three places.
        for (text, day) in [
            ("2026-01-02 00:30:00 +0900", "2026-01-02"),
            ("2026-01-01 15:30:00 +0000", "2026-01-01"),
            ("2026-01-01 21:15:00 +0545", "2026-01-01"),
        ] {
            let stamp = Stamp::parse(text).unwrap();
            assert_eq!(stamp.at, 1_767_281_400);
            assert_eq!(iso(stamp.day()), day);
        }
    }
}
