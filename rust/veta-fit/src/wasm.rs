//! Thin exports for the browser. Text in, text out; an error is thrown as a JavaScript `Error`.
use wasm_bindgen::prelude::*;

use crate::json;

#[wasm_bindgen]
extern "C" {
    /// A string that is still on the JavaScript side.
    #[wasm_bindgen(typescript_type = "string")]
    pub type Text;
    #[wasm_bindgen(method, getter)]
    fn length(this: &Text) -> u32;
}

/// Looks at the length first: copying a huge text in could already take the page down.
fn copy(text: &Text) -> Result<String, JsError> {
    if text.is_string() && text.length() as usize > json::MAX_TEXT {
        return Err(json::TOO_LONG.into());
    }
    text.as_string().ok_or_else(|| JsError::new("not a string"))
}

#[wasm_bindgen]
pub fn day(log: &Text, at: &Text) -> Result<String, JsError> {
    Ok(json::day(&copy(log)?, &copy(at)?)?)
}

#[wasm_bindgen]
pub fn history(log: &Text, at: &Text, weeks: u32) -> Result<String, JsError> {
    Ok(json::history(&copy(log)?, &copy(at)?, weeks)?)
}

#[wasm_bindgen]
pub fn preview(log: &Text, plan: &Text) -> Result<String, JsError> {
    Ok(json::preview(&copy(log)?, &copy(plan)?)?)
}

#[wasm_bindgen]
pub fn overview(log: &Text, at: &Text, region: &Text, plan: &Text) -> Result<String, JsError> {
    let (log, at) = (copy(log)?, copy(at)?);
    Ok(json::overview(&log, &at, &copy(region)?, &copy(plan)?)?)
}

#[wasm_bindgen]
pub fn lifts() -> Result<String, JsError> {
    Ok(json::lifts()?)
}
