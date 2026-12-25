//! Streams `export.xml` and hands over only what is on the allow-list.
//!
//! Of everything else the element name (and for a `Record` its type) is looked at and nothing more:
//! no attribute of `Me`, clinical records, medications or any other type is read.
use std::borrow::Cow;
use std::io::{Cursor, Read};

use quick_xml::events::{BytesStart, Event};
use quick_xml::reader::Reader;
use quick_xml::{Error as XmlError, XmlVersion};
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::file::Meter;
use crate::signal::{self, Day, Signal};
use crate::stamp::{self, DAY, Stamp};
use crate::{Error, Place};

/// The type list at the top of a real export has about 10 KB.
const MAX_TOP: usize = 1024 * 1024;
const MAX_DEPTH: usize = 32;
const ROOT: &[u8] = b"<HealthData";

/// What was left out. One number for all unused types on purpose: which types a person has is private too.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(rename = "HealthSkipped"))]
pub struct Skipped {
    /// Elements that this program does not use.
    pub not_used: u64,
    /// Wanted, but with an unknown unit, date or value.
    pub unreadable: u64,
    /// Wanted, but outside of what is possible.
    pub implausible: u64,
}

pub struct Sample {
    pub signal: &'static Signal,
    pub start: Stamp,
    pub end: Stamp,
    pub clock: Clock,
    pub source: Source,
    pub value: f64,
}

pub struct Workout {
    pub start: Stamp,
    pub end: Stamp,
    pub clock: Clock,
    pub source: Source,
    pub kind: String,
    pub minutes: f64,
    pub kcal: Option<f64>,
    pub avg_hr: Option<f64>,
}

pub enum Item {
    Exported(Stamp),
    Sample(Sample),
    Workout(Workout),
}

/// Whose clock the offset of a record is from.
///
/// The Health app writes every date with the offset the phone has at the time of the export, also for a day
/// in another country or on the other side of a clock change. Only some records, sleep above all, name their zone.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Clock {
    /// The offset of the export: nothing is known about this record.
    Export,
    /// Another offset than the export's, so it was written for this record.
    Written,
    /// The record names its zone, and the offset is the one of that zone.
    Named(String),
}

/// The source's name often holds the person's name, so only a hash of it is kept.
#[derive(Clone, Copy, Debug)]
pub struct Source {
    pub id: i64,
    /// `TYPED` or 0 to 4. Lower wins where two sources cover the same time.
    pub rank: i64,
}

/// What a person typed in comes first, as in the Health app.
const TYPED: i64 = -1;

impl Source {
    fn new(name: &str, device: Option<&str>) -> Self {
        let low = name.to_ascii_lowercase();
        let made_by = |word: &str| match device {
            Some(device) => ["model:", "hardware:", "name:Apple "]
                .iter()
                .any(|key| device.contains(&format!("{key}{word}"))),
            None => low.contains(&word.to_ascii_lowercase()),
        };
        // An app can write in the name of the Watch it runs on: the Watch's own records come first.
        let rank = if made_by("Watch") {
            i64::from(!low.contains("watch"))
        } else if made_by("iPhone") {
            2 + i64::from(!low.contains("iphone"))
        } else {
            4
        };
        let mut id = [0; 8];
        id.copy_from_slice(&Sha256::digest(name)[..8]);
        Self {
            id: i64::from_be_bytes(id),
            rank,
        }
    }
}

pub fn read<R: Read>(
    mut xml: Meter<R>,
    take: &mut dyn FnMut(Item) -> Result<(), Error>,
) -> Result<Skipped, Error> {
    let top = skip_top(&mut xml)?;
    let mut xml = Reader::from_reader(Cursor::new(top).chain(xml));
    let mut skipped = Skipped::default();
    // The record that is open: more about it can be in elements inside.
    let mut pending: Option<Item> = None;
    // The list at the top puts the date of the export before all records.
    let mut home: Option<i32> = None;
    let mut depth = 0;
    let mut done = false;
    let mut buf = Vec::new();
    loop {
        buf.clear();
        let at = xml.get_mut().get_mut().1.next_piece();
        let broken = |what| Error::Broken { what, at: Some(at) };
        let event = match xml.read_event_into(&mut buf) {
            Ok(event) => event,
            Err(err) => {
                let fault = xml.get_mut().get_mut().1.fault();
                return Err(fault.unwrap_or_else(|| broken(say(&err))));
            }
        };
        let (tag, open) = match &event {
            Event::Start(tag) => (tag, true),
            Event::Empty(tag) => (tag, false),
            Event::End(_) => {
                depth -= 1;
                if depth == 1
                    && let Some(item) = pending.take()
                {
                    take(item)?;
                }
                done = depth == 0;
                continue;
            }
            Event::Eof if done => return Ok(skipped),
            Event::Eof => return Err(broken("the file ends too early")),
            // The list at the top is skipped unread, so no entity is ever defined.
            Event::DocType(_) => return Err(broken("a type list in the middle of the data")),
            Event::Decl(_) => return Err(broken("a second start of a file")),
            Event::GeneralRef(name) => {
                let known = ["amp", "lt", "gt", "apos", "quot"];
                if name.is_char_ref() || known.contains(&&*name.xml10_content()) {
                    continue;
                }
                return Err(broken(ENTITY));
            }
            Event::Text(text) if done && !text.trim_ascii().is_empty() => {
                return Err(broken("something follows the end of the data"));
            }
            _ => continue,
        };
        if done {
            return Err(broken("something follows the end of the data"));
        }
        if depth >= MAX_DEPTH {
            return Err(broken("too many elements inside each other"));
        }
        let item = match (depth, tag.name().as_ref()) {
            (0, _) => {
                done = !open;
                None
            }
            (1, "ExportDate") => {
                let [value] = attributes(tag, ["value"], at)?;
                let stamp = value.as_deref().and_then(Stamp::parse);
                home = stamp.map(|stamp| stamp.offset).or(home);
                stamp.map(Item::Exported)
            }
            (1, "Record") => skipped.or_count(record(tag, home, at)?.map(Item::Sample)),
            (1, "Workout") => skipped.or_count(start_workout(tag, home, at)?.map(Item::Workout)),
            (2, "WorkoutStatistics") => {
                if let Some(Item::Workout(workout)) = &mut pending {
                    add_statistics(workout, tag, at)?;
                }
                None
            }
            (2, "MetadataEntry") => {
                match &mut pending {
                    Some(Item::Sample(Sample {
                        start,
                        end,
                        clock,
                        source,
                        ..
                    }))
                    | Some(Item::Workout(Workout {
                        start,
                        end,
                        clock,
                        source,
                        ..
                    })) => add_metadata([start, end], clock, source, tag, at)?,
                    _ => {}
                }
                None
            }
            (1, _) => skipped.or_count(Err(Skip::NotUsed)),
            _ => None,
        };
        match item {
            Some(item) if open => pending = Some(item),
            Some(item) => take(item)?,
            None => {}
        }
        if open {
            depth += 1;
        }
    }
}

const ENTITY: &str = "an entity that is not allowed";

enum Skip {
    NotUsed,
    Unreadable,
    Implausible,
}

impl Skipped {
    fn or_count(&mut self, item: Result<Item, Skip>) -> Option<Item> {
        match item {
            Ok(item) => return Some(item),
            Err(Skip::NotUsed) => self.not_used += 1,
            Err(Skip::Unreadable) => self.unreadable += 1,
            Err(Skip::Implausible) => self.implausible += 1,
        }
        None
    }
}

/// Passes over everything before the data, unread: exports of iOS 16 have a type list that is itself broken.
fn skip_top<R: Read>(xml: &mut Meter<R>) -> Result<Vec<u8>, Error> {
    let mut seen = Vec::new();
    let mut comment = false;
    let mut byte = [0];
    while seen.len() < MAX_TOP {
        xml.next_piece();
        match xml.read(&mut byte) {
            Ok(0) => break,
            Ok(_) => seen.push(byte[0]),
            Err(err) if err.kind() == std::io::ErrorKind::Interrupted => {}
            Err(err) => return Err(xml.fault().unwrap_or(Error::Io(err))),
        }
        if comment {
            comment = !seen.ends_with(b"-->");
        } else if seen.ends_with(b"<!--") {
            comment = true;
        } else if matches!(byte[0], b' ' | b'\t' | b'\r' | b'\n' | b'>' | b'/')
            && seen[..seen.len() - 1].ends_with(ROOT)
        {
            return Ok(seen.split_off(seen.len() - 1 - ROOT.len()));
        }
    }
    Err(Error::NotHealth("the start of the health data is missing"))
}

/// The values of the named attributes. Nothing else in the tag is looked at.
fn attributes<'a, const N: usize>(
    tag: &'a BytesStart<'_>,
    names: [&str; N],
    at: Place,
) -> Result<[Option<Cow<'a, str>>; N], Error> {
    let broken = |what| Error::Broken { what, at: Some(at) };
    let mut found = [const { None }; N];
    // Without the check for repeats: exports of iOS 16.0 and 16.1 have them, see `span`.
    for attribute in tag.attributes().with_checks(false) {
        let attribute = attribute.map_err(|_| broken("an attribute is written wrongly"))?;
        let name = attribute.key.as_ref();
        let free = (0..N).find(|&i| names[i] == name && found[i].is_none());
        if let Some(i) = free {
            let value = attribute.normalized_value(XmlVersion::Implicit1_0);
            found[i] = Some(value.map_err(|_| broken(ENTITY))?);
        }
    }
    Ok(found)
}

/// iOS 16.0 and 16.1 wrote `startDate` twice and meant `endDate` by the second one.
fn span(start: Option<&str>, again: Option<&str>, end: Option<&str>) -> Option<(Stamp, Stamp)> {
    let start = Stamp::parse(start?)?;
    let end = Stamp::parse(end.or(again)?)?;
    (start.at <= end.at).then_some((start, end))
}

fn clock(start: Stamp, end: Stamp, home: Option<i32>) -> Clock {
    if home == Some(start.offset) && start.offset == end.offset {
        Clock::Export
    } else {
        Clock::Written
    }
}

/// The two entries that matter for the numbers. Of any other only the name is looked at.
fn add_metadata(
    times: [&mut Stamp; 2],
    clock: &mut Clock,
    source: &mut Source,
    tag: &BytesStart<'_>,
    at: Place,
) -> Result<(), Error> {
    let [key] = attributes(tag, ["key"], at)?;
    match key.as_deref() {
        Some("HKWasUserEntered") => {
            let [value] = attributes(tag, ["value"], at)?;
            if value.as_deref() == Some("1") {
                source.rank = TYPED;
            }
        }
        Some("HKTimeZone") => {
            let [name] = attributes(tag, ["value"], at)?;
            let name = name.unwrap_or_default();
            if let Some(zone) = stamp::zone(&name) {
                for time in times {
                    *time = time.moved(&zone);
                }
                *clock = Clock::Named(name.into_owned());
            }
        }
        _ => {}
    }
    Ok(())
}

fn record(
    tag: &BytesStart<'_>,
    home: Option<i32>,
    at: Place,
) -> Result<Result<Sample, Skip>, Error> {
    let [kind] = attributes(tag, ["type"], at)?;
    let Some(signal) = kind.as_deref().and_then(Signal::find) else {
        return Ok(Err(Skip::NotUsed));
    };
    let names = [
        "value",
        "unit",
        "sourceName",
        "device",
        "startDate",
        "startDate",
        "endDate",
    ];
    let [value, unit, source, device, start, again, end] = attributes(tag, names, at)?;
    let Some((start, end)) = span(start.as_deref(), again.as_deref(), end.as_deref()) else {
        return Ok(Err(Skip::Unreadable));
    };
    let value = value.as_deref().unwrap_or_default();
    let value = if signal.day == Day::Sleep {
        match value.strip_prefix("HKCategoryValueSleepAnalysis") {
            Some("InBed") => return Ok(Err(Skip::NotUsed)),
            Some("Awake") => Some(signal::AWAKE),
            Some("Asleep" | "AsleepUnspecified") => Some(signal::ASLEEP),
            Some("AsleepCore") => Some(signal::CORE),
            Some("AsleepDeep") => Some(signal::DEEP),
            Some("AsleepREM") => Some(signal::REM),
            _ => None,
        }
    } else {
        number(value).and_then(|v| signal.convert(v, unit.as_deref().unwrap_or_default()))
    };
    let Some(value) = value else {
        return Ok(Err(Skip::Unreadable));
    };
    let (low, high) = signal.plausible;
    // A total over more than a day cannot be given to one day.
    let long = matches!(signal.day, Day::Sum | Day::Sleep) && end.at - start.at > DAY;
    if !(low..=high).contains(&value) || long {
        return Ok(Err(Skip::Implausible));
    }
    Ok(Ok(Sample {
        signal,
        start,
        end,
        clock: clock(start, end, home),
        source: Source::new(source.as_deref().unwrap_or_default(), device.as_deref()),
        value,
    }))
}

fn start_workout(
    tag: &BytesStart<'_>,
    home: Option<i32>,
    at: Place,
) -> Result<Result<Workout, Skip>, Error> {
    let names = [
        "workoutActivityType",
        "duration",
        "durationUnit",
        "totalEnergyBurned",
        "totalEnergyBurnedUnit",
        "sourceName",
        "device",
        "startDate",
        "startDate",
        "endDate",
    ];
    let [
        kind,
        long,
        long_unit,
        kcal,
        kcal_unit,
        source,
        device,
        start,
        again,
        end,
    ] = attributes(tag, names, at)?;
    let Some((start, end)) = span(start.as_deref(), again.as_deref(), end.as_deref()) else {
        return Ok(Err(Skip::Unreadable));
    };
    let whole = (end.at - start.at) as f64 / 60.0;
    if whole > 2880.0 {
        return Ok(Err(Skip::Implausible));
    }
    // The stated duration leaves pauses out.
    let minutes = pair(long, long_unit, signal::minutes)
        .filter(|minutes| (0.0..=whole + 1.0).contains(minutes))
        .unwrap_or(whole);
    Ok(Ok(Workout {
        start,
        end,
        clock: clock(start, end, home),
        source: Source::new(source.as_deref().unwrap_or_default(), device.as_deref()),
        kind: plain_kind(kind.as_deref().unwrap_or_default()),
        minutes,
        kcal: pair(kcal, kcal_unit, signal::energy).filter(is_kcal),
        avg_hr: None,
    }))
}

/// Since iOS 16 the numbers of a workout are in elements inside it.
fn add_statistics(workout: &mut Workout, tag: &BytesStart<'_>, at: Place) -> Result<(), Error> {
    let [kind] = attributes(tag, ["type"], at)?;
    match kind.as_deref() {
        Some("HKQuantityTypeIdentifierActiveEnergyBurned") => {
            let [sum, unit] = attributes(tag, ["sum", "unit"], at)?;
            let kcal = pair(sum, unit, signal::energy).filter(is_kcal);
            workout.kcal = kcal.or(workout.kcal);
        }
        Some("HKQuantityTypeIdentifierHeartRate") => {
            let [average, unit] = attributes(tag, ["average", "unit"], at)?;
            let rate = pair(average, unit, signal::per_minute);
            let rate = rate.filter(|rate| (20.0..=250.0).contains(rate));
            workout.avg_hr = rate.or(workout.avg_hr);
        }
        _ => {}
    }
    Ok(())
}

fn is_kcal(kcal: &f64) -> bool {
    (0.0..=20_000.0).contains(kcal)
}

fn number(text: &str) -> Option<f64> {
    text.trim().parse().ok().filter(|v: &f64| v.is_finite())
}

fn pair(
    value: Option<Cow<'_, str>>,
    unit: Option<Cow<'_, str>>,
    convert: fn(f64, &str) -> Option<f64>,
) -> Option<f64> {
    convert(number(&value?)?, &unit?)
}

/// `HKWorkoutActivityTypeTraditionalStrengthTraining` becomes `traditional strength training`.
fn plain_kind(kind: &str) -> String {
    let name = kind.strip_prefix("HKWorkoutActivityType").unwrap_or("");
    if name.is_empty() || name.len() > 64 || !name.bytes().all(|b| b.is_ascii_alphanumeric()) {
        return "other".to_string();
    }
    let mut plain = String::new();
    for letter in name.chars() {
        if letter.is_ascii_uppercase() && !plain.is_empty() {
            plain.push(' ');
        }
        plain.push(letter.to_ascii_lowercase());
    }
    plain
}

/// Fixed words: the parser's own text can quote the file.
fn say(err: &XmlError) -> &'static str {
    match err {
        XmlError::Syntax(_) => "the file ends in the middle of a tag",
        XmlError::IllFormed(_) => "an end tag does not fit its start tag",
        XmlError::Encoding(_) => "text that is not UTF-8",
        _ => "this is not correct XML",
    }
}
