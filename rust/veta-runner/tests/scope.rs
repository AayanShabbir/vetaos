use std::fs;
use std::os::unix::fs::symlink;
use std::path::{Path, PathBuf};
use std::process::Command;

use veta_runner::scope::{
    ScopeError, build_patch, check_scope, find_escaping_symlinks, parse_porcelain_z, path_in_scope,
    snapshot_tree,
};

#[test]
fn test_path_in_scope_rules() {
    assert!(path_in_scope("src/a.txt", &["src/"]));
    assert!(path_in_scope("src/sub/a.txt", &["src/"]));
    assert!(!path_in_scope("src-evil/a.txt", &["src/"]));
    assert!(path_in_scope("a.txt", &["a.txt"]));
    assert!(!path_in_scope("a.txt.bak", &["a.txt"]));
}

#[test]
fn test_parse_porcelain_z_includes_both_rename_paths() {
    let raw = b"R  c.txt\0a.txt\0?? new.txt\0 M src/x.txt\0";
    assert_eq!(
        parse_porcelain_z(raw),
        vec![
            "c.txt".to_string(),
            "a.txt".to_string(),
            "new.txt".to_string(),
            "src/x.txt".to_string()
        ]
    );
}

fn git(args: &[&str]) {
    let output = Command::new("git").args(args).output().unwrap();
    assert!(
        output.status.success(),
        "git {} failed: {}",
        args.join(" "),
        String::from_utf8_lossy(&output.stderr)
    );
}

fn make_repo(tmp_path: &Path) -> PathBuf {
    let source = tmp_path.join("source");
    fs::create_dir(&source).unwrap();
    let source_str = source.to_str().unwrap().to_string();
    git(&["init", "-q", "-b", "main", &source_str]);
    git(&["-C", &source_str, "config", "user.name", "t"]);
    git(&[
        "-C",
        &source_str,
        "config",
        "user.email",
        "t@example.invalid",
    ]);
    fs::create_dir(source.join("src")).unwrap();
    fs::write(source.join("src").join("a.txt"), "a\n").unwrap();
    git(&["-C", &source_str, "add", "."]);
    git(&["-C", &source_str, "commit", "-q", "-m", "base"]);
    let work = tmp_path.join("work");
    let work_str = work.to_str().unwrap().to_string();
    git(&["clone", "-q", "--no-hardlinks", &source_str, &work_str]);
    work
}

#[test]
fn test_snapshot_symlink_scope_and_patch() {
    let tmp = tempfile::tempdir().unwrap();
    let tmp_path = tmp.path();
    let work = make_repo(tmp_path);
    let before = snapshot_tree(&work.join(".git")).unwrap();
    fs::write(work.join("src").join("new.txt"), "inside\n").unwrap();
    check_scope(&work, &["src/".to_string()], &before, None).unwrap();
    assert_eq!(snapshot_tree(&work.join(".git")).unwrap(), before);

    let outside = tmp_path.join("outside");
    fs::write(&outside, "x\n").unwrap();
    symlink(&outside, work.join("src").join("escape")).unwrap();
    assert_eq!(
        find_escaping_symlinks(&work),
        vec!["src/escape".to_string()]
    );
    assert!(matches!(
        check_scope(&work, &["src/".to_string()], &before, None),
        Err(ScopeError::Violation(_))
    ));
    fs::remove_file(work.join("src").join("escape")).unwrap();

    fs::write(work.join("outside.txt"), "out\n").unwrap();
    assert!(matches!(
        check_scope(&work, &["src/".to_string()], &before, None),
        Err(ScopeError::Violation(_))
    ));
    fs::remove_file(work.join("outside.txt")).unwrap();

    let config = work.join(".git").join("config");
    let original = fs::read_to_string(&config).unwrap();
    fs::write(&config, format!("{original}[x]\n\ty = 1\n")).unwrap();
    assert!(matches!(
        check_scope(&work, &["src/".to_string()], &before, None),
        Err(ScopeError::Violation(_))
    ));
    fs::write(&config, &original).unwrap();

    let patch = build_patch(&work, &tmp_path.join("tmp.index"), None).unwrap();
    let contains = |needle: &[u8]| patch.windows(needle.len()).any(|window| window == needle);
    assert!(contains(b"src/new.txt"));
    assert!(contains(b"+inside"));
}

#[test]
fn test_dangling_symlink_chain_escaping_work_dir_is_found() {
    let tmp = tempfile::tempdir().unwrap();
    let work = tmp.path().join("work");
    fs::create_dir_all(work.join("src")).unwrap();
    let outside = tmp.path().join("outside");
    fs::write(&outside, "x\n").unwrap();
    symlink("chain-b", work.join("chain-a")).unwrap();
    symlink(&outside, work.join("chain-b")).unwrap();
    let found = find_escaping_symlinks(&work);
    assert!(found.contains(&"chain-a".to_string()), "{found:?}");
    assert!(found.contains(&"chain-b".to_string()), "{found:?}");
    symlink("loop-b", work.join("loop-a")).unwrap();
    symlink("loop-a", work.join("loop-b")).unwrap();
    let found = find_escaping_symlinks(&work);
    assert!(
        !found.iter().any(|path| path.starts_with("loop-")),
        "{found:?}"
    );
}

// APFS refuses such a name, so this row runs on Linux only.
#[cfg(target_os = "linux")]
#[test]
fn test_a_file_name_that_is_not_utf8_is_refused() {
    use std::os::unix::ffi::OsStrExt;
    let tmp = tempfile::tempdir().unwrap();
    std::fs::write(
        tmp.path().join(std::ffi::OsStr::from_bytes(b"big\xff")),
        b"x",
    )
    .unwrap();
    let refused = veta_runner::scope::precheck_tree(tmp.path()).unwrap_err();
    assert!(
        refused.0.starts_with("file name is not UTF-8"),
        "{}",
        refused.0
    );
}
