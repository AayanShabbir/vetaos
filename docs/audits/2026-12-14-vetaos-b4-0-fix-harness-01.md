# Disposable D1a harness source candidate 01 — sanitized summary

> **Editorial status (2026-12-14).** Historical report for disposable harness candidate 01; its FAIL verdict in harness-review-01 is preserved. Corrections recorded by harness-review-01: the original red evidence was 20 tests / 3 pass / 17 fail (not 15 fail), and all 17 failures were import-only or guarded contract assertions rather than behavioural baseline failures; the reported candidate diff was incomplete, omitting 8 new adapter modules and `tests/harness.test.cjs` (review 01 measured `candidate.diff` at 470 lines covering only `main.cjs`, `run-trials.cjs`, and `launch.sh`). No Electron or D1a launch occurred; all checks were static or Node-level, not live. Later harness candidate 02 was rejected on blockers B1-B3; no new D1a trial run was performed; PR #66 remains HOLD; root accepted web source `a2796fa2bcdea62566666a7e5e589183c5d88086` only.

## Outcome

- Delivered one disposable, hash-pinned corrected D1a harness source candidate (not a staged bundle) and full non-Electron test evidence.
- Candidate source: isolated disposable rig source directory (`harness-src-01`) containing adapter sources, launcher, new behavioral tests, and `CANDIDATE.sha256` (18 files, all OK).
- Evidence directory on rig (`evidence-01`) holds baseline snapshot/hashes, red and green test logs/rc files, candidate diff, node-check/bash-n/selftest evidence, and old-stage readback.
- Electron/D1a launches: **0**. Bundles staged: **0**. No GUI/GPU/display calls. Exactly one remote implementation worker was used; no second dispatch, no redelivery, no extra workers.

## Execution context

- Delivered by one remote implementation worker; runtime and transport identifiers are omitted. No second dispatch, redelivery, or additional worker. Zero Electron/D1a launches, bundles staged, or GUI/GPU/display calls.

## Changes

- `launch.sh`: derives root from script location; parameterizes source-checkout/commit/tree/Electron pins; captures runner exit status, prints `LAUNCHER_RC`, exits with same rc.
- `adapter/main.cjs`: uses extracted loopback server/CSP module; guards premature window close/teardown and renderer loss; adds bounded deferred-readiness wait before workload without touching boot timing; records FP and FCP separately; observes WebGL `texturedFrames` from product hook only; persists progress marks; exits nonzero on premature/failed completion.
- `adapter/run-trials.cjs`: rewritten as injected-spawn series driver; tracks owned children/servers; handles SIGINT/SIGTERM; measured cleanup count; nonzero exit for incomplete series.
- New modules: loopback server policy/CSP, separate FP/FCP paint reporting, observed-only scene evidence, bounded readiness, append-only progress journal, run classification/receipt scoring, lifecycle cleanup/signals, injected-spawn runner.
- Sealed baseline files unchanged: guards, layout, preflight, preload, selftest, workload.

## Verification (reported by remote worker)

- Old manifest before and after: `sha256sum -c` rc 0, 12 OK; byte-identical, unwritten.
- RED against unmodified copied baseline: rc 1, 20 tests, 3 pass / 15 fail, all assertion failures (no syntax/setup crashes).
- GREEN after fix: rc 0, 20 pass / 0 fail (676 ms); attempt 1 was 19/20 due to missing `scored` alias, fixed and logged.
- Static checks: `node --check` all 16 adapter files rc 0; `bash -n launch.sh` rc 0; nonlaunching selftest rc 0; candidate manifest 18 OK.
- Loopback server tests: document 200 with exact CSP header; privileged namespace 403 with explicit deny body; missing static path 404; wrong Host 421.
- IPC unknown-op denial before handler: entry count unchanged 0→0, denied count 0→1.
- Runner behaviors: 5/5 complete exit 0; preflight refusal with exact reasons, 0 scored, rc 1; green preflight + missing record + zero exit classified incomplete with last phase retained, rc 1; nonzero exit and signal classified incomplete, rc 1; interruption cleanup and nonzero status; injected spawner rejects Electron/old-stage path.
- Cleanup proof: real spawned child measured alive 1 then 0; server closed; servers open after 0. Measured, not hardcoded.

## Limitations / pending gates

- All live Electron gates remain unverified: real renderer/layout, WebGL renderer and live `texturedFrames`, actual Chromium FP/FCP, rAF, input effects, G1–G5 timings, real preload IPC denial, C5 stills, full five-trial series and launcher rc.
- `main.cjs` wiring is covered statically only; a later authorized launch is its first live exercise.
- New-module red tests are guarded-load/contract assertions because the baseline had no such modules; three baseline behavioral reds were observed (hardcoded stage root, hardcoded cleanup count, missing premature-close intercept).
- Staging will need pure path/identity substitutions for source checkout, commit, tree, Electron path/pin, and dist path; launcher root is self-derived.
- Full 424-line candidate diff was not echoed in the final remote worker response; it is retained in the private evidence packet. The private packet stores the verbatim returned patch excerpts and hashes.
- No fresh bundle or acceptance claim; independent review and exact product pin remain required.
