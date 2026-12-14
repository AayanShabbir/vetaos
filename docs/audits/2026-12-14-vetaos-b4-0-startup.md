# VetaOS B4-0 startup verification (PR #66)

- Date: 2026-12-14
- Scope: `D1a` startup first-paint and startup decode transient only. No GUI, Electron, rig or peer runs, no merge, no performance claim (rig gates remain pending).
- Base: `10e88d5d0f855d84e225b7a736f3bc23854891fa` (`main`)
- Measured source commit: `23478193908d4a77fc626bd3ca745e91f0091652` (tree `cc9d5d49c3da7c5269d1da625daa6354a06edd16`)
- Docs-only follow-up commit: adds this report under `docs/audits/`; source and release digest are unchanged by it.

## Change

1. `web/index.html`: `/vendor/uplot/uPlot.iife.min.js` and `/vendor/gridstack/gridstack-all.js` are `defer`red so they no longer block the parser/render path. Document order is unchanged, so uPlot and GridStack still execute before the app module; `Chart`, `FleetHistoryCharts`, and `GalleryPage` keep their existing `window.uPlot` / `window.GridStack` paths and fallbacks.
2. `web/src/shell/solar/solarScene.ts`, `web/src/shell/SolarStage.tsx`, `web/src/main.tsx`, `web/src/shell/solar/firstPaint.ts`: non-hero planet 4k texture loads are held until the mounted UI has painted a frame (`markFirstPaint` after the root commits and a rAF paint). Hero `4k_sun.webp` and `4k_stars_milky_way.webp` still load immediately. Reduced-motion drain, focus priority, pacing, upload budgets, and texture-error fallback are unchanged.
3. Tests added:
   - `web/src/shell/__tests__/startup.test.ts`: vendor scripts are deferred and every referenced vendor/planet asset exists.
   - `web/src/shell/solar/__tests__/solar4k.test.ts`: non-hero planet 4k loads stay at zero frames until first paint resolves, then all 18 textures load, with hero sun/sky immediate.

## Red (unmodified production source, focused new assertions)

Command: `npx vitest run src/shell/__tests__/startup.test.ts src/shell/solar/__tests__/solar4k.test.ts -t "does not block first paint|holds non-hero 4k planet"` (from `web/`)

- Exit `1`; `Test Files 2 failed (2)`, `Tests 2 failed | 17 skipped (19)`
- `AssertionError: /vendor/uplot/uPlot.iife.min.js must be deferred: expected '<script src="/vendor/uplot/uPlot.iife…' to match /\bdefer\b/`
- `AssertionError: expected [ '/assets/planets/4k_sun.webp', …(7) ] to deeply equal [ '/assets/planets/4k_sun.webp', …(1) ]`
- TypeScript also rejected the missing `afterFirstPaint` option on `CreateSolarControllerOptions`.

## Green after fix

Focused run of the same two files: exit `0`, `Test Files 2 passed (2)`, `Tests 19 passed (19)`.

Required checks on the changed candidate (from repo root):

| Command | Exit | Result |
|---|---|---|
| `npm --prefix web run test` | `0` | `Test Files 64 passed (64)`, `Tests 479 passed (479)` |
| `npm --prefix web run lint` | `0` | eslint + stylelint clean |
| `npm --prefix web run typecheck` | `0` | `tsc --noEmit` clean |
| `npm --prefix web run build` | `0` | `235 modules transformed`, `built in 881ms` |
| `git diff --check` | `0` | no whitespace errors |

Notes: the build prints the pre-existing Vite chunk-size advisory (`index-*.js 845.65 kB`); no check was weakened, removed, or edited.

## Clean release build and digest

- Toolchain: Node `v22.23.2`, npm `10.9.8`, repo `package-lock.json` via `npm ci` in `web/`.
- Recipe, from a clean checkout of measured source commit `2347819` (no uncommitted files):
  - `npm --prefix web ci --no-audit --no-fund`
  - `npm --prefix web run build`
- Emitted `dist/index.html` head scripts, in order:
  - `<script defer src="/vendor/uplot/uPlot.iife.min.js"></script>`
  - `<script defer src="/vendor/gridstack/gridstack-all.js"></script>`
  - `<script type="importmap">…`
  - `<script type="module" crossorigin src="/assets/index-DO8IwSl8.js"></script>`
- Emitted assets: `index.html` 968 B, `assets/index-DO8IwSl8.js` 845659 B, `assets/index-DL_iHfs1.css` 344309 B; vendor uPlot/GridStack/three and all `assets/planets/` files present (29 planet files).
- Release digest list: `132` dist-root relative files, raw bytewise-sorted, lowercase `sha256  path` lines, LF endings.
  - List SHA-256: `ac28a831be9cea36732b8ea4fb66498d19bbf6e00b22d3c5bc471e7d8426ce79`.

## CI

CI is verified on the exact pushed head of this PR after push; the authoritative per-head check output, commit/tree, and local evidence paths are recorded outside the repo in the run's `build/report.md` and in the consolidated PR audit commit before merge. This report file is a docs-only delta on top of the measured source commit and does not change the dist digest.

## Corrections (repair-01)

Superseded for the current candidate by `2026-12-14-vetaos-b4-0-repair-01.md`; the statements above are kept as the historical `f7cf397` report. Corrections from the historical reviews (`verification-f7cf397`, `quality-f7cf397`):

- Reduced-motion drain was described as "unchanged"; it was actually a first-paint gate bypass (F-C3-1 / F1). Repair gates the shared reduced-motion drain and resumes it once after first paint for a live started controller in reduced-motion mode.
- The `main.tsx` first-paint signal had no test (F-C3-2). Repair replaces the empty-root rAF poll with a mounted lifecycle that arms buffered paint-timing observation, with a two-frame post-commit fallback for engines lacking paint timing, and adds startup wiring tests that fail on immediate release at module load.
- `diff-prhead-candidate.patch` was labelled "app-only" in the local report, but it also contained `docs/audits/2026-12-14-vetaos-b4-0-startup.md`; the label was wrong. The repair diff from `f7cf397` is named as a full candidate diff.
- The TypeScript rejection of the missing `afterFirstPaint` option was observed in editor diagnostics during the original pass and was not separately re-run for the report.
- Historical CI on `f7cf397` was 4/4 green (run 49348464767). Exact final-head CI for the repair is recorded in the local readback until the consolidated D1a report.
- Disclosure: the verifier's historical review observed one isolated `EarthStage.test.tsx` failure in one of three full HEAD runs (file not in this PR diff; cause unknown; two further full runs and three isolated runs passed) and inadvertently reran the full suite on the pre-PR base while confirming report counts. Prior evidence and prior release snapshots were preserved.
