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

## Engineer leg (to complete — do not treat as done)

- [ ] `desktop/test/p6a-journey.test.mjs` in real Electron, keyboard-only, DOM-state assertions per `designer-plan.md` selectors; print `P6A_STEP`, `P6A_BACK`, `P6A_THEME`, `P6A_REDUCED_MOTION`, `P6A_VIEWPORT`, `P6A_OFFLINE`, `P6A_DENIED`.
- [ ] `capturePage()` PNGs: dark, light, 1280×800, 900×700, reduced motion; upload as `p6a-native-screens` from a new omarchy-linux CI step (do not weaken/reorder existing steps).
- [ ] Red check “Back loses selection” on base (`7a4b9556`): the designer’s web journey test shows base keeps the same selected workspace when the workspace is reopened after Back, while base fails the journey focus-continuity assertion first (`expect(earthOpen).toHaveFocus()`; see `logs/designer-red.log`). Engineer records the native red/first failing journey assertion per root decision 6 with logs.
- [ ] Fill native run results, exact P6A lines, screenshots directory, exact-head CI run id, and PR link here.

## Evidence paths

- `run-08/p6a/logs/designer-red.log`, `designer-green-focused.log`, `designer-W-test.log`, `designer-W-lint.log`, `designer-W-typecheck.log`, `designer-W-build.log`, `designer-S-security.log`, `base-test.log`, `npm-ci.log`.
- `run-08/p6a/designer-plan.md`, `run-08/p6a/designer-SUMMARY.json`.
