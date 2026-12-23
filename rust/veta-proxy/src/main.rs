//! The proxy of one run: CONNECT to listed hosts on port 443, and the engine's agent routes.
//! Same rules as runner/proxy/proxy.py, and runner/tests_unit/test_d3_proxy.py runs against both.
//!
//! `GET` and `POST` on `/agent/v1/...` go to the one engine address in PROXY_ENGINE_URL, which the runner
//! sets. The path is not normalized: only a path that is already plain is accepted, so there is nothing
//! that the proxy and the engine could read differently. One request per connection. Everything else gets
//! HTTP 403. Nothing of a request is logged.

use std::io::{self, Read, Write};
use std::net::{Shutdown, SocketAddr, TcpListener, TcpStream, ToSocketAddrs};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, Instant};

#[path = "../../veta-webgate/src/address.rs"]
mod address;

const MAX_HEADER_BYTES: usize = 16384;
const MAX_BODY_BYTES: usize = 262_144; // the engine's own request limit
const MAX_ANSWER_BYTES: u64 = 8 * 1024 * 1024;
const ENGINE_TIMEOUT: Duration = Duration::from_secs(30);
const PEER_TIMEOUT: Duration = Duration::from_secs(10);
const IDLE_TUNNEL: Duration = Duration::from_secs(300);

struct Proxy {
    allowed: Vec<String>,
    /// The engine address without a trailing slash, and its host.
    engine: Option<(String, String)>,
}

fn normalize_host(host: &str) -> String {
    let host = host.trim().trim_matches(['[', ']']);
    host.trim_end_matches('.').to_ascii_lowercase()
}

fn parse_engine(url: &str) -> Result<Option<(String, String)>, String> {
    if url.is_empty() {
        return Ok(None);
    }
    let bad = || "PROXY_ENGINE_URL must be an http or https address".to_owned();
    let uri: ureq::http::Uri = url.parse().map_err(|_| bad())?;
    let host = uri
        .host()
        .filter(|_| matches!(uri.scheme_str(), Some("http" | "https")));
    let host = normalize_host(host.ok_or_else(bad)?);
    Ok(Some((url.trim_end_matches('/').to_owned(), host)))
}

/// Says "done", then swallows what the client still sends: closing on unread bytes would reset the
/// connection and lose the answer. Those bytes are never acted on.
fn answer(mut conn: &TcpStream, code: u16, content_type: Option<&[u8]>, body: &[u8]) {
    let reason = ureq::http::StatusCode::from_u16(code).ok();
    let reason = reason
        .and_then(|c| c.canonical_reason())
        .unwrap_or("Unknown");
    let mut message = format!("HTTP/1.1 {code} {reason}\r\n").into_bytes();
    if let Some(value) = content_type {
        message.extend_from_slice(b"Content-Type: ");
        message.extend_from_slice(value);
        message.extend_from_slice(b"\r\n");
    }
    let length = format!(
        "Content-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    message.extend_from_slice(length.as_bytes());
    message.extend_from_slice(body);
    if conn.write_all(&message).is_err() {
        return;
    }
    let _ = conn.shutdown(Shutdown::Write);
    let _ = conn.set_read_timeout(Some(Duration::from_secs(1)));
    let end = Instant::now() + Duration::from_secs(2);
    let mut sink = [0; 4096];
    while Instant::now() < end && matches!(conn.read(&mut sink), Ok(1..)) {}
}

fn refuse(conn: &TcpStream, code: u16) {
    answer(conn, code, None, b"");
}

fn find(data: &[u8], needle: &[u8]) -> Option<usize> {
    data.windows(needle.len()).position(|w| w == needle)
}

/// `(GET|POST) /agent/v1/<segment>... HTTP/1.x`: no dot, no percent, no backslash, no empty segment, no query.
fn request_line(line: &[u8]) -> Option<(&str, &str)> {
    let line = std::str::from_utf8(line).ok()?;
    let line = line
        .strip_suffix(" HTTP/1.1")
        .or_else(|| line.strip_suffix(" HTTP/1.0"))?;
    let (method, path) = line.split_once(' ')?;
    let plain = |s: &str| {
        !s.is_empty()
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    };
    let rest = path.strip_prefix("/agent/v1/")?;
    let known = matches!(method, "GET" | "POST") && rest.split('/').all(plain);
    known.then_some((method, path))
}

fn header_line(line: &[u8]) -> Option<(String, &[u8])> {
    let colon = line.iter().position(|&b| b == b':')?;
    let (name, value) = (&line[..colon], &line[colon + 1..]);
    let token = |b: &u8| b.is_ascii_alphanumeric() || b"!#$%&'*+.^_`|~-".contains(b);
    let text = |b: &u8| *b == b'\t' || (0x20..=0x7e).contains(b) || *b >= 0x80;
    if name.is_empty() || !name.iter().all(token) || !value.iter().all(text) {
        return None;
    }
    let name = String::from_utf8_lossy(name).to_ascii_lowercase();
    Some((name, value.trim_ascii()))
}

/// Forwards one request for /agent/v1/ to the engine, or refuses it.
fn relay(proxy: &Proxy, mut conn: &TcpStream, data: &[u8]) {
    let Some(end) = find(data, b"\r\n\r\n") else {
        return refuse(conn, 403);
    };
    let (head, mut body) = (&data[..end], data[end + 4..].to_vec());
    let mut lines = Vec::new();
    let mut rest = head;
    while let Some(at) = find(rest, b"\r\n") {
        lines.push(&rest[..at]);
        rest = &rest[at + 2..];
    }
    lines.push(rest);
    let line = request_line(lines[0]);
    let fields: Option<Vec<_>> = lines[1..].iter().map(|l| header_line(l)).collect();
    let (Some((base, _)), Some((method, path)), Some(fields)) = (&proxy.engine, line, fields)
    else {
        return refuse(conn, 403);
    };
    let values = |name: &str| -> Vec<&[u8]> {
        fields
            .iter()
            .filter(|(n, _)| n == name)
            .map(|(_, v)| *v)
            .collect()
    };
    let lengths = values("content-length");
    let authorization = values("authorization");
    let length = match lengths.as_slice() {
        [] => Some(0),
        [v] if (1..=7).contains(&v.len()) && v.iter().all(u8::is_ascii_digit) => {
            std::str::from_utf8(v)
                .ok()
                .and_then(|v| v.parse::<usize>().ok())
        }
        _ => None,
    };
    let Some(length) = length.filter(|&n| {
        n <= MAX_BODY_BYTES
            && values("transfer-encoding").is_empty()
            && authorization.len() <= 1
            && !(method == "GET" && n > 0)
    }) else {
        return refuse(conn, 403);
    };
    let mut chunk = [0; 16384];
    while body.len() < length {
        match conn.read(&mut chunk) {
            Ok(n @ 1..) => body.extend_from_slice(&chunk[..n]),
            _ => return,
        }
    }
    body.truncate(length); // anything after it is a second request, and is dropped

    let agent: ureq::Agent = ureq::Agent::config_builder()
        .proxy(None)
        .max_redirects(0)
        .max_redirects_will_error(false)
        .http_status_as_error(false)
        .timeout_global(Some(ENGINE_TIMEOUT))
        .build()
        .into();
    let url = format!("{base}{path}");
    let auth = authorization
        .first()
        .map(|v| ureq::http::HeaderValue::from_bytes(v));
    let auth = match auth.transpose() {
        Ok(auth) => auth,
        Err(_) => return refuse(conn, 403),
    };
    let sent = if method == "POST" {
        let mut request = agent.post(&url).header("content-type", "application/json");
        if let Some(auth) = auth {
            request = request.header("authorization", auth);
        }
        request.send(&body[..])
    } else {
        let mut request = agent.get(&url);
        if let Some(auth) = auth {
            request = request.header("authorization", auth);
        }
        request.call()
    };
    let Ok(mut response) = sent else {
        return refuse(conn, 502);
    };
    let status = response.status().as_u16();
    let content_type = response.headers().get("content-type").cloned();
    let mut bytes = Vec::new();
    let reader = response.body_mut().as_reader();
    let read = reader.take(MAX_ANSWER_BYTES + 1).read_to_end(&mut bytes);
    if read.is_err() || bytes.len() as u64 > MAX_ANSWER_BYTES {
        return refuse(conn, 502);
    }
    answer(
        conn,
        status,
        content_type.as_ref().map(|v| v.as_bytes()),
        &bytes,
    );
}

/// The addresses to try, or none. Only public IPv4 is used, and one private IPv4 address refuses the name.
fn resolve_public(host: &str) -> Vec<SocketAddr> {
    let Ok(found) = (host, 443).to_socket_addrs() else {
        return Vec::new();
    };
    let found: Vec<_> = found.filter(SocketAddr::is_ipv4).collect();
    if found.iter().all(|a| address::is_public(a.ip())) {
        found
    } else {
        Vec::new()
    }
}

/// Copies one direction until that side ends, or until neither side moved a byte for too long.
fn pipe(mut from: &TcpStream, mut to: &TcpStream, started: Instant, moved: &AtomicU64) {
    let mut chunk = [0; 16384];
    let _ = from.set_read_timeout(Some(IDLE_TUNNEL));
    loop {
        match from.read(&mut chunk) {
            Ok(n @ 1..) => {
                moved.store(started.elapsed().as_secs(), Ordering::Relaxed);
                if to.write_all(&chunk[..n]).is_err() {
                    break;
                }
            }
            Err(e)
                if matches!(
                    e.kind(),
                    io::ErrorKind::WouldBlock | io::ErrorKind::TimedOut
                ) =>
            {
                let idle = started.elapsed().as_secs() - moved.load(Ordering::Relaxed);
                if idle >= IDLE_TUNNEL.as_secs() {
                    break;
                }
            }
            _ => break,
        }
    }
    // ends the other direction too
    let _ = from.shutdown(Shutdown::Both);
    let _ = to.shutdown(Shutdown::Both);
}

fn tunnel(proxy: &Proxy, mut conn: &TcpStream, authority: &str) {
    let host = match authority.rsplit_once(':') {
        Some((host, "443")) if !host.is_empty() => normalize_host(host),
        _ => return refuse(conn, 403),
    };
    // the engine is reached only through the path rule above, never through a tunnel
    let engine = proxy
        .engine
        .as_ref()
        .is_some_and(|(_, engine)| *engine == host);
    if engine || !proxy.allowed.contains(&host) {
        return refuse(conn, 403);
    }
    let candidates = resolve_public(&host);
    if candidates.is_empty() {
        return refuse(conn, 403);
    }
    let connect = |a: &SocketAddr| TcpStream::connect_timeout(a, PEER_TIMEOUT).ok();
    let Some(upstream) = candidates.iter().find_map(connect) else {
        return refuse(conn, 502);
    };
    if conn
        .write_all(b"HTTP/1.1 200 Connection Established\r\n\r\n")
        .is_err()
    {
        return;
    }
    let (started, moved) = (Instant::now(), AtomicU64::new(0));
    std::thread::scope(|scope| {
        scope.spawn(|| pipe(&upstream, conn, started, &moved));
        pipe(conn, &upstream, started, &moved);
    });
}

fn handle(proxy: &Proxy, mut conn: TcpStream) {
    if conn.set_read_timeout(Some(PEER_TIMEOUT)).is_err() {
        return;
    }
    let mut data = Vec::new();
    let mut chunk = [0; 4096];
    // a bare blank line ends the read too: it is refused below instead of waited for
    while find(&data, b"\r\n\r\n").is_none()
        && find(&data, b"\n\n").is_none()
        && data.len() < MAX_HEADER_BYTES
    {
        match conn.read(&mut chunk) {
            Ok(0) => break,
            Ok(n) => data.extend_from_slice(&chunk[..n]),
            Err(_) => return,
        }
    }
    if data.is_empty() {
        return;
    }
    let first = &data[..find(&data, b"\r\n").unwrap_or(data.len())];
    let first = String::from_utf8_lossy(first).into_owned();
    let parts: Vec<&str> = first.split_whitespace().collect();
    match parts.as_slice() {
        [method, authority, _, ..] if method.eq_ignore_ascii_case("CONNECT") => {
            tunnel(proxy, &conn, authority)
        }
        _ if find(&data, b"\r\n\r\n").unwrap_or(data.len()) >= MAX_HEADER_BYTES => {
            refuse(&conn, 403)
        }
        _ => relay(proxy, &conn, &data),
    }
}

fn start() -> Result<(), String> {
    let env =
        |name: &str, default: &str| std::env::var(name).unwrap_or_else(|_| default.to_owned());
    let port: u16 = env("PROXY_PORT", "3128")
        .parse()
        .map_err(|_| "PROXY_PORT is no port")?;
    let allowed = env("PROXY_ALLOWED_HOSTS", "");
    let proxy = Arc::new(Proxy {
        allowed: (allowed.split(',').filter(|h| !h.trim().is_empty()))
            .map(normalize_host)
            .collect(),
        engine: parse_engine(&env("PROXY_ENGINE_URL", ""))?,
    });
    // PROXY_BIND is for the tests, which must not listen beyond this computer
    let listener = TcpListener::bind((env("PROXY_BIND", "0.0.0.0").as_str(), port))
        .map_err(|e| format!("cannot listen: {e}"))?;
    for conn in listener.incoming() {
        match conn {
            Ok(conn) => {
                let proxy = proxy.clone();
                // a thread that cannot start drops this connection, not the proxy
                let _ = std::thread::Builder::new().spawn(move || handle(&proxy, conn));
            }
            Err(_) => std::thread::sleep(Duration::from_millis(100)),
        }
    }
    Ok(())
}

fn main() {
    if let Err(message) = start() {
        eprintln!("veta-proxy: {message}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn private_addresses_are_not_public() {
        for address in [
            "10.0.0.1",
            "172.17.0.1",
            "169.254.169.254",
            "192.168.1.1",
            "127.0.0.1",
            "100.64.1.1",
            "224.0.0.1",
            "240.0.0.1",
            "0.0.0.0",
            "::1",
            "fc00::1",
        ] {
            assert!(!address::is_public(address.parse().unwrap()), "{address}");
        }
        assert!(address::is_public("93.184.216.34".parse().unwrap()));
        assert!(resolve_public("localhost").is_empty());
    }
}
