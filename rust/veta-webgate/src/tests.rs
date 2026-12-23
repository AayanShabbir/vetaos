use std::{net::SocketAddr, path::PathBuf, sync::Arc, time::Duration};

use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::{net::TcpListener, sync::Mutex};

use crate::address::is_public;
use crate::gate::{Gate, router};

const PASS: &str = "fake-pass-for-tests";

/// A gate on a free port, and a fake web that every name except the special ones resolves to.
struct World {
    gate: SocketAddr,
    dir: PathBuf,
    /// Raw requests the fake web received.
    seen: Arc<Mutex<Vec<String>>>,
}

fn reply(path: &str) -> String {
    let to =
        |url: &str| format!("HTTP/1.1 302 Found\r\nlocation: {url}\r\ncontent-length: 0\r\n\r\n");
    match path {
        "/page" => "HTTP/1.1 200 OK\r\ncontent-type: text/plain\r\nset-cookie: a=b\r\ncontent-length: 5\r\n\r\nhello".into(),
        "/hop" => to("/page#part"),
        "/loop" => to("/loop"),
        "/to-private" => to("http://private.test/page"),
        "/to-metadata" => to("http://169.254.169.254/latest"),
        "/to-port" => to("http://site.test:8080/page"),
        "/to-file" => to("file:///etc/hosts"),
        // No content-length, so only counting the bytes can catch it.
        "/big" => format!("HTTP/1.1 200 OK\r\nconnection: close\r\n\r\n{}", "x".repeat(2000)),
        _ => "HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\n\r\n".into(),
    }
}

async fn world(name: &str) -> World {
    let web = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let web_address = web.local_addr().unwrap();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let requests = seen.clone();
    tokio::spawn(async move {
        loop {
            let (mut socket, _) = web.accept().await.unwrap();
            let requests = requests.clone();
            tokio::spawn(async move {
                let mut buffer = vec![0; 8192];
                let size = socket.read(&mut buffer).await.unwrap();
                let request = String::from_utf8_lossy(&buffer[..size]).into_owned();
                let path = request.split(' ').nth(1).unwrap_or_default().to_owned();
                requests.lock().await.push(request);
                if path == "/slow" {
                    tokio::time::sleep(Duration::from_secs(30)).await;
                }
                let _ = socket.write_all(reply(&path).as_bytes()).await;
            });
        }
    });

    let dir = std::env::temp_dir().join(format!("veta-webgate-{}-{name}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let hash = format!("{:x}", Sha256::digest(PASS));
    std::fs::write(dir.join("passes"), format!("run-1 {hash}\n")).unwrap();
    let mut gate = Gate::open(dir.join("passes"), &dir.join("log"))
        .await
        .unwrap();
    gate.max_bytes = 1000;
    gate.max_time = Duration::from_millis(1500);
    // The fake web is on loopback. Everything else keeps the real rule.
    gate.allowed = |ip| ip.is_loopback() || is_public(ip);
    gate.resolve = Box::new(move |host, port| {
        let private = SocketAddr::from(([10, 0, 0, 5], port));
        let addresses = match host.as_str() {
            "private.test" => vec![private],
            "mixed.test" => vec![web_address, private],
            "v6.test" => vec!["[2606:4700::1111]:80".parse().unwrap()],
            _ => vec![web_address],
        };
        Box::pin(async { Ok(addresses) })
    });
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(async { axum::serve(listener, router(gate)).await });
    World {
        gate: address,
        dir,
        seen,
    }
}

impl World {
    fn ask(&self, method: &str, path: &str, url: &str) -> reqwest::RequestBuilder {
        let mut to = reqwest::Url::parse(&format!("http://{}{path}", self.gate)).unwrap();
        to.query_pairs_mut().append_pair("url", url);
        let client = reqwest::Client::builder().no_proxy().build().unwrap();
        client
            .request(method.parse().unwrap(), to)
            .bearer_auth(PASS)
    }

    async fn error(&self, url: &str) -> String {
        let reply = self.ask("GET", "/v1/fetch", url).send().await.unwrap();
        assert!(!reply.status().is_success(), "{url} was not refused");
        let body: serde_json::Value =
            serde_json::from_slice(&reply.bytes().await.unwrap()).unwrap();
        body["error"].as_str().unwrap().to_owned()
    }

    fn log(&self) -> Vec<serde_json::Value> {
        let text = std::fs::read_to_string(self.dir.join("log")).unwrap();
        text.lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }
}

impl Drop for World {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.dir);
    }
}

#[test]
fn only_public_ipv4_is_allowed() {
    for blocked in [
        "0.0.0.0",
        "10.1.2.3",
        "100.64.0.1",
        "100.100.100.200",
        "100.127.255.255",
        "127.0.0.1",
        "127.9.9.9",
        "168.63.129.16",
        "169.254.169.254",
        "172.16.0.1",
        "172.31.255.255",
        "192.0.0.1",
        "192.168.1.1",
        "198.18.0.1",
        "224.0.0.1",
        "239.1.1.1",
        "240.0.0.1",
        "255.255.255.255",
        "::",
        "::1",
        "::ffff:127.0.0.1",
        "::ffff:8.8.8.8",
        "64:ff9b::a00:1",
        "fc00::1",
        "fd7a:115c:a1e0::1",
        "fe80::1",
        "ff02::1",
        "2002:a00:1::1",
    ] {
        assert!(
            !is_public(blocked.parse().unwrap()),
            "{blocked} must be blocked"
        );
    }
    for public in [
        "1.1.1.1",
        "8.8.8.8",
        "100.63.255.255",
        "100.128.0.1",
        "172.15.0.1",
        "172.32.0.1",
    ] {
        assert!(
            is_public(public.parse().unwrap()),
            "{public} must be allowed"
        );
    }
}

#[tokio::test]
async fn reads_a_page_and_writes_it_down() {
    let world = world("read").await;
    let request = world.ask("GET", "/v1/fetch", "http://site.test/hop");
    let reply = request
        .header("cookie", "secret=1")
        .header("x-private", "yes")
        .send()
        .await
        .unwrap();
    assert_eq!(reply.status(), 200);
    assert_eq!(reply.headers()["x-veta-status"], "200");
    assert_eq!(reply.headers()["x-veta-final-url"], "http://site.test/page");
    assert_eq!(reply.headers()["content-type"], "text/plain");
    assert!(!reply.headers().contains_key("set-cookie"));
    assert_eq!(reply.text().await.unwrap(), "hello");

    let log = world.log();
    assert_eq!(log.len(), 1);
    assert_eq!(log[0]["run_id"], "run-1");
    assert_eq!(log[0]["url"], "http://site.test/hop");
    assert_eq!(log[0]["final_url"], "http://site.test/page");
    assert_eq!(log[0]["status"], 200);
    assert_eq!(log[0]["bytes"], 5);
    assert_eq!(log[0]["sha256"], format!("{:x}", Sha256::digest("hello")));
    assert!(log[0]["time"].as_u64().unwrap() > 1_700_000_000);

    let seen = world.seen.lock().await.join("\n").to_lowercase();
    assert!(seen.contains("get /page") && seen.contains("host: site.test"));
    for private in ["cookie", "x-private", "authorization", "referer", PASS] {
        assert!(!seen.contains(private), "{private} reached the site");
    }
}

#[tokio::test]
async fn head_stays_head_and_other_methods_are_refused() {
    let world = world("methods").await;
    let head = world
        .ask("HEAD", "/v1/fetch", "http://site.test/page")
        .send()
        .await
        .unwrap();
    assert_eq!(head.headers()["x-veta-status"], "200");
    assert!(world.seen.lock().await[0].starts_with("HEAD /page"));
    for method in ["POST", "PUT", "DELETE", "PATCH"] {
        let reply = world
            .ask(method, "/v1/fetch", "http://site.test/page")
            .send()
            .await
            .unwrap();
        assert_eq!(reply.status(), 405);
    }
    assert_eq!(world.seen.lock().await.len(), 1);
}

#[tokio::test]
async fn refuses_bad_targets_before_any_connection() {
    let world = world("targets").await;
    for (url, code) in [
        ("http://private.test/", "address_blocked"),
        ("http://mixed.test/", "address_blocked"),
        ("http://v6.test/", "address_blocked"),
        ("http://10.0.0.1/", "address_blocked"),
        ("http://0xa9fea9fe/", "address_blocked"), // 169.254.169.254 in hex
        ("http://[::ffff:127.0.0.1]/", "address_blocked"),
        ("https://[fd7a:115c:a1e0::1]/", "address_blocked"),
        ("http://user:word@site.test/", "credentials_refused"),
        ("http://site.test:8080/", "port_refused"),
        ("https://site.test:80/", "port_refused"),
        ("ftp://site.test/", "scheme_refused"),
        ("file:///etc/hosts", "scheme_refused"),
        ("not a url", "bad_url"),
    ] {
        assert_eq!(world.error(url).await, code, "{url}");
    }
    let long = format!("http://site.test/{}", "a".repeat(5000));
    assert_eq!(world.error(&long).await, "url_too_long");
    assert!(world.seen.lock().await.is_empty());
    assert!(world.log().is_empty());
}

#[tokio::test]
async fn checks_every_redirect_and_caps_hops_size_and_time() {
    let world = world("caps").await;
    for (path, code) in [
        ("to-private", "address_blocked"),
        ("to-metadata", "address_blocked"),
        ("to-port", "port_refused"),
        ("to-file", "scheme_refused"),
        ("big", "page_too_large"),
        ("slow", "timed_out"),
    ] {
        assert_eq!(world.error(&format!("http://site.test/{path}")).await, code);
    }
    let before = world.seen.lock().await.len();
    assert_eq!(
        world.error("http://site.test/loop").await,
        "too_many_redirects"
    );
    assert_eq!(world.seen.lock().await.len() - before, 6);
    assert!(world.log().is_empty());
}

#[tokio::test]
async fn needs_a_live_pass_and_search_says_it_is_not_set_up() {
    let world = world("pass").await;
    for path in ["/v1/fetch", "/v1/search"] {
        for wrong in ["", "Bearer ", "Bearer wrong", PASS] {
            let request = world
                .ask("GET", path, "http://site.test/page")
                .build()
                .unwrap();
            let request = reqwest::Client::new().get(request.url().clone());
            let reply = request.header("authorization", wrong).send().await.unwrap();
            assert_eq!(reply.status(), 401);
        }
    }
    let search = world.ask("GET", "/v1/search", "").send().await.unwrap();
    assert_eq!(search.status(), 501);
    assert_eq!(
        search.text().await.unwrap(),
        r#"{"error":"search_not_configured"}"#
    );

    std::fs::write(world.dir.join("passes"), "").unwrap();
    assert_eq!(world.error("http://site.test/page").await, "pass_refused");
    std::fs::write(world.dir.join("passes"), "run-1 broken").unwrap();
    assert_eq!(
        world.error("http://site.test/page").await,
        "passes_unreadable"
    );
    assert!(world.seen.lock().await.is_empty());
}
