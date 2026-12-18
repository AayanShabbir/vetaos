# VetaOS B7 P6b — read-only stations (School, Fitness, Money, Settings, Knowledge/Olympus)

Date: 2026-12-16 (UTC) · Runtime `deepseek-v4.1-flash` / `opencode-go`
Branch: `feat/b7-p6b-stations`
Base: `vetaos` `main` `44c71a53a97efcececafef10bfc2f738a65a875c`
Designer head: `5e2c15a84f2ef3e4ec3a0dcac9eac8063cb616f4`

## Scope

Read-only station shells in the Engine look, the light Engine palette, and Geist typography. No new IPC op, no read-contract change, no write controls, no protected files.

- Designer leg: `web/src/components/StationReadout.tsx` (+ CSS), `web/src/shell/StationSwitcher.tsx` (+ CSS), `web/src/shell/useStation.ts` (`leaveStation` return-station history), `web/src/hooks/useKeyboardShortcuts.ts` (Escape leaves a P6b station), the five station components `web/src/stations/{school,fitness,money,knowledge,settings}/`, `web/src/tokens/{tokens.css,hud.css}` and `tokens.json` light Engine `--hv-*` block, `web/src/tokens/lightEngineContrast.test.ts`, `web/src/gallery/GalleryPage.tsx`, and the rewritten per-station vitest suites.
- Engineer leg: `desktop/test/p6b-stations.test.mjs`, test-only Electron entry `desktop/test/p6b-app/`, red test `web/src/stations/__tests__/p6bDeniedNoData.test.tsx`, `.github/workflows/ci.yml` (one appended upload step for `p6b-native-screens`), this audit doc.
- `connectors-inventory.md` was not present in `/Users/aayan/Documents/VetaVault` or the repo; Settings Connections lists the B7 decision sources read-only, each with status text `Not connected`, under the user-facing note `Connection status is not tracked yet. Sources VetaOS will read:`.
- Knowledge ships the honest Olympus shell (`Savant Olympus · Unavailable · Olympus read port not built`) with the static Obsidian note and no mock rail or deep link.

Selector contract and state rules: `run-09/p6b/designer-plan.md` and `run-09/b7-root-decisions.md` section "L1 P6b" items 1-9.

## Red check — "denied content shown" (unchanged base `44c71a53`)

- Separate detached worktree `run-09/p6b/red-worktree` at `44c71a53a97efcececafef10bfc2f738a65a875c`.
- Test file `web/src/stations/__tests__/p6bDeniedNoData.test.tsx` (rendered through `AppRoutes` at `/?tab=<station>&readState=denied` on the unchanged base, and the same file on the branch), sha256 `9762ae5890ded9a5c2b26acb3d9b95caf68986e3c96d8a8ccde12e4d4ab319cb`.
- Command: `cd run-09/p6b/red-worktree/web && npx vitest run src/stations/__tests__/p6bDeniedNoData.test.tsx`
- Exit code on base: `1`; 4 failed / 4. All four failures are behavioral assertions that fixture/data text is rendered under a denied source (no missing imports):
  - School: `AssertionError: expected 'SchoolMarsBoardCalendarCoursesAllCHEM…' not to match /CQ9 Reactions|Overdue|Partial Lab Rep…/`
  - Fitness: `AssertionError: expected 'FitnessVenusTRAIN · TRACK · ANALYZE ·…' not to match /Move 420|Exercise 24|Stand…/600|Protein/`
  - Money: `AssertionError: expected 'Mon*** · BUDGET · PAPER …' not to match /NVDA|AAPL|MSFT|QQQ|Long Bias|Paper tr…/`
  - Knowledge: `AssertionError: expected 'KnowledgeVETAVAULT · NOTES · GRAPH · …' not to match /VetaOS Design System|Kahn Topological…/`
- Evidence saved in `run-09/p6b/red/`: `assertion.txt`, `command.txt`, `exit_code.txt` (`1`), `test.sha256`, `run.log`.
- Same test on the branch: `cd worktree/web && npx vitest run src/stations/__tests__/p6bDeniedNoData.test.tsx` -> exit 0, 4 passed.

## W / S gates (worktree)

- `npm --prefix web run test` — exit 0, 84 files / 506 tests passed (`run-09/p6b/logs/W-test.log`).
- `npm --prefix web run lint` — exit 0 (one pre-existing warning in `web/src/stations/life/workshop/WorkshopLiveMount.tsx`) (`logs/W-lint.log`).
- `npm --prefix web run typecheck` — exit 0 (`logs/W-typecheck.log`).
- `npm --prefix web run build` — exit 0 (`logs/W-build.log`).
- `python3.12 -m unittest discover -s tests -p 'test_*security.py' -v` — exit 0, Ran 9 tests OK (`logs/S-security.log`).

## Native leg (omarchy-linux CI, real Electron)

- `desktop/test/p6b-stations.test.mjs` spawns `desktop/test/p6b-app/main.mjs`, which imports the unmodified production `desktop/src/main.mjs` and drives the real `BrowserWindow` with `webContents.sendInputEvent` keyboard events (Tab / Enter / Escape) and `webContents.capturePage()` PNGs. No Mac Electron run; Mac leg HELD.
- Scenarios:
  1. `journey-dark` and `journey-light` at 1280x800: for each of School, Fitness, Money, Knowledge, Settings entered from Life via its dock control, asserts title/back/tabs/source label/state, no fixture text, geometry inside the viewport with no overlapping back/title/tabs/body, captures `<theme>-<station>-1280x800.png`, then drives Back and restores Life + focus on `[data-testid="dock-life"]`, then re-enters and drives Escape and restores Life + focus on `[data-testid="dock-life"]`.
  2. `viewport-dark` and `viewport-light` at 900x700: each station through its direct route (`/?tab=<station>`), same assertions and geometry, captures `<theme>-<station>-900x700.png`.
  3. `empty`: each station at `?tab=<station>&readState=empty`; asserts `data-state="empty"`, `Empty` heading, `· Empty ·` source label, no fixture text, settings rows/controls absent.
  4. `denied`: each station at `?tab=<station>&readState=denied`; asserts `data-state="denied"`, `role=alert`, `Access denied`, no cached fallback text, zero fixture text, settings rows/connections/controls absent, and captures `denied-<station>.png`.
  - Direct scenario routes use the legacy `/?tab=<station>` query because the production static server serves only `/` and `/index.html` (no SPA path fallback), and the `?readState=` seam reads `window.location.search`.
- Named lines emitted by the test: `P6B_STATION <station> ok`, `P6B_SOURCE_LABEL <station> <label>`, `P6B_EMPTY <station> ok`, `P6B_DENIED <station> data=none`, 10 `P6B_NAV <station> back|escape restored=true focus=<selector>` lines (5 stations x Back and Escape), `P6B_THEME dark|light ok`, `P6B_VIEWPORT 1280x800|900x700 ok`.
- Artifact: `p6b-native-screens` uploaded from the new omarchy-linux step (`actions/upload-artifact@v4`, `if: always()`), 25 PNGs (5 stations x 2 themes x 2 viewports + 5 denied samples).
- No production desktop, preload, IPC, `server.py`, or read-contract files changed. No new IPC op. No write control introduced.

## Verification record

- Exact-head CI 5/5 (frontend, backend, protected-files, forbidden-patterns, omarchy-linux), the omarchy-linux `P6B_*` lines, artifact id, PR URL, and head SHA are recorded in `run-09/p6b/SUMMARY.json` and CI logs under `run-09/p6b/logs/`.
- Visual inspection of the artifact PNGs is performed by Root and the fresh verifier (not claimed here).

## Repair 01 (review-01 F1-F4)

- F1: hygiene guards restored in the five station tests, retargeted to the files that ship now: `SettingsStation.tsx`, `SettingsEngine.module.css`, `settingsAnchor.ts`, `settingsSelection.ts`, `index.ts`; `SchoolStation.tsx/.module.css`, `index.ts`; `MoneyStation.tsx/.module.css`, `index.ts`; `FitnessStation.tsx/.module.css`, `index.ts`; `KnowledgeStation.tsx/.module.css`, `knowledgeAnchor.ts`, `knowledgeSelection.ts`, `index.ts`. Pattern lists match or extend base.
- F2: Settings Harnesses source label is `VetaOS built-in roster · Static list · not live status` (no age suffix); `SourceLabel` accepts `age={null}` to omit the `as of` segment. Native expectation updated to match.
- F3: light Engine `--hv-text-secondary` darkened `#33475b` -> `#24364a`, `--hv-text-tertiary` `#46596c` -> `#2d4155` in `web/src/tokens/tokens.css` and `tokens.json`. On the rendered 84% panel `rgb(200,204,208)` the ratios are ~7.64:1 and ~6.51:1 (token test vs `#eef3f7`: ~11.05:1 and ~9.40:1).
- F4: deleted unreachable P6b station parts and dead fixture-era modules/tests: 52 files under `web/src/stations/{school,money,knowledge,fitness,settings}` (all `parts/`, `*Planet.module.css`, dead anchors/selections, `schoolAnchor.test.ts`). Station `index.ts` style exports and all files imported by Life, Engine or shell remain. Gallery had no specimens of the deleted parts.

## Repair 02 (review-02 F1-F3, O3)

- F1: 19 dropped layout/CSS guards mapped in `run-09/p6b/repair-02/guard-table.md`. 17 have head equivalent assertions: shared shipped-frame guards in `web/src/components/__tests__/StationReadout.test.tsx` (glass surface, solid state-card fallback, chamfer, 2px `--hv-focus-ring`, compact 900x700 breakpoint without `display:none`), Fitness radius/animation selectors in `FitnessStation.test.tsx`, Knowledge scrim/focus-ring selectors in `KnowledgeStation.test.tsx`. 2 Money legacy selectors (`.moneyInspectorSticky`, `.moneySpreadLine`) are provably obsolete: their old CSS/parts are deleted and `grep -rn` over `web/src` returns no matches (exit 1).
- F2: `desktop/test/p6b-app/main.mjs` drives Back (control) and Escape for every one of the five stations and restores Life with `dock-life` focus; `desktop/test/p6b-stations.test.mjs` asserts all 10 transitions and emits 10 `P6B_NAV <station> back|escape restored=true focus=[data-testid="dock-life"]` lines. New `web/src/hooks/__tests__/useKeyboardShortcuts.test.tsx` covers the `leaveStation` Escape branch for all five stations.
- F3: `SettingsStation.tsx` no longer imports `useEngine` or reads `engineStore`/`DEMO_SNAPSHOT`; Harnesses renders only `HARNESS_SPECS`. Tests render Settings without `EngineProvider` and assert the module source has no engine-store reference plus the 9 static roster rows. `UnavailableHarnessSurfaces.test.tsx` Settings case updated to assert the live unavailable record is ignored.
- O3: Connections note is `Connection status is not tracked yet. Sources VetaOS will read:`, followed by the source list with status `Not connected`; no `connectors-inventory` copy.
- W gates after repair-02: `npm --prefix web run test` exit 0, 85 files / 516 tests; `lint` exit 0 (one pre-existing Life warning); `typecheck` exit 0; `build` exit 0. `python3.12 -m unittest discover -s tests -p 'test_*security.py' -v` exit 0, Ran 9 tests OK.

## Repair 03 (review-03 F1-F4)

- F1: restored the verbatim sha256 asset pins for `workout-run.webp`, `workout-strength.webp`, `workout-yoga.webp` in `FitnessStation.test.tsx` and `news-chips.webp`, `news-markets.webp`, `news-ev.webp` in `MoneyStation.test.tsx`; hashes match base.
- F2: recorded the removed Fitness `.isSelected` focus-ring loop and `.fitnessTab` focus check as OBSOLETE in `run-09/p6b/repair-03/removed-expects.md` with the root-ordered grep proof (`grep -rn 'isSelected\|fitnessTab' web/src/stations/fitness` empty; `FitnessPlanet.module.css` deleted).
- F3: restored the verbatim `PlanetAnchorLayer compactGapDiameter` compact-clamp test in `KnowledgePlanet.test.tsx` (live shared component); also restored the live anchor/helper, data-oracle, snapshot, and Settings appearance/selection tests whose subjects still ship.
- F4: `SolarStage` renders the `Orbital overview · not to scale` caption only in the overview state and hides it while a station frame is open (`StationContext.activeDomain`); `solarStage.test.tsx` covers both states.
- `run-09/p6b/repair-03/removed-expects.md`: every one of the 711 base `expect(` lines removed across the 10 modified/deleted pre-existing test files has a disposition (107 RESTORED, 57 MAPPED, 546 OBSOLETE with empty grep proof, 1 ROOT-ORDERED).
- W gates after repair-03: `npm --prefix web run test` exit 0, 85 files / 544 tests; `lint` exit 0 (one pre-existing Life warning); `typecheck` exit 0; `build` exit 0. `python3.12 -m unittest discover -s tests -p 'test_*security.py' -v` exit 0, Ran 9 tests OK.

## Repair 04 (review-04 H1, H2)

- H2: removed all fixture-data imports from the five shipped P6b station directories. `knowledgeAnchor.ts` no longer imports `data/knowledge`; the fixture doc label and pin helpers are removed and `knowledgeAnchorForId` maps doc anchors to a static band. `knowledgeSelection.ts` defaults to `null`; `KnowledgeStation` clears/no longer focuses a doc anchor on mount and focuses its Back control. `settingsAnchor.ts` uses local page labels and row counts, and the four station tab arrays plus the Settings station list are local constants; only `web/src/data/harnesses.ts` remains imported by Settings.
- H2 guard: `web/src/stations/__tests__/p6bNoFixtureImports.test.ts` statically scans every non-test `.ts`/`.tsx` file in the five station directories and fails on any `data/` import other than Settings `data/harnesses`.
- H1: `run-09/p6b/repair-03/removed-expects.md` rows 336, 337, 661, 662 relabelled `OBSOLETE` with grep proof (subjects `kn-window` and `settings-root` are gone). Rows 223, 224, 228, 229, 281, 282 were also relabelled `OBSOLETE` after the H2 repair removed the fixture-doc label/pin helpers and the doc-anchor mount assertion; counts are now 97 RESTORED, 57 MAPPED, 556 OBSOLETE, 1 ROOT-ORDERED, with KnowledgePlanet head line references refreshed.
- W gates after repair-04: `npm --prefix web run test` exit 0, 86 files / 544 tests; `lint` exit 0 (one pre-existing Life warning); `typecheck` exit 0; `build` exit 0. `python3.12 -m unittest discover -s tests -p 'test_*security.py' -v` exit 0, Ran 9 tests OK.

## Evidence paths

- `run-09/p6b/designer-plan.md`, `run-09/p6b/designer-SUMMARY.json`, `run-09/p6b/red/`, `run-09/p6b/red-worktree/`, `run-09/p6b/logs/`, `run-09/p6b/SUMMARY.json`, `run-09/p6b/repair-01/SUMMARY.json`, `run-09/p6b/repair-02/`, `run-09/p6b/repair-03/`, `run-09/p6b/repair-04/`.
