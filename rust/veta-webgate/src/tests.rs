use std::sync::atomic::{AtomicUsize, Ordering};
use std::{net::SocketAddr, path::PathBuf, sync::Arc, time::Duration};

use sha2::{Digest, Sha256};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{Mutex, Semaphore};

use crate::address::is_public;
use crate::gate::Gate;
use crate::serve::{MAX_OPEN_PER_PEER, serve};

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
        "/huge" => format!("HTTP/1.1 200 OK\r\nconnection: close\r\n\r\n{}", "x".repeat(20_000_000)),
        _ => "HTTP/1.1 404 Not Found\r\ncontent-length: 0\r\n\r\n".into(),
    }
}

async fn world(name: &str) -> World {
    world_with(name, |_| ()).await
}

async fn world_with(name: &str, change: fn(&mut Gate)) -> World {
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
    change(&mut gate);
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let address = listener.local_addr().unwrap();
    tokio::spawn(serve(listener, gate));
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

    /// A connection that sends this text and then does nothing more.
    async fn raw(&self, text: &str) -> TcpStream {
        let mut socket = TcpStream::connect(self.gate).await.unwrap();
        socket.write_all(text.as_bytes()).await.unwrap();
        socket
    }

    /// The URLs logged for one event, in order.
    fn logged(&self, event: &str) -> Vec<String> {
        let log = self.log().into_iter().filter(|line| line["event"] == event);
        log.map(|line| line["url"].as_str().unwrap().to_owned())
            .collect()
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

    let hops = ["http://site.test/hop", "http://site.test/page"];
    assert_eq!(world.logged("attempt"), hops);
    let mut log = world.log();
    assert_eq!(log.len(), 3);
    assert_eq!(log[0]["run_id"], "run-1");
    assert_eq!(log[0]["method"], "GET");
    assert!(log[0]["time"].as_u64().unwrap() > 1_700_000_000);
    log.drain(..2);
    assert_eq!(log[0]["event"], "opened");
    assert_eq!(log[0]["method"], "GET");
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
    for line in world.log() {
        assert_eq!(line["method"], "HEAD");
    }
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
    assert!(world.logged("opened").is_empty());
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
    assert!(world.logged("opened").is_empty());
    // Every request the sites received is in the log, also when the fetch was refused later.
    let attempts = world.logged("attempt");
    for request in world.seen.lock().await.iter() {
        let path = request.split(' ').nth(1).unwrap();
        assert!(attempts.contains(&format!("http://site.test{path}")));
    }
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

/// Nothing is replaced here: these are the rules the shipped gate runs with.
#[tokio::test]
async fn the_shipped_gate_keeps_its_rules() {
    use std::os::unix::fs::PermissionsExt;
    let mut world = world("shipped").await;
    let log = world.dir.join("shipped-log");
    let gate = Gate::open(world.dir.join("passes"), &log).await.unwrap();
    assert_eq!(gate.max_bytes, 5 * 1024 * 1024);
    assert_eq!(gate.max_time, Duration::from_secs(20));
    assert_eq!(gate.header_time, Duration::from_secs(10));
    assert_eq!(gate.send_time, Duration::from_secs(30));
    assert_eq!(gate.slots.available_permits(), 16);
    let mode = std::fs::metadata(&log).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o600);

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    world.gate = listener.local_addr().unwrap();
    tokio::spawn(serve(listener, gate));
    for url in [
        "http://127.0.0.1/",
        "http://169.254.169.254/",
        "http://localhost/",
    ] {
        assert_eq!(world.error(url).await, "address_blocked", "{url}");
    }
}

/// A proxy would do its own DNS lookup, past the checked address.
#[test]
fn ignores_proxy_settings_of_the_machine() {
    let output = std::process::Command::new(std::env::current_exe().unwrap())
        .args(["--exact", "tests::reads_a_page_and_writes_it_down"])
        .env("http_proxy", "http://127.0.0.1:1")
        .env("NO_PROXY", "")
        .output()
        .unwrap();
    let text = String::from_utf8_lossy(&output.stdout);
    assert!(
        output.status.success() && text.contains("1 passed"),
        "{text}"
    );
}

#[tokio::test]
async fn a_caller_that_hangs_up_is_still_in_the_log() {
    let world = world("hangup").await;
    let request = world.ask("GET", "/v1/fetch", "http://site.test/slow");
    let sent = request.timeout(Duration::from_millis(300)).send().await;
    assert!(sent.is_err());
    assert_eq!(world.logged("attempt"), ["http://site.test/slow"]);
}

/// The system's lookup runs on a thread that nothing can stop, so a caller that left still pays for it.
#[tokio::test]
async fn abandoned_lookups_still_count_against_their_caller() {
    static RUNNING: AtomicUsize = AtomicUsize::new(0);
    let world = world_with("lookups", |gate| {
        gate.resolve = Box::new(|_, _| {
            Box::pin(async {
                let lookup = tokio::task::spawn_blocking(|| {
                    RUNNING.fetch_add(1, Ordering::SeqCst);
                    std::thread::sleep(Duration::from_secs(3));
                    RUNNING.fetch_sub(1, Ordering::SeqCst);
                });
                lookup.await.unwrap();
                Err(std::io::Error::other("no answer"))
            })
        });
    })
    .await;
    for _ in 0..3 * MAX_OPEN_PER_PEER {
        let request = world.ask("GET", "/v1/fetch", "http://slow.test/");
        let sent = request.timeout(Duration::from_millis(50)).send().await;
        assert!(sent.is_err());
    }
    assert_eq!(RUNNING.load(Ordering::SeqCst), MAX_OPEN_PER_PEER);
    let again = async {
        let ask = || world.ask("GET", "/v1/search", "").send();
        while ask().await.is_err() {
            tokio::time::sleep(Duration::from_millis(50)).await;
        }
    };
    let freed = tokio::time::timeout(Duration::from_secs(10), again).await;
    freed.expect("the places never came back");
}

#[tokio::test]
async fn an_unread_reply_keeps_its_slot_until_its_time_is_up() {
    let world = world_with("unread", |gate| {
        gate.max_bytes = 30_000_000;
        gate.slots = Arc::new(Semaphore::new(1));
        gate.header_time = Duration::from_millis(500);
        gate.send_time = Duration::from_secs(4);
    })
    .await;
    let _unread = world
        .raw(&format!(
            "GET /v1/fetch?url=http://site.test/huge HTTP/1.1\r\nhost: gate\r\nauthorization: Bearer {PASS}\r\n\r\n"
        ))
        .await;
    while world.logged("opened").is_empty() {
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
    assert_eq!(world.error("http://site.test/page").await, "timed_out");
    let again = async {
        loop {
            let request = world.ask("GET", "/v1/fetch", "http://site.test/page");
            if request.send().await.unwrap().status() == 200 {
                break;
            }
        }
    };
    let freed = tokio::time::timeout(Duration::from_secs(10), again).await;
    freed.expect("the slot never came back");
}

#[tokio::test]
async fn idle_connections_are_capped_per_client_and_dropped() {
    let world = world_with("idle", |gate| gate.header_time = Duration::from_secs(2)).await;
    let mut idle = Vec::new();
    for _ in 0..MAX_OPEN_PER_PEER {
        idle.push(world.raw("GET /v1").await);
    }
    // One too many is closed at once, long before the header time is up.
    let mut extra = TcpStream::connect(world.gate).await.unwrap();
    let closed = tokio::time::timeout(Duration::from_secs(1), extra.read(&mut [0; 9])).await;
    assert!(matches!(closed, Ok(Ok(0) | Err(_))), "{closed:?}");
    for mut socket in idle {
        let mut rest = Vec::new();
        let closed = tokio::time::timeout(Duration::from_secs(5), socket.read_to_end(&mut rest));
        let _ = closed.await.expect("an idle connection stayed open");
    }
    let reply = world.ask("GET", "/v1/fetch", "http://site.test/page");
    assert_eq!(reply.send().await.unwrap().status(), 200);
}
