# Independent Verification Summary: Disposable D1a Harness Candidate 01

> **Editorial status (2026-12-14).** FAIL verdict for harness candidate 01 is preserved. This review corrected the original red totals (actual 20 tests / 3 pass / 17 fail, import-only guard failures) and the incomplete diff (covering only three files and omitting 8 new adapter modules plus the new test file). Later harness candidate 02 was also rejected on blockers B1-B3; its G4 FCP claim was rejected in harness-review-02; no new D1a trial run was performed; PR #66 remains HOLD; root accepted web source `a2796fa2bcdea62566666a7e5e589183c5d88086` only. Zero live Electron or GPU runs occurred.

## Verdict

- **Overall Verdict:** **FAIL** (`can_spend_five_trial_authorization`: **false**)
- **Criteria:** **C1 FAIL** · **C2 FAIL** · **C3 FAIL** · **C4 FAIL** · **C5 PASS**
- **Candidate Pins:** Manifest `4db32807789adf4a761e69b07e48e4cab06c1581ebcb62ca5ce328a1457b9753` (18/18 OK before & after); `adapter/main.cjs` `96c57faea72b08a3df3c1b65f960c53bb1964df855e1fd34cfa1169dafb6a719`.
- **Execution Bounds:** 0 Electron/D1a launches, 0 GUI/GPU calls, 0 bundles staged, 0 mutations to candidate source, builder evidence, or sealed baseline stage.

## Execution accounting

- Single remote verification run completed cleanly (`partial: false`, `interrupted: false`); zero duplicate runs. Runtime and transport identifiers are omitted.

## Criterion Findings

- **C1 (Integrity, Diff/Module Coverage, Red Quality, Isolated Checks) — FAIL**
  - Isolated unit/static checks on private copy passed (`node --test tests/harness.test.cjs` 20/20 rc 0, `node --check adapter/*.cjs` rc 0, `bash -n launch.sh` rc 0, nonlaunching `selftest.cjs` rc 0).
  - **Defects:** Builder diff (`candidate.diff`, 470 lines) covers only `main.cjs`, `run-trials.cjs`, and `launch.sh`, omitting all 8 new adapter modules and `tests/harness.test.cjs`. Builder notes misreport red failures as `15` (`red-01.log` actually shows `20 tests / 3 pass / 17 fail`), and all 17 reds are missing-module import/contract assertions rather than behavioral baseline reds.

- **C2 (Parent CLI Handoff, Fail-Closed Behavior, Progress, Cleanup, Close/Quit) — FAIL**
  - Stubbed child probes confirmed fail-closed handling for missing record after green preflight (`missing_record_after_green_preflight`, rc 1), child exit 2 (`child_exit_nonzero`), signal kill (`child_signal`), malformed JSON (`record_invalid`), preflight refusal (`preflight_failed`), `scored:false` (`unknown_before_completion`), preflight block (rc 3), `SIGINT` cleanup (`children_alive_after: 0`, rc 130), and valid 5-run series (`SERIES_COMPLETE`, rc 0).
  - **Defects:**
    - `launch.sh` runs under `set -euo pipefail` while `LAUNCHER_RC` is only printed at line 32; early preflight/commit/tree/binary-hash failures exit before logging `LAUNCHER_RC` and pin mismatches print no reason.
    - `judge.cjs:55-65` scores empty `gates: {}` and mismatched `commit`/`tree` provenance as complete (`rc 0`).
    - Non-five run counts (`D1A_RUNS=2`, `3`) complete as `SERIES_COMPLETE` (`rc 0`).
    - `main.cjs:285` intercepts window `close` with `preventDefault()` whenever `!allowClose`, obstructing user-initiated close/quit for the entire run (`allowClose` only set at end/fatal lines `:467/:489`).
    - `SIGINT` writes `interrupted: false, exit_code: 1` to `series.json` despite exiting `130`; `harness_error` records with `preflight_ok: false` are misclassified as `preflight_failed`.

- **C3 (Loopback Server Policy, CSP, 403/404, IPC Denial & Record Integration) — FAIL**
  - Ephemeral `127.0.0.1` probe confirmed `GET /` -> `200` with exact CSP header, `/api/savant/snapshot` and `/api*` -> `403` `DENIED:privileged-namespace`, `/missing.js` -> `404`, bad `Host` -> `421`, `isOpen()` false after `finally` close, and `guards.cjs` IPC unknown-op denial (`entries 0->0`, `denials 0->1`).
  - **Defects:** Path-traversal URLs (`/../etc/passwd`, `/%2e%2e`) return `404` because normalization clamps `..` before join, leaving `server.cjs:34` path-escape `403` unreachable; `main.cjs` never probes the `403` route, `rec.csp` stores a static constant rather than observed HTTP response header, and `judge.cjs` does not require C3/C4 security receipts for acceptance.

- **C4 (`main.cjs` Wiring, Readiness, Solar Interface, G1–G5, FP/FCP, Compatibility) — FAIL**
  - Module imports/signatures match; FP and FCP are separated with availability flags; G2 p95 quantile calculation is preserved; stage paths/pins are parameterized.
  - **Defects:** `main.cjs:308` readiness waits only for `document.body`, not `window.__vetaSolar` (causing `preflight()` / `scene.cjs:34` to fail closed if deferred); solar check verifies generic `texturedFrames > 0` without `focus`, Sun+Earth separation, or staleness checks; `runner.cjs:93-112` removed five-run G4/G2 series medians (no five-run G4 median `<= 2000 ms` gate exists); `gates.g4` shape drifted under the same schema ID; `judge.cjs` validates no gate payload.

- **C5 (Cleanup, Immutability, Gate Separation) — PASS**
  - Zero owned test processes or listening loopback servers remained; candidate manifest (18 OK), baseline manifest (12 OK), and builder evidence remained untouched; zero Electron/GUI executions.

## Pending Electron-Only Gates

Real Chromium `1440x900`/`dpr:1`, 30-panel `6x5` layout + computed `backdrop-filter` + `capturePage()` pixel matrix, live WebGL renderer string and Sun+Earth `texturedFrames`, actual Chromium FP/FCP and `rAF` rate, `sendInputEvent` camera delta, G1–G5 live timings, sandboxed preload IPC denial, and end-to-end `main.cjs` 5-trial execution remain unverified pending a clean re-implementation that resolves the blockers above.

## Evidence artifacts

- Verification evidence, probes, and hashes are retained in the private packet; packet hashes were verified (127 entries). No raw packet files are included in this public report.
