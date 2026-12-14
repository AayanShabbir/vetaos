# PR #66 Web Candidate (`a2796fa`) Pre-D1a Verification Summary (Sanitized)

> **Editorial status (2026-12-14).** Accepted web source review for `a2796fa2bcdea62566666a7e5e589183c5d88086` (tree `e9d1372720544b67f6cdd79c682c4b61e25467ff`). Root accepted the web source only; harness candidate 02 was rejected on blockers B1-B3; no new D1a trial run was performed; PR #66 remains HOLD. This is source-level and mocked or headless verification, not live Electron, GPU, or benchmark measurement.
>
> **Dated corrections (2026-12-14).**
> - **Release manifest convention:** the digest `ff2e140c8fb56734909a55b069d4cdc77d7047ba4cd4557a8d3189a2da96a37e` below is for the 135-file bytewise-sorted manifest with `dist/` path prefixes (`c2-release-files-dist-prefix.sha256`). The same release serialized with dist-root relative paths (`c2-release-files.sha256`) hashes to `34660f96454d8d87204b238d0f6983d0ec3a898394045faff321f0dd63abd074`.
> - **G4 metric:** where this summary says "FCP timing" for G4, the authoritative metric is launch-to-first-paint (FP), not FCP. The harness-02 FCP-based G4 claim was rejected by harness-review-02. Live paint timing remains unmeasured here.

## 1. Verdict and Candidate Identity

- **Overall Pre-D1a Source Admission Verdict**: **PASS** — Candidate `a2796fa2bcdea62566666a7e5e589183c5d88086` fixes the `npm --prefix web run check:src` regression (`exit 1`, 3 unreachable on parent `668af17` -> `exit 0`, 0 unreachable/unresolved/nonLiteral on `a2796fa`) with zero protected-path edits, no allowlist/dummy bypasses, clean lazy chunk separation, and exact release manifest verification. Live GPU, paint-timing, and Electron gates remain **UNMEASURED** (no D1a claim).
- **Candidate SHA**: `a2796fa2bcdea62566666a7e5e589183c5d88086` (tree `e9d1372720544b67f6cdd79c682c4b61e25467ff`, parent `668af17ab0cecd5274a6cab5597078035880057b`, baseline `ae4db73bd14e5c7e53cb421dddeb323f7ba36043`).
- **Release Manifest SHA-256**: `ff2e140c8fb56734909a55b069d4cdc77d7047ba4cd4557a8d3189a2da96a37e` (`135` files in `web/dist`, bytewise sorted).

---

## 2. Verification Matrix

| Check | Status | Scope Summary | Exit |
|---|---|---|---|
| **C1** Diff hygiene, protected paths, `check:src` red replay | **PASS** | Clean status and `diff --check`; `HEAD^..HEAD` touches 5 files (`+61/-14`); 0 protected files or pre-existing tests touched; 0 allowlist/dummy edges; `check:src` fails on parent `668af17` (`unreachable=3`) and passes on `a2796fa` (`unreachable=0, unresolved=0, nonLiteral=0`) | red `1` / `0` |
| **C2** Isolated archive `ci`, `W`, `check:src`, manifest, import graph | **PASS** | `ci` (`0`), `test` (`69` files / `505` tests, `0`), `lint` (`0`), `typecheck` (`0`), `build` (`243` modules, `0` warnings, `0`), `check:src` (`0`), `forbidden-patterns` (`288` files, `0` hits), exact `135`-file manifest match; clean lazy split chunks (`App` gallery-only vs `SolarStage` WebGL-only) | `0` |
| **C3** Production boot, routes, `__vetaSolar`, frame readiness, loopback | **PASS** | Real `main.tsx` boot on `#root`, FCP ordering, `hidden` deferral, deferred chunk failure, unmount cleanup, all 17 shell routes + lazy `/gallery` + reload boundary, direct synchronous `AppRoutes` (`DEV=false`/`true`), bridge lifetime/placeholder isolation (`7/7`), CPU-fake `SolarScene` frame-advancement readiness/transitions (`3/3`), negative controls (`armFirstPaint` failure `2/4`; dead mock `4/4`), loopback CSP + Lightpanda | `0` |
| **C4** Live-only GPU, timing, and Electron/D1a gates | **UNMEASURED** | Real browser FCP timing, real WebGL2 GPU texture uploads + collector `C5`, interactive `/gallery` chunk fetch/reload, and hidden-window `/js/earth.js` handoff | — |

---

## 3. Architectural, Import Graph, and Bridge Findings

- **Reachability Fix & Import Graph**: `web/src/ProductionApp.tsx` lazy-loads `GalleryRoute` via `import('./App')`, `web/src/App.tsx` re-exports `AppRoutes` and `GalleryRoute` from `web/src/DirectAppRoutes.tsx`, and `web/src/shell/ViewportShell.tsx` renders `DeferredSolarStage` (`deferUntilPaint={false}`) rather than statically importing `SolarStage`. In the built bundle, the entry chunk contains no WebGL/Three or gallery code; the lazy `App` chunk contains only `GalleryRoute`/`GalleryPage` (tree-shaking `AppRoutes` and `ViewportShell` away), statically imports only the already-evaluated entry chunk, and has zero WebGL/shell/dynamic imports; the `SolarStage` chunk contains no gallery code.
- **`window.__vetaSolar` API & Lifetime**:
  - Interface: `{ getState, setFocus, setAnchor, getAnchor, projectFocused, projectBody, setOverviewOrbits }`.
  - In active production (`deferUntilPaint=true`), `window.__vetaSolar` stays `undefined` until post-FCP `SolarStage` mount (the paused placeholder does not leak into active production) and is deleted on unmount.
  - In direct/eager `ViewportShell` (`deferUntilPaint=false`), a synchronous paused placeholder (`mode: 'paused'`, `running: false`, `frameCount: 0`, `texturedFrames: 0`, `settled: true`, `fallbackReason: null`, `projectFocused: () => null`, `projectBody: () => null`) is registered until `SolarStage` replaces it, and cannot satisfy live WebGL or frame-advancement readiness checks.
- **Integration Conditions**:
  1. Downstream collectors must gate C5 on `mode === 'webgl' && running === true && settled === true && texturedFrames > 0` plus observed frame advancement (`delta > 0`), never on `window.__vetaSolar` presence alone.
  2. Callers mounting `ViewportShell` or `AppRoutes` directly without `main.tsx` (`armFirstPaint()`) leave `SolarStage`'s `afterFirstPaint` gate (`firstPaintReady`) unresolved unless `armFirstPaint()` is called.
  3. Non-blocking pre-existing test note: `web/src/shell/__tests__/startup.test.ts:6` mocks `'../../App'` while `web/src/main.tsx:7` imports `'./ProductionApp'`, though `startup.test.ts` still enforces `armFirstPaint()` (`2/4` fail when removed).

---

## 4. Unmeasured Live Gates (No D1a Claim)

1. Real Chromium/Electron first-paint timing (`G4 <= 2000 ms`).
2. Real WebGL2 GPU texture uploads and `window.__vetaSolar.getState().texturedFrames > 0 && settled` (`C5`) under live collector execution.
3. Interactive `/gallery` chunk fetch and cross-boundary document reload in a live browser.
4. Live `EarthStage` (`/js/earth.js`) handoff and multi-minute hidden-window pause (`G3`).
