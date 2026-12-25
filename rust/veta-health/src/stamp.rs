//! Moments with their own offset. A day is a count of days since 1970-01-01 on the local calendar.
use jiff::Timestamp;
use jiff::civil::Date;
use jiff::tz::{Offset, TimeZone, TimeZoneDatabase};

pub const DAY: i64 = 86_400;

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
            b[from..to].iter().try_fold(0i16, |sum, c| {
                c.is_ascii_digit().then(|| sum * 10 + i16::from(c - b'0'))
            })
        };
        let small = |from, to| i8::try_from(num(from, to)?).ok();
        let date = Date::new(num(0, 4)?, small(5, 7)?, small(8, 10)?).ok()?;
        let midnight = Offset::UTC.to_timestamp(date.to_datetime(jiff::civil::Time::midnight()));
        let midnight = midnight.ok()?.as_second();
        let num = |from, to| num(from, to).map(i32::from);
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
        let local = midnight + i64::from(hour * 3600 + minute * 60 + second);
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
        let at = Timestamp::from_second(self.at).ok()?;
        if self.offset == 0 {
            return Some(at.to_string());
        }
        let offset = Offset::from_seconds(self.offset * 60).ok()?;
        Some(at.display_with_offset(offset).to_string())
    }

    /// The same moment on the clocks of `zone`.
    pub fn moved(self, zone: &TimeZone) -> Self {
        let there = Timestamp::from_second(self.at).map(|at| zone.to_offset(at).seconds() / 60);
        let offset = there.unwrap_or(self.offset);
        Self { offset, ..self }
    }
}

/// `YYYY-MM-DD`
pub fn iso(day: i32) -> String {
    match Timestamp::from_second(i64::from(day) * DAY) {
        Ok(at) => Offset::UTC.to_datetime(at).date().to_string(),
        Err(_) => "0000-00-00".to_string(),
    }
}

/// A zone by its name, `Europe/Berlin`, from the list that is built in. No file is read.
pub fn zone(name: &str) -> Option<TimeZone> {
    TimeZoneDatabase::bundled().get(name).ok()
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
    fn a_zone_knows_its_summer_time() {
        let zone = zone("America/New_York").unwrap();
        for (text, offset) in [
            ("2026-03-08 06:59:59 +0000", -300),
            ("2026-03-08 07:00:00 +0000", -240),
        ] {
            assert_eq!(Stamp::parse(text).unwrap().moved(&zone).offset, offset);
        }
        for bad in ["", "Made/Up", "../../etc/passwd"] {
            assert!(super::zone(bad).is_none());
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
