//! Thin exports for the browser. Text in, text out; an error is thrown as a JavaScript `Error`.
use wasm_bindgen::prelude::*;

use crate::EventList;

/// A longer text is refused before it is copied in. Longer event lists come in pieces.
const MAX_TEXT: u32 = 32 * 1024 * 1024;

#[wasm_bindgen]
extern "C" {
    /// A string that is still on the JavaScript side.
    #[wasm_bindgen(typescript_type = "string")]
    pub type Text;
    #[wasm_bindgen(method, getter)]
    fn length(this: &Text) -> u32;
}

fn copy(text: &Text) -> Result<String, JsError> {
    if text.is_string() && text.length() > MAX_TEXT {
        return Err(JsError::new("bad input: the text is longer than 32 MB"));
    }
    text.as_string()
        .ok_or_else(|| JsError::new("bad input: not a string"))
}

/// `command` is one of the commands in the README.
#[wasm_bindgen]
pub fn answer(command: &str, input: &Text) -> Result<String, JsError> {
    Ok(crate::answer(command, &copy(input)?)?)
}

/// Events that stay in here between questions. Call `free()` when they are not needed any more.
#[wasm_bindgen]
#[derive(Default)]
pub struct Events(EventList);

#[wasm_bindgen]
impl Events {
    #[wasm_bindgen(constructor)]
    pub fn new() -> Self {
        Self::default()
    }

    /// Takes a JSON list of events and returns how many it holds now.
    pub fn add(&mut self, events: &Text) -> Result<usize, JsError> {
        self.0.add(&copy(events)?)?;
        Ok(self.0.len())
    }

    /// `autopsy`, `since` or `waterfall`, with the same input as `answer` but without `events`.
    pub fn answer(&self, command: &str, input: &Text) -> Result<String, JsError> {
        Ok(self.0.answer(command, &copy(input)?)?)
    }
}
