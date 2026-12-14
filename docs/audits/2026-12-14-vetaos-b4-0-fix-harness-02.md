# Disposable D1a Harness Candidate 02 — Sanitized Summary

> **Editorial status (2026-12-14).** Historical harness candidate-02 report. This candidate was rejected by harness-review-02 on B1 (`preflight.ok` missing from `main.cjs` records required by `judge.cjs`), B2 (G4 computed from FCP instead of launch-to-first-paint), and B3 (duplicate `run_id` accepted). The claim below about five-run G4 medians and separate FP/FCP fields did not establish the authoritative G4 metric: G4 must be launch-to-first-paint (FP), not FCP, and the FCP-based scoring was rejected. Later review also executed `adapter/main.cjs` under an inert mocked Electron harness and found B1. All verification was source-level, Node-level, or mocked-Electron; zero live Electron, GPU, or benchmark runs occurred, so no mock result is a live result. No new D1a trial run was performed after rejection; PR #66 remains HOLD; root accepted web source `a2796fa2bcdea62566666a7e5e589183c5d88086` only.

**Outcome:** Replacement disposable D1a harness source candidate (19 files, manifest `7f872832e0492992a41ebd616e9282ddac2b7963b0b392a0899fdfc10ca38d0a`, 19/19 OK) and private evidence packet (51 files) delivered by one remote implementation worker; zero Electron launches, zero live-stage runs, zero GUI/GPU actions. Pins verified before/after: candidate 01 18/18, sealed stage 12/12, 175 protected files unchanged.

**Test-first evidence:** new behavioural suite `tests/review01.test.cjs` against unmodified candidate 01: 18 tests / 1 pass / 17 fail (all 17 behavioural AssertionErrors, 0 import/syntax/setup); existing 20 tests 20/20. After fixes: new suite 18/18, existing 20/20 (byte-identical), `node --check` rc 0, `bash -n` rc 0, safe selftest rc 0.

**Fixes demonstrated red→green:**
- Launcher EXIT trap logs one actual `LAUNCHER_RC` plus reason on every path, including pin and preflight failures; signals reflected in journal/series (`interrupted:true`, exit_code 130, incomplete).
- Strict record/series validation rejects non-five runs, empty gates, wrong provenance/identity, missing or failed receipts, partial payloads, and scores only five complete valid runs; completeness is recorded separately from numeric threshold outcomes; threshold values unchanged.
- Five-run G4/G2/G1 medians and ranges restored; FP/FCP and launch offsets kept separate.
- Close/quit no longer prevented; premature window loss, interruption, and `harness_error` classified distinctly from `preflight_failed`; owned children/servers closed in `finally`.
- Loopback static server denies traversal with 403; actual main path performs and persists served CSP match plus live 200/403/404/421 and IPC/sandbox receipts, required by judge.
- Readiness waits boundedly for the solar bridge and WebGL; per-focus Sun/Earth fresh positive deltas enforced, rejecting pending/fallback/wrong-focus/stale; default view preserved.
- Earlier report corrected: old diff omitted 8 modules + tests, old red count was 17 not 15, old reds were import-only. History untouched.

**Residual risks:** live Electron-only gates remain unverified; main.cjs execution wiring is proven by source-contract assertions, not a stub-Electron run; permissive judge primitives stay alive only to keep protected prior tests byte-identical (integrated CLI uses strict validator); duplicate-sample/stale-output rejection is claimed via validator schema/identity checks but not individually itemized in the receipt excerpt. One orphaned stub from a timed-out test was terminated and cleaned; re-run left zero leftovers.
