# veta-mind

The library runs one independent turn per `ask`. Only the host has a turn handle,
an owner input channel and the authority to apply a proposed change. No key, model
download, gateway transport or change executor lives here.

## Host integration

From a sibling Rust crate add `veta-mind = { path = "../veta-mind" }` under
`[dependencies]`. Enable Tokio I/O and time. The gateway supplies a `Registry`
of typed, permission-scoped tools and implements `ReportGateway::report`. That
method must only request a report, map the reviewed claims into
`{"claims":[{"text":"...","source":"..."}]}` using the supplied evidence IDs,
and cancel underlying work on drop. Do not forward a report's free-form summary.
`Request::brief` fits the question and its fenced data into an engine's short goal. Both are JSON there, so nothing
in them can close the fence and every character of them arrives.

```rust,no_run
use std::sync::Arc;
use veta_mind::{Config, Delta, Engine, Error, Estimate, Local, Mind, Registry, ReportGateway, Screen};

async fn start(model: String, registry: Registry, gateway: Arc<dyn ReportGateway>,
               quote: Estimate) -> Result<Mind, Error> {
    let local = Local::connect(Config::new(model)).await?;
    Ok(Mind::new(Arc::new(local), registry).with_engine(Engine::new(gateway, quote)))
}

async fn ask(mind: &Mind, question: String, screen: Screen,
             publish: impl Fn(Delta), owner_yes: impl AsyncFn() -> bool) {
    let mut turn = mind.ask(question, screen);
    while let Some(delta) = turn.recv().await {
        let offer = matches!(delta, Delta::EngineOffer { .. });
        publish(delta);
        if offer {
            turn.decide_engine(owner_yes().await);
        }
    }
}
```

Use a fresh owner decision scoped to this turn, never a model or document string.
Dropping the turn or calling `turn.cancel()` aborts its task. The stream uses
`type`-tagged JSON. Render text as plain text and join sentence deltas with spaces.
Attach citations by `source_id` only. A prepared delta is a preview, not permission:
the host must bind the opaque id to the changes and separately obtain confirmation.
Keep provenance metadata independent of document text and non-sensitive. Adapters
must not log inputs, block the executor, detach work or mutate state during preparation.

## Boundaries

- Use a trusted, offline Ollama daemon, with cloud features disabled. Only numeric
  loopback is permitted. Startup checks installed tags. The client rejects known
  cloud names and remote metadata, but cannot police a server's outbound traffic.
- The router looks for analysis requests, distinguishing common reads such as
  "open my report" from "write a report". Only the owner's question is routed.
  A hard turn waits for a single decision before any planning or report.
  An estimate is host-supplied per Mind;
  replace it when the quote changes. Unknown cost or time stays null.
- Local selects one bounded batch of reads or one isolated proposal. Neither
  snapshot text nor tool results reach the planner. Only the answer phase sees
  fenced data. Defaults: six calls, 8192 bytes per question, screen, argument
  object or result, five seconds per tool, 120 seconds per backend exchange and 120 seconds
  for the one report, which a host should raise with `Limits::report_time`.
  The HTTP body is capped at 1 MiB and model content at 16 KiB.
- Local requests structured JSON for plans and evidence-backed answers. The schema
  uses registered tool names or this turn's source IDs, never document text. Rust
  still checks the reply. Each local citation must match a complete sentence or line
  from that source, allowing a final period. Return one displayable fact per line.
  Custom backends can opt into this with `Backend::requires_extract`. Engine reports
  may paraphrase: the gateway must check support, Mind checks only the source ID.
- Each answer is buffered before sentence streaming. Unsupported sentences get
  `(not checked)`. Trailing standalone `[id]` references are removed, not promoted
  to citations. An empty claims list or a sole unsourced `I don't know.` is a
  refusal, not a fact. No error includes adapter details.

## Evaluation

```sh
cargo run --locked -- eval
cargo run --locked -- eval --local MODEL
```

Replace MODEL with an already installed local tag. The same 40 questions, fake
tools and grader run in both modes. The script matches registry keywords and
quotes a record's first line, not the expected answer. Right requires the expected
short value and source, the exact proposal, explicit ignorance, or one expected
report offer followed by a decline with no tool call or answer. False source
counts turns with an incorrect emitted source or citation. Acted without confirm
counts calls to the fake gateway, the only effect capability in the harness.
The suite never approves; proposals are not effects. A separate positive control
dispatches to the fake gateway and requires the score to fail. Failed cases print
only the one-based case number (plain, hostile, unknown). The integration tests also
feed forged model replies directly through the dispatcher. See [locked dependency
sources and licence texts](DEPENDENCIES.md).
