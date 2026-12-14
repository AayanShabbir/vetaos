# PR #66 D1a Harness Forensic Diagnosis (`batch04-02` / `collection-01`)

> **Editorial status (2026-12-14).** Historical forensic diagnosis. Confirmed correction: trial-2 preflight was actually green (`logs/run-2.log:6`); the trial exited without writing a final record, and the cause is unknown. The exit-0 behavior and missing hooks documented below are defects; the `window-all-closed` mechanism noted below is an unproven candidate, not an established cause. Root accepted web source `a2796fa2bcdea62566666a7e5e589183c5d88086` only; harness candidate 02 was rejected on blockers B1-B3; no new D1a trial run was performed; PR #66 remains HOLD. No live workloads were run in this diagnosis.

**Overall status: DIAGNOSTIC COMPLETE — Historical Failures Confirmed (`C1b` / `C4` / `C5`).**
Read-only artifact and remote log inspection only; zero workloads, builds, tests, or binaries were executed.

## 1. Provenance (`C1: PASS`)

- Read-only analysis was performed without fallback to an unapproved model; execution environment identifiers are omitted.
- Sealed bundle integrity verified (`sha256sum -c MANIFEST.sha256`: `rc=0`, 12/12 OK):
  - `adapter/main.cjs`: `248b960e909cbed23bab650869b482e9d4aa5bfd49f85fd3a7f43d155e30c93a`
  - `launch.sh`: `3f900e3e9cd3b76045ef15d29a100da061e92c82d1c6eb3ce0560a50e56dbafd`
  - `adapter/run-trials.cjs`: `5b270cbc35866131947dc08a83eca8c08703857d46aa4db7adbfef1c0cb122ec`
  - `adapter/preflight.cjs`: `aac9fdd3e9aa4723913d7d72c506d34e09eafd13427dc48da97605373481324d`
  - `adapter/preload.cjs`: `c61ba7192e3ea8b7be8527b1b2d318c7682178347959819e5c52248923e7d0b6`
  - `adapter/workload.cjs`: `a2eee92e174c76582d979c716f15afd691f5e6117100695bba9ff82f36c63a98`
  - `adapter/layout.cjs`: `b67effc4d778418a770bc1774ade8ca8695e0d1c64d904cfc8c17d9a4dcb80e9`
  - `adapter/guards.cjs`: `72a0b621e46ae1ad96b6079dfc8d190e20765d48b196b7bcf5de9c95f5f821e1`
  - `adapter/selftest.cjs`: `a6ed73cb9594cd6f858b027dea84deab0a5e081449a6b512e71a7d91f5267f93`
  - `MANIFEST.sha256`: `ec833226a1d7a7c4e01d00357202f1f8e70cd8046125f46d4509b5d28d0f6c98`
  - `dist.sha256`: `326ed4c66552b32d2d18e1102511f9f5fec09b99aef7f5fe4edbdba1a3cb1daa` (132 entries; file hash and line count verified here; per-file check attested in prior `collection-01`)

## 2. Criterion Findings

| Criterion | Verdict | Key Finding |
|---|---|---|
| C1 Runtime & provenance | **PASS** | 12/12 `MANIFEST.sha256` OK; `adapter/main.cjs` and collector/launcher hashes match sealed baseline. |
| C2 Trial 2 preflight, logs, cleanup & exit propagation (`C1b`) | **FAIL** | Trial 2 passed in-app preflight (`logs/run-2.log:6`), died silently ~53 s into G1 (`elapsed_ms: 59078`, `exit_code: 0`), wrote no record, and triggered misleading `preflight_ok: false` plus exit-0 `SERIES_INCOMPLETE`. |
| C3 Denied HTTP route, CSP & IPC denial (`C4`) | **PASS** | Local static server (`adapter/main.cjs:43-55`) has no `/api/*` route (`404` at `:51`, not `403`). CSP is header-only (`:52`). IPC denial (`guards.cjs:11-31`, `main.cjs:286-290`) verified end-to-end. |
| C4 `texturedFrames` writer & classification (`C5`) | **BLOCKED** | Harness only reads `window.__vetaSolar?.getState()`. Writer is inside minified product bundle `dist/assets/index-YxTLC5Q5.js` (offsets `815122`, `836757`, `838325`, `838558`). Exact increment gating requires source inspection outside this bundle scope. |
| C5 Test paths, launch, isolation, guards, FP & reset | **PASS** | Launch arguments (`run-trials.cjs:50-54`), static checks (`selftest.cjs:8-33`), sequential cold profiles (`run-trials.cjs:41-44`), BrowserWindow guards (`main.cjs:270-284`), FP/FCP math (`main.cjs:324-337`), and G3/G5 switches (`main.cjs:400-430`) verified. |

### C2 Details (Why `C1b` Failed and Where Facts Were Discarded)
- **Not a preflight failure**: `logs/run-2.log:6` records passing layout (6×5), 30/30 glass panels, 1440×900 `dpr:1` `zoom:1`, `rAF_rate: 71`, and `denial_counted: true`; line 7 logs `c5`, followed only by STDERR (lines 11-19).
- **Missing-record artifact**: `records/series.json` `runs[1]` shows `exit_code: 0`, `signal: null`, `elapsed_ms: 59078`, `scored: false`, `preflight_ok: false`, `record_sha256: null`. `adapter/run-trials.cjs:65-68` leaves `scored` and `preflight_ok` as `false` whenever `run-2.json` is absent.
- **Silent exit blind spot**: After `okAll` passes (`adapter/main.cjs:355-357`), the G1 loop (`main.cjs:365-371`) emits zero per-sample logs, and `run-trials.cjs:63` flushes child logs only on exit. `main.cjs` registers no `window-all-closed`, `before-quit`, `render-process-gone`, `uncaughtException`, or `unhandledRejection` handler (only `443: app.quit()`). Neither `main.cjs:438-443` (`record`/`closed`) nor `446-449` (`fatal`) ran. On Linux, Electron's default `window-all-closed` exits `0` if the last window closes; this is a candidate mechanism, while the underlying trigger for the 59.078 s exit is absent from logs.
- **Exit-code and cleanup blind spots**: `launch.sh:22` never logs `EXIT_RC`; `run-trials.cjs:92` prints `SERIES_INCOMPLETE` without exiting non-zero; `run-trials.cjs:97` prints a hard-coded `{"children_still_tracked":0}` rather than checking live processes.
- **Rejected hypotheses**: Not killed by `run-trials.cjs` (`signal: null`, `run-trials.cjs:3`); not `float` failure (`run-2.log:3` matches completed runs 1, 3, 4); no driver race (`run-trials.cjs:41` awaits `:61` sequentially).
- **Existing negative-test entrypoints**: `adapter/selftest.cjs:8-24`, `adapter/preflight.cjs:24-26`, `adapter/run-trials.cjs:24-27`.

### C3 Details (Why `C4` Missing HTTP 403 Is Structural)
- `adapter/main.cjs:43-55` serves `dist/` only (`421` host mismatch at `:45`, `403` path escape at `:49`, `404` missing file at `:51`, `200` + `'Content-Security-Policy'` header at `:52`). No `/api/*` route exists in `adapter/`. The product's `/api/savant/snapshot` call (`dist/assets/index-YxTLC5Q5.js` offset `313695`) would hit `:51` (`404`), never `403`, and the harness never navigates to that surface.
- `dist/index.html:1-27` has no CSP `<meta>` tag; CSP is header-only (`main.cjs:52`).
- IPC guard (`adapter/guards.cjs:11-31`) checks `frame -> owner -> origin -> op` before `ipcMain.handle('bench:read', ...)` (`main.cjs:286-290`), invoked via `preload.cjs:8-14` (`main.cjs:237-238` probes `'not-an-allowed-op'`, logged in `logs/run-*.log` and `records/run-*.json`).

### C4 Details (`texturedFrames` Writer & Harness/Product Boundary)
- **Disposable harness**: `adapter/*.cjs` (8 files), `launch.sh`, `MANIFEST.sha256`, `dist.sha256`, `PREFLIGHT.json`, `RELEASE.txt`.
- **Built product**: `dist/**` (132 files, served read-only by `main.cjs:43-55`).
- **Run outputs / state**: `records/`, `logs/`, `evidence/c5/`, `profiles/r1..r5` (`state/`, `raw/` empty).
- `adapter/workload.cjs:39-78` only builds the 6×5 glass grid; `adapter/main.cjs:210` & `:229-231` only read `window.__vetaSolar?.getState()`. `texturedFrames` is maintained inside minified `dist/assets/index-YxTLC5Q5.js` (offsets `815122` fallback, `836757` WebGL, `838325`/`838558` bridge defaults). `run-1.json` shows `mode: "webgl"`, `frameCount: 21 -> 79`, `texturedFrames: 0`. Exact `y` increment gating is unverified without unminified product source.

### C5 Details (Test Paths, Guards, Timing, and Gated Reset)
- `launch.sh:22` -> `run-trials.cjs:50-54` spawns staged Electron (`:15`) with `adapter/main.cjs --mode full --user-data-dir=<profile>`, recreating `profiles/r{i}` (`0o700`) sequentially (`:41-44`, `:61`).
- `main.cjs:270-284` enforces `sandbox`, `contextIsolation`, `nodeIntegration: false`, `webSecurity`, `webviewTag: false`, `backgroundThrottling`, permission denial, and non-loopback request cancellation.
- `main.cjs:324-337` computes `monotonic_ms` and `epoch_ms` from `performance.getEntriesByType('paint')` (`first-contentful-paint` or `plist[0]`). `run-1.json` shows `first-paint = first-contentful-paint = 3180`, `epoch_ms = 3856.3`, `offset_uncertainty_ms = 0.1`.
- G3 (`main.cjs:400-414`) hides the window for 5×60 s beats checking `!win.isVisible()`; G5 (`:416-430`) runs 600 s idle + 20 hide/show switches checking `visible_after`.

## 3. Unverified / Absent Facts
1. Exact trigger for Trial 2 exit `0` at 59.078 s during G1 (not logged; no window/renderer exit hooks).
2. Parent launcher exit code (never written by `launch.sh`).
3. Live cleanup verification (`children_still_tracked: 0` is hard-coded at `run-trials.cjs:97`).
4. Live HTTP `403` on `/api/savant/*` (route absent in static adapter).
5. Exact `texturedFrames` increment gating in minified product JS (source checkout excluded from scope).
6. Per-file `dist.sha256` re-check (file hash + 132 lines verified here; per-file check attested in `collection-01`).
