# VetaOS P1b native lifecycle — audit

Date: 2026-12-15 (UTC) · Engineer · deepseek-v4.1-flash / opencode-go
Branch: `feat/b5-p1b-native-lifecycle` · PR: https://github.com/AayanShabbir/vetaos/pull/72
Base: `main` `c92f6b656c22a400f76351c531c52369e43863ba`

## Scope

- Extends the existing `VETAOS_SMOKE_MODE` real-Electron harness (`desktop/src/main.mjs`) with test-only modes `hidden-boot`, `lifecycle`, and `idle`. No production telemetry, new IPC channels, dependencies, UI changes, or lifecycle framework.
- Adds three real-Electron tests in `desktop/test/real-startup.test.mjs`, each skipped on `darwin` before any Electron spawn. Existing P0b `assertCommonHardening` and startup assertions are unchanged; the three new tests' P0b cleanup assertions are the synchronous `pidGone` checks, byte-identical to base `c92f6b65` (pre-repair commit `1e92ed3` had weakened them to 3 s polling; reverted in the launch-26 repair below).
- One demonstrated baseline behavior fix in `desktop/src/main.mjs`: BrowserWindow now passes `show: initiallyVisible` (`main.mjs:529`) and `paintWhenInitiallyHidden: initiallyVisible` (`main.mjs:531`), where `initiallyVisible = smokeMode !== 'hidden' && smokeMode !== 'hidden-boot'` (`main.mjs:525`), so an initially hidden window exposes `document.hidden`/`visibilityState` and pauses CSS/rAF on first load. This change is not smoke-gated; in production `smokeMode` is undefined, so `initiallyVisible` is `true`: `show: true` is the base value and `paintWhenInitiallyHidden: true` equals Electron's documented default.

## Evidence identity and red/green

- Test identity at repair head `c87d828`: `desktop/test/real-startup.test.mjs` git blob `2d03071cd9f59b4c41caa4f546525548ba84fafa` (`git rev-parse HEAD:desktop/test/real-startup.test.mjs`), SHA-256 `3cfebd0a84a226060573a031f950fd78004b21d256a2bb7eabb01e555a096701`. The red/green chronology below (`1e92ed3`, `bcabff3`, pre-repair `088d65c`) used SHA-256 `fd61e040a4e2de60b6ad3a832a4d2850a21e26acc7692806abc654ba4a67d300`; the launch-26 repair changed the file to the head identity.
- Red baseline commit (test/harness only, no behavior fix): `1e92ed36fb9c19cadd290d1c30de30925ba5cd04`.
  - Command on Omarchy Linux, Electron 44.10.2 (sha256 `8a411f05cbc67ce8bc9a9ffaf9840c81cba28d6ea0565ebd507419dad6cbc5fe`), `VETAOS_ELECTRON_HEADLESS=1`: `npm --prefix desktop run test:native`.
  - Result: rc 1; 26 tests, 25 pass, 1 fail, 0 skip.
  - Failing assertion: `AssertionError [ERR_ASSERTION]: hidden frames continue: hidden glass CSS animation advanced by 666.714ms` in `real Electron hidden boot keeps frames and glass animations paused until restore`.
- Green candidate commit: `bcabff368fcc7687046484a2741830ee983a0ba3`.
  - Same test file hash, same command, same image/Electron: rc 0; 26 tests, 26 pass, 0 fail, 0 skip.
  - Real Electron results: visible startup, hidden startup, hidden-boot pause/restore, lifecycle hide + minimize two-cycle pause/restore, reduced-motion idle + resume; plus all existing IPC/boundary/redaction/static-server tests.

## What the native tests prove

- Hidden boot: while the window is created hidden, `document.hidden` is true, `visibilityState` is `hidden`, the ambient glass CSS animation does not advance, rAF ticks do not advance, and the Solar stage stays in fallback. After show, Solar reaches WebGL and renders at one loop per rAF.
- Hidden/minimized lifecycle: cycle 1 hides, cycle 2 minimizes. In both hidden intervals Solar `frameCount` and rAF ticks are frozen (delta 0), ambient glass CSS `currentTime` delta is ≤1 ms and its transform is unchanged, and uncaught errors stay empty. Each restore reaches Solar `mode: webgl` and resumes at one loop per rAF (`assertSingleLoop`).
- Context loss: `WEBGL_lose_context.loseContext()` is asserted supported (the test fails closed if the extension is missing) and `isContextLost()` must be true. Solar enters `fallback` with `fallbackReason: context-lost`; `restoreContext()` rebuilds exactly one new WebGL loop (`assertSingleLoop`) with no uncaught errors. The test prints `P1B_CONTEXT_LOSS supported=true lost=true outcome=restored`.
- Reduced-motion idle: `data-motion="reduced"` stops Solar frame scheduling and CSS ambient animation; after quiescence, no rAF scheduling and no frame advance occur over the measured idle interval. Clearing reduced motion resumes one loop per rAF.
- Harness teardown: IPC handler removed, window destroyed, static server closed, renderer/owned processes reaped synchronously (`pidGone`, byte-identical to base).

## Checks

- W on candidate: `npm --prefix web run test` (512 passed), `npm --prefix web run lint`, `npm --prefix web run typecheck`, `npm --prefix web run build` — all rc 0.
- N on Omarchy Linux headless Ozone + software SwiftShader: `VETAOS_ELECTRON_HEADLESS=1 npm --prefix desktop run test:native` — 26/26 pass.
- Protected files untouched: `server.py`, `web/src/workspace/readContract.ts`, `web/src/workspace/readAdapter.ts`, web security tests, `desktop/test/ipc-*`, `desktop/test/static-server.test.mjs`.
- `git diff --check c92f6b656c22a400f76351c531c52369e43863ba...HEAD` clean; worktree clean.

## Repair (launch 26)

- BI-1 (context loss): fixed. The lifecycle test fails closed when `WEBGL_lose_context` is unsupported (no skip, any-string else-branch removed). Outcome asserted from the real renderer (`solarScene.ts` stops on `webglcontextlost`; `SolarStage.tsx` rebuilds one controller on `webglcontextrestored`): `restored`, one Solar rAF loop per frame measurement, no uncaught errors. CI omarchy-linux log contains `P1B_CONTEXT_LOSS supported=true lost=true outcome=restored` (grep count 1).
- BI-2 (P0b cleanup): fixed. `waitPidGone` polling removed; the three cleanup assertion blocks are byte-identical to base `c92f6b65` synchronous `pidGone` checks. CI cycle 1 (`a8e631d`) proved the restored synchronous check honest but racy: the idle test's renderer outlived the smoke process and the check failed (`renderer process should be reaped`). Smoke teardown in `desktop/src/main.mjs` now waits for the renderer pid to exit after `cleanupOwned()`; the test assertions are unchanged.
- Smoke renderer-exit settle (commit `da795a3`, `VETAOS_SMOKE_MODE`-gated): `waitForRendererExit(pid, timeoutMs = 3000)` (`desktop/src/main.mjs:73`) polls `process.kill(pid, 0)` every 25 ms and returns at the 3 s bound. It is called at `main.mjs:158`, `:337`, `:432`, and `:479`, inside `runSmoke`, `runLifecycleSmoke`, `runIdleSmoke`, and `runHiddenBootSmoke`, which only run when `VETAOS_SMOKE_MODE` is `visible`, `hidden`, `lifecycle`, `idle`, or `hidden-boot` (`main.mjs:557-566`). It exists because otherwise the smoke process exited before the renderer child was gone (cycle 1 error `renderer process should be reaped`). Synchronous `pidGone` assertions in the tests are unchanged.
- Smoke explicit quit (commit `c87d828`, `VETAOS_SMOKE_MODE`-gated): `window-all-closed` returns early when `VETAOS_SMOKE_MODE` is set (`main.mjs:585-587`), so smoke modes write their JSON and call `app.quit()` themselves after teardown. Production (variable unset) still reaches `app.quit()` at `:588`. This was needed because in cycle 2 (`da795a3`) the renderer-exit await yielded to `window-all-closed`, which quit before the JSON line, and all five smoke tests failed with `no smoke JSON (exit=0 signal=null)`. No test assertion changed.
- Pre-repair state at `088d65c` did weaken the cleanup assertions; the earlier "within a bounded wait" wording is superseded by this repair. `assertCommonHardening` was never changed.
- The `paintWhenInitiallyHidden` change (`main.mjs:525-531`, commit `bcabff3`) is not part of the launch-26 repair and is not `VETAOS_SMOKE_MODE`-gated; in production its value is `true`, equal to Electron's default, so production behavior by value is unchanged.

## Limitations and review notes

- macOS real-Electron lifecycle verification is not run; all real-startup tests skip on Darwin before Electron spawn (Mac GUI OFF; deferred to P9b).
- Linux CI uses headless Ozone with `--enable-unsafe-swiftshader`, added in the shared `runSmoke` launcher (`real-startup.test.mjs:61`) for every Linux headless smoke run, including the existing P0b tests; a physical Wayland compositor was not exercised on the rig.
- GitHub's `pull_request` CI checks out the merge ref `refs/pull/72/merge` (head merged into base `c92f6b65`), not the branch head SHA directly; checks reported against the head SHA can therefore run on that merge tree.
- `desktop/src/main.mjs` is shared with the parallel P2 workstream; edits are localized to smoke helpers and the initially-visible BrowserWindow option. Integration sequencing belongs to Opus.
- Worker did not merge. PR verification and merge belong to Opus.

## Evidence locations

- Evidence directory: `/Users/aayan/.hermes/work/veta-e3cd0c90/run-05/p1b/` (`SUMMARY.json`, red/green logs, peer transcripts, this audit copy).
