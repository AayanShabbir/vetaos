# VetaOS B6 P6a — first native journey (Life → Earth → workspace → Back): designer leg

Date: 2026-12-16 (UTC) · Designer · runtime `deepseek-v4.1-flash` / `opencode-go`
Branch: `feat/b6-p6a-native-journey`
Base: `vetaos` `main` `7a4b9556089d42b1eacd91d949df44c18ba11329`
Status: **Designer leg complete; engineer leg pending.** This document is started by the designer and finished by the engineer (native test, screenshots, CI, PR).

## Scope (designer leg)

UI-state polish for the existing four journey surfaces only — no new station, no new IPC op, no ledger/data logic change, no desktop change, no PR:

- `web/src/shell/**` — focus continuity (`useStation.ts`), Engine chrome ledger label/age + compact status bar (`EngineChrome.tsx`, `EngineChrome.module.css`), journey state tests.
- `web/src/stations/life/**` — Life list option test ids, inset focus rings for clipped Life controls.
- `web/src/stations/engine/**` — Earth dock/controls inset focus rings + input focus rings, workspace panel focus-on-open and inset Back ring, ledger card badge/age and Overview focus/reduced-motion rules.
- `web/src/components/Segmented.module.css` — reduced-motion transition none.
- `web/src/tokens/hud.css` — light-theme HUD scope dark-palette pin (contrast fix; generated `tokens.css` untouched).
- `web/src/shell/__tests__/p6aJourneyStates.test.tsx`, `web/src/shell/__tests__/p6aVisualContracts.test.ts` (new).
- This audit doc (started).

Selector plan and per-step DOM states: `run-08/p6a/designer-plan.md`.

## Decisions implemented

1. **Journey focus:** Life → Earth by keyboard focuses `[data-testid="earth-open-workspace"]` instead of dropping to `<body>`; opening the workspace focuses `[data-testid="engine-workspace-panel"]` (`tabIndex={-1}`); Back (visible `[data-testid="workspace-back-to-earth"]` and `Escape`) returns focus to `earth-open-workspace`; Escape/`engine-back` from Earth returns focus to `life-open-earth`. Back keeps the same selected workspace (EngineProvider selection untouched; covered by a new web test that reopens the workspace and asserts the previously selected row and detail).
2. **Visible focus:** clipped chamfer controls use inset 2px `--hv-focus-ring` rings (`.engineBack`, `.backBtn`, `.primaryBtn`, `.workspaceEntryBtn`, `.toggleBtn`, `.pillBtn`, `.actionBtn`, `.lifeBack`, `.lifeAgent`, `.panel`); `.searchInput` and `.commInput` get an explicit focus-visible outline. Global and existing control focus rules are preserved.
3. **Reduced motion = instant cut:** both `:root[data-motion='reduced']` and `@media (prefers-reduced-motion: reduce)` disable journey transitions/animation (StationSwitcher exit clone/animate is skipped; EarthStage workspace shift transition none; Segmented indicator/option; Overview rows). Keep 0 scripted animations on the journey with reduced motion.
4. **Themes:** light theme previously inherited light-theme dark ink (`--text-primary` #0b1220, apple labels #004d9e etc.) into dark Engine/HUD surfaces (`--hv-surface` #0a141c), which measured 1.01:1. `hud.css` now pins the dark-surface ink, control fills, borders, status/apple labels and focus-ring token inside `:root[data-theme='light'][data-space='engine']` and `:root[data-theme='light'] [data-hud='on']`. A token-cascade test resolves `tokens.css` + `apple.css` + `hud.css` and asserts all journey label pairs ≥ 4.5:1 and rings ≥ 3:1 in dark and light Engine and HUD scopes.
5. **Responsive 1280×800 / 900×700:** Engine status bar compacts at `≤ 1200px` (zone captions hidden to fit 1280, ledger value kept) and `≤ 1000px` (11px text, wall date and station caption hidden; ledger + clock + actions kept); the ledger zone is no longer hidden at `≤ 720px`. Workspace panel geometry unchanged (`inset: 56px auto 56px 88px; width: min(520px, calc(100vw - 112px))`) so the Back control stays visible at 900×700. Life/Earth panels keep 16px gutters and do not overlap at 900px.
6. **P5b ledger label on Earth:** `EngineChrome` footer now always names the state (`Live`/`Cached`/`Access denied`/`Unavailable`), appends the as-of age for live/cached, and exposes `data-ledger-state` on `[data-testid="status-ledger"]`. `OverviewRunStreamCard` badge now reads `Unavailable` instead of `Log` and its `ledger-as-of` line carries the age. No new ledger UI, no IPC/data logic change; offline `cached` + age and denied-no-data semantics unchanged.
7. **Journey control selectors:** added `data-testid="life-item-<lifeId>"` on Life list options and `data-testid="harness-row-<harnessId>"` on Earth dock rows; all existing journey test ids (`life-open-earth`, `earth-open-workspace`, `engine-back`, `engine-workspace-panel`, `workspace-back-to-earth`, `status-ledger`, workspace mode/item/detail/status ids) are unchanged.

## Red check (designer vitest, unchanged base `7a4b9556`)

- Test files: `web/src/shell/__tests__/p6aJourneyStates.test.tsx` sha256 `96bfd8866c083c05d8cf61d9c7a7358512396bb9f1d33f865d5b2de92a06aa7e`; `web/src/shell/__tests__/p6aVisualContracts.test.ts` sha256 `62b846f005e0e1586fe072fe1f1a1cb489f5c0585196da23227cf97ca8e62ecc`. Imports are all base-present modules; failures are behavioral/contract assertions, not missing modules.
- Command: `npm --prefix web run test -- src/shell/__tests__/p6aJourneyStates.test.tsx src/shell/__tests__/p6aVisualContracts.test.ts`
- Exit code: 1; 8 failed, 1 passed (the 1 pass is the panel-geometry characterization assertion).
- First failing journey assertion: after Life → Earth by keyboard, `await waitFor(() => expect(earthOpen).toHaveFocus())` → `Error: expect(element).toHaveFocus()` (base drops focus to `<body>` when the opener unmounts).
- Other base failures: missing `data-ledger-state`; live footer label/age missing; Overview badge is `Log` not `Unavailable`; light Engine `--text-primary` on `--hv-surface` = 1.01:1; `.engineBack` clipped focus ring; `@media (width <= 720px)` hides the ledger zone; Segmented/Overview lack `data-motion='reduced'` transition none.
- Log: `run-08/p6a/logs/designer-red.log`. After implementation: `run-08/p6a/logs/designer-green-focused.log` (2 files, 9 passed, exit 0).

## W / S gates (designer, worktree)

- `npm --prefix web run test` — exit 0, 82 files / 581 tests passed (`logs/designer-W-test.log`).
- `npm --prefix web run lint` — exit 0 (one pre-existing warning in `WorkshopLiveMount.tsx`; no errors) (`logs/designer-W-lint.log`).
- `npm --prefix web run typecheck` — exit 0 (`logs/designer-W-typecheck.log`).
- `npm --prefix web run build` — exit 0 (`logs/designer-W-build.log`).
- `python3.12 -m unittest discover -s tests -p 'test_*security.py' -v` — exit 0, 9 tests OK (`logs/designer-S-security.log`).
- Diff scope: no `server.py`, `web/src/workspace/readContract.ts`, `web/src/workspace/readAdapter.ts`, `tests/test_*security.py`, `desktop/**`, `web/public/js/earth.js`, `.github/**`.
- No native Electron run on this Mac (Mac leg held). No real camera/microphone.

## Engineer leg (complete)

- **Native test:** `desktop/test/p6a-journey.test.mjs` with test-only Electron entry `desktop/test/p6a-app/` (`main.mjs` imports the unmodified production `desktop/src/main.mjs` and drives the real `BrowserWindow`). Loopback stubs only: real `server.py` bridge + stub Savant (workspaces/tasks, denied/unavailable modes), stub Engine for `listRuns`; no real upstream, no new IPC op, no production desktop source change.
- **Keyboard-only journey:** boots `/` (Life) → Tab to `life-open-earth` + Enter → Earth (`panel-orbital`, `data-backdrop-owner=earth`, harness dock/inspector/comm dock, ledger footer) → Enter on `earth-open-workspace` → workspace panel focused on `/engine/workspace` → Tab to `workspace-mode-live`, Enter → live stub badge `● Live · Savant snapshot` with age → Tab to non-default `workspace-item-ws-earth-shader`, Enter (`aria-selected=true`, detail `Earth Shader Calibration`) → Back via visible `workspace-back-to-earth` (Enter) → focus returns to `[data-testid="earth-open-workspace"]`, reopen keeps `ws-earth-shader` selected → Escape leaves workspace, restores focus and selection → Escape returns to Earth. All actions use `webContents.sendInputEvent` (keyDown/keyUp, plus Enter char event); no programmatic clicks/focus.
- **Named lines (green, exact log `run-08/p6a/logs/green-omarchy-linux-49812057820.log`):**
  - `P6A_STEP life`, `P6A_STEP earth`, `P6A_STEP workspace`, `P6A_STEP back`
  - `P6A_BACK selection=ws-earth-shader restored=true focus=[data-testid="earth-open-workspace"]` (twice: visible control and Escape)
  - `P6A_THEME dark ok`, `P6A_THEME light ok`
  - `P6A_LEDGER label=live age=1`
  - `P6A_VIEWPORT 1280x800 ok`, `P6A_VIEWPORT 900x700 ok`
  - `P6A_REDUCED_MOTION transitions=0` (zero running CSS transitions, zero `Element.animate` calls, no exit clone)
  - `P6A_OFFLINE label=cached age=8` (P2 cache fallback, badge never Live)
  - `P6A_DENIED data=none` (zero workspace items/detail despite populated cache)
- **Screenshots:** `webContents.capturePage()` PNGs uploaded as artifact `p6a-native-screens` (id `17005834005`, 2,711,284 bytes) from the new `Upload native journey screenshots` step (`if: always()`, omarchy-linux):
  - `dark-1280x800.png` — 1280×800, 582,522 bytes, sha256 `96e783c150549c88465a0e49d8209882b9512c5f75493c95988fdb99c552a05b`
  - `dark-900x700.png` — 900×700, 409,733 bytes, sha256 `a7fb5cd81945c6334bbf174236a81084d84c9e6bbacbe400946f56643f73ffaf`
  - `light-1280x800.png` — 1280×800, 577,098 bytes, sha256 `0b524757aafc50f45d3c5e9db4904882021310316497bb30e66102e7dd582b19`
  - `light-900x700.png` — 900×700, 402,753 bytes, sha256 `1ecf6fef0b482569a3ea3fc7a5cb0a0c3d8fa765e49fef53e806e144d57534d8`
  - `reduced-motion-earth.png` — 1280×800, 738,510 bytes, sha256 `b6243f1ddafd9bc099943e748a2bb9e7a498905c5cf9bd374428147ff9b02c97`
  - Visual inspection of the artifact is performed by Root and the verifier (not claimed here).
- **Red check "Back loses selection" (unchanged base `7a4b9556`):** branch `red/b6-p6a` head `62bc3ce84c826f2a8e665e6448615dde532cc2d5` (base + only test, test-only `p6a-app/`, and the CI upload step); PR #79 (closed, branch kept). CI run `49810325571` (VetaOS CI) failed `omarchy-linux` 1 test (`not ok 44`), other 4 jobs passed. Failing assertion (first failing journey assertion on base): `timeout waiting for focus [data-testid="earth-open-workspace"] after Life -> Earth; state={"path":"/engine/map","activeTestId":null,"activeId":null,"activeTag":"BODY","lifePanels":0,"orbital":true,"workspacePanel":false,"domain":"engine","backdrop":"earth","theme":"dark","motion":null,"ledgerState":null,"ledgerText":"1 active run · Queue 1 · as of 2026-12-16 13:42 UTC","badge":"","age":""}` — base drops focus to `<body>` after the opener unmounts, and base also lacks `data-ledger-state`/state label in the ledger footer. Log: `run-08/p6a/logs/red-omarchy-linux-49810325571.log`. Red test hashes: `p6a-journey.test.mjs` sha256 `c1f1ee57e8c7f83819cb46bc625db50ea554e80ebb7490b5c46800d1c8401e86`, `p6a-app/main.mjs` sha256 `60c1513817a326d76d472977425bb4e2f6f4d1491829728106c6bbdffe6691f1`.
- **Green exact-head CI:** PR #80 (`feat/b6-p6a-native-journey` -> `main`). Run `49812057820` at code head `171321a694884614029fa5bb6ef5fac868959e06`: 5/5 jobs success (frontend, backend, protected-files, forbidden-patterns, omarchy-linux). The docs-only audit completion commit follows; exact-head CI for the final PR head is recorded in `run-08/p6a/SUMMARY.json`. Full logs: `run-08/p6a/logs/green-omarchy-linux-49812057820.log`.
- **Engineer gates in worktree:** `npm --prefix web run test` exit 0 (82 files, 581 tests); `run lint` exit 0 (1 pre-existing warning); `run typecheck` exit 0; `run build` exit 0; `python3.12 -m unittest discover -s tests -p 'test_*security.py' -v` exit 0 (Ran 9 tests, OK). Logs: `run-08/p6a/logs/engineer-W-*.log`, `engineer-S-security.log`.
- **Scope:** changed `.github/workflows/ci.yml` (append upload step only), `desktop/test/p6a-journey.test.mjs`, `desktop/test/p6a-app/{main.mjs,package.json}`, this audit doc. No protected files, no production desktop source, no new IPC op, no web production change (web already carried the designer's P6a states and passed natively). Mac leg HELD (no Electron on Mac). Branch not merged/rebase/force-pushed.

## Evidence paths

- `run-08/p6a/logs/designer-red.log`, `designer-green-focused.log`, `designer-W-test.log`, `designer-W-lint.log`, `designer-W-typecheck.log`, `designer-W-build.log`, `designer-S-security.log`, `base-test.log`, `npm-ci.log`.
- `run-08/p6a/logs/engineer-W-test.log`, `engineer-W-lint.log`, `engineer-W-typecheck.log`, `engineer-W-build.log`, `engineer-S-security.log`, `engineer-test-sha256.txt`, `red-test-sha256.txt`.
- `run-08/p6a/logs/red-omarchy-linux-49810325571.log`, `red-run-49810325571.log`, `green-omarchy-linux-49812057820.log`, `green-run-49812057820.log`.
- `run-08/p6a/designer-plan.md`, `run-08/p6a/designer-SUMMARY.json`, `run-08/p6a/SUMMARY.json`.
