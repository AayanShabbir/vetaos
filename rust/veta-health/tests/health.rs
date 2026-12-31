//! Everything here is made up. No real health data, and none may be added.
use std::fmt::Write as _;
use std::fs;
use std::io::Write as _;
use std::os::unix::fs::{DirBuilderExt, MetadataExt, PermissionsExt, symlink};
use std::path::{Path, PathBuf};
use std::process::{Command, Output};

use serde_json::{Value, json};
use veta_health::{Error, Place, check, import, summary};
use zip::ZipWriter;
use zip::write::SimpleFileOptions;

/// 2026-06-30 12:00 UTC
const NOW: i64 = 1_782_820_800;
const WATCH: &str = "Made-up Apple Watch";
const PHONE: &str = "Made-up iPhone";
/// Broken in the way of iOS 16.0: a list without its end and one end too many. It also tries to define entities.
const TOP: &str = r#"<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE HealthData [
<!-- HealthKit Export Version: 12, "<HealthData> isn't here" -->
<!ELEMENT HealthData (ExportDate,Me,(Record|Workout)*)>
<!ENTITY a "aaaaaaaaaa"> <!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">
<!ENTITY file SYSTEM "file:///etc/hostname">
<!ATTLIST VisionPrescription
  brand CDATA #IMPLIED
<!ELEMENT RightEye EMPTY>
>
>
]>
"#;

fn setup(test: &str) -> PathBuf {
    let base = Path::new(env!("CARGO_TARGET_TMPDIR")).join(test);
    let _ = fs::remove_dir_all(&base);
    fs::DirBuilder::new()
        .mode(0o700)
        .recursive(true)
        .create(&base)
        .unwrap();
    base
}

fn export(body: &str) -> String {
    format!(
        "{TOP}<HealthData locale=\"en_US\">\n <ExportDate value=\"2026-06-30 09:00:00 +0000\"/>\n{body}</HealthData>\n"
    )
}

fn put(base: &Path, body: &str) -> PathBuf {
    let path = base.join("export.xml");
    fs::write(&path, export(body)).unwrap();
    path
}

fn record(kind: &str, source: &str, unit: &str, value: &str, start: &str, end: &str) -> String {
    let device = if source == WATCH {
        "&lt;&lt;HKDevice: 0x1&gt;, name:Apple Watch, model:Watch&gt;"
    } else {
        "&lt;&lt;HKDevice: 0x2&gt;, name:iPhone, model:iPhone&gt;"
    };
    format!(
        " <Record type=\"{kind}\" sourceName=\"{source}\" device=\"{device}\" unit=\"{unit}\" startDate=\"{start}\" endDate=\"{end}\" value=\"{value}\"/>\n"
    )
}

fn quantity(kind: &str, unit: &str, value: f64, at: &str) -> String {
    let kind = format!("HKQuantityTypeIdentifier{kind}");
    record(&kind, WATCH, unit, &value.to_string(), at, at)
}

fn steps(source: &str, value: u32, start: &str, end: &str) -> String {
    let kind = "HKQuantityTypeIdentifierStepCount";
    record(kind, source, "count", &value.to_string(), start, end)
}

fn sleep(source: &str, stage: &str, start: &str, end: &str) -> String {
    let stage = format!("HKCategoryValueSleepAnalysis{stage}");
    let kind = "HKCategoryTypeIdentifierSleepAnalysis";
    record(kind, source, "", &stage, start, end)
}

/// The n-th day before 2026-06-30.
fn day(back: u32) -> String {
    match back {
        0..30 => format!("2026-06-{:02}", 30 - back),
        _ => format!("2026-05-{:02}", 61 - back),
    }
}

/// `count` quiet days of the four parts of readiness, ending `last` days before the export.
fn quiet(last: u32, count: u32) -> String {
    let mut body = String::new();
    for back in last..last + count {
        let (day, before) = (day(back), day(back + 1));
        let odd = f64::from(back % 2);
        let at = format!("{day} 05:00:00 +0000");
        body += &quantity("RestingHeartRate", "count/min", 54.0 + odd, &at);
        body += &quantity("HeartRateVariabilitySDNN", "ms", 60.0 + odd, &at);
        body += &quantity("RespiratoryRate", "count/min", 14.0 + odd / 10.0, &at);
        body += &sleep(
            WATCH,
            "AsleepCore",
            &format!("{before} 23:00:00 +0000"),
            &format!("{day} 06:30:00 +0000"),
        );
    }
    body
}

fn report(base: &Path, body: &str) -> Value {
    let db = base.join("db").join("health.db");
    let _ = fs::remove_file(&db);
    import(&put(base, body), &db, false).unwrap();
    serde_json::to_value(summary(&db, 90, NOW).unwrap()).unwrap()
}

fn signal<'a>(report: &'a Value, id: &str) -> &'a Value {
    let signals = report["signals"].as_array().unwrap();
    signals.iter().find(|signal| signal["id"] == id).unwrap()
}

/// The series as `day value` texts.
fn series(report: &Value, id: &str) -> Vec<String> {
    let points = signal(report, id)["series"].as_array().unwrap();
    points
        .iter()
        .map(|p| format!("{} {}", p["day"].as_str().unwrap(), p["value"]))
        .collect()
}

fn says(report: &Value) -> Vec<&str> {
    let notes = report["notes"].as_array().unwrap();
    notes
        .iter()
        .map(|note| note["say"].as_str().unwrap())
        .collect()
}

fn zip(path: &Path, entries: &[(&str, &[u8])]) {
    let mut zip = ZipWriter::new(fs::File::create(path).unwrap());
    for (name, data) in entries {
        zip.start_file(*name, SimpleFileOptions::default()).unwrap();
        zip.write_all(data).unwrap();
    }
    zip.finish().unwrap();
}

fn run(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_veta-health"))
        .args(args)
        .output()
        .unwrap()
}

// ---- the file ----

#[test]
fn zip_and_xml_give_the_same_and_a_second_import_changes_nothing() {
    let base = setup("same");
    let body = quiet(0, 20);
    let xml = put(&base, &body);
    let packed = base.join("export.zip");
    let trap = b"not XML, and never opened";
    zip(
        &packed,
        &[
            ("apple_health_export/export_cda.xml", trap),
            (
                "apple_health_export/clinical-records/Observation-1.json",
                trap,
            ),
            (
                "apple_health_export/export.xml",
                &fs::read(&xml).unwrap()[..],
            ),
        ],
    );
    let (one, two) = (base.join("a/health.db"), base.join("b/health.db"));
    let first = import(&packed, &one, false).unwrap();
    assert_eq!((first.read["resting_hr"], first.added), (20, Some(80)));
    import(&xml, &two, false).unwrap();
    let text = |db: &Path| serde_json::to_string(&summary(db, 90, NOW).unwrap()).unwrap();
    assert_eq!(text(&one), text(&two));

    let before = fs::read(&one).unwrap();
    assert_eq!(import(&xml, &one, false).unwrap().added, Some(0));
    assert_eq!(fs::read(&one).unwrap(), before);
}

#[test]
fn the_order_of_the_records_does_not_matter() {
    let base = setup("order");
    let at = |n: u32| format!("2026-06-20 {:02}:00:00 +0000", n);
    let mut body = quiet(0, 20);
    for n in 0..20 {
        body += &steps(WATCH, 100 + n, &at(n), &at(n + 1));
        body += &steps(PHONE, 90 + n, &at(n), &at(n + 3));
    }
    // The same record twice with two values.
    body += &steps(WATCH, 7000, &at(3), &at(4));
    let straight = report(&base, &body);
    let mut lines: Vec<&str> = body.split_inclusive('\n').collect();
    lines.reverse();
    lines.rotate_left(33);
    assert_eq!(report(&base, &lines.concat()), straight);
}

#[test]
fn a_file_cut_anywhere_imports_nothing_and_says_where() {
    let base = setup("cut");
    let db = base.join("db/health.db");
    let whole = export(
        &(quiet(0, 2)
            + "<Workout workoutActivityType=\"HKWorkoutActivityTypeYoga\" startDate=\"2026-06-01 10:00:00 +0000\" endDate=\"2026-06-01 11:00:00 +0000\"><MetadataEntry key=\"a\" value=\"b\"/></Workout>\n"),
    );
    let data = whole.find("<HealthData locale").unwrap() + 20;
    let half = base.join("half.xml");
    for cut in (data..whole.trim_end().len()).step_by(7) {
        fs::write(&half, &whole.as_bytes()[..cut]).unwrap();
        match import(&half, &db, false) {
            Err(Error::Broken {
                at: Some(Place { line, byte }),
                ..
            }) => {
                // The start of the piece that is not whole.
                assert!(
                    byte <= cut as u64 && cut as u64 - byte < 500,
                    "{cut}: {byte}"
                );
                let lines = whole.as_bytes()[..usize::try_from(byte).unwrap()]
                    .iter()
                    .filter(|b| **b == b'\n')
                    .count();
                assert_eq!(line, lines as u64 + 1);
            }
            other => panic!("{cut}: {other:?}"),
        }
        assert!(!db.exists());
    }

    // The same with data that is there already.
    import(&put(&base, &quiet(10, 20)), &db, false).unwrap();
    let before = fs::read(&db).unwrap();
    fs::write(&half, &whole.as_bytes()[..whole.len() - 20]).unwrap();
    assert!(matches!(
        import(&half, &db, false),
        Err(Error::Broken { .. })
    ));
    assert_eq!(fs::read(&db).unwrap(), before);
}

#[test]
fn a_damaged_or_hostile_zip_is_refused() {
    let base = setup("zip");
    let db = base.join("db/health.db");
    let path = base.join("export.zip");
    let name = "apple_health_export/export.xml";
    let good = export(&quiet(0, 20));
    let refuse = |entries: &[(&str, &[u8])]| {
        zip(&path, entries);
        let err = import(&path, &db, false).unwrap_err();
        assert!(!db.exists());
        err
    };

    for bad in ["../../evil", "/etc/evil", "a\\..\\evil"] {
        let err = refuse(&[(name, good.as_bytes()), (bad, b"")]);
        assert!(matches!(err, Error::Unsafe(_)), "{bad}: {err}");
    }
    let err = refuse(&[("other/export.xml", good.as_bytes())]);
    assert!(matches!(err, Error::NotHealth(_)));
    // The clinical document is never taken for the export.
    let err = refuse(&[("apple_health_export/export_cda.xml", good.as_bytes())]);
    assert!(matches!(err, Error::NotHealth(_)));

    // A bomb: 80 MB that pack to almost nothing.
    let mut bomb = ZipWriter::new(fs::File::create(&path).unwrap());
    bomb.start_file(name, SimpleFileOptions::default()).unwrap();
    bomb.write_all(b"<HealthData>").unwrap();
    let filler = b"<X/>".repeat(256 * 1024);
    for _ in 0..80 {
        bomb.write_all(&filler).unwrap();
    }
    bomb.finish().unwrap();
    assert!(fs::metadata(&path).unwrap().len() < 1024 * 1024);
    assert!(matches!(check(&path), Err(Error::Unsafe(_))));

    // One wrong byte in the packed data, and a zip without its end.
    zip(&path, &[(name, good.as_bytes())]);
    let whole = fs::read(&path).unwrap();
    for at in (100..whole.len() - 200).step_by(37) {
        let mut bad = whole.clone();
        bad[at] ^= 0x10;
        fs::write(&path, &bad).unwrap();
        let err = import(&path, &db, false).unwrap_err();
        assert!(matches!(err, Error::Broken { .. }), "{at}: {err}");
        assert!(!db.exists());
    }
    fs::write(&path, &whole[..whole.len() / 2]).unwrap();
    assert!(matches!(
        import(&path, &db, false),
        Err(Error::Broken { .. })
    ));
}

#[test]
fn entities_and_wrong_xml_are_refused() {
    let base = setup("entities");
    let hr = quantity(
        "RestingHeartRate",
        "count/min",
        54.0,
        "2026-06-01 05:00:00 +0000",
    );
    let bad = [
        hr.replace(WATCH, "&file;"),
        hr.replace(WATCH, "&b;"),
        "&file;".to_string(),
        "<!DOCTYPE HealthData [<!ENTITY x \"y\">]>".to_string(),
        "<A></B>".to_string(),
        "<A b=\"".to_string() + &"x".repeat(2 * 1024 * 1024) + "\"/>",
        "<A>".repeat(100) + &"</A>".repeat(100),
        hr.replace("value=\"54\"", "value=54"),
        "</HealthData><HealthData>".to_string(),
    ];
    for body in bad {
        let err = check(&put(&base, &body)).unwrap_err();
        assert!(matches!(err, Error::Broken { at: Some(_), .. }), "{err}");
    }
    let path = base.join("other.xml");
    for text in [
        "",
        "<ClinicalDocument/>",
        "<HealthDataX/>",
        "<!-- <HealthData>",
    ] {
        fs::write(&path, text).unwrap();
        assert!(matches!(check(&path), Err(Error::NotHealth(_))), "{text}");
    }
    assert!(matches!(check(&base), Err(Error::Unsafe(_))));
}

#[test]
fn private_types_are_never_read_and_only_counted() {
    let base = setup("private");
    let body = r#" <Me HKCharacteristicTypeIdentifierDateOfBirth="1901-02-03" HKCharacteristicTypeIdentifierBloodType="SENTINEL"/>
 <Record type="HKCategoryTypeIdentifierMenstrualFlow" sourceName="SENTINEL &undefined;" value="SENTINEL"/>
 <Record type="HKQuantityTypeIdentifierHeartRate" sourceName="SENTINEL" value="61"/>
 <ClinicalRecord type="SENTINEL" identifier="SENTINEL"/>
 <Correlation type="SENTINEL"><Record type="HKQuantityTypeIdentifierBodyMass" value="SENTINEL"/></Correlation>
 <StateOfMind value="SENTINEL"/>
"#;
    let own = quantity(
        "BodyMass",
        "kg",
        71.25,
        "2026-06-01 05:00:00 +0000",
    )
    .replace(WATCH, "SENTINEL’s Watch")
        // Three that are wanted but wrong.
        + &quantity("BodyMass", "stones", 11.0, "2026-06-02 05:00:00 +0000")
        + &quantity("BodyMass", "kg", 9999.0, "2026-06-02 05:00:00 +0000")
        + &quantity("BodyMass", "kg", 70.0, "yesterday");
    let db = base.join("db/health.db");
    let receipt = import(&put(&base, &(body.to_string() + &own)), &db, false).unwrap();
    let got = serde_json::to_value(&receipt).unwrap();
    assert_eq!(
        got["skipped"],
        json!({"not_used": 6, "unreadable": 2, "implausible": 1})
    );
    assert_eq!(got["read"], json!({"weight": 1}));
    let stored = fs::read(&db).unwrap();
    for secret in ["SENTINEL", "1901", "Watch", "Menstrual"] {
        assert!(!stored.windows(secret.len()).any(|w| w == secret.as_bytes()));
        assert!(!got.to_string().contains(secret));
    }
}

#[test]
fn a_zip_from_a_phone_in_another_language_is_read() {
    let base = setup("language");
    let packed = base.join("导出.zip");
    let good = export(&quiet(0, 3));
    let entries = [
        ("apple_health_export/export_cda.xml", "never opened"),
        ("apple_health_export/导出.xml", &good),
    ];
    zip(
        &packed,
        &entries.map(|(name, text)| (name, text.as_bytes())),
    );
    assert_eq!(check(&packed).unwrap().read["resting_hr"], 3);
}

#[test]
fn a_failed_import_leaves_no_file_and_no_folder() {
    let base = setup("nothing");
    let bad = base.join("bad.xml");
    fs::write(&bad, "<HealthData><Record>").unwrap();
    fs::create_dir(base.join("mine")).unwrap();
    let db = base.join("mine/new/deep/health.db");
    assert!(import(&bad, &db, false).is_err());
    assert!(base.join("mine").exists() && !base.join("mine/new").exists());

    // A path that is too long for SQLite: the file is made, but cannot be opened as a database.
    let long = base.join("new").join("a".repeat(200)).join("b".repeat(200));
    let long = long.join("c".repeat(200)).join("health.db");
    let good = put(&base, &quiet(0, 3));
    assert!(matches!(
        import(&good, &long, false),
        Err(Error::Database(_))
    ));
    assert!(!base.join("new").exists());
}

#[test]
fn two_imports_into_one_folder_wait_for_each_other() {
    let base = setup("turns");
    let good = put(&base, &quiet(0, 3));
    let held = fs::File::open(&base).unwrap();
    held.lock().unwrap();
    let db = base.join("health.db");
    let mut child = Command::new(env!("CARGO_BIN_EXE_veta-health"))
        .arg("import")
        .args([good.as_path(), "--db".as_ref(), db.as_path()])
        .stdout(std::process::Stdio::null())
        .spawn()
        .unwrap();
    std::thread::sleep(std::time::Duration::from_millis(500));
    assert!(child.try_wait().unwrap().is_none());
    assert!(!db.exists());
    drop(held);
    assert!(child.wait().unwrap().success());
    assert!(db.exists());
}

#[test]
fn replace_follows_what_was_deleted_on_the_phone() {
    let base = setup("replace");
    let db = base.join("db/health.db");
    let get = || serde_json::to_value(summary(&db, 90, NOW).unwrap()).unwrap();
    // Enough of them to fill pages that the new data does not need. 171.3 is stored as it is in memory.
    let mut wrong = String::new();
    for minute in 0..600 {
        let at = format!("2026-06-20 {:02}:{:02}:00 +0000", minute / 60, minute % 60);
        wrong += &quantity("BodyMass", "kg", 171.3, &at);
    }
    let right = quantity("BodyMass", "kg", 71.0, "2026-06-21 05:00:00 +0000");
    import(&put(&base, &(wrong + &right)), &db, false).unwrap();
    let later = put(&base, &right);
    import(&later, &db, false).unwrap();
    assert_eq!(series(&get(), "weight").len(), 2);

    // A damaged file does not take away anything either.
    let before = fs::read(&db).unwrap();
    let bad = base.join("bad.xml");
    fs::write(&bad, "<HealthData><Record>").unwrap();
    assert!(import(&bad, &db, true).is_err());
    assert_eq!(fs::read(&db).unwrap(), before);

    import(&later, &db, true).unwrap();
    assert_eq!(series(&get(), "weight"), ["2026-06-21 71.0"]);
    // Gone from the file too, not only from the tables.
    let bytes = 171.3f64.to_be_bytes();
    let holds = |file: &[u8]| file.windows(8).any(|w| w == bytes);
    assert!(holds(&before) && !holds(&fs::read(&db).unwrap()));

    // It also brings a database of an older version up to date.
    let old = rusqlite::Connection::open(&db).unwrap();
    old.pragma_update(None, "user_version", 1).unwrap();
    drop(old);
    assert!(matches!(import(&later, &db, false), Err(Error::Unsafe(_))));
    import(&later, &db, true).unwrap();
    assert_eq!(series(&get(), "weight"), ["2026-06-21 71.0"]);
}

#[test]
fn exports_of_ios_16_with_two_start_dates_are_read() {
    let base = setup("twice");
    let body = steps(
        WATCH,
        10,
        "2026-06-01 10:00:00 +0000",
        "2026-06-01 10:05:00 +0000",
    );
    let got = report(&base, &body.replace("endDate", "startDate"));
    assert_eq!(series(&got, "steps"), ["2026-06-01 10.0"]);
}

// ---- the days ----

#[test]
fn steps_and_energy_of_watch_and_phone_count_once() {
    let base = setup("overlap");
    let at = |time: &str| format!("2026-06-20 {time}:00 +0000");
    let mut body = steps(WATCH, 600, &at("10:00"), &at("10:30"))
        // Half of it is covered by the Watch.
        + &steps(PHONE, 1000, &at("10:15"), &at("10:45"))
        + &steps(PHONE, 50, &at("10:05"), &at("10:10"))
        + &steps(PHONE, 200, &at("12:00"), &at("12:10"));
    for (source, unit, value) in [(WATCH, "kcal", "30"), (PHONE, "kJ", "418.4")] {
        let kind = "HKQuantityTypeIdentifierActiveEnergyBurned";
        body += &record(kind, source, unit, value, &at("10:00"), &at("10:30"));
    }
    let got = report(&base, &body);
    assert_eq!(series(&got, "steps"), ["2026-06-20 1300.0"]);
    assert_eq!(series(&got, "active_energy"), ["2026-06-20 30.0"]);
}

#[test]
fn the_day_of_the_export_is_not_a_full_day() {
    let base = setup("today");
    let of = |day: &str| {
        steps(
            WATCH,
            500,
            &format!("{day} 07:00:00 +0000"),
            &format!("{day} 07:10:00 +0000"),
        )
    };
    let got = report(&base, &(of("2026-06-29") + &of("2026-06-30")));
    assert_eq!(series(&got, "steps"), ["2026-06-29 500.0"]);
}

#[test]
fn a_day_without_exercise_is_a_zero_only_if_the_watch_was_worn() {
    let base = setup("rest");
    let energy = |day: &str| {
        quantity(
            "ActiveEnergyBurned",
            "kcal",
            300.0,
            &format!("{day} 10:00:00 +0000"),
        )
    };
    let body = quantity(
        "AppleExerciseTime",
        "min",
        20.0,
        "2026-06-10 10:00:00 +0000",
    ) + &energy("2026-06-09")
        + &energy("2026-06-10")
        + &energy("2026-06-11")
        + &energy("2026-06-13");
    let got = report(&base, &body);
    assert_eq!(
        series(&got, "exercise_minutes"),
        ["2026-06-10 20.0", "2026-06-11 0.0", "2026-06-13 0.0"]
    );
}

#[test]
fn rest_days_are_zero_also_when_the_last_exercise_is_long_ago() {
    let base = setup("long-ago");
    let energy = |day: &str| {
        let at = format!("{day} 10:00:00 +0000");
        quantity("ActiveEnergyBurned", "kcal", 300.0, &at)
    };
    let long_ago = quantity(
        "AppleExerciseTime",
        "min",
        20.0,
        "2026-01-10 10:00:00 +0000",
    ) + &energy("2026-01-10")
        + &energy("2026-04-02")
        + &energy("2026-06-20");
    let zeros = ["2026-04-02 0.0", "2026-06-20 0.0"];
    assert_eq!(series(&report(&base, &long_ago), "exercise_minutes"), zeros);
    let again = quantity(
        "AppleExerciseTime",
        "min",
        30.0,
        "2026-06-25 10:00:00 +0000",
    );
    assert_eq!(
        series(&report(&base, &(long_ago + &again)), "exercise_minutes"),
        [zeros[0], zeros[1], "2026-06-25 30.0"]
    );
}

#[test]
fn what_was_typed_in_comes_first() {
    let base = setup("typed");
    let at = |time: &str| format!("2026-06-20 {time}:00 +0000");
    let typed = |entered: &str| {
        steps("Health", 900, &at("10:00"), &at("11:00")).replace(
            "/>\n",
            &format!("><MetadataEntry key=\"HKWasUserEntered\" value=\"{entered}\"/></Record>\n"),
        )
    };
    let watch = steps(WATCH, 100, &at("10:30"), &at("11:30"));
    let got = report(&base, &(watch.clone() + &typed("1")));
    assert_eq!(series(&got, "steps"), ["2026-06-20 950.0"]);
    let got = report(&base, &(watch + &typed("0")));
    assert_eq!(series(&got, "steps"), ["2026-06-20 550.0"]);
}

#[test]
fn a_named_zone_gives_records_near_it_their_own_day() {
    let base = setup("zones");
    // The phone writes every date in the zone it is in at the export, here +0000.
    let night = |from: &str, to: &str, zone: &str| {
        sleep(WATCH, "AsleepCore", from, to).replace(
            "/>\n",
            &format!("><MetadataEntry key=\"HKTimeZone\" value=\"{zone}\"/></Record>\n"),
        )
    };
    let heart = |value: f64, at: &str| quantity("RestingHeartRate", "count/min", value, at);
    // A night in Tokyo, and the heart rate of the 20th from 00:00 there.
    let mut body = night(
        "2026-06-19 14:00:00 +0000",
        "2026-06-19 21:00:00 +0000",
        "Asia/Tokyo",
    ) + &heart(51.0, "2026-06-19 15:00:00 +0000")
        // Then home to New York.
        + &night("2026-06-22 03:00:00 +0000", "2026-06-22 11:00:00 +0000", "America/New_York")
        + &heart(52.0, "2026-06-23 03:30:00 +0000");
    let got = report(&base, &body);
    assert_eq!(
        series(&got, "sleep_hours"),
        ["2026-06-20 7.0", "2026-06-22 8.0"]
    );
    let hearts = ["2026-06-20 51.0", "2026-06-22 52.0"];
    assert_eq!(series(&got, "resting_hr"), hearts);

    // An offset that is not the one of the export was written for that record. In New York it is still the 23rd.
    body += &heart(53.0, "2026-06-24 00:30:00 +0900");
    let got = report(&base, &body);
    assert_eq!(series(&got, "resting_hr")[2], "2026-06-24 53.0");

    // A name that is no zone changes nothing.
    let got = report(
        &base,
        &body
            .replace("Asia/Tokyo", "SENTINEL")
            .replace("America/New_York", ""),
    );
    assert_eq!(series(&got, "resting_hr")[0], "2026-06-19 51.0");
}

#[test]
fn the_other_side_of_a_clock_change_keeps_its_days() {
    let base = setup("winter");
    // An export in winter writes a summer midnight in New York as 23:00 of the day before.
    let mut body = String::new();
    for day in 19..22 {
        let at = format!("2026-06-{day} 23:00:00 -0500");
        body += &quantity("RestingHeartRate", "count/min", f64::from(day + 30), &at);
    }
    let zone = "<MetadataEntry key=\"HKTimeZone\" value=\"America/New_York\"/>";
    body += &format!(
        "<Workout workoutActivityType=\"HKWorkoutActivityTypeYoga\" sourceName=\"{WATCH}\" startDate=\"2026-06-20 23:10:00 -0500\" endDate=\"2026-06-20 23:40:00 -0500\">{zone}</Workout>\n"
    );
    let xml = put(&base, &body);
    let text = fs::read_to_string(&xml).unwrap();
    fs::write(&xml, text.replace("09:00:00 +0000", "04:00:00 -0500")).unwrap();
    let db = base.join("db/health.db");
    import(&xml, &db, false).unwrap();
    let got = serde_json::to_value(summary(&db, 90, NOW).unwrap()).unwrap();
    let days = ["2026-06-20 49.0", "2026-06-21 50.0", "2026-06-22 51.0"];
    assert_eq!(series(&got, "resting_hr"), days);
    assert_eq!(got["workouts"][0]["day"], "2026-06-21");
}

#[test]
fn a_night_over_midnight_with_stages_nap_and_phone() {
    let base = setup("night");
    let on = |time: &str| {
        let day = if time > "20" { 19 } else { 20 };
        format!("2026-06-{day} {time}:00 +0000")
    };
    let part =
        |source: &str, stage: &str, from: &str, to: &str| sleep(source, stage, &on(from), &on(to));
    let body = part(WATCH, "AsleepCore", "23:00", "02:00")
        + &part(WATCH, "Awake", "02:00", "02:30")
        + &part(WATCH, "AsleepDeep", "02:30", "04:00")
        + &part(WATCH, "AsleepREM", "04:00", "06:00")
        // The phone thinks the whole night was sleep, and has half an hour more at the start.
        + &part(PHONE, "AsleepUnspecified", "22:30", "06:00")
        + &part(PHONE, "InBed", "22:00", "07:00")
        + &part(WATCH, "AsleepCore", "14:00", "14:45");
    let got = report(&base, &body);
    assert_eq!(series(&got, "sleep_hours"), ["2026-06-20 7.8"]);
    let why = signal(&got, "sleep_hours")["why"].as_str().unwrap();
    assert!(
        why.contains("(core 3.8, deep 1.5, REM 2, with 1 nap of 0.8 h)"),
        "{why}"
    );
}

#[test]
fn clock_changes_and_travel() {
    let base = setup("clock");
    // New York: 02:00 becomes 03:00 on 2026-03-08, and 02:00 becomes 01:00 on 2026-11-01.
    let body = sleep(
        WATCH,
        "AsleepCore",
        "2026-03-07 23:00:00 -0500",
        "2026-03-08 07:00:00 -0400",
    ) + &sleep(
        WATCH,
        "AsleepCore",
        "2025-11-01 23:00:00 -0400",
        "2025-11-02 07:00:00 -0500",
    )
        // 23:30 in Tokyo and 23:30 in Los Angeles are both the evening of the 10th.
        + &steps(WATCH, 100, "2026-04-10 23:30:00 +0900", "2026-04-10 23:40:00 +0900")
        + &steps(WATCH, 10, "2026-04-10 23:30:00 -0700", "2026-04-10 23:40:00 -0700")
        + &steps(WATCH, 1, "2026-04-11 00:00:00 +0900", "2026-04-11 00:10:00 +0900");
    let db = base.join("db/health.db");
    import(&put(&base, &body), &db, false).unwrap();
    let got = serde_json::to_value(summary(&db, 365, NOW).unwrap()).unwrap();
    assert_eq!(
        series(&got, "sleep_hours"),
        ["2025-11-02 9.0", "2026-03-08 7.0"]
    );
    assert_eq!(
        series(&got, "steps"),
        ["2026-04-10 110.0", "2026-04-11 1.0"]
    );
}

#[test]
fn an_early_night_before_midnight_belongs_to_the_next_day() {
    let base = setup("early");
    // Awake for more than an hour in between.
    let body = sleep(
        WATCH,
        "AsleepCore",
        "2026-06-19 21:30:00 +0000",
        "2026-06-19 23:30:00 +0000",
    ) + &sleep(
        WATCH,
        "AsleepCore",
        "2026-06-20 01:00:00 +0000",
        "2026-06-20 06:00:00 +0000",
    );
    assert_eq!(
        series(&report(&base, &body), "sleep_hours"),
        ["2026-06-20 7.0"]
    );
}

#[test]
fn wrist_temperature_belongs_to_the_morning() {
    let base = setup("wrist");
    let kind = "HKQuantityTypeIdentifierAppleSleepingWristTemperature";
    let body = record(
        kind,
        WATCH,
        "degF",
        "95",
        "2026-06-19 23:10:00 +0000",
        "2026-06-20 06:10:00 +0000",
    ) + &record(
        kind,
        WATCH,
        "degC",
        "35.2",
        "2026-06-21 00:10:00 +0000",
        "2026-06-21 06:10:00 +0000",
    );
    let got = report(&base, &body);
    assert_eq!(
        series(&got, "wrist_temp"),
        ["2026-06-20 35.0", "2026-06-21 35.2"]
    );
}

#[test]
fn workouts_of_old_and_new_exports() {
    let base = setup("workouts");
    let make = |kind: &str, source: &str, from: &str, to: &str, more: &str, inside: &str| {
        format!(
            "<Workout workoutActivityType=\"HKWorkoutActivityType{kind}\" sourceName=\"{source}\" startDate=\"2026-06-20 {from}:00 +0000\" endDate=\"2026-06-20 {to}:00 +0000\" {more}>{inside}</Workout>\n"
        )
    };
    let energy = "type=\"HKQuantityTypeIdentifierActiveEnergyBurned\"";
    let inside = format!(
        "<WorkoutActivity><WorkoutStatistics {energy} sum=\"1\" unit=\"Cal\"/></WorkoutActivity>
         <WorkoutStatistics {energy} sum=\"1255.2\" unit=\"kJ\"/>
         <WorkoutStatistics type=\"HKQuantityTypeIdentifierHeartRate\" average=\"141.6\" unit=\"count/min\"/>"
    );
    let body = make(
        "Running",
        WATCH,
        "10:00",
        "10:40",
        "duration=\"1830\" durationUnit=\"s\"",
        &inside,
    ) + &make("Running", "Some Run App", "10:01", "10:41", "", "")
        + &make(
            "TraditionalStrengthTraining",
            PHONE,
            "12:00",
            "12:20",
            "totalEnergyBurned=\"90\" totalEnergyBurnedUnit=\"Cal\"",
            "",
        );
    // One without a number, before or after the good one, takes nothing away.
    let empty =
        "<WorkoutStatistics type=\"HKQuantityTypeIdentifierHeartRate\" unit=\"count/min\"/>";
    for body in [
        body.replace("<WorkoutActivity>", &format!("{empty}<WorkoutActivity>")),
        body.replace("</Workout>", &format!("{empty}</Workout>")),
    ] {
        assert_eq!(report(&base, &body)["workouts"][0]["avg_hr"], 142.0);
    }
    let got = report(&base, &body);
    assert_eq!(
        got["workouts"],
        json!([
            {"day": "2026-06-20", "kind": "running", "minutes": 30.5, "kcal": 300.0, "avg_hr": 142.0},
            {"day": "2026-06-20", "kind": "traditional strength training", "minutes": 20.0, "kcal": 90.0, "avg_hr": null},
        ])
    );
}

// ---- the diagnostics ----

#[test]
fn thirteen_days_are_not_enough_and_fourteen_are() {
    let base = setup("enough");
    let few = report(&base, &quiet(0, 14));
    let hr = signal(&few, "resting_hr");
    assert_eq!(
        (&hr["state"], &hr["baseline"]),
        (&json!("unknown"), &Value::Null)
    );
    assert!(hr["why"].as_str().unwrap().contains("13 days of data"));
    assert_eq!(few["readiness"]["score"], Value::Null);

    let enough = report(&base, &quiet(0, 15));
    let hr = signal(&enough, "resting_hr");
    assert_eq!(hr["state"], "usual");
    assert_eq!(
        hr["baseline"],
        json!({"median": 55.0, "low": 53.0, "high": 57.0, "days": 14})
    );
}

#[test]
fn three_days_above_the_usual_make_a_note() {
    let base = setup("above");
    let mut body = quiet(3, 25);
    for back in 0..3 {
        let at = format!("{} 05:00:00 +0000", day(back));
        body += &quantity("RestingHeartRate", "count/min", 61.0, &at);
    }
    let got = report(&base, &body);
    let hr = signal(&got, "resting_hr");
    assert_eq!(
        (&hr["state"], &hr["latest"]["day"]),
        (&json!("above"), &json!("2026-06-30"))
    );
    // The usual value is 55: 13 days of it, 12 of 54 and the first 2 of 61.
    // The other parts are three days old, and one part alone is no readiness.
    assert_eq!(
        says(&got),
        [
            "Resting heart rate is 6 bpm above your usual for 3 days.",
            "Readiness needs two of its four parts, and 1 can be judged now."
        ]
    );
    assert_eq!(got["notes"][0]["level"], "watch");
    assert_eq!(got["notes"][0]["signals"], json!(["resting_hr"]));
}

#[test]
fn readiness_shows_every_part_and_adds_up() {
    let base = setup("ready");
    let usual = report(&base, &quiet(0, 28));
    let score = usual["readiness"]["score"].as_u64().unwrap();
    assert!((75..=90).contains(&score), "{score}");
    assert_eq!(usual["readiness"]["missing"], json!([]));

    // A bad night and a high heart rate, with nothing known about breathing.
    let quiet: String = quiet(1, 28)
        .split_inclusive('\n')
        .filter(|line| !line.contains("Respiratory"))
        .collect();
    let at = "2026-06-30 05:00:00 +0000";
    let body = quiet
        + &quantity("RestingHeartRate", "count/min", 59.0, at)
        + &quantity("HeartRateVariabilitySDNN", "ms", 60.0, at)
        + &sleep(WATCH, "AsleepCore", "2026-06-30 01:00:00 +0000", at);
    let bad = report(&base, &body);
    let ready = &bad["readiness"];
    assert_eq!(ready["missing"], json!(["respiratory_rate"]));
    let parts = ready["parts"].as_array().unwrap();
    let sum = |key: &str| {
        parts
            .iter()
            .map(|part| part[key].as_f64().unwrap())
            .sum::<f64>()
    };
    assert_eq!(sum("max"), 85.0);
    assert_eq!(
        ready["score"].as_f64().unwrap(),
        (sum("points") / sum("max") * 100.0).round()
    );
    assert!(ready["score"].as_u64().unwrap() < 50, "{ready}");
    assert_eq!(parts[2]["points"], 0);
    assert_eq!(
        parts[1]["why"],
        "Resting heart rate is 59 bpm, 4 above your usual 55; lower gives more points."
    );
}

#[test]
fn old_and_missing_data_say_so() {
    let base = setup("old");
    let db = base.join("db/health.db");
    let none = serde_json::to_value(summary(&db, 90, NOW).unwrap()).unwrap();
    assert_eq!(
        none["source"],
        json!({"state": "unknown", "as_of": null, "reason": "No Health export has been imported yet."})
    );
    assert_eq!(none["signals"].as_array().unwrap().len(), 11);
    assert!(!db.exists());

    import(&put(&base, &quiet(0, 28)), &db, false).unwrap();
    let old = serde_json::to_value(summary(&db, 90, NOW + 10 * 86_400).unwrap()).unwrap();
    assert_eq!(old["source"]["state"], "stale");
    assert_eq!(old["source"]["as_of"], "2026-06-30T09:00:00Z");
    assert_eq!(old["range"]["to"], "2026-06-30");
    assert_eq!(old["readiness"]["score"], Value::Null);
    assert_eq!(
        says(&old),
        ["The newest export is 10 days old, so no readiness is given."]
    );
    let early = summary(&db, 90, NOW - 10 * 86_400).unwrap();
    assert_eq!(early.source.state, "unknown");
}

#[test]
fn a_trend_is_the_change_over_28_days() {
    let base = setup("trend");
    let mut body = String::new();
    for back in 0..28 {
        let value = 80.0 - f64::from(28 - back) * 0.1;
        // One odd day does not bend it.
        let value = if back == 9 { 95.0 } else { value };
        let at = format!("{} 07:00:00 +0000", day(back));
        body += &quantity("BodyMass", "kg", value, &at);
    }
    let got = report(&base, &body);
    let trend = signal(&got, "weight")["trend_28d"].as_f64().unwrap();
    assert!((-2.9..=-2.7).contains(&trend), "{trend}");
}

#[test]
fn the_json_has_exactly_the_agreed_shape() {
    fn keys(value: &Value) -> Vec<&str> {
        let mut keys: Vec<&str> = value
            .as_object()
            .unwrap()
            .keys()
            .map(String::as_str)
            .collect();
        keys.sort_unstable();
        keys
    }
    let base = setup("shape");
    let workout = "<Workout workoutActivityType=\"HKWorkoutActivityTypeYoga\" startDate=\"2026-06-20 10:00:00 +0000\" endDate=\"2026-06-20 11:00:00 +0000\"/>";
    let got = report(&base, &(quiet(1, 28) + workout));
    let top = [
        "generated_at",
        "notes",
        "range",
        "readiness",
        "signals",
        "source",
        "version",
        "workouts",
    ];
    assert_eq!(keys(&got), top);
    assert_eq!(
        (&got["version"], &got["generated_at"]),
        (&json!(1), &json!("2026-06-30T12:00:00Z"))
    );
    assert_eq!(
        got["range"],
        json!({"from": "2026-04-02", "to": "2026-06-30"})
    );
    assert_eq!(
        got["source"],
        json!({"state": "live", "as_of": "2026-06-30T09:00:00Z"})
    );
    let units: Vec<_> = got["signals"]
        .as_array()
        .unwrap()
        .iter()
        .map(|signal| {
            let all = [
                "baseline",
                "id",
                "latest",
                "series",
                "state",
                "trend_28d",
                "unit",
                "why",
            ];
            assert_eq!(keys(signal), all);
            format!(
                "{} {}",
                signal["id"].as_str().unwrap(),
                signal["unit"].as_str().unwrap()
            )
        })
        .collect();
    let agreed = [
        "resting_hr bpm",
        "hrv_sdnn ms",
        "sleep_hours h",
        "respiratory_rate br/min",
        "spo2 %",
        "wrist_temp degC",
        "vo2max ml/kg/min",
        "steps count",
        "active_energy kcal",
        "exercise_minutes min",
        "weight kg",
    ];
    assert_eq!(units, agreed);
    assert_eq!(keys(&got["readiness"]), ["missing", "parts", "score"]);
    assert_eq!(
        keys(&got["readiness"]["parts"][0]),
        ["id", "max", "points", "why"]
    );
    assert_eq!(
        keys(&got["workouts"][0]),
        ["avg_hr", "day", "kcal", "kind", "minutes"]
    );
}

// ---- privacy ----

#[test]
fn the_database_is_private_or_refused() {
    let base = setup("modes");
    let mode = |path: &Path| fs::metadata(path).unwrap().mode() & 0o777;
    let xml = put(&base, &quiet(0, 3));
    let db = base.join("new/deep/health.db");
    import(&xml, &db, false).unwrap();
    assert_eq!(mode(&db), 0o600);
    assert_eq!(mode(db.parent().unwrap()), 0o700);
    assert_eq!(mode(&base.join("new")), 0o700);

    let refused = |db: &Path| {
        assert!(matches!(import(&xml, db, false), Err(Error::Unsafe(_))));
        assert!(matches!(summary(db, 90, NOW), Err(Error::Unsafe(_))));
    };
    fs::set_permissions(&db, fs::Permissions::from_mode(0o640)).unwrap();
    refused(&db);
    fs::set_permissions(&db, fs::Permissions::from_mode(0o600)).unwrap();

    let link = base.join("link.db");
    symlink(&db, &link).unwrap();
    refused(&link);

    let open = base.join("open");
    fs::create_dir(&open).unwrap();
    fs::set_permissions(&open, fs::Permissions::from_mode(0o755)).unwrap();
    assert!(matches!(
        import(&xml, &open.join("health.db"), false),
        Err(Error::Unsafe(_))
    ));
    assert!(!open.join("health.db").exists());

    // The database of another program stays as it is.
    let other = base.join("other.db");
    let foreign = rusqlite::Connection::open(&other).unwrap();
    foreign.execute_batch("CREATE TABLE mine (a)").unwrap();
    drop(foreign);
    fs::set_permissions(&other, fs::Permissions::from_mode(0o600)).unwrap();
    let before = fs::read(&other).unwrap();
    refused(&other);
    assert_eq!(fs::read(&other).unwrap(), before);
}

#[test]
fn the_command_never_repeats_values_names_or_paths() {
    let base = setup("command");
    let db = base.join("db/health.db");
    let db = db.to_str().unwrap();
    let good = put(&base, &quiet(0, 20));
    let good = good.to_str().unwrap();
    let out = run(&["import", good, "--check"]);
    assert!(out.status.success());
    let dry: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(
        (&dry["imported"], &dry["added"]),
        (&json!(false), &Value::Null)
    );
    assert_eq!(dry["read"]["sleep_hours"], 20);
    assert!(!base.join("db").exists());
    assert!(run(&["import", good, "--db", db]).status.success());
    let out = run(&["summary", "--db", db, "--days", "7"]);
    let got: Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(got["version"], 1);

    let bad = base.join("SENTINEL.xml");
    let line = quantity(
        "RestingHeartRate",
        "count/min",
        123.456,
        "2026-06-01 05:00:00 +0000",
    );
    let mut text = export(&line.replace(WATCH, "SENTINEL"));
    let _ = write!(text, "<SENTINEL a=\"123.456\"></123.456>");
    fs::write(&bad, text).unwrap();
    let bad = bad.to_str().unwrap();
    for (args, code) in [
        (vec!["import", bad, "--db", db], 6),
        (vec!["import", bad, "--check"], 6),
        (vec!["import", "SENTINEL", "--db", db], 4),
        (vec!["import", bad], 2),
        (vec!["import", bad, "--db"], 2),
        (vec!["import", good, "--check", "--replace"], 2),
        (vec!["summary", "--db", db, "--replace"], 2),
        (vec!["import", good, "--db", good], 5),
        (vec!["summary", "--db", db, "--days", "0"], 2),
        (vec!["summary", "--db", db, "--days", "SENTINEL"], 2),
        (vec!["summary", "--SENTINEL", db], 2),
        (vec!["SENTINEL"], 2),
        (vec![], 2),
    ] {
        let out = run(&args);
        assert_eq!(out.status.code(), Some(code), "{args:?}");
        assert!(out.stdout.is_empty());
        let text = String::from_utf8(out.stderr).unwrap();
        assert!(!text.is_empty());
        for secret in ["SENTINEL", "123", base.to_str().unwrap()] {
            assert!(!text.contains(secret), "{text}");
        }
    }
}
