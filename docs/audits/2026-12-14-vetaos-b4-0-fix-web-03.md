# PR #66 web check:src repair (web-03)

> **Editorial status (2026-12-14).** Accepted web source report for `a2796fa2bcdea62566666a7e5e589183c5d88086` (tree `e9d1372720544b67f6cdd79c682c4b61e25467ff`). Root accepted the web source only; harness candidate 02 was rejected on blockers B1-B3; no new D1a trial run was performed; PR #66 remains HOLD. No live Electron, GPU, or paint-timing measurement is claimed.
>
> **Dated correction (2026-12-14): release manifest convention.** The digest `ff2e140c8fb56734909a55b069d4cdc77d7047ba4cd4557a8d3189a2da96a37e` below is for the 135-file bytewise-sorted manifest with `dist/` path prefixes (`c2-release-files-dist-prefix.sha256`). The same release content serialized with dist-root relative paths (`c2-release-files.sha256`) hashes to `34660f96454d8d87204b238d0f6983d0ec3a898394045faff321f0dd63abd074`. Both cover the same 135 files; neither changes the source SHA or test results.

## Result

Local commit `a2796fa2bcdea62566666a7e5e589183c5d88086` (tree `e9d1372720544b67f6cdd79c682c4b61e25467ff`) on top of `668af17ab0cecd5274a6cab5597078035880057b`, cumulative vs `ae4db73bd14e5c7e53cb421dddeb323f7ba36043` in `diff.patch` (SHA-256 `3b304909dae9d460d9aa83923db4a18a4bcca44e6f9807116cbf1b291dcbefbc`). No push, merge, CI, rig, Electron, GUI, benchmark, or external browsing.

## Changes

- `web/src/App.tsx`: also re-export `GalleryRoute` from `./DirectAppRoutes`.
- `web/src/DirectAppRoutes.tsx`: add `GalleryRoute` returning `GalleryPage`; `AppRoutes` remains synchronous public API.
- `web/src/ProductionApp.tsx`: lazy `/gallery` route boundary imports `./App` and consumes `GalleryRoute`; production shell still uses `DeferredViewportShell`.
- `web/src/shell/ViewportShell.tsx`: eager shell uses `DeferredSolarStage` with `deferUntilPaint={false}` instead of a static `SolarStage` import.
- `web/src/shell/DeferredSolarStage.tsx`: add `deferUntilPaint` (default `true`, existing deferred path unchanged); eager path loads `SolarStage` dynamically and exposes a synchronous paused `window.__vetaSolar` placeholder until replaced.

## Verification

- Pre-edit red on `668af17`: `check:src` exit 1, `total=288, prod=219, testOnly=66, unreachable=3, unresolved=0, nonLiteral=0` (`src/App.tsx`, `src/DirectAppRoutes.tsx`, `src/shell/ViewportShell.tsx`).
- Final W: `test` 69 files / 505 tests exit 0; `lint` 0; `typecheck` 0; `build` 0 (entry 759.12 kB, lazy App/Gallery 26.73 kB + 8.87 kB CSS, lazy SolarStage 65.89 kB, no ineffective dynamic import warnings); `check:src` exit 0 (`unreachable=0, unresolved=0, nonLiteral=0`); `git diff --check` 0.
- Built graph: entry static chunk imports none; entry dynamic imports only App and SolarStage chunks; preload map deps only App chunk + App CSS; App chunk has `VetaOS components`, no WebGL/three/shell; SolarStage chunk has WebGL/three, no gallery; no static gallery↔SolarStage cross-load.
- Loopback harness (isolated server, cleanup in `finally`): `/`, `/school`, `/engine/map`, `/gallery` HTTP 200 with strict CSP; Lightpanda `/` renders shell/panel/fallback without gallery or canvas; Lightpanda `/gallery` renders loading gallery without shell or canvas.
- Isolated release archive at final SHA: locked `npm ci` exit 0; test 505 exit 0; lint/typecheck/check:src/build exit 0; sorted 135-file dist-relative SHA-256 manifest SHA-256 `ff2e140c8fb56734909a55b069d4cdc77d7047ba4cd4557a8d3189a2da96a37e`; clean worktree status.
- Isolated verifier-style probe: 3/3 passed (real `main.tsx` boot on built `#root` shell with first-paint deferral, lazy `/gallery` + synchronous direct `AppRoutes`, eager `ViewportShell` sync shell/global vs `DeferredViewportShell` paint-gated rAF).

## Not verified / known limitation

- No live browser/GPU/FCP timing, Electron, rig, benchmark, or D1a run; no measured G4/C5 claim. Lightpanda emits no paint entries.
- Existing `startup.test.ts` `vi.mock('../../App')` remains non-intercepting because production `main.tsx` imports `ProductionApp`; the test passes while exercising real `ProductionApp`.
- Direct/eager `ViewportShell` mounts the real `SolarStage` one dynamic-import tick after the fallback; shell DOM and synchronous paused `window.__vetaSolar` handle remain available immediately. Production deferred path is unchanged.
