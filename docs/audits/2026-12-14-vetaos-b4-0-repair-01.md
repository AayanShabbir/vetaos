# VetaOS B4-0 repair-01 verification (PR #66)

- Date: 2026-12-14. Scope: repair the `f7cf397` verification/quality findings F-C3-1, F-C3-2, F-C4-1..F-C4-3 on `feat/vetaos-p6a`. No rig, GUI, peer, benchmark or merge.
- Prior head: `f7cf39740c837849102446201563bdf324d7e30c` (historical reviews: `verification-f7cf397`, `quality-f7cf397`; prior release digest `ac28a831…` left intact locally).
- Repair source commit: `1d8e2e6844e09ad333821901c052f6587bc29492` (tree `205aabb272926c19ce9e2583f94f34cdc364a084`); a docs-only commit follows this report and does not touch `web/` or the release digest.
- Base: `10e88d5d0f855d84e225b7a736f3bc23854891fa` (`main`); app delta since prior head `f7cf397..1d8e2e6`: 5 files, `+273/-18` (production 3 files `+76/-18`; tests 2 files `+215`).

## Fix

- `web/src/shell/solar/solarScene.ts`: `drainDeferredForReducedMotion` now returns unless `deferredReady`; the `afterFirstPaint` continuation opens the gate and resumes the drain plus one render only when `running && reducedMotion && !disposed && !failed`. Legacy controllers without `afterFirstPaint` keep immediate no-gate drain; frozen time, stop/dispose, toggles and normal motion pacing unchanged.
- `web/src/shell/solar/firstPaint.ts`: `armFirstPaint` observes buffered `paint` entries (`PerformanceObserver` when `paint` is supported) and falls back to two post-commit animation frames when paint timing is unavailable. No timeout, no empty-root polling. `main.tsx` calls it from a mounted `FirstPaintSignal` effect.
- `web/src/shell/__tests__/startup.test.ts`, `web/src/shell/solar/__tests__/solar4k.test.ts`: new assertions only; no existing assertion, helper, fixture or expected value changed.

## Red -> green (unchanged production first)

- Red command (changed test paths, unchanged source): `cd web && node node_modules/vitest/vitest.mjs run src/shell/__tests__/startup.test.ts src/shell/solar/__tests__/solar4k.test.ts -t "arms first paint|falls back to two post-commit|holds the reduced-motion drain|does not resume a gated reduced-motion drain"` -> exit `1`, `Test Files 2 failed (2)`, `Tests 4 failed | 19 skipped (23)`.
  - Reduced motion with unresolved paint promise loaded 18 textures (`expected [ Array(18) ] to deeply equal [ '/assets/planets/4k_sun.webp', …(1) ]`).
  - `main.tsx` startup test failed on eager rAF before paint and on empty-root polling.
- Immediate-release mutation (`markFirstPaint();` appended at module load in a disposable copy of `web/`): focused startup wiring tests exit `1`, `Tests 2 failed`, `AssertionError: expected true to be false`. Mutation was detected.
- Green focused run of the same four tests: exit `0`, `Test Files 2 passed (2)`, `Tests 4 passed | 19 skipped (23)`.

## Required checks on repair candidate (source commit `1d8e2e6`)

| Command | Exit | Result |
|---|---|---|
| `npm --prefix web run test` | 0 | `Test Files 64 passed (64)`, `Tests 483 passed (483)` |
| `npm --prefix web run lint` | 0 | eslint + stylelint clean |
| `npm --prefix web run typecheck` | 0 | `tsc --noEmit` clean |
| `npm --prefix web run build` | 0 | 235 modules transformed; pre-existing chunk-size advisory |
| `git diff --check` | 0 | no whitespace errors |

First W attempt on the repair failed lint only (`startup.test.ts`: `innerHTML` restricted in `web/src`, 3 errors); tests, typecheck and build were green. The test fixture switched to DOM creation (`document.createElement`/`append`) and W was rerun green. No rule, assertion or expected value was weakened.

## Fresh clean release digest

- Clean isolated recipe from committed tree `1d8e2e6`, no untracked files: `rm -rf web/node_modules web/dist`, `npm --prefix web ci --no-audit --no-fund`, `npm --prefix web run build` (Node `v22.23.2`, npm `10.9.8`).
- Canonical list: 132 dist-root relative files, raw bytewise-sorted paths, lowercase `sha256  path` LF, no leading `./`; SHA-256 of list bytes: `326ed4c66552b32d2d18e1102511f9f5fec09b99aef7f5fe4edbdba1a3cb1daa`.
- Emitted `dist/index.html` head order: `defer` uPlot -> `defer` GridStack -> importmap -> module `/assets/index-YxTLC5Q5.js`. Vendor uPlot/GridStack/three and 29 `assets/planets/` files present (same 132-file set, new JS hash).
- Prior release snapshot (`ac28a831…`, `/assets/index-DO8IwSl8.js`) was left intact in the prior run evidence; this is a new manifest, not an in-place edit.

## Reports, corrections, disclosure

- Both original review verdicts are preserved under `docs/audits/` as historical `f7cf397` reviews (`2026-12-14-vetaos-b4-0-verification-f7cf397.md`, `2026-12-14-vetaos-b4-0-quality-f7cf397.md`), sanitized of host and internal raw-log paths.
- Corrections appended to `2026-12-14-vetaos-b4-0-startup.md`: reduced-motion gate bypass is fixed (F-C3-1/F1); startup signal is now tested with real wiring and immediate-release mutant detection (F-C3-2); the old `diff-prhead-candidate.patch` was mislabeled "app-only" because it included the startup audit report; the TypeScript diagnostic claim was not separately re-run; CI for `f7cf397` remains 4/4 green.
- Disclosure: the verifier's historical review recorded one isolated `EarthStage.test.tsx` failure in one of three full-head runs (file not in this PR diff; cause unknown; two further full runs and three isolated runs passed) and an inadvertent full-suite rerun on the pre-PR base while confirming report counts. This repair did not repeat baseline tests or re-audit P6a; prior evidence was preserved.
- Prior head CI on `f7cf397`: 4/4 SUCCESS, run 49348464767 (frontend, backend, protected-files, forbidden-patterns). Exact final-head CI for this repair is verified in the local readback and retained for the consolidated D1a report.

## Unverified limitations

- No real renderer/paint measurement, no hidden/minimised-window observation, no RAM or first-paint timing claim; G1/G4 and 5/5 provenance remain pending rig gates.
- Paint-timing path is covered by a stubbed `PerformanceObserver` in jsdom; real Chromium paint-entry delivery is not executed here.
- Exact final-head CI URLs are local evidence until the consolidated D1a audit report; no merge performed.
