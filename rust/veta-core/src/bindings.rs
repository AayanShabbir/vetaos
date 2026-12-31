//! Writes `bindings/veta-core.ts` from `wire.rs` and from the answers of the crates next door.
use std::path::Path;

use ts_rs::{Config, TS};

use crate::mirrors::*;
use crate::wire::*;

/// Every one of them has its own name in TypeScript.
mod next_door {
    pub use veta_github as github;
    pub use veta_health as health;
    pub use veta_mind as mind;
}
use next_door::{github, health, mind};

#[test]
fn bindings_are_current() {
    // JSON has one kind of number, and none here is above 2^53.
    let config = Config::default().with_large_int("number");
    let mut text = String::from(
        "// Made from rust/veta-core/src/wire.rs and the crates it serves by `cargo test`. Do not edit.\n\
         // `null` means unknown, never zero and never empty.\n",
    );
    macro_rules! add {
        ($($name:ty),* $(,)?) => {$(
            text += &format!("\n{}export {}\n", <$name>::docs().unwrap_or_default(), <$name>::decl(&config));
        )*};
    }
    add!(
        Topic,
        Problem,
        State,
        SourceState,
        LastAnswer,
        SourceHealth,
        Health,
        RunState,
        Run,
        Tool,
        Machine,
        ImportPhase,
        Import,
        AskState,
        Ask,
        Item,
        Hello,
        ResyncWhy,
        Body,
        Frame,
        Snapshot,
        RequestTarget,
        BranchTarget,
        EverythingTarget,
        CommandApproval,
        CommandTarget,
        Verdict,
        Reconcile,
        ActionInputs,
        Prepared,
        Done,
        AuditEvent,
        AuditEntry,
        AuditList,
        health::Range,
        health::SourceState,
        health::Point,
        health::Baseline,
        health::SignalReport,
        health::Part,
        health::Readiness,
        health::WorkoutReport,
        health::Note,
        health::Summary,
        health::Skipped,
        health::Receipt,
        ImportInput,
        ImportStarted,
        health::sets::Entry,
        health::sets::Logged,
        health::sets::Page,
        FitRegion,
        FitReason,
        FitReading,
        FitDay,
        FitBody,
        github::State,
        github::Source,
        github::RepoSource,
        github::Repo,
        github::Text,
        github::Sha,
        github::CheckState,
        github::Check,
        github::Review,
        github::PullState,
        github::Pull,
        github::Pulls,
        github::Issue,
        github::Issues,
        github::Column,
        github::Cell,
        github::Row,
        github::Matrix,
        github::SlowJob,
        github::FailedTest,
        github::FlakyTest,
        github::Actions,
        github::AuthorKind,
        github::Day,
        github::Year,
        github::Commits,
        github::Release,
        github::Commit,
        github::Unreleased,
        github::Releases,
        github::CacheNote,
        github::Rate,
        github::Deck,
        AutopsyCause,
        AutopsyCertainty,
        AutopsyEvent,
        AutopsyLink,
        Autopsy,
        RunAutopsy,
        UsageUnit,
        ForecastBurn,
        ForecastOutlook,
        ForecastRunsOut,
        ForecastSure,
        Forecast,
        ToolForecast,
        RunBroke,
        RunWaits,
        NeedsOwner,
        RunsSince,
        SinceAnswer,
        mind::Module,
        mind::State,
        mind::Estimate,
        mind::Source,
        mind::Prepared,
        mind::Error,
        mind::Delta,
        AskInput,
        AskStarted,
    );
    let names = text
        .lines()
        .filter_map(|line| line.strip_prefix("export type "));
    let mut names: Vec<_> = names.filter_map(|line| line.split(' ').next()).collect();
    names.sort_unstable();
    let all = names.len();
    names.dedup();
    assert_eq!(names.len(), all, "two types with one name");
    let text: String = text
        .lines()
        .map(|line| line.trim_end().to_owned() + "\n")
        .collect();
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("bindings/veta-core.ts");
    if std::fs::read_to_string(&path).ok().as_ref() != Some(&text) {
        std::fs::write(&path, &text).unwrap();
        panic!("bindings/veta-core.ts was out of date and is new now: look at it and commit it");
    }
}
