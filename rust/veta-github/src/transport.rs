//! Two ways to GitHub. Both can only GET: there is no other call in this crate.
use std::ffi::OsString;
use std::process::Stdio;
use std::time::Duration;

use reqwest::{Url, header, redirect::Policy};
use tokio::io::AsyncReadExt;
use tokio::process::Command;

use crate::Error;

pub const MAX_BODY: usize = 10 * 1024 * 1024;
const MAX_HEAD: usize = 64 * 1024;
const GITHUB: &str = "https://api.github.com/";
const ACCEPT: &str = "application/vnd.github+json";
const API_VERSION: &str = "2022-11-28";

#[derive(Debug)]
pub struct Response {
    pub status: u16,
    /// Names in lower case.
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Response {
    pub fn header(&self, name: &str) -> Option<&str> {
        let found = self.headers.iter().find(|(key, _)| key == name)?;
        Some(&found.1)
    }
}

pub trait Transport: Send + Sync {
    const NAME: &'static str;
    /// Signed in, GitHub gives 5000 calls an hour and an unchanged answer is free. Otherwise 60, and it is not.
    const SIGNED_IN: bool;
    /// What GitHub's own paging links start with.
    fn base(&self) -> &str;
    /// `path` has no leading slash.
    fn get(
        &self,
        path: &str,
        etag: Option<&str>,
    ) -> impl Future<Output = Result<Response, Error>> + Send;
}

/// `gh api` as a child process. The token stays inside `gh`.
pub struct Gh {
    program: OsString,
}

impl Gh {
    pub fn new() -> Self {
        Self::at("gh")
    }

    pub fn at(program: impl Into<OsString>) -> Self {
        Self {
            program: program.into(),
        }
    }
}

impl Default for Gh {
    fn default() -> Self {
        Self::new()
    }
}

impl Transport for Gh {
    const NAME: &'static str = "gh";
    const SIGNED_IN: bool = true;

    fn base(&self) -> &str {
        GITHUB
    }

    async fn get(&self, path: &str, etag: Option<&str>) -> Result<Response, Error> {
        if !path.ends_with("/logs") {
            return self.run(path, etag, false).await;
        }
        // Logs have colours. A new gh refuses to print them without this flag, an old one does not know it.
        match self.run(path, etag, true).await {
            Err(Error::Unreachable) => self.run(path, etag, false).await,
            other => other,
        }
    }
}

impl Gh {
    async fn run(&self, path: &str, etag: Option<&str>, raw: bool) -> Result<Response, Error> {
        let mut command = Command::new(&self.program);
        command
            .args(["api", "--method", "GET", "--include"])
            .args(["--hostname", "github.com"])
            .args(["--header", &format!("Accept: {ACCEPT}")])
            .args(["--header", &format!("X-GitHub-Api-Version: {API_VERSION}")]);
        if raw {
            command.arg("--allow-escape-sequences");
        }
        if let Some(etag) = etag {
            command.args(["--header", &format!("If-None-Match: {etag}")]);
        }
        let mut child = command
            .arg(path)
            // These make gh print more than the answer.
            .env_remove("GH_DEBUG")
            .env_remove("DEBUG")
            .env_remove("GH_FORCE_TTY")
            .env_remove("CLICOLOR_FORCE")
            .env("GH_PROMPT_DISABLED", "1")
            .env("GH_NO_UPDATE_NOTIFIER", "1")
            .env("NO_COLOR", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            // Dropped, not read: it may name accounts and local paths.
            .stderr(Stdio::null())
            .kill_on_drop(true)
            .spawn()
            .map_err(|_| Error::NoGh)?;
        let stdout = child.stdout.take().ok_or(Error::NoGh)?;
        let limit = MAX_HEAD + MAX_BODY;
        let mut data = Vec::new();
        stdout
            .take(limit as u64 + 1)
            .read_to_end(&mut data)
            .await
            .map_err(|_| Error::Unreachable)?;
        if data.len() > limit {
            return Err(Error::TooLarge);
        }
        let exit = child.wait().await.map_err(|_| Error::Unreachable)?;
        let Some(response) = parse_answer(&data) else {
            return Err(if exit.code() == Some(4) {
                Error::SignIn
            } else {
                Error::Unreachable
            });
        };
        // gh also fails on 304 and on every error status, but a good answer with a failure was cut off.
        if response.status < 300 && !exit.success() {
            return Err(Error::Unreachable);
        }
        Ok(response)
    }
}

/// Reads what `gh api --include` prints: a status line, headers, an empty line and the body.
fn parse_answer(data: &[u8]) -> Option<Response> {
    let mut rest = data;
    let mut line = || {
        let end = rest.iter().position(|b| *b == b'\n')?;
        let (line, after) = rest.split_at(end);
        rest = &after[1..];
        Some(String::from_utf8_lossy(line).trim_end().to_string())
    };
    let first = line()?;
    let mut words = first.split_ascii_whitespace();
    let status = words
        .next()
        .filter(|w| w.starts_with("HTTP/"))
        .and_then(|_| words.next()?.parse().ok())?;
    let mut headers = Vec::new();
    loop {
        let line = line()?;
        if line.is_empty() {
            break;
        }
        if let Some((key, value)) = line.split_once(':') {
            headers.push((key.to_ascii_lowercase(), value.trim().to_string()));
        }
    }
    Some(Response {
        status,
        headers,
        body: rest.to_vec(),
    })
}

/// Plain HTTPS without sign-in: public repositories only.
pub struct Public {
    client: reqwest::Client,
    base: Url,
}

impl Public {
    pub fn new() -> Result<Self, Error> {
        Self::at(GITHUB)
    }

    /// Another address, for tests: https, or http on this machine.
    pub fn at(base: &str) -> Result<Self, Error> {
        let base = Url::parse(base).map_err(|_| Error::Unreachable)?;
        let local = matches!(base.host_str(), Some("127.0.0.1" | "[::1]"));
        if base.scheme() != "https" && !(base.scheme() == "http" && local) {
            return Err(Error::Unreachable);
        }
        let client = reqwest::Client::builder()
            .user_agent(concat!("veta-github/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(Duration::from_secs(10))
            // A renamed repository answers with a redirect. It may not lead anywhere else.
            .redirect(Policy::custom(|attempt| {
                let here = attempt.previous()[0].origin() == attempt.url().origin();
                if here && attempt.previous().len() <= 3 {
                    attempt.follow()
                } else {
                    attempt.stop()
                }
            }))
            .build()
            .map_err(|_| Error::Unreachable)?;
        Ok(Self { client, base })
    }
}

impl Transport for Public {
    const NAME: &'static str = "public";
    const SIGNED_IN: bool = false;

    fn base(&self) -> &str {
        self.base.as_str()
    }

    async fn get(&self, path: &str, etag: Option<&str>) -> Result<Response, Error> {
        let url = self.base.join(path).map_err(|_| Error::Malformed)?;
        let mut request = self
            .client
            .get(url)
            .header(header::ACCEPT, ACCEPT)
            .header("X-GitHub-Api-Version", API_VERSION);
        if let Some(etag) = etag {
            request = request.header(header::IF_NONE_MATCH, etag);
        }
        let mut answer = request.send().await.map_err(|_| Error::Unreachable)?;
        let headers = answer.headers().iter().filter_map(|(key, value)| {
            Some((key.as_str().to_string(), value.to_str().ok()?.to_string()))
        });
        let headers = headers.collect();
        let mut body = Vec::new();
        while let Some(chunk) = answer.chunk().await.map_err(|_| Error::Unreachable)? {
            if body.len() + chunk.len() > MAX_BODY {
                return Err(Error::TooLarge);
            }
            body.extend_from_slice(&chunk);
        }
        Ok(Response {
            status: answer.status().as_u16(),
            headers,
            body,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gh_answers_are_split_at_the_first_empty_line() {
        let raw = b"HTTP/2.0 200 OK\nEtag: W/\"a:b\"\r\nX-Two: 2\r\n\r\n[1]\r\n\r\n[2]";
        let got = parse_answer(raw).unwrap();
        assert_eq!(got.status, 200);
        assert_eq!(got.header("etag"), Some("W/\"a:b\""));
        assert_eq!(got.body, b"[1]\r\n\r\n[2]");
        for bad in [
            "",
            "gh: broken\n\n",
            "HTTP/2.0 200 OK\nEtag: x\n",
            "HTTP/2.0\n\n",
        ] {
            assert!(parse_answer(bad.as_bytes()).is_none(), "{bad:?}");
        }
    }

    #[test]
    fn plain_http_only_to_this_machine() {
        assert!(Public::at("http://127.0.0.1:1/").is_ok());
        assert!(Public::at("http://api.github.com/").is_err());
        assert!(Public::at("file:///etc/hosts").is_err());
    }
}
