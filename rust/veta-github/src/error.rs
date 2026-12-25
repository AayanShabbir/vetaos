use std::fmt;

use time::OffsetDateTime;
use time::format_description::well_known::Rfc3339;

/// Why a read failed. It never carries an answer's text, a path or what `gh` printed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Error {
    /// `gh` cannot be started.
    NoGh,
    /// `gh` has no sign-in, or GitHub refused it.
    SignIn,
    Unreachable,
    TimedOut,
    /// GitHub asked to wait, or the calls of this hour are used up.
    Limited(OffsetDateTime),
    /// This part used the calls or the time one deck may take.
    Budget,
    /// Also what GitHub says when a private repository may not be seen.
    NotFound,
    Denied,
    /// The repository has no commit yet.
    Empty,
    TooLarge,
    Malformed,
    Status(u16),
}

impl Error {
    /// Whether a kept copy may still be shown. Not when GitHub says that this reader may not see it.
    pub(crate) fn keeps_old(&self) -> bool {
        !matches!(self, Self::NotFound | Self::Denied | Self::Empty)
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::NoGh => f.write_str("gh cannot be started"),
            Self::SignIn => f.write_str("gh is not signed in to GitHub"),
            Self::Unreachable => f.write_str("GitHub could not be reached"),
            Self::TimedOut => f.write_str("GitHub did not answer in time"),
            Self::Limited(until) => {
                let until = until.format(&Rfc3339).map_err(|_| fmt::Error)?;
                write!(f, "no calls to GitHub before {until}")
            }
            Self::Budget => f.write_str("the calls or the time for one deck are used up"),
            Self::NotFound => f.write_str("not found, or not visible to this reader"),
            Self::Denied => f.write_str("GitHub does not allow this reader to see it"),
            Self::Empty => f.write_str("the repository is empty"),
            Self::TooLarge => f.write_str("the answer is too large"),
            Self::Malformed => f.write_str("the answer cannot be read"),
            Self::Status(code) => write!(f, "GitHub answered with status {code}"),
        }
    }
}

impl std::error::Error for Error {}
