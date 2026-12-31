//! Everything here is made up.
use std::fs;
use std::os::unix::fs::{DirBuilderExt, PermissionsExt, symlink};
use std::path::{Path, PathBuf};

use veta_health::sets::{Entry, MAX_PAGE, Sets};
use veta_health::{Error, Progress, check_watched, import, import_watched, summary, weights};

fn setup(test: &str) -> PathBuf {
    let base = Path::new(env!("CARGO_TARGET_TMPDIR")).join(format!("sets-{test}"));
    let _ = fs::remove_dir_all(&base);
    let mut builder = fs::DirBuilder::new();
    builder.mode(0o700).recursive(true).create(&base).unwrap();
    base
}

fn set(exercise: &str, time: &str) -> Entry {
    Entry {
        exercise: exercise.into(),
        weight_g: Some(100_000),
        reps: 5,
        effort: Some(8.5),
        time: time.into(),
    }
}

fn mode(path: &Path) -> u32 {
    fs::metadata(path).unwrap().permissions().mode() & 0o777
}

#[test]
fn sets_are_added_edited_deleted_and_listed() {
    let base = setup("all");
    let sets = Sets::at(base.join("fit/sets.db"));
    assert_eq!(sets.list(None, 10).unwrap().total, 0);
    assert!(sets.all().unwrap().is_empty());
    assert!(!base.join("fit").exists(), "reading makes nothing");
    assert!(matches!(sets.delete(1), Err(Error::NotFound)));

    let late = sets
        .add(&set("back_squat", "2026-03-29T18:00:00-04:00"))
        .unwrap();
    let early = sets
        .add(&set("pull_up", "2026-03-29T18:00:00+02:00"))
        .unwrap();
    assert_eq!(mode(&base.join("fit/sets.db")), 0o600);
    assert_eq!(mode(&base.join("fit")), 0o700);
    let page = sets.list(None, 1).unwrap();
    assert_eq!((page.total, page.next), (2, Some(late.id)));
    assert_eq!(page.sets, std::slice::from_ref(&late));
    let page = sets.list(page.next, 1).unwrap();
    assert_eq!((page.sets, page.next), (vec![early.clone()], None));

    let changed = Entry {
        weight_g: None,
        effort: None,
        ..set("chin_up", "2026-03-30T18:00:00Z")
    };
    let edited = sets.edit(early.id, &changed).unwrap();
    assert_eq!(sets.all().unwrap(), [late.clone(), edited]);
    assert!(matches!(sets.edit(99, &changed), Err(Error::NotFound)));

    sets.delete(early.id).unwrap();
    assert!(matches!(sets.delete(early.id), Err(Error::NotFound)));
    let next = sets.add(&changed).unwrap();
    assert!(next.id > early.id, "a number never comes back");
}

/// Two sets within one second, the later one typed in first.
#[test]
fn sets_within_one_second_are_in_the_order_of_their_time() {
    let base = setup("fractions");
    let path = base.join("sets.db");
    let sets = Sets::at(&path);
    let times = [
        "2026-03-29T18:00:00.900Z",
        "2026-03-29T18:00:00.100Z",
        "2026-03-29T18:00:00.100000001Z",
        "2026-03-29T14:00:00.500-04:00",
    ];
    for time in times {
        sets.add(&set("dip", time)).unwrap();
    }
    let ordered = |sets: &Sets| {
        let all: Vec<_> = sets.all().unwrap();
        let all: Vec<_> = all.into_iter().map(|set| set.id).collect();
        let (mut paged, mut before) = (Vec::new(), None);
        loop {
            let page = sets.list(before, 1).unwrap();
            paged.extend(page.sets.iter().map(|set| set.id));
            before = page.next;
            if before.is_none() {
                break;
            }
        }
        paged.reverse();
        assert_eq!(all, paged, "a page ends where the next one begins");
        all
    };
    assert_eq!(ordered(&sets), [2, 3, 4, 1]);

    // The log as version 1 left it, with whole seconds.
    let db = rusqlite::Connection::open(&path).unwrap();
    db.execute_batch("UPDATE sets SET at = at / 1000000000; PRAGMA user_version = 1;")
        .unwrap();
    drop(db);
    assert_eq!(ordered(&sets), [2, 3, 4, 1]);
    let late = set("dip", "2026-03-29T18:00:00.300Z");
    assert_eq!(sets.edit(1, &late).unwrap().entry, late);
    assert_eq!(ordered(&sets), [2, 3, 1, 4]);
}

#[test]
fn a_set_that_cannot_be_kept_in_time_is_not_kept_later() {
    let base = setup("busy");
    let sets = Sets::at(base.join("sets.db"));
    let folder = fs::File::open(&base).unwrap();
    folder.lock().unwrap();
    let entry = set("dip", "2026-03-29T18:00:00Z");
    let refused = sets.add(&entry);
    assert!(matches!(refused, Err(Error::Database(_))), "{refused:?}");
    folder.unlock().unwrap();
    assert_eq!(sets.list(None, 10).unwrap().total, 0);
    sets.add(&entry).unwrap();
    assert_eq!(sets.list(None, 10).unwrap().total, 1);
}

#[test]
fn what_cannot_be_true_is_refused() {
    let base = setup("refused");
    let sets = Sets::at(base.join("sets.db"));
    let good = set("back_squat", "2026-03-29T18:00:00-04:00");
    let mut bad = vec![
        set("", &good.time),
        set("Back Squat", &good.time),
        set(&"a".repeat(65), &good.time),
    ];
    for time in [
        "",
        "2026-03-29",
        "2026-03-29T18:00:00",
        "2026-03-29 18:00:00Z",
        "2026-02-30T18:00:00Z",
        "1969-12-31T18:00:00Z",
        "2026-03-29T18:00:00-04:00[America/New_York]",
    ] {
        bad.push(set("back_squat", time));
    }
    for reps in [0, 1001] {
        bad.push(Entry {
            reps,
            ..good.clone()
        });
    }
    for effort in [0.0, 10.5, f64::NAN] {
        let effort = Some(effort);
        bad.push(Entry {
            effort,
            ..good.clone()
        });
    }
    for weight_g in [i32::MIN, 1_000_001] {
        let weight_g = Some(weight_g);
        bad.push(Entry {
            weight_g,
            ..good.clone()
        });
    }
    for entry in bad {
        assert!(
            matches!(sets.add(&entry), Err(Error::BadSet(_))),
            "{entry:?}"
        );
    }
    assert!(!base.join("sets.db").exists());
}

#[test]
fn many_at_once_and_pages_lose_nothing() {
    let base = setup("many");
    let path = base.join("new/sets.db");
    std::thread::scope(|scope| {
        for hour in 0..8 {
            let path = &path;
            scope.spawn(move || {
                for minute in 0..10 {
                    let time = format!("2026-03-29T{hour:02}:{minute:02}:00Z");
                    Sets::at(path).add(&set("back_squat", &time)).unwrap();
                }
            });
        }
    });
    let sets = Sets::at(&path);
    let (mut seen, mut before) = (Vec::new(), None);
    loop {
        let page = sets.list(before, 7).unwrap();
        assert_eq!(page.total, 80);
        seen.extend(page.sets.into_iter().map(|set| set.entry.time));
        before = page.next;
        if before.is_none() {
            break;
        }
    }
    let mut sorted = seen.clone();
    sorted.sort_unstable_by(|a, b| b.cmp(a));
    sorted.dedup();
    assert_eq!((seen.len(), &seen), (80, &sorted));
    assert_eq!(sets.list(None, usize::MAX).unwrap().sets.len(), 80);
    const { assert!(MAX_PAGE < 1000) };
}

#[test]
fn the_log_is_private_or_refused() {
    let base = setup("private");
    let time = "2026-03-29T18:00:00Z";
    let open = base.join("open.db");
    Sets::at(&open).add(&set("dip", time)).unwrap();
    fs::set_permissions(&open, fs::Permissions::from_mode(0o644)).unwrap();
    assert!(matches!(Sets::at(&open).all(), Err(Error::Unsafe(_))));
    fs::set_permissions(&open, fs::Permissions::from_mode(0o600)).unwrap();
    symlink(&open, base.join("link.db")).unwrap();
    let linked = Sets::at(base.join("link.db"));
    assert!(matches!(linked.all(), Err(Error::Unsafe(_))));
    // The database of the health export is another program's.
    let export = base.join("export.xml");
    fs::write(&export, export_of(1)).unwrap();
    let health = base.join("health.db");
    import(&export, &health, false).unwrap();
    assert!(matches!(Sets::at(&health).all(), Err(Error::Unsafe(_))));
    let added = Sets::at(&health).add(&set("dip", time));
    assert!(matches!(added, Err(Error::Unsafe(_))));
    fs::set_permissions(&base, fs::Permissions::from_mode(0o755)).unwrap();
    assert!(matches!(Sets::at(&open).all(), Err(Error::Unsafe(_))));
}

/// Body weights of 70 kg and then 1 g more each hour.
fn export_of(count: u32) -> String {
    let mut text = String::from("<?xml version=\"1.0\"?>\n<HealthData>\n");
    text += " <ExportDate value=\"2026-06-30 09:00:00 +0000\"/>\n";
    for n in 0..count {
        let (day, hour) = (1 + n / 24 % 28, n % 24);
        let month = 1 + n / 24 / 28 % 6;
        let year = 2000 + n / 24 / 28 / 6;
        let at = format!("{year}-{month:02}-{day:02} {hour:02}:00:00 +0000");
        text += &format!(
            " <Record type=\"HKQuantityTypeIdentifierBodyMass\" sourceName=\"Made-up scale\" unit=\"kg\" \
             startDate=\"{at}\" endDate=\"{at}\" value=\"{}\"/>\n",
            70.0 + f64::from(n) / 1000.0
        );
    }
    text + "</HealthData>\n"
}

#[test]
fn a_watched_import_tells_how_far_it_is_and_can_be_stopped() {
    let base = setup("watched");
    let (export, db) = (base.join("export.xml"), base.join("db/health.db"));
    fs::write(&export, export_of(15_000)).unwrap();
    let size = fs::metadata(&export).unwrap().len();
    let mut seen: Vec<Progress> = Vec::new();
    let mut watch = |progress| {
        seen.push(progress);
        true
    };
    let receipt = check_watched(&export, &mut watch).unwrap();
    assert_eq!(receipt.read["weight"], 15_000);
    assert!(seen.len() >= 3, "{seen:?}");
    assert!(seen.is_sorted_by_key(|progress| progress.read));
    assert!(seen.iter().all(|progress| progress.of == size));
    assert_eq!(seen.last().unwrap().read, size);

    let mut calls = 0;
    let stopped = import_watched(&export, &db, false, &mut |_| {
        calls += 1;
        calls < 3
    });
    assert!(matches!(stopped, Err(Error::Stopped)), "{stopped:?}");
    assert!(!base.join("db").exists(), "nothing is left of it");
    let none = weights(&db, 10, 1_782_820_800).unwrap();
    assert_eq!((none.newest, none.source.state), (None, "unknown"));

    import(&export, &db, false).unwrap();
    let before = summary(&db, 30, 1_782_820_800).unwrap().source.as_of;
    let stopped = import_watched(&export, &db, true, &mut |progress| progress.read < 1 << 20);
    assert!(matches!(stopped, Err(Error::Stopped)));
    let after = summary(&db, 30, 1_782_820_800).unwrap().source.as_of;
    assert_eq!(before, after);
    let found = weights(&db, 2, 1_782_820_800).unwrap();
    assert_eq!(
        (found.source.state, found.source.as_of),
        ("live", before.clone())
    );
    let year = 365 * 86_400;
    let old = weights(&db, 2, 1_782_820_800 + year).unwrap().source;
    assert_eq!((old.state, old.as_of), ("stale", before));
    let newest = found.newest.unwrap();
    assert_eq!(newest.len(), 2);
    assert_eq!((newest[0].1, newest[1].1), (84_998, 84_999));
    assert_eq!(newest[1].0 - newest[0].0, 3600);
}
