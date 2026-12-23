//! Runs the real program against a local bare repository and a local fake GitHub. Nothing leaves 127.0.0.1.
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::os::unix::fs::{PermissionsExt, symlink};
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::sync::{Arc, Mutex};
use tempfile::TempDir;

const KEY: &str = "fake-key-for-tests";
const ID: &str = "req-0123456789abcdef";

/// (method and target, authorization header, body) of every call.
type Calls = Arc<Mutex<Vec<(String, String, String)>>>;

/// A fake GitHub: lists the pull requests it was given and answers `status` to a POST.
/// Any path below /git/ asks for a login first and then refuses it.
fn fake_github(status: u16, draft: bool) -> (String, Calls) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let calls: Calls = Arc::default();
    let seen = calls.clone();
    std::thread::spawn(move || {
        let mut pulls: Vec<Value> = vec![];
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let mut reader = BufReader::new(stream.try_clone().unwrap());
            let mut first = String::new();
            reader.read_line(&mut first).unwrap();
            let (mut auth, mut length) = (String::new(), 0);
            loop {
                let mut line = String::new();
                reader.read_line(&mut line).unwrap();
                let Some((name, value)) = line.trim_end().split_once(": ") else {
                    break;
                };
                match name.to_ascii_lowercase().as_str() {
                    "authorization" => auth = value.to_string(),
                    "content-length" => length = value.parse().unwrap(),
                    _ => {}
                }
            }
            let mut body = vec![0; length];
            reader.read_exact(&mut body).unwrap();
            let body = String::from_utf8(body).unwrap();
            let (code, answer) = if first.contains(" /git/") {
                (if auth.is_empty() { 401 } else { 403 }, json!({}))
            } else if first.starts_with("POST") {
                let asked: Value = serde_json::from_str(&body).unwrap();
                let pull = json!({"number": 7, "html_url": "http://example.test/pull/7", "draft": draft,
                    "head": {"ref": asked["head"]}, "base": {"ref": asked["base"]}});
                if status == 201 {
                    pulls.push(pull.clone());
                }
                (status, pull)
            } else {
                (200, json!(pulls))
            };
            seen.lock()
                .unwrap()
                .push((first.trim_end().into(), auth, body));
            let text = answer.to_string();
            let _ = write!(
                stream,
                "HTTP/1.1 {code} X\r\nWWW-Authenticate: Basic realm=\"x\"\r\nContent-Type: application/json\r\n\
                 Content-Length: {}\r\nConnection: close\r\n\r\n{text}",
                text.len()
            );
        }
    });
    (url, calls)
}

fn git(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args(["-c", "user.name=T", "-c", "user.email=t@example.test"])
        .args(["-c", "commit.gpgsign=false"])
        .args(args)
        .current_dir(dir)
        .env("GIT_CONFIG_GLOBAL", "/dev/null")
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .output()
        .unwrap();
    assert!(out.status.success(), "{args:?}: {out:?}");
    String::from_utf8(out.stdout).unwrap()
}

struct Setup {
    dir: TempDir,
    remote: PathBuf,
    calls: Calls,
    request: Value,
    result: Value,
}

impl Setup {
    /// A remote with one commit on main, and a request whose patch is what `edit` does to that commit.
    fn new(edit: impl Fn(&Path)) -> Setup {
        Setup::answering(edit, 201, true)
    }

    fn answering(edit: impl Fn(&Path), status: u16, draft: bool) -> Setup {
        let dir = TempDir::new().unwrap();
        let work = dir.path().join("work");
        fs::create_dir_all(work.join("src")).unwrap();
        fs::write(work.join("src/a.txt"), "one\n").unwrap();
        fs::write(work.join("server.py"), "safe\n").unwrap();
        git(&work, &["init", "-q", "-b", "main"]);
        git(&work, &["add", "-A"]);
        git(&work, &["commit", "-q", "-m", "base"]);
        let base = git(&work, &["rev-parse", "HEAD"]).trim().to_string();
        let remote = dir.path().join("remote.git");
        git(dir.path(), &["clone", "-q", "--bare", "work", "remote.git"]);
        edit(&work);
        git(&work, &["add", "-A"]);
        let patch = git(
            &work,
            &["diff", "--cached", "--binary", "--full-index", "HEAD"],
        );

        let (api, calls) = fake_github(status, draft);
        let key = dir.path().join("key");
        fs::write(&key, format!("{KEY}\n")).unwrap();
        fs::set_permissions(&key, fs::Permissions::from_mode(0o600)).unwrap();
        let sha = format!("{:x}", Sha256::digest(&patch));
        let setup = Setup {
            request: json!({"request_id": ID, "kind": "change", "state": "done", "checked": true,
                "repo": "demo", "base_sha": base, "paths": ["src/", "server.py", ".github/"], "patch_sha256": sha}),
            result: json!({"request_id": ID, "kind": "change", "state": "done", "checked": true,
                "patch": patch, "patch_sha256": sha}),
            dir,
            remote,
            calls,
        };
        setup.config(&api, setup.remote.to_str().unwrap());
        setup
    }

    fn config(&self, api: &str, remote: &str) {
        let key = self.dir.path().join("key");
        let text = format!(
            "repo = \"demo\"\nslug = \"owner/demo\"\napi = \"{api}\"\nremote = \"{remote}\"\n\
             base_branch = \"main\"\nkey_file = \"{}\"\nprotected = [\"server.py\"]\n",
            key.display()
        );
        fs::write(self.dir.path().join("config.toml"), text).unwrap();
    }

    fn run(&self) -> Output {
        let at = |name: &str| self.dir.path().join(name);
        fs::write(at("request.json"), self.request.to_string()).unwrap();
        fs::write(at("result.json"), self.result.to_string()).unwrap();
        let out = Command::new(env!("CARGO_BIN_EXE_veta-publisher"))
            .args([at("config.toml"), at("request.json"), at("result.json")])
            .output()
            .unwrap();
        let said = format!("{out:?}");
        assert!(!said.contains(KEY), "the key was printed");
        out
    }

    fn refs(&self) -> String {
        git(&self.remote, &["for-each-ref", "--format=%(refname)"])
    }

    /// The program refuses with `code`, and neither the remote nor GitHub was changed.
    fn refused(&self, code: &str) {
        let out = self.run();
        let err = String::from_utf8(out.stderr).unwrap();
        assert_eq!(out.status.code(), Some(1), "{err}");
        assert!(err.contains(code), "wanted {code}, got {err}");
        assert_eq!(self.refs(), "refs/heads/main\n");
        assert_eq!(self.posts(), 0);
    }

    fn posts(&self) -> usize {
        let calls = self.calls.lock().unwrap();
        calls.iter().filter(|c| c.0.starts_with("POST")).count()
    }
}

fn good_edit(work: &Path) {
    fs::write(work.join("src/a.txt"), "two\n").unwrap();
    fs::write(work.join("src/new é.txt"), "new\n").unwrap();
}

#[test]
fn opens_one_draft_and_a_second_run_finds_it() {
    let s = Setup::new(good_edit);
    let main_before = git(&s.remote, &["rev-parse", "main"]);
    let first = s.run();
    assert!(first.status.success(), "{first:?}");
    let answer: Value = serde_json::from_slice(&first.stdout).unwrap();
    assert_eq!(answer["number"], 7);
    let branch = format!("veta/{ID}");
    assert_eq!(answer["branch"], branch);
    assert_eq!(s.refs(), format!("refs/heads/main\nrefs/heads/{branch}\n"));
    assert_eq!(git(&s.remote, &["rev-parse", "main"]), main_before);
    assert_eq!(
        git(&s.remote, &["rev-parse", &format!("{branch}^")]),
        main_before
    );
    assert_eq!(
        git(&s.remote, &["show", &format!("{branch}:src/a.txt")]),
        "two\n"
    );

    let second = s.run();
    assert_eq!(first.stdout, second.stdout, "{second:?}");
    assert_eq!(s.posts(), 1);
    let calls = s.calls.lock().unwrap();
    let post = calls.iter().find(|c| c.0.starts_with("POST")).unwrap();
    assert_eq!(post.0, "POST /repos/owner/demo/pulls HTTP/1.1");
    assert_eq!(post.1, format!("Bearer {KEY}"));
    let body: Value = serde_json::from_str(&post.2).unwrap();
    assert_eq!(
        (&body["draft"], &body["base"]),
        (&json!(true), &json!("main"))
    );
    assert!(calls.iter().all(|c| !c.0.contains(KEY)));
}

#[test]
fn a_run_that_stopped_after_the_push_is_finished_by_the_next() {
    let mut s = Setup::answering(good_edit, 500, true);
    let out = s.run();
    assert_eq!(out.status.code(), Some(1));
    assert!(String::from_utf8_lossy(&out.stderr).contains("github_refused"));
    let pushed = s.refs();
    assert!(pushed.contains(ID));
    let (api, calls) = fake_github(201, true);
    s.config(&api, s.remote.to_str().unwrap());
    s.calls = calls;
    let out = s.run();
    assert!(out.status.success(), "{out:?}");
    assert_eq!((s.refs(), s.posts()), (pushed, 1));
}

#[test]
fn a_branch_with_other_content_is_left_alone() {
    let s = Setup::new(good_edit);
    git(&s.remote, &["branch", &format!("veta/{ID}"), "main"]);
    let before = git(&s.remote, &["for-each-ref"]);
    let out = s.run();
    assert!(
        String::from_utf8_lossy(&out.stderr).contains("branch_differs"),
        "{out:?}"
    );
    assert_eq!((git(&s.remote, &["for-each-ref"]), s.posts()), (before, 0));
}

#[test]
fn an_answer_that_is_not_a_draft_is_an_error() {
    let out = Setup::answering(good_edit, 201, false).run();
    assert!(
        String::from_utf8_lossy(&out.stderr).contains("not_a_draft"),
        "{out:?}"
    );
}

#[test]
fn refuses_what_is_not_a_finished_checked_change() {
    for (field, value, code) in [
        ("state", json!("checking"), "not_done"),
        ("state", json!("needs_owner"), "not_done"),
        ("checked", json!(false), "not_done"),
        ("kind", json!("report"), "not_done"),
        ("patch_sha256", json!("0".repeat(64)), "patch_mismatch"),
        (
            "request_id",
            json!("req-ffffffffffffffff"),
            "request_mismatch",
        ),
    ] {
        let mut s = Setup::new(good_edit);
        s.request[field] = value.clone();
        s.refused(code);
        let mut s = Setup::new(good_edit);
        s.result[field] = value;
        s.refused(code);
    }
    let mut s = Setup::new(good_edit);
    s.request["patch_sha256"] = json!("0".repeat(64));
    s.result["patch_sha256"] = json!("0".repeat(64));
    s.refused("patch_mismatch");
    for id in ["../main", "req-0123456789abcdeF", "main", "--force"] {
        let mut s = Setup::new(good_edit);
        s.request["request_id"] = json!(id);
        s.result["request_id"] = json!(id);
        s.refused("bad_request_id");
    }
    let mut s = Setup::new(good_edit);
    s.request["repo"] = json!("other");
    s.refused("wrong_repo");
}

#[test]
fn refuses_paths_that_were_not_approved_or_are_protected() {
    Setup::new(|w| fs::write(w.join("README"), "x\n").unwrap()).refused("out_of_scope");
    // a rename out of the approved folder is seen as both paths
    Setup::new(|w| fs::rename(w.join("src/a.txt"), w.join("b.txt")).unwrap())
        .refused("out_of_scope");
    Setup::new(|w| fs::write(w.join("server.py"), "bad\n").unwrap()).refused("protected_path");
    Setup::new(|w| fs::remove_file(w.join("server.py")).unwrap()).refused("protected_path");
    Setup::new(|w| {
        fs::create_dir_all(w.join(".github/workflows")).unwrap();
        fs::write(w.join(".github/workflows/x.yml"), "on: push\n").unwrap();
    })
    .refused("protected_path");
    Setup::new(|w| symlink("/etc/passwd", w.join("src/link")).unwrap()).refused("bad_file_mode");
}

#[test]
fn refuses_a_patch_or_base_that_does_not_fit() {
    let mut s = Setup::new(good_edit);
    s.request["base_sha"] = json!("1".repeat(40));
    s.refused("base_not_on_branch");
    // a commit that exists on the remote but not on main
    let mut s = Setup::new(good_edit);
    let tree = git(&s.remote, &["rev-parse", "main^{tree}"]);
    let loose = git(&s.remote, &["commit-tree", tree.trim(), "-m", "private"]);
    s.request["base_sha"] = json!(loose.trim());
    s.refused("base_not_on_branch");
    let mut s = Setup::new(good_edit);
    let patch = s.result["patch"]
        .as_str()
        .unwrap()
        .replace("-one", "-other");
    let sha = format!("{:x}", Sha256::digest(&patch));
    s.result["patch"] = json!(patch);
    s.result["patch_sha256"] = json!(sha);
    s.request["patch_sha256"] = json!(sha);
    s.refused("patch_does_not_apply");
}

#[test]
fn refuses_a_key_file_that_others_can_read_or_a_link() {
    let s = Setup::new(good_edit);
    let key = s.dir.path().join("key");
    fs::set_permissions(&key, fs::Permissions::from_mode(0o640)).unwrap();
    s.refused("key_file");
    fs::set_permissions(&key, fs::Permissions::from_mode(0o600)).unwrap();
    fs::rename(&key, s.dir.path().join("real")).unwrap();
    symlink(s.dir.path().join("real"), &key).unwrap();
    s.refused("key_file");
}

#[test]
fn refuses_an_address_that_could_leak_the_key() {
    let s = Setup::new(good_edit);
    let remote = s.remote.to_str().unwrap();
    for api in [
        "http://api.example.test",
        "http://127.0.0.1:1@example.test",
        "https://u:p@example.test",
    ] {
        s.config(api, remote);
        s.refused("bad_config");
        s.config("https://api.example.test", api);
        s.refused("bad_config");
    }
}

#[test]
fn git_gets_the_key_as_a_login_and_not_in_the_address() {
    let s = Setup::new(good_edit);
    let (url, calls) = fake_github(201, true);
    s.config(&url, &format!("{url}/git/demo.git"));
    let out = s.run();
    assert!(
        String::from_utf8_lossy(&out.stderr).contains("git_failed"),
        "{out:?}"
    );
    let calls = calls.lock().unwrap();
    // base64 of "x-access-token:fake-key-for-tests"
    let login = "Basic eC1hY2Nlc3MtdG9rZW46ZmFrZS1rZXktZm9yLXRlc3Rz";
    assert!(calls.iter().any(|c| c.1 == login), "{calls:?}");
    assert!(calls.iter().all(|c| !c.0.contains(KEY)));
}
