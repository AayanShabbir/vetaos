# VetaOS B4-0 repair-01 scoped re-review (PR #66)

Verdict: **PASS (scoped)**. The repair at head `c4242c1` is eligible to enter the D1a measurement gate. This review measures nothing and makes no speed claim. Real renderer first paint, hidden-window behavior, and RAM/FP gates remain open.

Runtime lane: model `claude-haiku-5-5`, provider `anthropic`, Mac (darwin arm64). Host paths and local log names are omitted; findings and verdict are unchanged.

## Subject and lane

- Subject: PR #66 `AayanShabbir/vetaos`, branch `feat/vetaos-p6a`, base `main`.
- Local HEAD: `c4242c19689b0ef8773e3443bde36098ca0a7faa` (tree `4700ef5a4ac570b79cf0241495bb31029721beb1`).
- Remote head (`git ls-remote` and `gh pr view` `headRefOid`): `c4242c19689b0ef8773e3443bde36098ca0a7faa`. Exact match.
- Repair source commit: `1d8e2e6844e09ad333821901c052f6587bc29492`. Final commit `c4242c1` is docs-only on top of it.
- Lane: `claude-haiku-5-5 / anthropic`. No GPT lane, no mismatch.
- Scope: repair diff and outputs; read-only worktree; scratch only in the review workspace. No full suite, no baseline reruns, no prior P6a audit, no repo writes, no product edits.

## Criteria results

| Check | Result | Summary |
|---|---|---|
| C1 | PASS | Non-docs delta from `1d8e2e6` to HEAD is empty. Clean status. PR head, state, and 4/4 CI checks match. Remote docs and key web blobs match local. Saved W logs are consistent with pass. |
| C2 | PASS | Fresh rehash of the dist gives 132 regular files. Manifest is byte-identical. List SHA-256 is `326ed4c66552b32d2d18e1102511f9f5fec09b99aef7f5fe4edbdba1a3cb1daa`. |
| C3 | PASS | Isolated scratch copy at `c4242c1` with clean `npm ci`. The mandated focused command exits 0 with 5 passed, 18 skipped. |
| C4 | PASS (dispositions recorded, two items open) | F-C3-1 and F1 closed by code and test. F-C3-2 closed with a caveat. F-C4-1, F-C4-3, F-C4-4 closed. F-C4-5 is a repair-run artifact issue. F-C4-6 not re-tested (out of scope). F2 residual risk. |

## C1 evidence (exact readbacks)

- `git status --porcelain`: empty, exit 0.
- `git diff --exit-code 1d8e2e6844e09ad333821901c052f6587bc29492 HEAD -- . ':(exclude)docs/audits/**'`: exit 0, no output.
- Names in `1d8e2e6..HEAD`: 4 files, all under `docs/audits/` (quality-f7cf397, repair-01, startup, verification-f7cf397).
- `git ls-remote origin feat/vetaos-p6a`: `c4242c19689b0ef8773e3443bde36098ca0a7faa refs/heads/feat/vetaos-p6a`.
- `gh pr view 66 --json headRefOid,state,statusCheckRollup`: `headRefOid` c4242c1, state OPEN; frontend, backend, protected-files, forbidden-patterns all COMPLETED / SUCCESS (run 49352182947).
- Blob equality, local `HEAD:path` vs remote `contents?ref=c4242c1`:
  - `docs/audits/2026-12-14-vetaos-b4-0-repair-01.md` `0f2dc0f4` = `0f2dc0f4`
  - `docs/audits/2026-12-14-vetaos-b4-0-verification-f7cf397.md` `6eb812f3` = `6eb812f3`
  - `docs/audits/2026-12-14-vetaos-b4-0-quality-f7cf397.md` `7f04ffd3` = `7f04ffd3`
  - `docs/audits/2026-12-14-vetaos-b4-0-startup.md` `24611916` = `24611916`
  - `web/src/main.tsx` `86f0db73` = `86f0db73`
  - `web/src/shell/solar/firstPaint.ts` `35b589f2` = `35b589f2`
- Saved W logs (no rerun; logs carry no exit-code field, so the exit codes below come from the repair report and are only consistent with the logs):
  - `npm run test`: `Tests 483 passed (483)`.
  - lint: no error lines in log.
  - typecheck: no error lines in log.
  - build: `built in 577ms`, no errors (pre-existing chunk-size advisory only).
  - `diff --check`: empty log.
- Note: a historical lint failure (3 `innerHTML is restricted` errors in the startup test fixture) was fixed before the final W pass.

## C2 evidence (fresh rehash)

- Dist: `web/dist` (gitignored build output; `git status` clean). Built 12:46 EST on 2026-12-14, after commit `1d8e2e6` at 12:46:33 EST. Minute resolution only.
- Python `hashlib` walk: 132 regular files, 0 symlinks, 0 non-regular entries.
- Output sorted bytewise on dist-relative paths, no `./` prefix, `<sha256>  <path>` with LF.
- Fresh list equals the saved 132-file manifest for `1d8e2e6` byte for byte. Manifest has 132 lines, LF only, no CR, no extra or missing paths.
- List SHA-256: `326ed4c66552b32d2d18e1102511f9f5fec09b99aef7f5fe4edbdba1a3cb1daa`. Matches target.
- `dist/index.html` is byte-identical to the release index snapshot.
- Head order check: `defer` uPlot, `defer` GridStack, importmap, module `index-YxTLC5Q5.js`, matching the clean-build log.
- No rebuild performed.

## C3 evidence (focused tests, scratch copy)

- Scratch: isolated copy of `web` from `git archive c4242c1 web`; clean `npm ci` exit 0 (`added 263 packages`). Own `node_modules`.
- Command (verbatim, from `web/`):
  `<node-binary> node_modules/vitest/vitest.mjs run src/shell/__tests__/startup.test.ts src/shell/solar/__tests__/solar4k.test.ts -t 'arms first paint|falls back to two post-commit|holds the reduced-motion drain|does not resume a gated reduced-motion drain|holds non-hero 4k planet'`
- Exit code 0. Readback: `Test Files 2 passed (2)`, `Tests 5 passed | 18 skipped (23)`.
- Selected tests, mapped to test sources at `c4242c1`:
  - `startup.test.ts:89` arms first paint only after mount, resolves on buffered paint entry. Asserts not settled before paint, raf not called, observer observed, disconnect after release.
  - `startup.test.ts:117` falls back to two post-commit frames when paint timing unavailable. Asserts not released after first frame, released after second.
  - `solar4k.test.ts:1043` holds non-hero 4k planet loads until first paint. Hero sun and sky load immediately, 18 total after release.
  - `solar4k.test.ts:1083` holds reduced-motion drain until first paint. Asserts hero (2) textures before release, with toggles `false->true` mid-hold. After release asserts 18 textures, `texturedFrames>0`, frozen Sun `uTime`.
  - `solar4k.test.ts:1129` does not resume gated reduced-motion drain after stop, dispose, or switch to motion.
- Code under test at `c4242c1`:
  - `firstPaint.ts:40`: `observer.observe({ type: 'paint', buffered: true })`. Releases on `first-paint` or `first-contentful-paint` (line 34).
  - `firstPaint.ts:47-52`: two-rAF fallback when PerformanceObserver is unavailable.
  - `solarScene.ts:282-287`: `afterFirstPaint.then` sets `deferredReady`, then drains and renders only when `!disposed && !failed && running && reducedMotion`.
  - `solarScene.ts:1662`: drain guard `if (!deferredReady || disposed || failed) return;`.
  - `main.tsx`: `FirstPaintSignal` `useEffect` calls `armFirstPaint()` after mount. Old rAF poll removed.
- Red-green (saved log, pre-fix production with changed test paths): exit 1, `Test Files 2 failed (2)`, `Tests 4 failed | 19 skipped (23)`. Failures match the reduced-motion bypass and early release (see Errors).
- Immediate-release mutant (saved log): the mutant copy differs from the clean `src/` by exactly one appended line, `markFirstPaint();` (verified by `diff -r`). Log: `Test Files 1 failed (1)`, `Tests 2 failed | 2 skipped (4)`. Log has no exit-code field; failing counts make non-zero exit consistent.
- Not run: no mutants on `main.tsx` wiring, no mutant on the solar drain guard in the repaired tree. No commands beyond the mandated C3 run.

## Prior finding dispositions

- **F-C3-1 / F1 (reduced-motion bypass): closed by code and test.** Probe equivalent of F1 (paint promise never resolved, reduced motion): repaired test `solar4k.test.ts:1083` asserts 2 hero textures before release. Red log at pre-fix production showed 18. Motion-on gate remains at `solarScene.ts` tick path (line ~1703). Covered by `solar4k.test.ts:1043`.
- **F-C3-2 (main.tsx signal untested): closed with caveat.** `startup.test.ts:89` and `:117` import `main` after mount, so the wiring is exercised (passed in C3). The mutant that kills early release is in `firstPaint.ts`, not `main.tsx`. Removing `<FirstPaintSignal />` specifically was not run; kill status is unknown.
- **F-C4-1 (undisclosed gate bypass in report): closed.** Repair-01 report discloses the F-C3-1 fix and the earlier `unchanged` claim.
- **F-C4-2 (no main.tsx test): closed with caveat**, same as F-C3-2.
- **F-C4-3 (mislabeled "app-only" diff): closed.** Source-only diff `f7cf397..1d8e2e6` = 5 files (`main.tsx`, `startup.test.ts`, `solar4k.test.ts`, `firstPaint.ts`, `solarScene.ts`), verified by `git diff --name-only`. Docs are separate.
- **F-C4-4 (TS missing `afterFirstPaint` claim not re-run): closed by W.** Typecheck log in the final W pass shows no errors. The specific diagnostic was not separately reproduced.
- **F-C4-5 (publishability): open for the repair run, not the PR.** Committed PR docs under `docs/audits/` contain no personal absolute paths (`git grep` over HEAD docs/audits: no match). The run-level report contains absolute host paths and runtime logs and must be sanitized in any published copy. This file is the sanitized copy.
- **F-C4-6 (flake in `EarthStage.test.tsx`): open, not re-tested.** Full suite re-runs are out of scope. The file is not in the PR diff. Cause remains unknown.
- **F2 (unbounded rAF poll in `main.tsx`): poll removed.** Residual: if the observer path is chosen and no paint entry ever arrives, the release never happens. No timeout exists. Browser or hidden-window behavior is unverified.

## Errors

- No failing output in the C3 run.
- Historical failures, preserved as historical (not current):
  - Red focused run at pre-fix production: exit 1, `Tests 4 failed | 19 skipped (23)`. Verbatim:
    - `startup.test.ts:89`: `expected "vi.fn()" to not be called at all, but actually been called 1 times`
    - `startup.test.ts:117`: `expected false to be true`
    - `solar4k.test.ts:1083`: `expected [ Array(18) ] to deeply equal [ '/assets/planets/4k_sun.webp', …(1) ]`
    - `solar4k.test.ts:1129`: `stop: expected [ Array(18) ] to deeply equal [ '/assets/planets/4k_sun.webp', …(1) ]`
  - Immediate-release mutant: `AssertionError: expected true to be false` (expected detection).
  - First W lint (repair source commit): 3 `innerHTML is restricted` errors in the startup test fixture. Fixed; final lint passes.

## New breakage

- None reproduced in the C3 scope. Checked paths: drain before paint under motion-on and reduced motion, stop/start after paint, dispose during hold, reduced-motion toggles, observer error fallback to rAF.

## Blockers

- None for the scoped repair review.

## Unverified gates

- Real renderer first paint and the `first-paint` / `first-contentful-paint` entries in a real browser (G1/G4 on the rig). Not measured here.
- `buffered: true` is in code (`firstPaint.ts:40`) but the test fake (`startup.test.ts` `FakePaintObserver.observe`) does not record options. The buffered flag is not asserted.
- Paint observer path has no timeout. If a browser exposes `paint` but never emits `first-paint` or `first-contentful-paint`, deferred loads never run. Unknown on real engines.
- Hidden or minimized window behavior with rAF fallback: unknown.
- Exit codes for saved W logs and red/mutant logs are not in the logs; they come from the repair report.
- Flake F-C4-6: not re-run.
- Mutant kill for `main.tsx` `<FirstPaintSignal />` removal: not run.

## Eligibility to measure

- Eligible to enter the D1a measurement gate from a code-review standpoint, with the open gates above. This review does not measure speed or first paint.
