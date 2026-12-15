# Sanitized Summary: Disposable D1a Harness Repair (Candidate 03)

A final narrow test-driven repair of three boundary blockers in a disposable D1a verification harness was delivered by one registered engineer worker operating on an isolated remote workstation. No Electron binary, benchmark, stage, GUI, GPU, or production source was executed or modified.

## Repaired Blockers
- **B1 (preflight marker mismatch):** The record producer now derives `preflight.ok` from the actual accumulated preflight reasons so it agrees with the top-level `preflight_ok` result and refusal reasons. The strict validator contract is preserved.
- **B2 (G4 metric):** The five-run G4 median now uses launch-to-first-paint (`first_paint` plus the launch offset applied exactly once) with a `<= 2000 ms` threshold and finite positive timing required. First-contentful-paint fields and a separately named FCP diagnostic outcome remain available but never substitute for first paint. Missing first-paint timing never qualifies.
- **B3 (run identity):** Each recorded `run_id` must uniquely equal the issued run id across all five runs; duplicate, swapped/stale, and malformed records are rejected.
- **Related diagnostics:** M1 reports a missing Electron binary as a pin failure with its own reason; M2 records a premature window close as a distinct premature condition; M3 requires five heartbeats at the admission boundary.

## Verification
- Existing test files were kept byte-identical; the new behavioral regression tests (11) were frozen before any source edit.
- Red on the untouched prior candidate source: 11 tests, 0 pass, 11 fail, all assertion failures (not import or setup failures).
- Green on the repaired candidate: 11/11 new tests; 36/38 prior tests.
- Two prior tests fail irreconcilably and were left untouched with evidence preserved: their fixture uses run ids that do not match the issued run id (contradicting B3), and one asserts that a first-contentful-paint value drives the G4 pass/fail gate while first paint remains passing (contradicting B2).
- Static syntax checks, shell syntax check, non-launching self-test, loopback server receipts, IPC denial counters, Sun/Earth fresh textured-frame deltas, SIGINT handling, cleanup, and the negative CLI matrix were exercised with inert fixtures only.
- The repaired candidate's manifest covers 20 files and verifies clean. All protected trees were unchanged before and after, and zero processes or servers were left behind.

## Limits
- Live-Electron-only gates remain unmeasured: real Chromium paint timings and launch offsets, WebGL textured-frame counters, viewport/DPR enforcement, pixel capture, live drag/layout measurements, real sandboxed preload IPC denial, and the full five-trial series.
- No qualification, admission, or five-trial authorization claim is made. Independent review of the candidate and evidence packet is still required.
