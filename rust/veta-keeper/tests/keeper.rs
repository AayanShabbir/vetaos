//! All sign-ins here are fake.
use std::collections::BTreeSet;
use std::fs;
use std::os::unix::fs::{DirBuilderExt, MetadataExt, PermissionsExt, symlink};
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};

use veta_keeper::{Error, MAX_BYTES, Renewed, copy, renew};

const FILE: &str = ".tool/auth.json";

fn private_dir(path: &Path) {
    fs::DirBuilder::new()
        .mode(0o700)
        .recursive(true)
        .create(path)
        .unwrap();
}

fn put(path: &Path, data: &[u8]) {
    let _ = fs::remove_file(path);
    fs::write(path, data).unwrap();
    fs::set_permissions(path, fs::Permissions::from_mode(0o600)).unwrap();
}

/// A fresh folder with a store holding `data`.
fn setup(test: &str, data: &[u8]) -> (PathBuf, PathBuf) {
    let base = Path::new(env!("CARGO_TARGET_TMPDIR")).join(test);
    let _ = fs::remove_dir_all(&base);
    let root = base.join("store");
    private_dir(&root.join(".tool"));
    put(&root.join(FILE), data);
    (base, root)
}

fn new_home(base: &Path, name: &str) -> PathBuf {
    let home = base.join(name);
    private_dir(&home);
    home
}

fn uid(path: &Path) -> u32 {
    fs::metadata(path).unwrap().uid()
}

fn mode(path: &Path) -> u32 {
    fs::metadata(path).unwrap().mode() & 0o7777
}

fn is_unsafe<T>(result: Result<T, Error>) -> bool {
    matches!(result, Err(Error::Unsafe(_)))
}

#[test]
fn copy_then_renew_keeps_modes() {
    let (base, root) = setup("modes", b"fake-1");
    let home = new_home(&base, "home");
    let got = copy(&root, FILE.as_ref(), &home).unwrap();
    assert_eq!(fs::read(home.join(FILE)).unwrap(), b"fake-1");
    assert_eq!(mode(&home.join(FILE)), 0o400);
    assert_eq!(mode(&home.join(".tool")), 0o700);
    let me = uid(&home);
    assert_eq!(
        renew(&root, FILE.as_ref(), &home, me, &got).unwrap(),
        Renewed::Unchanged
    );

    // A crash left half a file behind; it must not get in the way.
    fs::write(root.join(".tool/.auth.json.new"), b"fak").unwrap();
    put(&home.join(FILE), b"fake-2");
    assert_eq!(
        renew(&root, FILE.as_ref(), &home, me, &got).unwrap(),
        Renewed::Stored
    );
    assert_eq!(fs::read(root.join(FILE)).unwrap(), b"fake-2");
    assert_eq!(mode(&root.join(FILE)), 0o600);
    assert!(!root.join(".tool/.auth.json.new").exists());
    // Asking again after a lost answer is harmless.
    assert_eq!(
        renew(&root, FILE.as_ref(), &home, me, &got).unwrap(),
        Renewed::Unchanged
    );
}

#[test]
fn unsafe_stores_are_refused() {
    let (base, root) = setup("unsafe-store", b"fake-1");
    let home = new_home(&base, "home");
    let stored = root.join(FILE);
    let outside = base.join("outside");
    put(&outside, b"fake-outside");
    let attempt = |file: &str| copy(&root, file.as_ref(), &home);

    assert!(is_unsafe(attempt("../outside")));
    assert!(is_unsafe(attempt(".tool/../../outside")));
    assert!(is_unsafe(attempt(outside.to_str().unwrap())));
    assert!(is_unsafe(attempt("")));
    assert!(is_unsafe(attempt(".tool")), "a folder is not a sign-in");
    assert!(matches!(attempt(".tool/none"), Err(Error::NotFound)));
    // Not our folder, or for root a folder others can read.
    assert!(is_unsafe(copy("/".as_ref(), "etc/hosts".as_ref(), &home)));

    fs::hard_link(&stored, base.join("second")).unwrap();
    assert!(is_unsafe(attempt(FILE)));
    fs::remove_file(base.join("second")).unwrap();

    fs::set_permissions(&stored, fs::Permissions::from_mode(0o644)).unwrap();
    assert!(is_unsafe(attempt(FILE)));

    fs::remove_file(&stored).unwrap();
    symlink(&outside, &stored).unwrap();
    assert!(is_unsafe(attempt(FILE)));

    symlink(root.join(".tool"), root.join("link")).unwrap();
    assert!(is_unsafe(attempt("link/auth.json")));
    symlink(&root, base.join("root-link")).unwrap();
    assert!(is_unsafe(copy(
        &base.join("root-link"),
        FILE.as_ref(),
        &home
    )));

    put(&stored, b"fake-1");
    fs::set_permissions(root.join(".tool"), fs::Permissions::from_mode(0o755)).unwrap();
    assert!(is_unsafe(attempt(FILE)));
    assert!(!home.join(FILE).exists());

    // A link planted where the copy goes is not written through.
    fs::set_permissions(root.join(".tool"), fs::Permissions::from_mode(0o700)).unwrap();
    let _ = fs::remove_dir_all(home.join(".tool"));
    private_dir(&home.join(".tool"));
    symlink(&outside, home.join(FILE)).unwrap();
    assert!(is_unsafe(attempt(FILE)));
    assert_eq!(fs::read(&outside).unwrap(), b"fake-outside");
}

#[test]
fn unsafe_renewals_leave_the_store_alone() {
    let (base, root) = setup("unsafe-renewal", b"fake-1");
    let home = new_home(&base, "home");
    let got = copy(&root, FILE.as_ref(), &home).unwrap();
    let me = uid(&home);
    let renewed = home.join(FILE);
    let outside = base.join("outside");
    put(&outside, b"fake-outside");
    let attempt = |owner| renew(&root, FILE.as_ref(), &home, owner, &got);

    put(&renewed, b"fake-2");
    assert!(is_unsafe(attempt(me + 1)), "wrong owner");
    fs::hard_link(&renewed, base.join("second")).unwrap();
    assert!(is_unsafe(attempt(me)));
    put(&renewed, b"");
    assert!(matches!(attempt(me), Err(Error::BadContent(_))));
    put(&renewed, &vec![b'x'; MAX_BYTES as usize + 1]);
    assert!(matches!(attempt(me), Err(Error::BadContent(_))));
    fs::remove_file(&renewed).unwrap();
    assert!(matches!(attempt(me), Err(Error::NotFound)));
    symlink(&outside, &renewed).unwrap();
    assert!(is_unsafe(attempt(me)));
    fs::remove_file(&renewed).unwrap();
    assert!(
        Command::new("mkfifo")
            .arg(&renewed)
            .status()
            .unwrap()
            .success()
    );
    assert!(
        is_unsafe(attempt(me)),
        "a pipe must be refused without hanging"
    );

    // A planted lock link is refused too.
    put(&renewed, b"fake-2");
    symlink(&outside, root.join(".tool/auth.json.lock")).unwrap();
    assert!(is_unsafe(attempt(me)));

    assert_eq!(fs::read(root.join(FILE)).unwrap(), b"fake-1");
    // Signed out meanwhile: the run must not bring the sign-in back.
    fs::remove_file(root.join(".tool/auth.json.lock")).unwrap();
    fs::remove_file(root.join(FILE)).unwrap();
    assert!(matches!(attempt(me), Err(Error::NotFound)));
    assert!(!root.join(FILE).exists());
}

#[test]
fn a_cut_off_json_sign_in_is_refused() {
    let good = br#"{"fake":"v1","refresh":"fake-r1"}"#;
    let (base, root) = setup("cut-off", good);
    let home = new_home(&base, "home");
    let got = copy(&root, FILE.as_ref(), &home).unwrap();
    let me = uid(&home);
    let attempt = |data: &[u8]| {
        put(&home.join(FILE), data);
        renew(&root, FILE.as_ref(), &home, me, &got)
    };

    // The tool was killed while rewriting in place: cut short, zero filled, or old bytes left behind.
    let renewed = br#"{"fake":"v2","refresh":"fake-r2"}"#;
    for cut in 1..renewed.len() {
        assert!(matches!(
            attempt(&renewed[..cut]),
            Err(Error::BadContent(_))
        ));
    }
    for bad in [&b"\0"[..], br#"{"fake":"v2"}resh":"fake-r1"}"#] {
        assert!(matches!(attempt(bad), Err(Error::BadContent(_))));
    }
    assert_eq!(fs::read(root.join(FILE)).unwrap(), good);
    assert!(!root.join(".tool/.auth.json.new").exists());

    put(&home.join(FILE), &renewed[..20]);
    let out = keeper(&[
        "renew",
        root.to_str().unwrap(),
        FILE,
        home.to_str().unwrap(),
        &me.to_string(),
        &got,
    ])
    .output()
    .unwrap();
    quiet(&out);
    assert_eq!(out.status.code(), Some(6));

    assert_eq!(attempt(renewed).unwrap(), Renewed::Stored);
    assert_eq!(fs::read(root.join(FILE)).unwrap(), renewed);
}

/// Version `n` with a tail that shows any cut or mix of two versions.
fn version(n: u32) -> Vec<u8> {
    format!("{n}:{}", format!("fake-{n};").repeat(4000)).into_bytes()
}

fn whole_version(data: &[u8]) -> u32 {
    let text = std::str::from_utf8(data).unwrap();
    let n = text.split(':').next().unwrap().parse().unwrap();
    assert_eq!(data, version(n), "half written or mixed file");
    n
}

#[test]
fn many_writers_lose_nothing() {
    const WRITERS: u32 = 12;
    const ROUNDS: u32 = 10;
    let (base, root) = setup("many-writers", &version(0));
    let me = uid(&root);
    let done = AtomicBool::new(false);

    let (stored, refused) = std::thread::scope(|scope| {
        let reader = scope.spawn(|| {
            let mut last = 0;
            while !done.load(Ordering::Relaxed) {
                let now = whole_version(&fs::read(root.join(FILE)).unwrap());
                assert!(now >= last, "an older copy won: {now} after {last}");
                last = now;
            }
        });
        let writers: Vec<_> = (0..WRITERS)
            .map(|writer| {
                let (base, root) = (&base, &root);
                scope.spawn(move || {
                    let (mut stored, mut refused) = (Vec::new(), 0);
                    while stored.len() < ROUNDS as usize {
                        let home = new_home(base, &format!("home-{writer}"));
                        let got = copy(root, FILE.as_ref(), &home).unwrap();
                        let next = whole_version(&fs::read(home.join(FILE)).unwrap()) + 1;
                        put(&home.join(FILE), &version(next));
                        match renew(root, FILE.as_ref(), &home, me, &got) {
                            Ok(Renewed::Stored) => stored.push(next),
                            // Another writer made the very same next version, or was faster.
                            Ok(Renewed::Unchanged) | Err(Error::Changed) => refused += 1,
                            Err(other) => panic!("{other}"),
                        }
                        fs::remove_dir_all(&home).unwrap();
                    }
                    (stored, refused)
                })
            })
            .collect();
        // Stop the reader before looking at the results, or a failed writer would hang the test.
        let results: Vec<_> = writers.into_iter().map(|writer| writer.join()).collect();
        done.store(true, Ordering::Relaxed);
        let mut all = (Vec::new(), 0);
        for result in results {
            let (stored, refused) = result.unwrap();
            all.0.extend(stored);
            all.1 += refused;
        }
        reader.join().unwrap();
        all
    });

    // Every version was stored exactly once, and the last one is what is left.
    let total = WRITERS * ROUNDS;
    assert_eq!(stored.len(), total as usize);
    assert_eq!(
        stored.into_iter().collect::<BTreeSet<_>>(),
        (1..=total).collect()
    );
    assert_eq!(whole_version(&fs::read(root.join(FILE)).unwrap()), total);
    assert!(refused > 0, "the writers never met, so this proved nothing");
}

fn keeper(args: &[&str]) -> Command {
    let mut command = Command::new(env!("CARGO_BIN_EXE_veta-keeper"));
    command
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    command
}

fn quiet(out: &Output) {
    let text = [out.stdout.as_slice(), out.stderr.as_slice()].concat();
    assert!(
        !String::from_utf8_lossy(&text).contains("fake-"),
        "a sign-in was printed"
    );
}

#[test]
fn one_of_many_processes_wins() {
    let (base, root) = setup("processes", b"fake-0");
    let me = uid(&root).to_string();
    let root_arg = root.to_str().unwrap();
    let homes: Vec<_> = (0..16)
        .map(|n| new_home(&base, &format!("home-{n}")))
        .collect();
    let hashes: Vec<_> = homes
        .iter()
        .map(|home| {
            let out = keeper(&["copy", root_arg, FILE, home.to_str().unwrap()])
                .output()
                .unwrap();
            assert_eq!(out.status.code(), Some(0));
            quiet(&out);
            String::from_utf8(out.stdout).unwrap().trim().to_string()
        })
        .collect();
    for (n, home) in homes.iter().enumerate() {
        put(&home.join(FILE), format!("fake-run-{n}").as_bytes());
    }
    let running: Vec<_> = homes
        .iter()
        .zip(&hashes)
        .map(|(home, hash)| {
            keeper(&["renew", root_arg, FILE, home.to_str().unwrap(), &me, hash])
                .spawn()
                .unwrap()
        })
        .collect();
    let mut winners = Vec::new();
    for (n, child) in running.into_iter().enumerate() {
        let out = child.wait_with_output().unwrap();
        quiet(&out);
        match out.status.code() {
            Some(0) => winners.push(n),
            code => assert_eq!(code, Some(3), "{}", String::from_utf8_lossy(&out.stderr)),
        }
    }
    assert_eq!(winners.len(), 1);
    let left = fs::read_to_string(root.join(FILE)).unwrap();
    assert_eq!(left, format!("fake-run-{}", winners[0]));

    let home = homes[0].to_str().unwrap();
    let code = |args: &[&str]| {
        let out = keeper(args).output().unwrap();
        quiet(&out);
        out.status.code()
    };
    assert_eq!(code(&["copy", root_arg, ".tool/none", home]), Some(4));
    assert_eq!(code(&["copy", root_arg, "../x", home]), Some(5));
    assert_eq!(
        code(&["renew", root_arg, FILE, home, &me, "fake-hash"]),
        Some(2)
    );
    assert_eq!(code(&[]), Some(2));
}
