//! Thin exports for the browser. Text in, text out; an error is thrown as a JavaScript `Error`.
use wasm_bindgen::prelude::*;

use crate::json;

#[wasm_bindgen]
pub fn day(log: &str, at: &str) -> Result<String, JsError> {
    Ok(json::day(log, at)?)
}

#[wasm_bindgen]
pub fn history(log: &str, at: &str, weeks: u32) -> Result<String, JsError> {
    Ok(json::history(log, at, weeks)?)
}

#[wasm_bindgen]
pub fn preview(log: &str, plan: &str) -> Result<String, JsError> {
    Ok(json::preview(log, plan)?)
}

#[wasm_bindgen]
pub fn lifts() -> Result<String, JsError> {
    Ok(json::lifts()?)
}
