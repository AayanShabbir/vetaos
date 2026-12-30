//! HTTP client for the engine runner routes. Mirrors runner/veta_runner/engine.py.
use std::collections::BTreeMap;
use std::fmt;
use std::io::Read;
use std::time::Duration;

use serde_json::{Map, Value, json};

pub const MAX_BODY_BYTES: usize = 262144;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NetworkError(pub String);

impl fmt::Display for NetworkError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for NetworkError {}

pub fn encode_body(payload: &Value) -> Vec<u8> {
    serde_json::to_vec(payload).unwrap_or_else(|_| b"{}".to_vec())
}

/// Split one log line into chunks of at most `limit` UTF-8 bytes.
pub fn split_event_data(text: &str, limit: usize) -> Vec<String> {
    if text.is_empty() {
        return vec![String::new()];
    }
    let mut chunks = Vec::new();
    let mut current = String::new();
    let mut size = 0usize;
    for ch in text.chars() {
        let width = ch.len_utf8();
        if size + width > limit && !current.is_empty() {
            chunks.push(std::mem::take(&mut current));
            size = 0;
        }
        current.push(ch);
        size += width;
    }
    if !current.is_empty() {
        chunks.push(current);
    }
    chunks
}

/// Python's str(body)[:limit] on JSON values.
pub fn json_preview(value: &Value, limit: usize) -> String {
    let text = value.to_string();
    text.chars().take(limit).collect()
}

#[derive(Debug, Clone)]
pub struct EngineClient {
    base_url: String,
    token: String,
    agent: ureq::Agent,
}

pub type Answer = (u16, Value);

/// The engine routes the runner calls. Tests replace the HTTP client with a recording double.
pub trait EngineApi: Send + Sync {
    fn claim(
        &self,
        runner_id: &str,
        allow_child: bool,
        allow_lead: bool,
    ) -> Result<Answer, NetworkError>;
    fn heartbeat(
        &self,
        runner_id: &str,
        runs: &[(String, String)],
        accounts: Option<&BTreeMap<String, String>>,
    ) -> Result<Answer, NetworkError>;
    fn events(
        &self,
        run_id: &str,
        runner_id: &str,
        batch: &[(&str, &str)],
    ) -> Result<Answer, NetworkError>;
    fn finish(&self, run_id: &str, payload: &Value) -> Result<Answer, NetworkError>;
}

impl EngineClient {
    pub fn new(base_url: &str, token: &str, timeout_s: f64) -> Self {
        let config = ureq::Agent::config_builder()
            .proxy(None)
            .http_status_as_error(false)
            .timeout_global(Some(Duration::from_secs_f64(timeout_s)));
        EngineClient {
            base_url: base_url.trim_end_matches('/').to_string(),
            token: token.to_string(),
            agent: config.build().into(),
        }
    }

    fn post(&self, path: &str, payload: &Value) -> Result<Answer, NetworkError> {
        let body = encode_body(payload);
        let url = format!("{}{}", self.base_url, path);
        let response = self
            .agent
            .post(&url)
            .header("Authorization", format!("Bearer {}", self.token))
            .header("Content-Type", "application/json")
            .header("Content-Length", body.len().to_string())
            .send(&body[..])
            .map_err(|exc| NetworkError(format!("{exc}")))?;
        let status = response.status().as_u16();
        let mut reply = response;
        let mut raw = Vec::new();
        if reply.body_mut().as_reader().read_to_end(&mut raw).is_err() {
            raw.clear();
        }
        let text = String::from_utf8_lossy(&raw).into_owned();
        if status >= 400 {
            return Ok((status, Value::String(text.chars().take(500).collect())));
        }
        if text.is_empty() {
            return Ok((status, Value::Object(Map::new())));
        }
        match serde_json::from_str::<Value>(&text) {
            Ok(value) => Ok((status, value)),
            Err(_) => Ok((status, Value::String(text.chars().take(500).collect()))),
        }
    }

    pub fn claim(
        &self,
        runner_id: &str,
        allow_child: bool,
        allow_lead: bool,
    ) -> Result<Answer, NetworkError> {
        self.post(
            "/runner/v1/claim",
            &json!({
                "runner_id": runner_id,
                "allow_child": allow_child,
                "allow_lead": allow_lead,
            }),
        )
    }

    pub fn heartbeat(
        &self,
        runner_id: &str,
        runs: &[(String, String)],
        accounts: Option<&BTreeMap<String, String>>,
    ) -> Result<Answer, NetworkError> {
        let entries: Vec<Value> = runs
            .iter()
            .map(|(run_id, container)| json!({"run_id": run_id, "container": container}))
            .collect();
        let mut payload = Map::new();
        payload.insert("runner_id".into(), Value::String(runner_id.to_string()));
        payload.insert("runs".into(), Value::Array(entries));
        if let Some(accounts) = accounts {
            let mut map = Map::new();
            for (name, value) in accounts {
                map.insert(name.clone(), Value::String(value.clone()));
            }
            payload.insert("accounts".into(), Value::Object(map));
        }
        self.post("/runner/v1/heartbeat", &Value::Object(payload))
    }

    pub fn events(
        &self,
        run_id: &str,
        runner_id: &str,
        batch: &[(&str, &str)],
    ) -> Result<Answer, NetworkError> {
        let entries: Vec<Value> = batch
            .iter()
            .map(|(kind, data)| json!({"type": kind, "data": data}))
            .collect();
        self.post(
            &format!("/runner/v1/runs/{run_id}/events"),
            &json!({"runner_id": runner_id, "events": entries}),
        )
    }

    pub fn finish(&self, run_id: &str, payload: &Value) -> Result<Answer, NetworkError> {
        self.post(&format!("/runner/v1/runs/{run_id}/finish"), payload)
    }
}

impl EngineApi for EngineClient {
    fn claim(
        &self,
        runner_id: &str,
        allow_child: bool,
        allow_lead: bool,
    ) -> Result<Answer, NetworkError> {
        EngineClient::claim(self, runner_id, allow_child, allow_lead)
    }

    fn heartbeat(
        &self,
        runner_id: &str,
        runs: &[(String, String)],
        accounts: Option<&BTreeMap<String, String>>,
    ) -> Result<Answer, NetworkError> {
        EngineClient::heartbeat(self, runner_id, runs, accounts)
    }

    fn events(
        &self,
        run_id: &str,
        runner_id: &str,
        batch: &[(&str, &str)],
    ) -> Result<Answer, NetworkError> {
        EngineClient::events(self, run_id, runner_id, batch)
    }

    fn finish(&self, run_id: &str, payload: &Value) -> Result<Answer, NetworkError> {
        EngineClient::finish(self, run_id, payload)
    }
}
