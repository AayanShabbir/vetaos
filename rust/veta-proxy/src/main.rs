//! The proxy of one run: CONNECT to listed hosts on port 443, the engine's agent routes, and the
//! web gate's fetch and search routes. Same rules as runner/proxy/proxy.py; runner/tests_unit/test_d3_proxy.py
//! and runner/tests_unit/test_webgate_proxy.py run against both.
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
    /// The web gate as PROXY_WEBGATE_URL gives it.
    webgate: Option<Webgate>,
}

#[derive(Debug, PartialEq, Eq)]
struct Webgate {
    host: String,
    port: u16,
    base: String,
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

/// The port urlsplit reads from an authority: none when absent or empty, an error when bad.
fn port_of(authority: &str) -> Result<Option<u16>, ()> {
    let host_port = authority.rsplit_once('@').map_or(authority, |(_, hp)| hp);
    let port = if let Some(bracketed) = host_port.strip_prefix('[') {
        let (_, rest) = bracketed.split_once(']').ok_or(())?;
        match rest.split_once(':') {
            Some((_, port)) => Some(port),
            None if rest.is_empty() => None,
            None => return Err(()),
        }
    } else {
        host_port.split_once(':').map(|(_, port)| port)
    };
    let Some(port) = port else { return Ok(None) };
    if port.is_empty() {
        return Ok(None);
    }
    port.parse::<u16>().map(Some).map_err(|_| ())
}

/// `(lower host, port, base path)` of the gate as PROXY_WEBGATE_URL gives it, or None when empty.
fn parse_webgate(url: &str) -> Result<Option<Webgate>, String> {
    if url.is_empty() {
        return Ok(None);
    }
    let bad = || "PROXY_WEBGATE_URL must be an http address".to_owned();
    let uri: ureq::http::Uri = url.parse().map_err(|_| bad())?;
    let authority = uri.authority().ok_or_else(bad)?;
    if !matches!(uri.scheme_str(), Some(s) if s.eq_ignore_ascii_case("http"))
        || authority.as_str().contains('@')
    {
        return Err(bad());
    }
    let host = normalize_host(uri.host().ok_or_else(bad)?);
    let port = port_of(authority.as_str())
        .map_err(|_| bad())?
        .unwrap_or(80);
    Ok(Some(Webgate {
        host,
        port,
        base: uri.path().trim_end_matches('/').to_owned(),
    }))
}

/// `GET` or `HEAD`, a printable ASCII target, and HTTP/1.0 or 1.1.
fn gate_line(line: &[u8]) -> Option<(&str, &str)> {
    let line = std::str::from_utf8(line).ok()?;
    let line = line
        .strip_suffix(" HTTP/1.1")
        .or_else(|| line.strip_suffix(" HTTP/1.0"))?;
    let (method, raw) = line.split_once(' ')?;
    if !matches!(method, "GET" | "HEAD")
        || raw.is_empty()
        || !raw.bytes().all(|b| (0x21..=0x7e).contains(&b))
    {
        return None;
    }
    Some((method, raw))
}

/// `(method, path and query)` of an HTTP-proxy request for the gate's routes, or None.
fn gate_request<'a>(line: &'a [u8], webgate: Option<&Webgate>) -> Option<(&'a str, String)> {
    let webgate = webgate?;
    let (method, raw) = gate_line(line)?;
    if let Some((_, fragment)) = raw.split_once('#')
        && !fragment.is_empty()
    {
        return None;
    }
    let uri: ureq::http::Uri = raw.parse().ok()?;
    let authority = uri.authority()?;
    if !matches!(uri.scheme_str(), Some(s) if s.eq_ignore_ascii_case("http"))
        || authority.as_str().contains('@')
        || normalize_host(uri.host()?) != webgate.host
        || port_of(authority.as_str()).ok()?.unwrap_or(80) != webgate.port
    {
        return None;
    }
    let path = uri.path();
    if path != format!("{}/v1/fetch", webgate.base) && path != format!("{}/v1/search", webgate.base)
    {
        return None;
    }
    let target = match uri.query() {
        Some(query) if !query.is_empty() => format!("{path}?{query}"),
        _ => path.to_owned(),
    };
    Some((method, target))
}

/// Says "done", then swallows what the client still sends: closing on unread bytes would reset the
/// connection and lose the answer. Those bytes are never acted on.
fn answer(
    mut conn: &TcpStream,
    code: u16,
    content_type: Option<&[u8]>,
    body: &[u8],
    extra: &[(&str, &[u8])],
) {
    let reason = ureq::http::StatusCode::from_u16(code).ok();
    let reason = reason
        .and_then(|c| c.canonical_reason())
        .unwrap_or("Unknown");
    let mut message = format!("HTTP/1.1 {code} {reason}\r\n").into_bytes();
    if let Some(value) = content_type.filter(|v| !v.is_empty()) {
        message.extend_from_slice(b"Content-Type: ");
        message.extend_from_slice(value);
        message.extend_from_slice(b"\r\n");
    }
    for (name, value) in extra {
        message.extend_from_slice(name.as_bytes());
        message.extend_from_slice(b": ");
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
    answer(conn, code, None, b"", &[]);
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

/// Forwards one request for /agent/v1/ to the engine, a gate request to the gate, or refuses it.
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
    let engine = request_line(lines[0]);
    let gate = if engine.is_none() {
        gate_request(lines[0], proxy.webgate.as_ref())
    } else {
        None
    };
    let fields: Option<Vec<_>> = lines[1..].iter().map(|l| header_line(l)).collect();
    let Some(fields) = fields else {
        return refuse(conn, 403);
    };
    #[derive(Clone, Copy)]
    enum Route<'a> {
        Engine,
        Gate { host: &'a str, port: u16 },
    }
    let (method, target, route) = if let Some((method, path)) = engine {
        let Some((base, _)) = &proxy.engine else {
            return refuse(conn, 403);
        };
        (method, format!("{base}{path}"), Route::Engine)
    } else if let Some((method, target)) = gate {
        let Some(webgate) = &proxy.webgate else {
            return refuse(conn, 403);
        };
        (
            method,
            target,
            Route::Gate {
                host: &webgate.host,
                port: webgate.port,
            },
        )
    } else {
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
            && !(matches!(method, "GET" | "HEAD") && n > 0)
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

    let agent_config = ureq::Agent::config_builder()
        .proxy(None)
        .max_redirects(0)
        .max_redirects_will_error(false)
        .http_status_as_error(false)
        .timeout_global(Some(ENGINE_TIMEOUT));
    // the gate gets the same headers as the Python guard: none besides Host, Connection and Authorization
    let agent: ureq::Agent = if matches!(route, Route::Gate { .. }) {
        agent_config.user_agent("").accept("").build()
    } else {
        agent_config.build()
    }
    .into();
    let auth = authorization
        .first()
        .map(|v| ureq::http::HeaderValue::from_bytes(v));
    let auth = match auth.transpose() {
        Ok(auth) => auth,
        Err(_) => return refuse(conn, 403),
    };

    if let Route::Gate { host, port } = route {
        let host = if host.contains(':') {
            format!("[{host}]")
        } else {
            host.to_owned()
        };
        let url = format!("http://{host}:{port}{target}");
        let mut request = if method == "HEAD" {
            agent.head(&url)
        } else {
            agent.get(&url)
        }
        .header("connection", "close");
        if let Some(auth) = auth {
            request = request.header("authorization", auth);
        }
        let Ok(mut response) = request.call() else {
            return refuse(conn, 502);
        };
        let status = response.status().as_u16();
        let content_type = response.headers().get("content-type").cloned();
        let mut extra: Vec<(&str, Vec<u8>)> = Vec::new();
        for name in ["x-veta-status", "x-veta-final-url"] {
            if let Some(value) = response.headers().get(name) {
                let bytes = value.as_bytes();
                if !bytes.iter().any(|b| *b < 0x20 || *b == 0x7f) {
                    extra.push((name, bytes.to_vec()));
                }
            }
        }
        let mut bytes = Vec::new();
        let read = response
            .body_mut()
            .as_reader()
            .take(MAX_ANSWER_BYTES + 1)
            .read_to_end(&mut bytes);
        if read.is_err() || bytes.len() as u64 > MAX_ANSWER_BYTES {
            return refuse(conn, 502);
        }
        let extra: Vec<(&str, &[u8])> = extra
            .iter()
            .map(|(name, value)| (*name, value.as_slice()))
            .collect();
        return answer(
            conn,
            status,
            content_type.as_ref().map(|v| v.as_bytes()),
            &bytes,
            &extra,
        );
    }

    let sent = if method == "POST" {
        let mut request = agent
            .post(&target)
            .header("content-type", "application/json");
        if let Some(auth) = auth {
            request = request.header("authorization", auth);
        }
        request.send(&body[..])
    } else {
        let mut request = agent.get(&target);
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
        &[],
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

/// The other direction can write a later second than the caller read, so this never goes below zero.
fn idle_secs(now: u64, moved: &AtomicU64) -> u64 {
    now.saturating_sub(moved.load(Ordering::Relaxed))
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
                if idle_secs(started.elapsed().as_secs(), moved) >= IDLE_TUNNEL.as_secs() {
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
        webgate: parse_webgate(&env("PROXY_WEBGATE_URL", ""))?,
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

    #[test]
    fn a_byte_moved_after_the_clock_was_read_is_not_idle() {
        assert_eq!(idle_secs(10, &AtomicU64::new(11)), 0);
        assert_eq!(idle_secs(311, &AtomicU64::new(11)), 300);
    }

    #[test]
    fn webgate_rules_match_the_python_guard() {
        assert_eq!(
            parse_webgate("http://Gate.test:7819/").unwrap(),
            Some(Webgate {
                host: "gate.test".to_owned(),
                port: 7819,
                base: String::new(),
            })
        );
        let webgate = parse_webgate("http://gate.test:7819/").unwrap();
        assert_eq!(
            gate_request(
                b"GET http://gate.test:7819/v1/fetch?url=http%3A%2F%2Fa.test HTTP/1.1",
                webgate.as_ref(),
            ),
            Some(("GET", "/v1/fetch?url=http%3A%2F%2Fa.test".to_owned()))
        );
        assert_eq!(
            gate_request(
                b"HEAD http://gate.test:7819/v1/fetch?url=x HTTP/1.1",
                webgate.as_ref(),
            ),
            Some(("HEAD", "/v1/fetch?url=x".to_owned()))
        );
        assert_eq!(
            gate_request(
                b"GET http://gate.test:7819/v1/search?q=x HTTP/1.1",
                webgate.as_ref(),
            ),
            Some(("GET", "/v1/search?q=x".to_owned()))
        );
        let refused: [&[u8]; 7] = [
            b"GET http://gate.test:7820/v1/fetch?url=x HTTP/1.1",
            b"GET http://other.test:7819/v1/fetch?url=x HTTP/1.1",
            b"GET http://gate.test:7819/agent/v1/status HTTP/1.1",
            b"GET http://user:pass@gate.test:7819/v1/fetch?url=x HTTP/1.1",
            b"GET http://gate.test:7819/v1/fetch?url=x#f HTTP/1.1",
            b"POST http://gate.test:7819/v1/fetch?url=x HTTP/1.1",
            b"GET /v1/fetch?url=x HTTP/1.1",
        ];
        for line in refused {
            assert_eq!(
                gate_request(line, webgate.as_ref()),
                None,
                "{}",
                String::from_utf8_lossy(line)
            );
        }
        assert_eq!(
            gate_request(b"GET http://gate.test:7819/v1/fetch HTTP/1.1", None),
            None
        );
        assert!(parse_webgate("https://gate.test:7819").is_err());
    }
}
