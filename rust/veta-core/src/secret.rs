use std::fmt;
use std::fs::{self, File, OpenOptions};
use std::io::Read;
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::path::Path;

use nix::fcntl::OFlag;
use subtle::ConstantTimeEq;

const MAX_BYTES: u64 = 4096;

/// A token. It cannot be printed: `Debug` hides it and there is no `Display`.
#[derive(Clone)]
pub struct Secret(String);

impl fmt::Debug for Secret {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("Secret(..)")
    }
}

/// `N` random bytes as hex digits.
pub(crate) fn random_hex<const N: usize>() -> Result<String, &'static str> {
    let mut bytes = [0u8; N];
    getrandom::fill(&mut bytes).map_err(|_| "the system gave no random numbers")?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

impl Secret {
    pub fn random() -> Result<Self, &'static str> {
        random_hex::<32>().map(Self)
    }

    /// Reads a token file that only this user can read. The error is a fixed sentence.
    pub fn read(path: &Path) -> Result<Self, &'static str> {
        // NONBLOCK so that a planted pipe cannot hang us.
        let file = OpenOptions::new()
            .read(true)
            .custom_flags((OFlag::O_NOFOLLOW | OFlag::O_NONBLOCK).bits())
            .open(path)
            .map_err(|_| "it cannot be opened")?;
        check_private(&file)?;
        let mut text = String::new();
        file.take(MAX_BYTES)
            .read_to_string(&mut text)
            .map_err(|_| "it cannot be read")?;
        let token = text.trim_ascii();
        // The same characters in a header, in JSON and in the search for a leaked token.
        let plain = |b: u8| b.is_ascii_graphic() && b != b'"' && b != b'\\';
        if token.len() < 8 || !token.bytes().all(plain) {
            return Err("it holds no usable token");
        }
        Ok(Self(token.into()))
    }

    pub fn matches(&self, given: &[u8]) -> bool {
        self.0.as_bytes().ct_eq(given).into()
    }

    /// For the one place that must send it on.
    pub fn expose(&self) -> &str {
        &self.0
    }
}

/// The folder of `path` belongs to this user and nobody else can put other files there.
pub(crate) fn check_folder(path: &Path) -> Result<(), &'static str> {
    let folder = match path.parent() {
        Some(folder) if !folder.as_os_str().is_empty() => folder,
        _ => return Err("write the full path"),
    };
    let info = fs::symlink_metadata(folder).map_err(|_| "its folder cannot be read")?;
    if !info.is_dir() || info.uid() != nix::unistd::geteuid().as_raw() || info.mode() & 0o022 != 0 {
        return Err("its folder must belong to this user, and no other may write to it");
    }
    Ok(())
}

pub(crate) fn check_private(file: &File) -> Result<(), &'static str> {
    let info = file.metadata().map_err(|_| "it cannot be checked")?;
    if !info.is_file() {
        return Err("it is not a regular file");
    }
    if info.uid() != nix::unistd::geteuid().as_raw() {
        return Err("it belongs to another user");
    }
    if info.mode() & 0o077 != 0 {
        return Err("other users can open it");
    }
    Ok(())
}
