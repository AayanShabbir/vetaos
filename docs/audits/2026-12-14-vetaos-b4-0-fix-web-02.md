# PR #66 local web startup follow-up (web-02)

> **Editorial status (2026-12-14).** Historical report for candidate `668af17ab0cecd5274a6cab5597078035880057b`, now superseded by the accepted web source `a2796fa2bcdea62566666a7e5e589183c5d88086`. Its disclosed `check:src` failure remains part of the record and was repaired only in the later candidate. Root accepted the web source only; harness candidate 02 was rejected on blockers B1-B3; no new D1a trial run was performed; PR #66 remains HOLD. Verification here is source-level, not live Electron, GPU, or benchmark measurement.

## Result

Local follow-up commit `668af17ab0cecd5274a6cab5597078035880057b` (tree `7a7c4995dad90718d49da453d1e971fe395de9ca`) on top of `71c2af0fc14a8c027a276550209c4a3ce2b8d153`, cumulative vs `ae4db73bd14e5c7e53cb421dddeb323f7ba36043` in `diff.patch` (SHA-256 `822bd2f8991983effb8fc234313be469dd98dff7b9f29e580bef0bce75027821`). No push, merge, CI, rig, Electron, GUI, benchmark, or external browsing.

## Changes

- `web/index.html`: visible branded Horizon shell inside `#root` before the module script (VetaOS mark, `<main aria-label="VetaOS Horizon workspace">`, `<h1>VetaOS</h1>`, `Horizon workspace`, polite status); no inline script/style, no CSP/security changes.
- `web/src/routes.tsx`: shared `AppRouteTree` route logic (gallery/shell reload rule, Suspense fallback, providers).
- `web/src/ProductionApp.tsx`: production `App` composes shared routes with lazy `GalleryPage` and `DeferredViewportShell`.
- `web/src/DirectAppRoutes.tsx` + `web/src/App.tsx`: synchronous direct `AppRoutes` API composes the same shared route logic with explicit stable dependencies; removed `import.meta.env.DEV` branch, unsafe cast, and `LegacyAppRoutes.tsx`.
- `web/src/main.tsx`: production entry imports `App` from `./ProductionApp` to keep direct composition out of the lazy production graph.
- `web/src/shell/DeferredViewportShell.tsx`: production shell handoff scheduler gated until first paint.
- `web/src/shell/solar/solarScene.ts`: focus required texture maps recompute for current visible focus (Sun/Earth and non-overview transitions), readiness only for bound required textures on rendered frames; failure/reduced-motion behavior preserved; overview→non-Sun/Earth retains overview maps to preserve protected `solar4k` overview→Mars expectation.
- New tests only: `preJsShell.test.ts` (2), `routeParity.test.tsx` (3), `focusReadiness.test.ts` (4); no existing test/fixture/script changed.

## Verification (all in `web` prefix)

- Pre-edit red on `71c2af0`: 3 files failed, 8 assertions failed / 1 passed (empty root, production `AppRoutes` undefined under DEV=false, focus-switch textured readiness 0).
- Final focused new paths: 3 files / 9 tests passed, exit 0.
- Full: `npm --prefix web run test` 69 files / 505 tests passed exit 0; lint exit 0; typecheck exit 0; build exit 0 (240 modules; entry `758.63 kB`; lazy `GalleryPage` 26.69 kB + 8.87 kB CSS; lazy `SolarStage` 65.89 kB; no ineffective dynamic import warnings); `git diff --check` exit 0.
- Built graph: `dist/index.html` loads only entry JS/CSS; entry has only dynamic imports for GalleryPage and SolarStage; gallery content only in GalleryPage chunk; shell/station barrel does not eagerly include either.
- Fresh archive release (separate directory, no `.git`): locked `npm ci` exit 0; build exit 0; 135-file sorted SHA-256 manifest, manifest SHA-256 `13115bd470bbbdfecded6a891c5f0463fe6dcc0cc01e82bc63ecbac66d1c2b7f`.

## Not verified / known limitation

- No real browser paint/GPU timing or collector run; no D1a claim.
- `npm --prefix web run check:src` exits 1 listing `src/App.tsx`, `src/DirectAppRoutes.tsx`, `src/shell/ViewportShell.tsx` as unreachable from production entry (direct synchronous public API modules intentionally outside production graph); required W checks all green.
