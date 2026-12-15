# Historical review: B4-0 startup delta quality review for `f7cf397`

Historical quality review of range `b0442c7...f7cf397` (commits `2347819`, `f7cf397`). Preserved as submitted for that head; superseded for the current candidate by `2026-12-14-vetaos-b4-0-repair-01.md`. Host paths sanitized; findings and verdict unchanged.

**Verdict: PASS-WITH-NOTES.** No concrete new startup defect that prevents benchmarking was found. One low-severity scope gap is reproduced (reduced-motion bypass, F1). The rest are judgement items or unverified.

## Checks

| Check | Verdict | Basis |
|---|---|---|
| C1 standards and code quality | PASS | No hard documented-standard breach. No tracked CODING_STANDARDS, CONTRIBUTING, or AGENTS doc exists; tooling config only. Smells are judgement. |
| C2 scheduling, teardown, reduced motion, vendor readiness | FAIL (narrow, non-blocking) | F1 reproduced. Other items code-path or spec-based. |
| C3 assertions vs production invariants | PASS | Test diff additions only. Existing 18-asset invariant retained (`solar4k.test.ts`). Startup test included by vitest glob. Not executed here. |

## Findings

- **F1 (Low, reproduced).** Reduced-motion path skips the first-paint gate. `web/src/shell/solar/solarScene.ts` reduced-motion start and mode toggles call `drainDeferredForReducedMotion()`, which runs deferred 4k loads without checking `deferredReady`. The gate is only in the tick path. Probe with the paint promise never resolved: motion-on loads 2 textures (hero only, PASS); reduced-motion loads 18 (FAIL). This matches the pinned invariant in `solar4k.test.ts`. Decision for Astra: scope the claim to motion-on, or change the pinned drain (not done here).
- **F2 (Low, code-path).** `web/src/main.tsx` is an unbounded rAF poll. If `#root` stays empty, the loop never stops and deferred loads never start. Fails closed, no timeout.
- **F3 (Low, judgement).** Ownership split between `main.tsx` (trigger) and `shell/solar/firstPaint.ts` (gate). `signalAfterFirstPaint` name hides the self-requeue.
- **F4 (Low, judgement).** `firstPaint.ts` module singleton imported directly by `SolarStage.tsx`. The controller option seam exists (`solarScene.ts`), but it is not used for injection.
- **F5 (Low, judgement).** `deferredReady` duplicates promise state. Harmless given dispose.
- **F6 (Low, judgement).** `startup.test.ts` name overclaims: index.html references no planet assets, and `FALLBACK_STILLS` and `OVERVIEW_COMPACT_FALLBACK` (`solarConfig.ts`) are not checked.
- **F7 (Low, judgement).** `solar4k.test.ts` uses a magic iteration loop and hard-coded hero URLs instead of `SUN_TEXTURE_URL`.
- **F8 (Info).** Vendor readiness: defer order keeps uPlot and GridStack ahead of the app module (`index.html`). Consumers read `window.*` at effect time (`components/Chart.tsx`, `FleetHistoryCharts.tsx`, `GalleryPage.tsx`). No regression. Spec-based, not browser-traced.
- **F9 (Info).** StrictMode, teardown, focus, hidden tabs: no defect by reading. StrictMode not executed.

## Evidence

- Lane: claude-haiku-5-5 / anthropic / subagent, macOS arm64, Node v22.23.2.
- Probe: scratch copy of `web/`, new probe test. Command `node node_modules/vitest/vitest.mjs run src/shell/solar/__tests__/probe-gate.test.ts -t PROBE`, exit 1 (one FAIL = F1 reproduction, one PASS = control).
- Repo was not edited. The probe lives only in the local scratch clone.

## Not verified

- No browser or GUI run; first-paint impact unmeasured.
- Whether D1a uses reduced motion is not readable from the repo.
- StrictMode not executed. Startup test not executed here. W checks not rerun.
- No quota command was available in this runtime; no model change.
