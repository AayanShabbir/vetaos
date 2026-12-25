//! Opens the export without unpacking anything to disk.
use std::fs::File;
use std::io::{self, BufRead, BufReader, Read, Seek};
use std::path::Path;

use rustix::fs::{CWD, FileType, Mode, OFlags};
use zip::ZipArchive;
use zip::result::ZipError;

use crate::{Error, Place, Progress};

const FOLDER: &[u8] = b"apple_health_export/";
/// No single tag, text or comment of a real export comes near this.
const MAX_PIECE: usize = 1024 * 1024;

struct Limits {
    entries: usize,
    /// Unpacked bytes, whatever the zip claims.
    bytes: u64,
    /// Unpacked bytes for each byte of the zip, looked at after `ratio_from` bytes.
    /// An export packs about 20 to 1; the format itself allows over 1000 to 1.
    ratio: u64,
    ratio_from: u64,
}

const LIMITS: Limits = Limits {
    entries: 200_000,
    bytes: 64 << 30,
    ratio: 200,
    ratio_from: 64 << 20,
};

/// Called about once for each of these many bytes.
const LOOK_EVERY: u64 = 1024 * 1024;

/// Says how far the reading is. `false` stops it.
pub type Watch<'a> = &'a mut dyn FnMut(Progress) -> bool;

/// Hands `work` the XML inside a zip, or a bare XML file. The first bytes decide, not the name.
pub fn with_xml<T>(
    path: &Path,
    watch: Watch<'_>,
    work: impl FnOnce(Meter<Box<dyn Read + '_>>) -> Result<T, Error>,
) -> Result<T, Error> {
    with_limits(path, &LIMITS, watch, work)
}

fn with_limits<T>(
    path: &Path,
    limits: &Limits,
    watch: Watch<'_>,
    work: impl FnOnce(Meter<Box<dyn Read + '_>>) -> Result<T, Error>,
) -> Result<T, Error> {
    // NONBLOCK so that a pipe cannot hang us.
    let flags = OFlags::RDONLY | OFlags::NONBLOCK | OFlags::CLOEXEC;
    let fd = rustix::fs::openat(CWD, path, flags, Mode::empty())?;
    let info = rustix::fs::fstat(&fd)?;
    if FileType::from_raw_mode(info.st_mode) != FileType::RegularFile {
        return Err(Error::Unsafe("the export is not a regular file"));
    }
    let mut file = File::from(fd);
    let mut head = Vec::new();
    file.by_ref().take(2).read_to_end(&mut head)?;
    file.rewind()?;
    let packed = file.metadata()?.len();
    if head != b"PK" {
        let file = Watched::new(file, packed, watch);
        return work(Meter::new(Box::new(file), limits.bytes));
    }

    let mut zip = ZipArchive::new(BufReader::new(file)).map_err(|err| {
        zip_error(
            err,
            "the list of files at the end of the zip is missing or unreadable",
        )
    })?;
    if zip.len() > limits.entries {
        return Err(Error::Unsafe("the zip holds too many files"));
    }
    if zip.has_duplicate_names() {
        return Err(Error::Unsafe("the zip holds two files with the same name"));
    }
    if zip.file_names_raw().any(is_odd) {
        return Err(Error::Unsafe(
            "the zip holds a path that leaves its own folder",
        ));
    }
    // Only this one entry is ever opened: no clinical records, routes or ECG files.
    let place = find(zip.file_names_raw())?;
    let entry = zip
        .by_index(place)
        .map_err(|err| zip_error(err, "the entry of export.xml is unreadable"))?;
    if !entry.is_file() || entry.is_symlink() {
        return Err(Error::Unsafe("export.xml in the zip is not a plain file"));
    }
    let most = limits
        .bytes
        .min(packed.saturating_mul(limits.ratio).max(limits.ratio_from));
    if entry.size() > most {
        return Err(Error::Unsafe(TOO_BIG));
    }
    let size = entry.size();
    let entry = Watched::new(entry, size, watch);
    work(Meter::new(Box::new(entry), most))
}

/// Tells `watch` about every piece, and ends the reading when it says so.
struct Watched<'a, R> {
    inner: R,
    progress: Progress,
    told: u64,
    watch: Watch<'a>,
}

/// The error that only `Watched` makes.
#[derive(Debug)]
struct Stop;

impl std::fmt::Display for Stop {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("stopped")
    }
}

impl std::error::Error for Stop {}

impl<'a, R> Watched<'a, R> {
    fn new(inner: R, of: u64, watch: Watch<'a>) -> Self {
        Self {
            inner,
            progress: Progress { read: 0, of },
            told: 0,
            watch,
        }
    }
}

impl<R: Read> Read for Watched<'_, R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let count = self.inner.read(buf)?;
        self.progress.read += count as u64;
        if count == 0 || self.told == 0 || self.progress.read - self.told >= LOOK_EVERY {
            self.told = self.progress.read;
            if !(self.watch)(self.progress) {
                return Err(io::Error::other(Stop));
            }
        }
        Ok(count)
    }
}

const TOO_BIG: &str = "the file unpacks to far more than an export does";

/// The phone names the file in its own language: `export.xml`, `exportar.xml`, `导出.xml`. The clinical document
/// next to it is always `export_cda.xml`. If there is any doubt, nothing is opened.
fn find<'a>(names: impl Iterator<Item = &'a [u8]>) -> Result<usize, Error> {
    let mut found = None;
    for (place, name) in names.enumerate() {
        let Some(name) = name.strip_prefix(FOLDER) else {
            continue;
        };
        let low = name.to_ascii_lowercase();
        if low == b"export.xml" {
            return Ok(place);
        }
        if name.contains(&b'/') || !low.ends_with(b".xml") || low.ends_with(b"_cda.xml") {
            continue;
        }
        if found.replace(place).is_some() {
            return Err(Error::NotHealth(
                "the zip has several files that could be the export, unpack it and give the right one",
            ));
        }
    }
    found.ok_or(Error::NotHealth(
        "the zip has no export in apple_health_export",
    ))
}

fn is_odd(name: &[u8]) -> bool {
    name.first() == Some(&b'/')
        || name.iter().any(|b| matches!(b, b'\\' | 0))
        || name.get(1) == Some(&b':')
        || name.split(|b| *b == b'/').any(|part| part == b"..")
}

fn zip_error(err: ZipError, what: &'static str) -> Error {
    match err {
        ZipError::Io(err) if err.raw_os_error().is_some() => Error::Io(err),
        ZipError::UnsupportedArchive(_) | ZipError::CompressionMethodNotSupported(_) => {
            Error::Unsafe("the zip is locked or packed in a way the Health app never uses")
        }
        _ => Error::Broken { what, at: None },
    }
}

/// Counts lines and bytes, and stops a piece or a file that grows without end.
pub struct Meter<R> {
    inner: BufReader<R>,
    place: Place,
    most: u64,
    left: usize,
    fault: Option<Error>,
}

impl<R: Read> Meter<R> {
    fn new(inner: R, most: u64) -> Self {
        Self {
            inner: BufReader::with_capacity(64 * 1024, inner),
            place: Place { line: 1, byte: 0 },
            most,
            left: MAX_PIECE,
            fault: None,
        }
    }

    /// Starts the next piece and says where it begins.
    pub fn next_piece(&mut self) -> Place {
        self.left = MAX_PIECE;
        self.place
    }

    /// Why reading stopped, if it stopped here and not in the XML.
    pub fn fault(&mut self) -> Option<Error> {
        self.fault.take()
    }

    fn stop(&mut self, fault: Error) -> io::Error {
        self.fault = Some(fault);
        io::ErrorKind::InvalidData.into()
    }
}

impl<R: Read> BufRead for Meter<R> {
    fn fill_buf(&mut self) -> io::Result<&[u8]> {
        let at = Some(self.place);
        if self.left == 0 {
            let what = "one piece of the file never ends";
            return Err(self.stop(Error::Broken { what, at }));
        }
        if self.place.byte > self.most {
            return Err(self.stop(Error::Unsafe(TOO_BIG)));
        }
        if let Err(err) = self.inner.fill_buf() {
            if err.kind() == io::ErrorKind::Interrupted {
                return Err(err);
            }
            if err.get_ref().is_some_and(|inner| inner.is::<Stop>()) {
                return Err(self.stop(Error::Stopped));
            }
            // The unpacker's own complaints carry no system error number.
            let what = "the packed data is damaged";
            return Err(self.stop(match err.raw_os_error() {
                Some(_) => Error::Io(err),
                None => Error::Broken { what, at },
            }));
        }
        let ready = self.inner.buffer();
        Ok(&ready[..ready.len().min(self.left)])
    }

    fn consume(&mut self, count: usize) {
        let used = &self.inner.buffer()[..count];
        self.place.line += used.iter().filter(|b| **b == b'\n').count() as u64;
        self.place.byte += count as u64;
        self.left -= count;
        self.inner.consume(count);
    }
}

impl<R: Read> Read for Meter<R> {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        let ready = self.fill_buf()?;
        let count = ready.len().min(buf.len());
        buf[..count].copy_from_slice(&ready[..count]);
        self.consume(count);
        Ok(count)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn odd_paths_are_seen() {
        for bad in [
            "../export.xml",
            "a/../../b",
            "/etc/x",
            "a\\b",
            "C:x",
            "a/..",
            "a\0b",
        ] {
            assert!(is_odd(bad.as_bytes()), "{bad}");
        }
        for good in [
            "apple_health_export/export.xml",
            "apple_health_export/workout-routes/a..b.gpx",
        ] {
            assert!(!is_odd(good.as_bytes()), "{good}");
        }
    }

    #[test]
    fn the_export_is_found_in_every_language() {
        let look = |names: &[&str]| {
            let paths = names
                .iter()
                .map(|name| format!("apple_health_export/{name}"));
            let paths: Vec<String> = paths.collect();
            find(paths.iter().map(String::as_bytes))
        };
        let cda = "export_cda.xml";
        for name in [
            "export.xml",
            "Export.xml",
            "exportacio\u{301}n.xml",
            "导出.xml",
        ] {
            assert_eq!(look(&["a/b.xml", cda, name]).unwrap(), 2);
        }
        assert_eq!(look(&["other.xml", "export.xml"]).unwrap(), 1);
        for bad in [&[cda][..], &[cda, "a/b.xml", "c.gpx"], &["a.xml", "b.xml"]] {
            assert!(matches!(look(bad), Err(Error::NotHealth(_))));
        }
    }

    #[test]
    fn a_stream_stops_at_the_limit_even_if_the_zip_lies_about_its_size() {
        let mut meter = Meter::new(io::repeat(b' '), 200_000);
        let mut total = 0;
        let stopped = loop {
            meter.next_piece();
            match meter.fill_buf() {
                Ok(ready) => {
                    let count = ready.len();
                    total += count;
                    meter.consume(count);
                }
                Err(_) => break meter.fault(),
            }
        };
        assert!(matches!(stopped, Some(Error::Unsafe(TOO_BIG))));
        assert!(total < 300_000);
    }
}
