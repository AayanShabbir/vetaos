//! A made-up export of 200 MB, to show that memory does not grow with the file.
#![cfg(target_os = "linux")]
use std::fs;
use std::io::{BufWriter, Write};
use std::os::unix::fs::DirBuilderExt;
use std::path::Path;
use std::process::{Command, Stdio};
use std::thread::sleep;
use std::time::{Duration, Instant};

const MB: usize = 1024 * 1024;

/// One "minute" writes a heart rate, energy and steps of the Watch and steps of the phone, and a part of a night.
fn write_export(path: &Path, size: usize) {
    let mut out = BufWriter::new(fs::File::create(path).unwrap());
    let mut written = 0;
    let mut minute = 0u32;
    out.write_all(b"<?xml version=\"1.0\"?>\n<!DOCTYPE HealthData [<!ELEMENT HealthData ANY>]>\n<HealthData>\n<ExportDate value=\"2026-06-30 09:00:00 +0000\"/>\n").unwrap();
    while written < size {
        let (year, month, day) = (
            2026 - minute / 483_840,
            minute / 40_320 % 12 + 1,
            minute / 1440 % 28 + 1,
        );
        let time = format!(
            "{year}-{month:02}-{day:02} {:02}:{:02}",
            minute / 60 % 24,
            minute % 60
        );
        let mut text = String::new();
        for (kind, source, unit, value) in [
            (
                "QuantityTypeIdentifierHeartRate",
                "Watch",
                "count/min",
                format!("{}", 50 + minute * 7 % 90),
            ),
            (
                "QuantityTypeIdentifierActiveEnergyBurned",
                "Watch",
                "kcal",
                format!("{}.{}", minute % 9, minute * 13 % 1000),
            ),
            (
                "QuantityTypeIdentifierStepCount",
                "Watch",
                "count",
                format!("{}", minute * 11 % 120),
            ),
            (
                "QuantityTypeIdentifierStepCount",
                "iPhone",
                "count",
                format!("{}", minute * 17 % 110),
            ),
            (
                "CategoryTypeIdentifierSleepAnalysis",
                "Watch",
                "",
                "HKCategoryValueSleepAnalysisAsleepCore".to_string(),
            ),
        ] {
            text += &format!(
                " <Record type=\"HK{kind}\" sourceName=\"Made-up {source}\" sourceVersion=\"26.1\" device=\"&lt;&lt;HKDevice: 0x{:x}&gt;, name:Apple {source}, manufacturer:Apple Inc., model:{source}, hardware:{source}7,1&gt;\" unit=\"{unit}\" creationDate=\"{time}:59 +0000\" startDate=\"{time}:00 +0000\" endDate=\"{time}:59 +0000\" value=\"{value}\">\n  <MetadataEntry key=\"HKMetadataKeyMade-up\" value=\"1\"/>\n </Record>\n",
                minute.wrapping_mul(2_654_435_761)
            );
        }
        out.write_all(text.as_bytes()).unwrap();
        written += text.len();
        minute += 1;
    }
    out.write_all(b"</HealthData>\n").unwrap();
    out.flush().unwrap();
}

/// Peak resident memory in KB, as the kernel counts it, and the time.
fn peak(args: &[&str]) -> (usize, Duration) {
    let start = Instant::now();
    let mut child = Command::new(env!("CARGO_BIN_EXE_veta-health"))
        .args(args)
        .stdout(Stdio::null())
        .spawn()
        .unwrap();
    let status = format!("/proc/{}/status", child.id());
    let mut most = 0;
    let code = loop {
        // The high-water mark only grows, so the last look before the end is the peak.
        let text = fs::read_to_string(&status).unwrap_or_default();
        let line = text.lines().find_map(|line| line.strip_prefix("VmHWM:"));
        let now = line.and_then(|line| line.trim().trim_end_matches(" kB").parse().ok());
        most = most.max(now.unwrap_or(0));
        if let Some(code) = child.try_wait().unwrap() {
            break code;
        }
        sleep(Duration::from_millis(2));
    };
    assert!(code.success());
    (most, start.elapsed())
}

#[test]
fn memory_stays_flat_for_200_mb() {
    let base = Path::new(env!("CARGO_TARGET_TMPDIR")).join("flat");
    let _ = fs::remove_dir_all(&base);
    fs::DirBuilder::new().mode(0o700).create(&base).unwrap();
    let mut peaks = Vec::new();
    for size in [40, 200] {
        let xml = base.join(format!("{size}.xml"));
        let db = base.join(format!("{size}.db"));
        write_export(&xml, size * MB);
        let (xml, db) = (xml.to_str().unwrap(), db.to_str().unwrap());
        for args in [
            &["import", xml, "--check"][..],
            &["import", xml, "--db", db],
        ] {
            let (kb, time) = peak(args);
            println!("{size} MB {}: peak {kb} KB, {time:.1?}", args[2]);
            peaks.push(kb);
        }
    }
    let _ = fs::remove_dir_all(&base);
    // Five times the file: the same memory, give or take 8 MB, and never more than 64 MB.
    assert!(peaks[2] < peaks[0] + 8 * 1024, "{peaks:?}");
    assert!(peaks[3] < peaks[1] + 8 * 1024, "{peaks:?}");
    assert!(peaks.iter().all(|kb| *kb < 64 * 1024), "{peaks:?}");
}
