# VetaOS P1b native lifecycle — audit

Date: 2026-12-15 (UTC) · Engineer · deepseek-v4.1-flash / opencode-go
Branch: `feat/b5-p1b-native-lifecycle` · PR: https://github.com/AayanShabbir/vetaos/pull/72
Base: `main` `c92f6b656c22a400f76351c531c52369e43863ba`

## Scope

- Extends the existing `VETAOS_SMOKE_MODE` real-Electron harness (`desktop/src/main.mjs`) with test-only modes `hidden-boot`, `lifecycle`, and `idle`. No production telemetry, new IPC channels, dependencies, UI changes, or lifecycle framework.
- Adds three real-Electron tests in `desktop/test/real-startup.test.mjs`, each skipped on `darwin` before any Electron spawn. Existing P0b `assertCommonHardening` and startup assertions are unchanged; the three new tests' P0b cleanup assertions are the synchronous `pidGone` checks, byte-identical to base `c92f6b65` (pre-repair commit `1e92ed3` had weakened them to 3 s polling; reverted in the launch-26 repair below).
- One demonstrated baseline behavior fix in `desktop/src/main.mjs`: BrowserWindow now passes `paintWhenInitiallyHidden: initiallyVisible` (and `show: initiallyVisible`), so an initially hidden window exposes `document.hidden`/`visibilityState` and pauses CSS/rAF on first load. Normal visible production startup is unchanged.

## Evidence identity and red/green

- Frozen test identity: `desktop/test/real-startup.test.mjs` SHA-256 `fd61e040a4e2de60b6ad3a832a4d2850a21e26acc7692806abc654ba4a67d300`.
- Red baseline commit (test/harness only, no behavior fix): `1e92ed36fb9c19cadd290d1c30de30925ba5cd04`.
  - Command on Omarchy Linux, Electron 44.10.2 (sha256 `8a411f05cbc67ce8bc9a9ffaf9840c81cba28d6ea0565ebd507419dad6cbc5fe`), `VETAOS_ELECTRON_HEADLESS=1`: `npm --prefix desktop run test:native`.
  - Result: rc 1; 26 tests, 25 pass, 1 fail, 0 skip.
  - Failing assertion: `AssertionError [ERR_ASSERTION]: hidden frames continue: hidden glass CSS animation advanced by 666.714ms` in `real Electron hidden boot keeps frames and glass animations paused until restore`.
- Green candidate commit: `bcabff368fcc7687046484a2741830ee983a0ba3`.
  - Same test file hash, same command, same image/Electron: rc 0; 26 tests, 26 pass, 0 fail, 0 skip.
  - Real Electron results: visible startup, hidden startup, hidden-boot pause/restore, lifecycle hide + minimize two-cycle pause/restore, reduced-motion idle + resume; plus all existing IPC/boundary/redaction/static-server tests.

## What the native tests prove

- Hidden boot: while the window is created hidden, `document.hidden` is true, `visibilityState` is `hidden`, the ambient glass CSS animation does not advance, rAF ticks do not advance, and the Solar stage stays in fallback. After show, Solar reaches WebGL and renders at one loop per rAF.
- Hidden/minimized lifecycle: cycle 1 hides, cycle 2 minimizes. In both hidden intervals Solar stops (`mode: paused`, `running: false`), `frameCount` and rAF ticks are frozen, ambient glass CSS `currentTime` and transform are frozen, and uncaught errors stay empty. Each restore resumes at one Solar frame per rAF over a measured interval.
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
- BI-2 (P0b cleanup): fixed. `waitPidGone` polling removed; the three cleanup assertion blocks are byte-identical to base `c92f6b65` synchronous `pidGone` checks. CI cycle 1 proved the restored synchronous check honest but racy: the idle test's renderer outlived `app.quit()` and the check failed (`renderer process should be reaped`). Smoke teardown in `desktop/src/main.mjs` now waits (bounded 3 s) for the renderer pid to exit after `mainWindow.destroy()` and before `app.quit()`; the assertion is unchanged.
- Pre-repair state at `088d65c` did weaken the cleanup assertions; the earlier "within a bounded wait" wording is superseded by this repair. `assertCommonHardening` was never changed.

## Limitations and review notes

- macOS real-Electron lifecycle verification is not run; all real-startup tests skip on Darwin before Electron spawn (Mac GUI OFF; deferred to P9b).
- Linux CI uses headless Ozone with `--enable-unsafe-swiftshader` added test-only for lifecycle/idle WebGL; a physical Wayland compositor was not exercised on the rig.
- `desktop/src/main.mjs` is shared with the parallel P2 workstream; edits are localized to smoke helpers and the initially-visible BrowserWindow option. Integration sequencing belongs to Opus.
- Worker did not merge. PR verification and merge belong to Opus.

## Evidence locations

- Evidence directory: `/Users/aayan/.hermes/work/veta-e3cd0c90/run-05/p1b/` (`SUMMARY.json`, red/green logs, peer transcripts, this audit copy).
