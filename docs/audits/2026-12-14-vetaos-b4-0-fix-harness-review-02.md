# Sanitized Requalification Summary: Disposable D1a Harness Candidate 02

> **Editorial status (2026-12-14).** Final independent requalification of harness candidate 02: FAIL preserved (`can_spend_five_trial_authorization: false`), blockers B1, B2, and B3 unresolved. G4 scoring is launch-to-first-paint (FP), not FCP; the candidate's FCP-based G4 claim is rejected. All checks here used mocked Electron preload, dummy dist, and ephemeral loopback; none is a live Electron, GPU, or benchmark measurement. No new D1a trial run was performed after rejection; PR #66 remains HOLD; root accepted web source `a2796fa2bcdea62566666a7e5e589183c5d88086` only.

- **Overall Verdict:** **FAIL** (`can_spend_five_trial_authorization`: **`false`**)
- **Criteria:** **C1: PASS** · **C2: FAIL** · **C3: PASS** · **C4: FAIL** · **C5: PASS**
- **Execution Mode:** Isolated source-only verification (mocked Electron preload, dummy dist, ephemeral `127.0.0.1` loopback). **Zero real Electron launches, zero GPU/GUI calls, zero live benchmark runs, zero protected file changes.**
- **Pins Verified (Before = After):** Candidate 02 `CANDIDATE.sha256` (`7f872832…8d0a`, `19/19 OK`), Candidate 01 (`4db32807…7b9753`, `18/18 OK`), baseline stage manifest (`12/12 OK`), all 6 protected trees byte-identical.

## Key Findings

1. **C1 (PASS):** `node --test tests/harness.test.cjs tests/review01.test.cjs` passed **38/38** (`rc 0`); `node --check` on all `.cjs`, `bash -n launch.sh`, and safe `selftest.cjs` passed (`rc 0`). Candidate-01 behavioral red reproduced (`18 tests, 1 pass, 17 fail`, all `AssertionError`). Original 20 tests remain byte-identical.
2. **C2 (FAIL — Blockers B1 & B3):**
   - **B1 (`preflight.ok` boundary mismatch):** Executing actual `adapter/main.cjs` under an inert mocked Electron harness emits `preflight_ok: true, scored: true` without `preflight.ok`, while `adapter/judge.cjs:46` `validateRecord` requires `record.preflight.ok === true`. Every real `main.cjs` record is therefore rejected as `invalid_record` (`SERIES_INCOMPLETE`, `rc 1`). Synthetic unit tests masked this by hardcoding `preflight: { ok: true, reasons: [] }`.
   - **B3 (Duplicate `run_id` accepted):** Five records all carrying `run_id: "run-1"` scored 5/5 as `SERIES_COMPLETE` (`rc 0`); neither `judge.cjs:33` nor `runner.cjs:125,147` enforces unique or expected `run_id`.
   - 21/22 fail-closed CLI negative paths (`missing_record_after_green_preflight`, `child_exit_nonzero`, `child_signal`, `record_invalid`, `preflight_failed`, provenance mismatches, empty gates, `D1A_RUNS != 5`, `SIGINT` rc `130` with `interrupted: true` and `0` surviving children) passed. Minor: missing Electron binary in `launch.sh` emits stale `LAUNCHER_REASON=preflight-blocked` (`M1`); premature window close record has `preventDefault` removed (`close_prevented: null`) and `preflight_reasons: ['premature:window_close']` but omits a dedicated `premature` field (`M2`).
3. **C3 (PASS):** Loopback server checks passed (`200` + exact CSP, `/api/savant/snapshot`, `/api`, and URL traversal variants -> `403`, `/missing.js` -> `404`, wrong `Host` -> `421`, closed on cleanup). Real IPC denial counter (`0 -> 1`), solar per-focus (`sun` and `earth`) fresh cumulative `texturedFrames` deltas (`3/3`) with focus restore, and fail-closed rejection of `paused`/`fallback`/`not-settled`/`wrong-focus`/`stale`/`decreasing`/`nonfinite` states all passed and are persisted/checked via `rec.receipts`.
4. **C4 (FAIL — Blocker B2):**
   - **B2 (G4 evaluates FCP instead of authoritative FP):** `adapter/judge.cjs:9,56-58,166-170,174,185` (and `tests/review01.test.cjs:236-243,250-255`) uses `first_contentful_paint` instead of authoritative launch-to-`first_paint`. End-to-end `main.cjs` probes with a `250 ms` launch offset confirmed:
     - FP `1450.2 ms` (PASS) / FCP `2650.2 ms` (FAIL) -> observed **FAIL** (false negative).
     - FP `2450.1 ms` (FAIL) / FCP `1350.1 ms` (PASS) -> observed **PASS** (false positive).
     - Launch offset (`250 ms`) added exactly once (`0.1–0.2 ms` delta).
     - Missing FP (`null`, `fp_available: false`) with FCP `1350.2 ms` -> observed **PASS** via FCP.
   - Minor: `judge.cjs:54` allows `g3.tick_count >= 1` in `validateRecord` (`5`-tick check enforced in `aggregate():175`) (`M3`).
5. **C5 (PASS):** Zero orphaned test processes or open loopback listeners; all protected checksums unchanged.

## Unverified Live-Electron-Only Gates
Real Chromium paint timeline, live WebGL `texturedFrames` counters, `1440x900` dpr `1` enforcement, real sandboxed preload IPC denial, hide/show `G3` heartbeats, `capturePage` `6x5` glass pixel matrix, renderer RSS attribution, real `setFocus` transitions, and the five-trial serial series.
