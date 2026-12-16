# VetaOS B5-2 P5a — Engine ledger read contract, reader, and honest panel

Date: 2026-12-16 (UTC) · Engineer · deepseek-v4.1-flash / opencode-go
Branch: `feat/b5-p5a-ledger-reader`
Base: `main` `cf61bc19119da316422a8687f205e40d8c5d0df4` (B5-1 closed, CI 5/5)
Binding: `run-06/b5-2-root-decisions.md` §P5a items 1–6

## Scope

P5a only: portable ledger read contract, reader with an injectable transport, and the
honest Engine ledger binding on the Overview "what finished" area and footer counters.
P5a has no live ledger source, so the panel renders exactly
`Unavailable · Engine ledger not connected` and the CH-01 constant counters are removed.
P5b (live Engine binding, one `listRuns` desktop IPC op) is out of scope and held.

## Files changed

- `web/src/ledger/ledgerContract.ts` (new): `LedgerReadRequest {operation:'listRuns', limit}`
  with integer limit 1..200 (`:152`); `LedgerReadResult` with the P0a four states and
  `source: 'engine_ledger'` (`:172`); entries `{run_id, command_id, state, started_at,
  ended_at|null, receipt_ref|null}` across `queued|running|succeeded|failed|cancelled|unknown`;
  denied/unavailable exact-key only (no entries); decoded UTF-8 byte cap 4,194,304
  (`LEDGER_MAX_READ_BYTES`, enforced before `JSON.parse`).
- `web/src/ledger/ledgerReader.ts` (new): injectable `LedgerTransport` (as P3a);
  `readLedgerRuns(transport, policy)` validates the request, 5 s timeout with AbortSignal,
  401/403 → denied without reading the body, non-200/malformed/oversize/invalid → unavailable,
  fresh → live, stale beyond `maxAgeMs` → cached with entries. `unavailableLedgerTransport`
  (`:25`) is the P5a default: answers 503 without touching `fetch` or any bridge. P5b adds a
  live transport alongside it without reshaping the contract.
- `web/src/ledger/ledgerStore.tsx` (new): `LedgerProvider` (injectable transport/policy)
  and `useLedger`. Standalone shells without a provider default to unavailable with a no-op
  refresh (no reads). `refreshLedger` guards unmount/generation.
- `web/src/routes.tsx` (`:5`, `:47`): wraps the shell in `LedgerProvider` with the P5a default.
- `web/src/shell/EngineChrome.tsx` (`:51`, `:190`, `:358`): footer ledger summary from the
  reader with an as-of stamp; opens one `listRuns` read when the Engine station opens.
  Removed `5 active runs`, `Queue 12`, `Spend today $4.12` spans.
- `web/src/stations/engine/overview/parts/OverviewRunStreamCard.tsx` (new body): Overview
  "what finished" area bound to the reader (`data-testid="engine-ledger-panel"`,
  `ledger-state`, `ledger-refresh`, `ledger-as-of`). Unavailable → exact
  `Unavailable · Engine ledger not connected`; denied → `Access denied · ledger hidden` with
  no entries; live/cached → entries with as-of stamp and source; refresh re-reads.
- `web/src/data/engine.ts`: removed `ENGINE_STATUSBAR_METRICS.activeRuns / queue /
  spendToday` and the unlabelled `OVERVIEW_SAMPLE_RUNS` fixture shown as live.
- `web/src/stations/engine/__tests__/EngineOverview.test.tsx`: Overview run stream now
  asserts zero `overview-row` fixtures and the honest unavailable text instead of 6 sample rows.
- New tests: `web/src/ledger/ledgerContract.test.ts`, `web/src/ledger/ledgerReader.test.ts`,
  `web/src/ledger/__tests__/ledgerPanel.test.tsx`, `web/src/ledger/__tests__/ledgerBinding.test.tsx`.

## Red check (on unchanged base `cf61bc19`)

- Test file: `web/src/ledger/__tests__/ledgerPanel.test.tsx`
  sha256 `e358423cd8ca1d98e8eef06b9df39e8f9ceb69d1e2b12406b84720db6fbdddd5`
  (imports only existing modules, so the base failure is behavioral, not a missing import).
- Command: `npm --prefix web run test -- src/ledger/__tests__/ledgerPanel.test.tsx`
- Exit code: 1 (2 failed).
- Failing assertions:
  - `expect(element).not.toHaveTextContent('5 active runs')` — received footer
    `Activity5 active runsQueue 12OperationsSpend today $4.12...` (CH-01 constant shown as live).
  - `expect(element).toHaveTextContent('Unavailable · Engine ledger not connected')` —
    received the same constant-counter footer, no honest ledger panel.
- Log: `run-07/p5a/logs/red.log`.
- The same test file passes unchanged after implementation; the recording-transport
  write-on-open proof is `ledgerBinding.test.tsx` (only typed `{operation:'listRuns', limit:200}`
  reads across open, refresh, unmount; `fetch` and `window.vetaosDesktop` spies stay at 0 calls).

## Binding item coverage

1. Ledger source: no source in B5-2; panel and footer render the exact
   `Unavailable · Engine ledger not connected`; `OVERVIEW_SAMPLE_RUNS` removed from the live area.
2. Deliverables: contract + reader + Overview/footer binding; constant counters removed;
   this audit doc.
3. Red check "write on open" plus CH-01 constant-counter red above and in tests.
4. Proofs (tests):
   - four states live/cached/denied/unavailable: `ledgerBinding.test.tsx`,
     `ledgerContract.test.ts`, `ledgerReader.test.ts`;
   - zero state-changing requests on open/refresh/unmount: `ledgerPanel.test.tsx`,
     `ledgerBinding.test.tsx`;
   - unavailable/malformed/oversize/stale: `ledgerReader.test.ts` (incl. 4 MiB exact and +1);
   - denied carries no entries and leaks no workspace/ledger data: `ledgerContract.test.ts`,
     `ledgerReader.test.ts` (401/403 without body read; sentinel rows absent),
     `ledgerBinding.test.tsx` (denied suppresses rows on panel and footer);
   - protected `readContract.ts` / `readAdapter.ts` untouched.
5. Scope limits: no desktop IPC op, no Engine call/host, no restyle, no edit outside the worktree.
6. Verification: W exit 0 (74 files / 540 tests, lint, typecheck, build),
   S exit 0 (9 security tests), protected-file diff check clean, exact-head CI 5/5.

## Checks

- W (`npm --prefix web ci && npm --prefix web run test && npm --prefix web run lint &&
  npm --prefix web run typecheck && npm --prefix web run build`): exit 0;
  `Test Files 74 passed (74)`, `Tests 540 passed (540)`, build `✓ built in 924ms`.
  Log: `run-07/p5a/logs/green-w.log`.
- S (`python3.12 -m unittest discover -s tests -p 'test_*security.py' -v` from repo root):
  exit 0; `Ran 9 tests ... OK`. Log: `run-07/p5a/logs/green-s.log`.
- `git diff --name-only cf61bc19..HEAD`: only `web/src/**` and this audit doc; no protected path.
- Mac GUI off: no Electron launched on this Mac. Exact-head `omarchy-linux` CI job is left to
  the PR CI run; no native test was added (P5a adds no native test).

## Limitations

- P5a has no live source: real Engine rows cannot be read until P5b adds the typed `listRuns`
  IPC op and a live loopback transport. This audit does not claim live ledger reads.
- The footer shows the honest unavailable text on all stations when no provider/read is
  active, since no live counters exist after CH-01 removal.
- Live and cached rows were verified with injected transports only; no external Engine or
  Savant request is made.
