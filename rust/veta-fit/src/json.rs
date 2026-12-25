//! The same functions with JSON text in and out. The browser build exports exactly these.
use serde::{Serialize, de::DeserializeOwned};
use time::{OffsetDateTime, serde::rfc3339};

use crate::{Error, LIFTS, Region, Set};

/// 100000 sets need about half of this. A longer text is refused before anything is read from it.
pub const MAX_TEXT: usize = 32 * 1024 * 1024;
pub(crate) const TOO_LONG: Error = Error::BadInput("the text is longer than 32 MB");

#[derive(serde::Deserialize)]
#[serde(transparent)]
struct At(#[serde(with = "rfc3339")] OffsetDateTime);

/// `log` is a [`crate::Log`], `at` a time such as `2026-12-25T18:00:00-05:00`. Returns a [`crate::Day`].
pub fn day(log: &str, at: &str) -> Result<String, Error> {
    write(&crate::day(&read(log)?, time(at)?)?)
}

/// Returns a list of [`crate::Week`], oldest first.
pub fn history(log: &str, at: &str, weeks: u32) -> Result<String, Error> {
    write(&crate::history(&read(log)?, time(at)?, weeks)?)
}

/// `plan` is a list of [`Set`]. Returns a [`crate::Preview`].
pub fn preview(log: &str, plan: &str) -> Result<String, Error> {
    write(&crate::preview(&read(log)?, &read::<Vec<Set>>(plan)?)?)
}

/// `region` is an id such as `glute_max`, `plan` a list of [`Set`] that can be empty.
/// Returns a [`crate::Overview`].
pub fn overview(log: &str, at: &str, region: &str, plan: &str) -> Result<String, Error> {
    let bad = Error::BadInput("there is no such region");
    let region = serde_json::from_value::<Region>(region.into()).map_err(|_| bad)?;
    let plan = read::<Vec<Set>>(plan)?;
    write(&crate::overview(&read(log)?, time(at)?, region, &plan)?)
}

/// The table: a list of [`crate::Lift`].
pub fn lifts() -> Result<String, Error> {
    write(&LIFTS.as_slice())
}

/// Drops the text of the serde error: it can quote the input.
fn read<T: DeserializeOwned>(text: &str) -> Result<T, Error> {
    if text.len() > MAX_TEXT {
        return Err(TOO_LONG);
    }
    serde_json::from_str(text).map_err(|err| Error::BadJson {
        line: err.line(),
        column: err.column(),
    })
}

fn time(text: &str) -> Result<OffsetDateTime, Error> {
    let bad = Error::BadInput("the time must look like 2026-12-25T18:00:00-05:00");
    serde_json::from_value::<At>(text.into())
        .map(|at| at.0)
        .map_err(|_| bad)
}

fn write<T: Serialize>(value: &T) -> Result<String, Error> {
    serde_json::to_string(value)
        .map_err(|_| Error::BadInput("a time cannot be written as RFC 3339"))
}
