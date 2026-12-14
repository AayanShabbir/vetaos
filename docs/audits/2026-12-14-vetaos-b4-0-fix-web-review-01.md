# PR #66 Web Candidate (`668af17`) Pre-D1a Verification Summary (Sanitized)

> **Editorial status (2026-12-14).** FAIL verdict for candidate `668af17ab0cecd5274a6cab5597078035880057b` is preserved. That candidate was superseded by the accepted web source `a2796fa2bcdea62566666a7e5e589183c5d88086`, where the `check:src` failure was repaired. Root accepted the web source only; harness candidate 02 was rejected on blockers B1-B3; no new D1a trial run was performed; PR #66 remains HOLD. Verification here is source-level or headless; live GPU, paint-timing, and Electron gates remain unmeasured.

## 1. Verdict and Candidate Identity

- **Overall Prequalification Verdict**: **FAIL (NO-GO for un-waived D1a)** due to `npm --prefix web run check:src` returning `exit 1` (`unreachable=3` vs `0` at baseline). All `W` checks, release manifest verification, production-path DOM/loopback/headless-HTML probes, and CPU-fake `SolarScene` readiness probes pass; live Chromium/Electron GPU and first-paint gates remain **BLOCKED** until D1a.
- **Candidate SHA**: `668af17ab0cecd5274a6cab5597078035880057b` (tree `7a7c4995dad90718d49da453d1e971fe395de9ca`, parent `71c2af0fc14a8c027a276550209c4a3ce2b8d153`, baseline `ae4db73bd14e5c7e53cb421dddeb323f7ba36043`).
- **Release Manifest SHA-256**: `13115bd470bbbdfecded6a891c5f0463fe6dcc0cc01e82bc63ecbac66d1c2b7f` (`135` files in `web/dist`, bytewise sorted).

---

## 2. Verification Matrix

| Check | Status | Scope Summary | Exit |
|---|---|---|---|
| **C1** Diff hygiene, protected paths, callers, red replay | **PASS** | Clean status/diff-check; 0 protected paths touched; red replays fail strictly on assertions (11/13 on `ae4db73`, 8/9 on `71c2af0`); `preJsShell.test.ts` verified real; `prehtml.svg.test.ts` absent | `0` / red `1` |
| **C2** Clean archive `ci`, `W`, `check:src`, manifest, CI scope | **FAIL** | `ci` (`0`), `test` (`69` files / `505` tests, `0`), `lint` (`0`), `typecheck` (`0`), `build` (`240` modules, `0`), `forbidden-patterns` (`289` files, `0`), manifest (`135` files); `check:src` exits `1` (`unreachable=3`) | `0` (`check:src` `1`) |
| **C3** Production entry, bundle graph, negative controls, routes | **PASS** | `main.tsx -> ProductionApp.tsx` splits `SolarStage` and `GalleryPage` chunks; pre-JS `#root` shell + CSS verified; all 15 routes + lazy `/gallery` pass; removing `armFirstPaint()` fails `startup.test.ts` (`2/4`) | `0` (neg ctrl `1`) |
| **C4** `createSolarController` readiness & `solar4k` consistency | **PASS** (CPU fakes) | Sun/Earth readiness verified with off-screen backlog missing; absent priority Earth map holds `texturedFrames=0`; `overview->sun`/`earth` recompute; `overview->mars` union matches `solar4k.test.ts:655-678` | `0` |
| **C5** Blocker vs live-only gates | **BLOCKED** (live) / **FAIL** (static) | `check:src` static blocker; real GPU/FCP/collector gates unmeasured until D1a | — |

---

## 3. Verbatim Failures and Code Findings

### Blocker (C2): `npm --prefix web run check:src` exits `1`

```text
check:src — total=288, prod=219, testOnly=66, unreachable=3, unresolved=0, nonLiteral=0
unreachable (3):
  src/App.tsx
  src/DirectAppRoutes.tsx
  src/shell/ViewportShell.tsx
```

- **Cause**: `web/src/main.tsx:7` imports `{ App } from './ProductionApp'` directly rather than `'./App'`, because `web/src/App.tsx:2` re-exports `AppRoutes` from `web/src/DirectAppRoutes.tsx` (which statically imports `GalleryPage` and `ViewportShell` -> `SolarStage`). Bypassing `App.tsx` prevents Rollup `INEFFECTIVE_DYNAMIC_IMPORT` warnings and keeps split chunks intact, but makes those three direct-composition API files unreachable from `src/main.tsx` under `web/scripts/check-src-reachability.ts:239,309,317-319`.
- **Classification**: Static-only extra entry / reachability-script regression (`exit 0` at both `ae4db73` and `71c2af0`; `exit 1` at `668af17`). Note that CI's `frontend` job (`.github/workflows/ci.yml:10-41`) does not execute `check:src`, though `check:src` is a repository script (`web/package.json:13`). Public exports (`App`, `default`, `AppRoutes`) remain functional under both `DEV=false` and `DEV=true`.

### Non-Blocking Test Observation (C3): Bypassed Mock in `startup.test.ts`

- `web/src/shell/__tests__/startup.test.ts:6` mocks `'../../App'`, which is bypassed because `web/src/main.tsx:7` imports `'./ProductionApp'`. Removing that mock still passes `startup.test.ts` (`4/4`, exit `0`), while removing `armFirstPaint()` in `web/src/main.tsx:12` causes `startup.test.ts` to fail (`2/4`, exit `1`), confirming the first-paint signal check remains active.

### `overview -> mars` Union Observation (C4)

- `web/src/shell/solar/solarScene.ts:1840-1844` unions `focusTextureUrls(nextFocus)` into `requiredTextureUrls` only when leaving `'overview'` for a target other than `'sun'` or `'earth'`. This satisfies the protected assertion in `web/src/shell/solar/__tests__/solar4k.test.ts:655-678` (`overview -> mars` drains all 18 textures before `texturedFrames > 0`) without impacting Sun or Earth readiness or transitions.

---

## 4. Unverified Live Gates

The following remain **BLOCKED** pending live Chromium/Electron execution (D1a):
1. Real browser first-paint timing (`G4 <= 2000 ms`) with `PerformanceObserver` paint entries.
2. Real WebGL2 GPU texture uploads and `window.__vetaSolar.getState().texturedFrames > 0 && settled` (`C5`) measured by `tests/interaction/run.cjs`.
3. Interactive `/gallery` chunk fetch and cross-boundary document reload in a live browser.
4. Live `EarthStage` (`/js/earth.js`) handoff and hidden-window pause stability (`G3`).
