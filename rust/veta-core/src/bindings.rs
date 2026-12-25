//! Writes `bindings/veta-core.ts` from `wire.rs`.
use std::path::Path;

use ts_rs::{Config, TS};

use crate::wire::*;

#[test]
fn bindings_are_current() {
    let config = Config::default();
    let mut text = String::from(
        "// Made from rust/veta-core/src/wire.rs by `cargo test`. Do not edit.\n\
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
    );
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
