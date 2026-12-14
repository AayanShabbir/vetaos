# VetaOS PR #66 web startup candidate — summary

> **Editorial status (2026-12-14).** Historical report for candidate `71c2af0fc14a8c027a276550209c4a3ce2b8d153`, now superseded by the accepted web source `a2796fa2bcdea62566666a7e5e589183c5d88086` (tree `e9d1372720544b67f6cdd79c682c4b61e25467ff`). Root accepted the web source only; harness candidate 02 was rejected on blockers B1-B3; no new D1a trial run was performed; PR #66 remains HOLD. Verification in this report is source-level or headless, not live Electron, GPU, or benchmark measurement. Earlier claims and limitations are preserved below.

## Outcome

Local tested candidate commit `71c2af0fc14a8c027a276550209c4a3ce2b8d153` (tree `9c558a8b900d98b7d9237167ff6c67790b7aad23`) based on `ae4db73bd14e5c7e53cb421dddeb323f7ba36043`. It addresses G4 (first paint / eager graph) and the application side of C5 (textured draw readiness) without changing benchmark semantics. No measured D1a claim.

## Changes

- Production entry now boots a split application: the Horizon shell paints immediately from the eager graph; `/gallery` is a lazy route chunk; the heavy `SolarStage`/WebGL module is loaded and mounted only after actual first paint, with a visible safe fallback still, hidden-document deferral, reduced-motion behavior, chunk-failure fallback, and unmount cancellation.
- `ViewportShellCore` holds the existing shell/backdrop/visibility/handoff logic; the eager legacy composition remains available for the protected existing tests, while production `App` uses the deferred shell.
- Solar readiness (`texturedFrames`) now counts a frame only after the current focus's required textures are actually loaded and bound: Sun and sky always, the focused body's maps, and all visible-body maps in overview. Deferred off-screen backlog no longer blocks Sun/Earth draws; missing, placeholder or failed priority textures never count, and failure still triggers the existing fallback.
- No clock, collector, asset set, workload, CSP or security changes. `tests/` untouched.

## Verification

- Behavioral red against unchanged production with new test paths only: exit 1, 11 failed / 2 passed (13 tests), all assertion failures (`expected <canvas> to be null`, sync gallery route present, `texturedFrames` expected 0 > 0).
- Focused green with same paths: 13/13 passed, exit 0.
- Full W on final source: test exit 0 (66 files, 496 tests), lint exit 0, typecheck exit 0, build exit 0, `git diff --check` exit 0.
- Built dependency graph from the built dist: `index.html` references only the entry JS/CSS; entry contains dynamic imports for separate `SolarStage` (65.82 kB) and `GalleryPage` (26.69 kB JS + 8.87 kB CSS) chunks; no static imports of those chunks and no ineffective-dynamic-import warnings. Browser boot on the clean release dist showed the shell rendered, `SolarStage` chunk requested only after entry evaluation, `GalleryPage` chunk not requested on shell boot, and fallback still visible.
- Clean release rebuilt from the exact commit in a fresh isolated directory: `npm ci` exit 0, build exit 0, clean status; 135 dist files, sorted SHA-256 manifest digest `a586f798bb91b7ba76da9407d8cf56600ddf36e7d2ac1a86ff059930e0a93a0c`.

## Limitations

- No rig/Electron/Tauri run and no measured first-paint timing or GPU verification; this candidate is not a D1a measurement.
- Browser boot check was headless Lightpanda, which did not emit paint timing entries, so the fallback frame path ran there rather than `PerformanceObserver` paint timing.
- External collector still owns reading `texturedFrames`; it was not modified and must use the same in-app counter after first paint.
- Production `AppRoutes` export is not present (dev/test composition only); production entry uses `App`.
