//! Plain HTTP to a numeric loopback address only. No DNS, proxy, redirects or keys.
use std::net::{Ipv4Addr, SocketAddr};
use std::time::Duration;

use http_body_util::{BodyExt, Full, Limited};
use hyper::body::Bytes;
use hyper::client::conn::http1;
use hyper_util::rt::TokioIo;
use serde::Deserialize;
use serde_json::json;
use tokio::net::TcpStream;
use tokio::time::timeout;

use crate::{Backend, Error, Pending, Request};

pub struct Config {
    pub address: SocketAddr,
    pub model: String,
}

impl Config {
    pub fn new(model: impl Into<String>) -> Self {
        Self {
            address: (Ipv4Addr::LOCALHOST, 11434).into(),
            model: model.into(),
        }
    }
}

pub struct Local(Config);

#[derive(Deserialize)]
struct Tags {
    models: Vec<Tag>,
}

#[derive(Deserialize)]
struct Tag {
    name: String,
    remote_model: Option<String>,
    remote_host: Option<String>,
}

#[derive(Deserialize)]
struct Chat {
    message: Message,
    done: bool,
    done_reason: Option<String>,
}

#[derive(Deserialize)]
struct Message {
    content: String,
}

impl Local {
    /// Verify the model before accepting a question. Never pull a missing model.
    pub async fn connect(config: Config) -> Result<Self, Error> {
        if !config.address.ip().is_loopback() {
            return Err(Error::BackendMissing);
        }
        let name = config.model.to_ascii_lowercase();
        if name.is_empty()
            || name.len() > 200
            || name.contains("cloud")
            || !name
                .bytes()
                .all(|c| c.is_ascii_alphanumeric() || b"._-:/".contains(&c))
        {
            return Err(Error::ModelMissing);
        }
        let local = Self(config);
        let tags = timeout(Duration::from_secs(5), local.http("/api/tags", None))
            .await
            .map_err(|_| Error::Timeout)??;
        let tags: Tags = serde_json::from_slice(&tags).map_err(|_| Error::BadReply)?;
        let requested = &local.0.model;
        if !tags.models.iter().any(|m| {
            (m.name == *requested || m.name.strip_suffix(":latest") == Some(requested))
                && m.remote_host.is_none()
                && m.remote_model.is_none()
        }) {
            return Err(Error::ModelMissing);
        }
        Ok(local)
    }

    async fn http(&self, path: &str, body: Option<String>) -> Result<Bytes, Error> {
        let address = self.0.address;
        let stream = TcpStream::connect(address)
            .await
            .map_err(|_| Error::BackendMissing)?;
        let (mut sender, connection) = http1::handshake(TokioIo::new(stream))
            .await
            .map_err(|_| Error::BackendMissing)?;
        let request = hyper::Request::builder()
            .method(if body.is_some() { "POST" } else { "GET" })
            .uri(path)
            .header("Host", address.to_string())
            .header("Content-Type", "application/json")
            .body(Full::new(Bytes::from(body.unwrap_or_default())))
            .map_err(|_| Error::BadReply)?;
        let exchange = async {
            let response = sender
                .send_request(request)
                .await
                .map_err(|_| Error::BackendMissing)?;
            if !response.status().is_success() {
                return Err(Error::BackendMissing);
            }
            let body = Limited::new(response.into_body(), 1024 * 1024);
            Ok(body
                .collect()
                .await
                .map_err(|_| Error::BadReply)?
                .to_bytes())
        };
        // Drive HTTP in this same future. Dropping it closes even a stalled socket.
        tokio::pin!(exchange);
        tokio::select! {
            result = &mut exchange => result,
            _ = connection => exchange.await,
        }
    }
}

impl Backend for Local {
    fn requires_extract(&self) -> bool {
        true
    }

    fn complete(&self, request: Request) -> Pending<'_, String> {
        Box::pin(async move {
            let body = json!({
                "model": self.0.model,
                "messages": [
                    {"role":"system", "content":request.system},
                    {"role":"user", "content":request.input}
                ],
                "stream":false, "format":request.format, "think":false,
                "options":{"temperature":0, "num_predict":2048}
            });
            let bytes = self.http("/api/chat", Some(body.to_string())).await?;
            let chat: Chat = serde_json::from_slice(&bytes).map_err(|_| Error::BadReply)?;
            if !chat.done || chat.done_reason.as_deref() == Some("length") {
                return Err(Error::BadReply);
            }
            Ok(chat.message.content)
        })
    }
}
