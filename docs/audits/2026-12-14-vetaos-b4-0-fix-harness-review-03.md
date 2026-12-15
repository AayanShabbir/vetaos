# Sanitized Adjudication Summary: Disposable D1a Harness Candidate 03

- **Source Conformance Verdict:** **PASS** (zero true release blockers; unmodified five-trial path produces and evaluates valid records).
- **Frozen Original Suite Verdict:** **FAIL — 36 pass / 2 fail (`rc 1`)** across the unmodified legacy tests, caused exclusively by two invalid legacy test assumptions preserved verbatim without edits, skips, or shims.
- **Combined Suite Status:** **47 pass / 2 fail** (`36/38` legacy + `11/11` new regression tests pass on candidate 03; `0/11` pass with `11/11` AssertionError red on candidate 02).
- **Execution Mode & Safety:** Isolated verification under mocked Electron preload, virtual clock, dummy dist, safe stub executable, and ephemeral loopback sockets. **Zero real Electron launches, zero GUI/GPU calls, zero trial runs, zero edits to source, tests, fixtures, snapshots, or manifests.**

## Key Findings

1. **Source Conformance Verified (Candidate 03 vs Agreed D1a Requirements):**
   - `preflight.ok` now derives from actual preflight checks (`okAll`), and `preflight_ok: false` fails closed (`rc 3`).
   - G4 evaluates launch-to-`first_paint` (`first_paint.monotonic_ms <= 2000 ms`, launch offset added once, finite positive `fp_available === true` required), while `first_contentful_paint` is preserved strictly as a separate diagnostic (`g4_fcp_diagnostic`).
   - Exact per-launch issued IDs (`run-1`..`run-5`) are enforced end-to-end; duplicate, swapped, and mismatched IDs fail closed (`run_id_mismatch` / `duplicate_run_id`, `SERIES_INCOMPLETE`, `rc 1`).
   - G3 full-mode validation requires `tick_count >= 5` (`g3_heartbeats_incomplete`), premature window close records `premature: "window_close"` / `reason: "premature: window_close"` (`exit 2`), and missing Electron binary emits `PIN_MISMATCH` and `LAUNCHER_REASON=pin electron-missing` (`rc 1`).

2. **Independent Producer -> Judge -> CLI Evidence (No Record Patching):**
   - **5-run unpatched positive series (`run-1..run-5`, 5 distinct timings):** FP `1212.6, 1413.4, 1612.6, 1813.0, 1913.7 ms` (median `1612.6 ms`, range `[1212.6, 1913.7]`, G4 `pass: true`), FCP diagnostic median `2112.6 ms` (`pass: false`), G2 median `14.5 ms`, G3 `5` ticks x5, G5 `20` switches x5 -> `SERIES_COMPLETE`, `scored: 5`, `rc 0`.
   - **Disputed & boundary cases:** Case A (FP `1450.1` / FCP `2650.1`) -> `validateRecord` ok, G4 `pass: true`; Case B (FP `2450.1` / FCP `1350.1`) -> `validateRecord` ok (structurally complete), G4 `pass: false`; Case D (FP `null`, FCP `1350.1`) -> rejected `g4_first_paint_unavailable`, G4 `pass: false`; boundary `2000.0 ms` passes / `2000.1 ms` fails; `250 ms` launch offset counted once.
   - **Fail-closed negative matrix & security:** missing/malformed records, child nonzero exit / `SIGKILL`, `SIGINT` (`rc 130`, `interrupted: true`, `0` surviving children), provenance mismatches, `D1A_RUNS != 5`, HTTP `200` exact CSP / `403` on `/api*` & path traversals / `404` / `421`, real IPC entry/denial counters in receipts, and active WebGL per-focus Sun/Earth deltas + focus restore vs paused/fallback/stale/wrong-focus rejections all passed. No production path uses permissive primitives to waive validation.

3. **Conflicting Legacy Assertions Reproduced & Isolated:**
   - **Legacy test 1 (`validRecord` using `rid-N` + five-run median test):** throws at first assertion (`run_id_mismatch`, `SERIES_INCOMPLETE`); when supplied genuine issued `run-1..run-5` IDs in an isolated probe, all remaining assertions in that test pass.
   - **Legacy test 2 (`completeness is independent of numeric threshold outcome`):** throws at first assertion (`run_id_mismatch`), which masked a second conflict: the test raises only FCP to `3000 ms` while leaving FP at `1700 ms` and asserts `threshold_outcomes.g4.pass === false`. When supplied issued IDs, `threshold_outcomes.g4.pass` is `true` (FP `1700 <= 2000`) and `g4_fcp_diagnostic.pass` is `false` (FCP `3000`), refuting the legacy FCP-driven assumption.

4. **Non-Blocking Observations & Unverified Live-Only Gates:**
   - Observations: new regression test file resolves a sibling fixture directory relative to the candidate tree; mocked Electron runs have no OS renderer child (`renderer_peak_mb: 0`); `duplicate_run_id` is shadowed by `run_id_mismatch` when expected slots are `run-1..run-5` (still fails closed).
   - Unverified live-only gates: real Chromium paint timeline/offset, real WebGL `texturedFrames` per-focus counters, real `1440x900` dpr `1` enforcement, real sandboxed preload IPC, hide/show `G3` heartbeats, `capturePage` `6x5` glass pixel matrix, live renderer RSS attribution, real `setFocus` transitions, desktop readiness, and the live five-trial serial series.
