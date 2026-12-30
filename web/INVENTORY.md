# VetaOS React Rebuild — R0 Complete Port Inventory

- **Authority Plan:** Not included in the public tree (internal planning notes).
- **Tracking Issue:** `#2` (`R0: inventory`)
- **Branch:** `rr/r0-inventory`
- **Scope:** Complete 1:1 port map of the vanilla app (`index.html`, `gallery.html`, `js/*.js`, `styles/*.css`, `tokens.json`, `assets/*`, `vendor/*`, `tests/interaction/journeys/*.json`) into the React + TypeScript + Vite architecture under `web/`.
- **Protected Files (Never Edit):** `server.py`, `js/earth.js`, `tests/test_bridge_host_static_security.py`, `tests/test_capture_security.py`.

---

## 1. Screens & Routes Map

The React rebuild replaces hash/query-only switching (`?tab=`, `#domain`) with clean path routes while keeping legacy `?tab=` / `#hash` compatibility aliases during the R3–R6 transition.

| # | Target Route | Legacy Entry (`?tab=` / `#hash` / URL) | Legacy DOM Panel / Surface | Target React Component | Data Module (`web/src/data/`) | Notes |
|---|---|---|---|---|---|---|
| 1 | `/` -> `/life` | `/`, `?tab=life`, `#life` | `#panel-life` | `web/src/App.tsx` -> `web/src/stations/life/LifeStation.tsx` | `web/src/data/life.ts` | Default landing redirect to `/life` |
| 2 | `/life` | `?tab=life`, `#life`, `?life=today\|week\|goals` | `#panel-life` (`data-life-pane`) | `web/src/stations/life/LifeStation.tsx` | `web/src/data/life.ts` | Apple station; 3 in-window tabs (`Today`, `Week`, `Goals`) |
| 3 | `/school` | `?tab=school`, `#school`, `?school=board\|calendar\|courses`, `?ql=<id>` | `#panel-school` (`data-school-pane`) | `web/src/stations/school/SchoolStation.tsx` | `web/src/data/school.ts` | Apple station; Reminders-style board + Quick Look modal |
| 4 | `/fitness` | `?tab=fitness`, `#fitness`, `?fitness=summary\|workouts\|trends` | `#panel-fitness` (`data-fitness-pane`) | `web/src/stations/fitness/FitnessStation.tsx` | `web/src/data/fitness.ts` | Apple station; Activity rings, Move/Weight charts, EDITH SVG scan |
| 5 | `/money` | `?tab=money`, `#money`, `?money=stocks\|budget\|paper` | `#panel-money` (`data-money-pane`) | `web/src/stations/money/MoneyStation.tsx` | `web/src/data/money.ts` | Apple station; Stocks watchlist + uPlot price, Budget, Paper account |
| 6 | `/knowledge` | `?tab=knowledge`, `?tab=vault`, `#knowledge`, `?knowledge=graph\|outline\|properties` | `#panel-knowledge` (`data-kn-pane`) | `web/src/stations/knowledge/KnowledgeStation.tsx` | `web/src/data/knowledge.ts` | Apple 3-pane Obsidian vault + SVG graph + backlinks |
| 7 | `/settings` | `?tab=settings`, `#settings`, `?settings=general\|appearance\|harnesses\|stations\|wallpaper\|notifications\|privacy\|about` | `#panel-settings` (`#settings-root`) | `web/src/stations/settings/SettingsStation.tsx` | `web/src/data/settings.ts` | Apple macOS Settings window; 8 categories |
| 8 | `/engine` | `?tab=engine`, `#engine` | `#panel-orbital` (default active Engine view) | `web/src/stations/engine/EngineStation.tsx` | `web/src/data/engine.ts` | Engine Full Space wrapper; defaults to `/engine/map` |
| 9 | `/engine/map` | `?tab=orbital`, `#orbital` | `#panel-orbital` + `#earth-stage` | `web/src/stations/engine/map/EngineMapView.tsx` | `web/src/data/engine.ts` + `js/earth.js` | 3D Earth observatory, `#harness-dock`, `#harness-inspector`, `#harness-comm-dock` |
| 10 | `/engine/pipelines` | `?tab=pipelines`, `#pipelines` | `#panel-pipelines` | `web/src/stations/engine/pipelines/EnginePipelinesView.tsx` | `web/src/data/savant.ts` | Kahn DAG topology canvas, capsule, unlinked drawer, task inspector |
| 11 | `/engine/fleet` | `?tab=fleet`, `#fleet`, `?fleetView=table\|cards` | `#panel-fleet` | `web/src/stations/engine/fleet/EngineFleetView.tsx` | `web/src/data/engine.ts` | 3-pane Fleet roster, posture strip, sortable table/cards, uPlot+SVG charts, inspector |
| 12 | `/engine/overview` | `?tab=overview`, `#overview` | `#panel-overview` | `web/src/stations/engine/overview/EngineOverviewView.tsx` | `web/src/data/engine.ts` + `web/src/data/savant.ts` | 5-panel Command Bento (Workstreams, Status/Queue, Comm stream, Matrix, Schedule) |
| 13 | `/engine/system` | `?tab=system`, `#system` | `#panel-system` | `web/src/stations/engine/system/EngineSystemView.tsx` | `web/src/data/engine.ts` + `web/src/hooks/useOptics.ts` | Rig `thedon`, runtimes table, security posture, appearance switches, storage |
| 14 | `/engine/workspaces` | `#pipeline-left-nav` / `btn-workspace-picker` inside `?tab=pipelines` | `#pipeline-left-nav`, `#pipeline-project-list`, `#pipeline-workspace-popover` | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` | Workspace list/filter/picker surface split cleanly in R5 alongside Pipelines |
| 15 | `/gallery` | `gallery.html` | `gallery.html` (`<main>`) | `web/src/gallery/GalleryPage.tsx` | `web/src/data/engine.ts` | Component & state gallery (built in R2 for parity against `gallery.html`) |

### Legacy Query & Deep-Link Parameters

| Query Parameter | Values | Source File | Target Hook / Component |
|---|---|---|---|
| `?tab=` / `#hash` | `life`, `school`, `fitness`, `money`, `knowledge`, `vault`, `settings`, `engine`, `orbital`, `pipelines`, `fleet`, `overview`, `system` | `js/tabs.js:3376-3386` | `web/src/shell/useStation.ts` |
| `?life=` | `today` (default), `week`, `goals` | `js/station-window.js:70` | `web/src/stations/life/LifeStation.tsx` |
| `?school=` | `board` (default), `calendar`, `courses` | `js/station-window.js:104`, `js/domains.js:1686` | `web/src/stations/school/SchoolStation.tsx` |
| `?ql=` | `<schoolItemId>` (e.g., `sch-1`, `sch-2`) | `js/r18-school-quicklook.js:60` | `web/src/components/QuickLook.tsx` |
| `?fitness=` | `summary` (default), `workouts`, `trends` | `js/station-window.js:145`, `js/domains.js:1998` | `web/src/stations/fitness/FitnessStation.tsx` |
| `?money=` | `stocks` (default), `budget`, `paper` (`papertrade`) | `js/station-window.js:186`, `js/domains.js:2453` | `web/src/stations/money/MoneyStation.tsx` |
| `?knowledge=` | `graph` (default), `outline`, `properties` | `js/tabs.js:2548-2551,3108` | `web/src/stations/knowledge/KnowledgeStation.tsx` |
| `?settings=` | `general`, `appearance`, `harnesses` (default), `stations`, `wallpaper`, `notifications`, `privacy`, `about` | `js/settings.js:41,62,94` | `web/src/stations/settings/SettingsStation.tsx` |
| `?fleetView=` | `table` (default), `cards` | `js/tabs.js:2064` | `web/src/stations/engine/fleet/EngineFleetView.tsx` |
| `?spotlight=` | `open` | `js/nav.js:637` | `web/src/shell/Spotlight.tsx` |
| `?ai=` | `open` | `js/tabs.js:3387` | `web/src/shell/AthenaDrawer.tsx` |

---

## 2. Shell, Panels, Modals, Drawers & Keyboard Shortcuts

### 2A. Shell Chrome, Overlays, Drawers & Modals

| Surface / Control | Legacy Source (`index.html` / `js/*`) | Behavior & Trigger | Target React Component | Target Hook / Data |
|---|---|---|---|---|
| Top Menu Bar | `index.html:86-106`, `js/nav.js:93-159,231-244` | 28px translucent bar: brand link (`#veta-brand-logo`), station title (`#veta-station-name`), station view words (`#veta-menu-words`), status dot/wifi (`#veta-status`), Athena button (`#btn-veta-ai-toggle`), Search button (`#command-palette-trigger`), live date & tabular clock | `web/src/shell/MenuBar.tsx` | `web/src/data/shell.ts`, `web/src/shell/useStation.ts` |
| Bottom macOS Dock | `index.html:1107-1136`, `js/nav.js:330-598`, `js/dock-magnify.js:1-124` | 7 station squircle SVGs (`life`, `school`, `fitness`, `money`, `knowledge`, `engine`, `settings`), cosine pointer magnification (`MAX_SCALE=1.32`, `MAX_LIFT=10`, `RADIUS=156`), press/bounce spring feedback | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) |
| Station Window Chrome & Pill Tabs | `js/station-window.js:1-230`, `js/r18-apple-motion.js:1-45` | Wraps Apple station shells in `.veta-station-window.liquid-glass` with top centered pill tablist + sliding `.motion-indicator` | `web/src/shell/StationWindow.tsx` | `web/src/shell/useStation.ts` |
| Station Switcher Transition | `js/tabs.js:791-862` (`transitionPanels`), `styles/shell-v2.css` | Crossfade-scale station transition (out: `0.97` over 160ms; in: `1.03 -> 1` over 260ms; honors `prefers-reduced-motion`) | `web/src/shell/StationSwitcher.tsx` | `web/src/shell/useStation.ts` |
| Wallpaper & Deep-Space Sky Backdrop | `index.html:42-44`, `js/nav.js:161-229`, `js/wallpaper.js:1-46`, `js/shell.js:840-873` | 2-layer crossfading `.webp` station wallpaper (`#apple-wallpaper`), preloaded image cache, plus `#sky-backdrop` (`studio`/`hubble`/`void`) and Settings Wallpaper page (`?settings=wallpaper`) | `web/src/shell/Wallpaper.tsx` | `web/src/data/shell.ts`, `web/src/hooks/useOptics.ts` |
| Engine Chrome (Back, Prism Dock, Statusbar) | `index.html:1081-1105`, `js/nav.js:47-49`, `js/tabs.js:1228-1324`, `js/shell.js:974-1009,2130-2135` | Top-left `#engine-back` (`Esc`), left vertical `#prism-dock` (5 tabs: Map/Pipelines/Fleet/Overview/System), bottom `#engine-statusbar` (`active`, `queue`, `spend`, `Rig thedon`, `harnesses`, 24h clock) | `web/src/shell/EngineChrome.tsx` | `web/src/shell/useStation.ts`, `web/src/data/engine.ts` |
| Athena Copilot Drawer & Action Popup | `index.html:1152-1180`, `js/assistant.js:1-1031` | Slide-over `#veta-ai-drawer` (`Cmd+J`), living sprite, context pill, station prompt chips, grounded command execution (EDITH zone/protein/Hevy, Brightspace switch/promote, Savant views, macros, cross-station nav), `#veta-ai-popup` 10s Undo banner | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts`, `web/src/data/athena.ts` |
| Spotlight Ask Bar | `index.html:1138-1149`, `js/nav.js:246-328,608-624` | Centered floating dialog (`Cmd+Space` or `?spotlight=open`), input + 3 station-specific asks, empty/error states, hands off to Athena drawer | `web/src/shell/Spotlight.tsx` | `web/src/data/athena.ts` (`ASKS`) |
| Command Palette Modal | `index.html:1184-1208`, `js/tabs.js:1401-1790` | `<dialog id="command-palette">` (`Cmd+K`), batch scope banner, fuzzy filter across batch actions, 6 macros, 7 domains, 5 Engine tabs, 10 harnesses, workspaces, 14 knowledge docs, optics/a11y toggles | `web/src/shell/CommandPalette.tsx` | `web/src/hooks/useCommandPalette.ts` |
| School Quick Look Modal | `js/r18-school-quicklook.js:1-65` | Modal dialog (`.school-ql-scrim`, `.school-ql-card`) with course chip, `#school-ql-title`, due date, custom SVG assignment artwork, study prompt, `Tab` focus trap, `Esc` close | `web/src/components/QuickLook.tsx` | `web/src/data/school.ts` |
| Bulk Action Bar & Undo Toast Region | `index.html:1096-1097`, `js/batch.js:1-624` | Multi-select (`Shift+Click` range), `#veta-bulk-bar` (`Complete`, `Promote -> Life`, `Priority: High`, `Clear`), 6 macros with dry-run, 30-deep `Cmd+Z` undo stack, `#veta-toast-region` | `web/src/shell/BulkBar.tsx`, `web/src/shell/ToastRegion.tsx` | `web/src/hooks/useBatchSelection.ts`, `web/src/data/batch.ts` |
| Persistent 3D Earth Stage & Tethers | `index.html:56-83`, `js/earth.js:1-1180`, `js/tabs.js:581-767,937-972` | Protected `js/earth.js` Three.js WebGL globe + 2D SVG fallback + `#tether-svg` connectors; auto-pauses (`simulateWebGLFallback(true)`) when leaving Engine | `web/src/stations/engine/map/parts/EarthStage.tsx` | `js/earth.js` (unmodified) |
| Focus HUD / EDITH & Life Focus | `js/domains.js:1155-1385,1481-1611,2110-2228` | Life Focus Hours bar chart (`lifeFocus: true`), Life Glance counters, Fitness Body Scan HUD (`#fitness-body-hud-svg`; legacy `FITNESS_ZONES` / `buildHoloBodyHudSvg` is dead code with no call site, not ported in R4.3) | `web/src/stations/life/LifeStation.tsx`, `web/src/stations/fitness/parts/FitnessBodyScanSvg.tsx` | `web/src/data/life.ts`, `web/src/data/fitness.ts` |

### 2B. Complete Keyboard Shortcuts Registry

| Shortcut | Scope | Action | Source (`file:line`) | Target React Handler |
|---|---|---|---|---|
| `Cmd+Space` / `Ctrl+Space` | Global | Toggle `#veta-spotlight` (Ask Athena bar) | `js/nav.js:301-306` | `web/src/hooks/useKeyboardShortcuts.ts` -> `Spotlight.tsx` |
| `Cmd+1` .. `Cmd+7` (`Ctrl+1` .. `Ctrl+7`) | Global | Switch station (`1=Life`, `2=School`, `3=Fitness`, `4=Money`, `5=Knowledge`, `6=Engine`, `7=Settings`) | `js/nav.js:307-311` | `web/src/hooks/useKeyboardShortcuts.ts` -> `useStation.ts` |
| `Cmd+J` / `Ctrl+J` | Global | Toggle Athena Copilot drawer (`#veta-ai-drawer`) | `js/tabs.js:1337-1343` | `web/src/hooks/useKeyboardShortcuts.ts` -> `useAthena.ts` |
| `Cmd+K` / `Ctrl+K` | Global | Toggle Command Palette (`#command-palette`) | `js/tabs.js:1345-1354` | `web/src/hooks/useKeyboardShortcuts.ts` -> `useCommandPalette.ts` |
| `Cmd+Z` / `Ctrl+Z` | Global (not typing) | Undo last batch action or macro (`window.__vetaBatch.undo()`) | `js/batch.js:575-589`, `js/tabs.js:1363-1369` | `web/src/hooks/useBatchSelection.ts` |
| `1` .. `5` (and `6`) | Global (not typing, no modifiers) | Select Engine tab (`1=orbital`, `2=pipelines`, `3=fleet`, `4=overview`, `5=system`, `6=system`) | `js/tabs.js:1384-1393` | `web/src/hooks/useKeyboardShortcuts.ts` -> `useStation.ts` |
| `Escape` | Global (layered priority) | 1) Close School Quick Look modal; 2) Close Spotlight; 3) Close Athena drawer; 4) Clear batch selection; 5) Collapse Pipeline inspector if width < 1600px; 6) Leave Engine -> previous station | `js/r18-school-quicklook.js:42`, `js/nav.js:312-327`, `js/tabs.js:1371-1382`, `js/pipelines.js:2151-2157` | `web/src/hooks/useKeyboardShortcuts.ts` |
| `Tab` | School Quick Look modal | Trap focus on `.school-ql-close` button while modal open | `js/r18-school-quicklook.js:42` | `web/src/components/QuickLook.tsx` |
| `ArrowUp` / `ArrowDown` / `Enter` | Command Palette input | Navigate highlighted command item and execute on `Enter` | `js/tabs.js:1770-1788` | `web/src/shell/CommandPalette.tsx` |
| `Enter` (without `Shift`) | Athena input | Submit Athena prompt | `js/assistant.js:375-384` | `web/src/shell/AthenaDrawer.tsx` |
| `Enter` | School Add input (`#school-add`) | Add new assignment to `schoolDueItems` | `js/domains.js:1939-1954` | `web/src/stations/school/parts/SchoolToolbar.tsx` |
| `Escape` | Engine Harness Search (`#harness-search`) | Clear filter if non-empty, else blur input | `js/shell.js:1758-1767` | `web/src/stations/engine/map/parts/HarnessDock.tsx` |
| `ArrowDown` / `ArrowUp` / `Home` / `End` / `Enter` / `Space` | Engine Harness Dock list | Roving focus & select harness in `#harness-dock-list` | `js/shell.js:1523-1544` | `web/src/stations/engine/map/parts/HarnessDock.tsx` |
| `ArrowLeft` / `ArrowRight` / `ArrowUp` / `ArrowDown` / `Home` / `End` / `Enter` / `Space` | Prism Dock (`#prism-dock`) | W3C APG tablist navigation across Engine sectors | `js/tabs.js:1299-1321` | `web/src/shell/EngineChrome.tsx` |
| `ArrowLeft` / `ArrowRight` / `ArrowUp` / `ArrowDown` / `+` / `=` / `-` / `_` / `0` | Pipeline Canvas (`#pipeline-flow-canvas`) | Pan 48px, zoom `1.15x` / `1/1.15x`, and `0` fit/center DAG | `js/pipelines.js:1999-2023` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` |
| `Enter` / `Space` | Interactive SVG/Row items | Select Life day, Fitness zone, Earth fallback pin, Pipeline task node, Knowledge graph node, Fleet row, Overview workstream row, or Batch select toggle | `js/domains.js:783,1053,1374`, `js/earth.js:727`, `js/pipelines.js:1653`, `js/tabs.js:1939,2273,2745` | Respective component handlers |

---

## 3. Complete `data-testid` Registry

All `data-testid` attributes must be preserved 1:1 so `tests/interaction/journeys/*.json` can be ported cleanly in Phase Z.

### 3A. Static `data-testid` Values (`index.html` & `js/`)

| `data-testid` | Source (`file:line`) | Control / Element | Used in Journeys | Target React Component | Target Data / State |
|---|---|---|---|---|---|
| `menubar-athena` | `index.html:101` | Menu bar Athena drawer toggle button (`#btn-veta-ai-toggle`) | `p1-shell-reduced-motion.json`, `p1-shell.json` | `web/src/shell/MenuBar.tsx` | `web/src/hooks/useAthena.ts` |
| `menubar-search` | `index.html:102` | Menu bar search / Command Palette trigger (`#command-palette-trigger`) | `p1-shell.json` | `web/src/shell/MenuBar.tsx` | `web/src/hooks/useCommandPalette.ts` |
| `pipeline-filter-open` | `index.html:289` | Pipeline workspace filter: Open | — | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`workspaceFilter='open'`) |
| `pipeline-filter-edges` | `index.html:290` | Pipeline workspace filter: Edges | — | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`workspaceFilter='edges'`) |
| `pipeline-filter-all` | `index.html:291` | Pipeline workspace filter: All | `p9-pipelines.json` | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`workspaceFilter='all'`) |
| `pipeline-ws-demo-ws-observatory` | `index.html:314` | Workspace row: Harness Orchestration | `p9-pipelines.json` | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`selectedWorkspaceId`) |
| `pipeline-ws-demo-ws-shader` | `index.html:324` | Workspace row: Earth Shader Calibration | `p9-pipelines.json` | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`selectedWorkspaceId`) |
| `pipeline-mode-demo` | `index.html:364` | Pipeline mode tab: Snapshot (`#btn-mode-demo`) | `p9-pipelines.json` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`mode='demo'`) |
| `pipeline-mode-live` | `index.html:365` | Pipeline mode tab: Live (`#btn-mode-live`) | `p9-pipelines.json` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`mode='live'`) |
| `fleet-filter-all` | `index.html:526` | Fleet filter pill: All · 10 | — | `web/src/stations/engine/fleet/parts/FleetRoster.tsx` | `web/src/data/engine.ts` (`fleetFilter='all'`) |
| `fleet-filter-mapped` | `index.html:527` | Fleet filter pill: Mapped · 6 | — | `web/src/stations/engine/fleet/parts/FleetRoster.tsx` | `web/src/data/engine.ts` (`fleetFilter='mapped'`) |
| `fleet-filter-local` | `index.html:528` | Fleet filter pill: Local · 1 | — | `web/src/stations/engine/fleet/parts/FleetRoster.tsx` | `web/src/data/engine.ts` (`fleetFilter='local'`) |
| `fleet-filter-brand` | `index.html:529` | Fleet filter pill: Brand · 2 | — | `web/src/stations/engine/fleet/parts/FleetRoster.tsx` | `web/src/data/engine.ts` (`fleetFilter='brand'`) |
| `fleet-view-table` | `index.html:554` | Fleet layout toggle: Table (`#btn-fleet-view-table`) | `p10-fleet-overview.json` | `web/src/stations/engine/fleet/EngineFleetView.tsx` | `web/src/data/engine.ts` (`fleetView='table'`) |
| `fleet-view-cards` | `index.html:555` | Fleet layout toggle: Cards (`#btn-fleet-view-cards`) | `p10-fleet-overview.json` | `web/src/stations/engine/fleet/EngineFleetView.tsx` | `web/src/data/engine.ts` (`fleetView='cards'`) |
| `knowledge-tab-graph` | `index.html:995` | Knowledge Olympus rail tab: Graph | `p6-knowledge.json` | `web/src/stations/knowledge/parts/KnowledgeOlympusRail.tsx` | `web/src/data/knowledge.ts` (`knowledgePane='graph'`) |
| `knowledge-tab-outline` | `index.html:996` | Knowledge Olympus rail tab: Outline | `p11-all.json`, `p6-knowledge.json` | `web/src/stations/knowledge/parts/KnowledgeOlympusRail.tsx` | `web/src/data/knowledge.ts` (`knowledgePane='outline'`) |
| `knowledge-tab-properties` | `index.html:997` | Knowledge Olympus rail tab: Properties | `p6-knowledge.json` | `web/src/stations/knowledge/parts/KnowledgeOlympusRail.tsx` | `web/src/data/knowledge.ts` (`knowledgePane='properties'`) |
| `engine-tab-orbital` | `index.html:1083` | Prism Dock tab: Map (`#tab-btn-orbital`) | `p8-engine-map-system.json` | `web/src/shell/EngineChrome.tsx` | `web/src/shell/useStation.ts` |
| `engine-tab-pipelines` | `index.html:1084` | Prism Dock tab: Pipelines (`#tab-btn-pipelines`) | `p11-all.json` | `web/src/shell/EngineChrome.tsx` | `web/src/shell/useStation.ts` |
| `engine-tab-fleet` | `index.html:1085` | Prism Dock tab: Fleet (`#tab-btn-fleet`) | `p11-all.json` | `web/src/shell/EngineChrome.tsx` | `web/src/shell/useStation.ts` |
| `engine-tab-overview` | `index.html:1086` | Prism Dock tab: Overview (`#tab-btn-overview`) | `p10-fleet-overview.json`, `p11-all.json` | `web/src/shell/EngineChrome.tsx` | `web/src/shell/useStation.ts` |
| `engine-tab-system` | `index.html:1087` | Prism Dock tab: System (`#tab-btn-system`) | `p11-all.json`, `p8-engine-map-system.json` | `web/src/shell/EngineChrome.tsx` | `web/src/shell/useStation.ts` |
| `engine-back` | `index.html:1099` | Engine Exit / Back button (`#engine-back`) | `p1-perf-cold.json`, `p1-shell-reduced-motion.json`, `p1-shell.json`, `p11-all.json` | `web/src/shell/EngineChrome.tsx` | `web/src/shell/useStation.ts` (`previousStation`) |
| `dock-life` | `index.html:1108` | Dock station button: Life (`#domain-btn-life`) | `p1-perf-cold.json`, `p1-shell-reduced-motion.json`, `p1-shell.json` | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) |
| `dock-school` | `index.html:1112` | Dock station button: School (`#domain-btn-school`) | `p1-perf-cold.json`, `p1-shell-reduced-motion.json`, `p1-shell.json`, `p11-all.json` | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) |
| `dock-fitness` | `index.html:1116` | Dock station button: Fitness (`#domain-btn-fitness`) | `p1-shell.json`, `p11-all.json` | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) |
| `dock-money` | `index.html:1120` | Dock station button: Money (`#domain-btn-money`) | `p1-shell.json`, `p11-all.json` | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) |
| `dock-knowledge` | `index.html:1124` | Dock station button: Knowledge (`#domain-btn-knowledge`) | `p1-shell.json`, `p11-all.json` | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) |
| `dock-engine` | `index.html:1128` | Dock station button: Engine (`#domain-btn-engine`) | `p1-perf-cold.json`, `p1-shell-reduced-motion.json`, `p1-shell.json`, `p11-all.json` | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) |
| `dock-settings` | `index.html:1132` | Dock station button: Settings (`#domain-btn-settings`) | `p1-shell.json`, `p11-all.json` | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) |
| `athena-close` | `index.html:1163`, `js/assistant.js:282` | Athena drawer close button (`#veta-ai-close-btn`) | `p1-shell.json`, `p2-life.json` | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` |
| `search-close` | `index.html:1192` | Command Palette Esc close button (`#command-palette-close`) | — | `web/src/shell/CommandPalette.tsx` | `web/src/hooks/useCommandPalette.ts` |
| `school-ql-close` | `js/r18-school-quicklook.js:51` | School Quick Look modal close button | `p11-all.json`, `p3-school.json` | `web/src/components/QuickLook.tsx` | `web/src/data/school.ts` |

### 3B. Dynamic / Template-Generated `data-testid` Values & Concrete Enumerations

| Template Pattern | Source (`file:line`) | Concrete Generated Values | Target React Component | Target Data Field |
|---|---|---|---|---|
| `'life-tab-' + name.toLowerCase()` | `js/station-window.js:58` | `life-tab-today`, `life-tab-week`, `life-tab-goals` | `web/src/stations/life/LifeStation.tsx` | `web/src/data/life.ts` (`LIFE_TABS`) |
| `'school-tab-' + name.toLowerCase()` | `js/station-window.js:81` | `school-tab-board`, `school-tab-calendar`, `school-tab-courses` | `web/src/stations/school/SchoolStation.tsx` | `web/src/data/school.ts` (`SCHOOL_TABS`) |
| `'fitness-tab-' + item.id` | `js/station-window.js:119` | `fitness-tab-summary`, `fitness-tab-workouts`, `fitness-tab-trends` | `web/src/stations/fitness/FitnessStation.tsx` | `web/src/data/shell.ts` (`STATION_MENUS.fitness`) |
| `'money-tab-' + item.id` | `js/station-window.js:160` | `money-tab-stocks`, `money-tab-budget`, `money-tab-paper` | `web/src/stations/money/MoneyStation.tsx` | `web/src/data/shell.ts` (`STATION_MENUS.money`) |
| `'menubar-word-' + item.id` | `js/nav.js:126` | `menubar-word-today`, `menubar-word-week`, `menubar-word-goals`, `menubar-word-board`, `menubar-word-calendar`, `menubar-word-courses`, `menubar-word-summary`, `menubar-word-workouts`, `menubar-word-trends`, `menubar-word-stocks`, `menubar-word-budget`, `menubar-word-paper`, `menubar-word-graph`, `menubar-word-outline`, `menubar-word-properties`, `menubar-word-general`, `menubar-word-appearance`, `menubar-word-harnesses`, `menubar-word-stations`, `menubar-word-orbital`, `menubar-word-pipelines`, `menubar-word-fleet`, `menubar-word-overview`, `menubar-word-system` | `web/src/shell/MenuBar.tsx` | `web/src/data/shell.ts` (`STATION_MENUS`) |
| `'school-chip-' + id.toLowerCase().replace(/[^a-z0-9]+/g, '-')` | `js/domains.js:1902` | `school-chip-all`, `school-chip-chem-107`, `school-chip-phys-131`, `school-chip-math-224-225`, `school-chip-phil-150` | `web/src/stations/school/parts/SchoolToolbar.tsx` | `web/src/data/school.ts` (`KNOWN_COURSES`) |
| `'school-ql-thumb-' + item.id` | `js/r18-school-quicklook.js:57` | `school-ql-thumb-sch-1`, `school-ql-thumb-sch-2`, `school-ql-thumb-sch-3`, `school-ql-thumb-sch-4`, `school-ql-thumb-sch-5`, `school-ql-thumb-sch-6`, `school-ql-thumb-sch-7` (`schoolDueItems`), plus `school-ql-thumb-sch-8` .. `school-ql-thumb-sch-71` (`schoolBoardExtras`), plus runtime `school-ql-thumb-sch-add-<ts>` | `web/src/components/QuickLook.tsx` | `web/src/data/school.ts` (`schoolDueItems`, `schoolBoardExtras`) |
| `'fitness-range-' + id.toLowerCase()` | `js/domains.js:2042` | `fitness-range-1w`, `fitness-range-1m`, `fitness-range-3m` (6 DOM nodes: rendered in both Summary and Trends panes) | `web/src/stations/fitness/parts/FitnessRangeControl.tsx` | `web/src/data/domainsStore.tsx` (`fitnessWeightRange`) |
| `'money-range-' + id.toLowerCase()` | `js/domains.js:2619` | `money-range-1d`, `money-range-1w`, `money-range-1m`, `money-range-3m`, `money-range-6m`, `money-range-ytd`, `money-range-1y`, `money-range-all` | `web/src/stations/money/parts/MoneyStocksPane.tsx` | `web/src/data/money.ts` (`DEMO_MONEY_RANGES`) |
| `'pipeline-ws-' + ws.workspace_id` | `js/pipelines.js:1083` | `pipeline-ws-demo-ws-observatory`, `pipeline-ws-demo-ws-shader`, `pipeline-ws-demo-ws-inventory`, `pipeline-ws-demo-ws-empty` (plus any live Savant `ws.workspace_id`) | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`workspaces[].workspace_id`) |

---

## 4. Complete DOM ID & JS Selector Registry

### 4A. `index.html` DOM IDs (263 Unique IDs)

| DOM `id` | `index.html:line` | Scope / Station | Target React Component | Target Data / Hook | Purpose |
|---|---|---|---|---|---|
| `v4-lg-refract` | `index.html:34` | Shell / Glass | `web/src/components/GlassSurface.tsx` | `web/src/tokens/tokens.css` (`--glass-filter-refract`) | SVG feDisplacementMap filter definition |
| `v4-viewport-shell` | `index.html:41` | Shell | `web/src/shell/ViewportShell.tsx` | `web/src/shell/useStation.ts` (`activeDomain`, `activeTab`) | Root shell container (`data-active-tab`, `data-domain`, `data-backdrop`) |
| `apple-wallpaper` | `index.html:42` | Shell / Wallpaper | `web/src/shell/Wallpaper.tsx` | `web/src/data/shell.ts` (`STATION_WALLPAPERS`) | Crossfading 2-layer station wallpaper host |
| `sky-backdrop` | `index.html:44` | Shell / Wallpaper | `web/src/shell/Wallpaper.tsx` | `web/src/hooks/useOptics.ts` (`skyMode`) | Deep-space Hubble / Studio / Void sky layer |
| `earth-stage` | `index.html:56` | Engine / Map | `web/src/stations/engine/map/parts/EarthStage.tsx` | `js/earth.js` (protected contract) | 3D Earth root mount expected by `js/earth.js` |
| `earth-webgl-canvas` | `index.html:57` | Engine / Map | `web/src/stations/engine/map/parts/EarthStage.tsx` | `js/earth.js` (protected contract) | WebGL canvas expected by `js/earth.js` |
| `earth-markers-layer` | `index.html:58` | Engine / Map | `web/src/stations/engine/map/parts/EarthStage.tsx` | `js/earth.js` (protected contract) | 2D projected harness pins layer |
| `earth-fallback` | `index.html:60` | Engine / Map | `web/src/stations/engine/map/parts/EarthStage.tsx` | `js/earth.js` (`simulateWebGLFallback`) | 2D SVG fallback container when WebGL disabled/unavailable |
| `earth-fallback-svg` | `index.html:66` | Engine / Map | `web/src/stations/engine/map/parts/EarthStage.tsx` | `js/earth.js` | Orthographic SVG globe |
| `earth-fallback-pins` | `index.html:76` | Engine / Map | `web/src/stations/engine/map/parts/EarthStage.tsx` | `js/earth.js` (protected contract) | SVG group for fallback harness pins |
| `tether-svg` | `index.html:83` | Engine / Map | `web/src/stations/engine/map/parts/EarthStage.tsx` | `web/src/shell/useStation.ts` | Living Earth-to-wing SVG tether overlay |
| `veta-menubar` | `index.html:86` | Shell / MenuBar | `web/src/shell/MenuBar.tsx` | `web/src/shell/useStation.ts` | Top floating macOS-style menu bar |
| `veta-brand-logo` | `index.html:88` | Shell / MenuBar | `web/src/shell/MenuBar.tsx` | `web/src/shell/useStation.ts` | Top-left brand link returning to `/life` |
| `veta-station-name` | `index.html:95` | Shell / MenuBar | `web/src/shell/MenuBar.tsx` | `web/src/data/shell.ts` (`STATIONS`) | Active station title in menu bar |
| `veta-menu-words` | `index.html:96` | Shell / MenuBar | `web/src/shell/MenuBar.tsx` | `web/src/data/shell.ts` (`STATION_MENUS`) | In-menubar view switcher buttons |
| `v4-active-tab-name` | `index.html:97` | Shell / MenuBar | `web/src/shell/MenuBar.tsx` | `web/src/shell/useStation.ts` | Screen-reader active tab readout |
| `veta-status` | `index.html:100` | Shell / MenuBar | `web/src/shell/MenuBar.tsx` | `web/src/shell/useStation.ts` | Ready/status wifi indicator |
| `btn-veta-ai-toggle` | `index.html:101` | Shell / MenuBar | `web/src/shell/MenuBar.tsx` | `web/src/hooks/useAthena.ts` | Menu bar Athena drawer toggle button |
| `command-palette-trigger` | `index.html:102` | Shell / MenuBar | `web/src/shell/MenuBar.tsx` | `web/src/hooks/useCommandPalette.ts` | Menu bar search / Command Palette trigger |
| `veta-date` | `index.html:103` | Shell / MenuBar | `web/src/shell/MenuBar.tsx` | `web/src/shell/MenuBar.tsx` (local clock) | Live formatted date |
| `veta-clock` | `index.html:104` | Shell / MenuBar | `web/src/shell/MenuBar.tsx` | `web/src/shell/MenuBar.tsx` (local clock) | Live tabular-nums clock |
| `v4-stage-viewport` | `index.html:109` | Shell | `web/src/shell/ViewportShell.tsx` | `web/src/shell/useStation.ts` | Main `<main>` panel stage |
| `panel-life` | `index.html:114` | Life | `web/src/stations/life/LifeStation.tsx` | `web/src/data/life.ts` | Life station panel container |
| `panel-school` | `index.html:115` | School | `web/src/stations/school/SchoolStation.tsx` | `web/src/data/school.ts` | School station panel container |
| `panel-fitness` | `index.html:116` | Fitness | `web/src/stations/fitness/FitnessStation.tsx` | `web/src/data/fitness.ts` | Fitness station panel container |
| `panel-money` | `index.html:117` | Money | `web/src/stations/money/MoneyStation.tsx` | `web/src/data/money.ts` | Money station panel container |
| `panel-settings` | `index.html:118` | Settings | `web/src/stations/settings/SettingsStation.tsx` | `web/src/data/settings.ts` | Settings station panel container |
| `settings-root` | `index.html:119` | Settings | `web/src/stations/settings/SettingsStation.tsx` | `web/src/data/settings.ts` | Settings glass window mount |
| `panel-orbital` | `index.html:125` | Engine / Map | `web/src/stations/engine/map/EngineMapView.tsx` | `web/src/data/engine.ts` | Engine Orbital Map panel |
| `harness-dock` | `index.html:128` | Engine / Map | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) | Left harness roster wing |
| `dock-count` | `index.html:131` | Engine / Map | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE.length`) | Total harness count span |
| `btn-toggle-dock` | `index.html:134` | Engine / Map | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/stations/engine/map/parts/HarnessDock.tsx` | Collapse/expand roster toggle |
| `harness-dock-body` | `index.html:139` | Engine / Map | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/stations/engine/map/parts/HarnessDock.tsx` | Collapsible body controlled by `btn-toggle-dock` |
| `orbital-cluster-filters` | `index.html:140` | Engine / Map | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/data/engine.ts` (`clusterFilter`) | All / Mapped / Local filter group |
| `harness-search` | `index.html:153` | Engine / Map | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/data/engine.ts` (`filterText`) | Filter harnesses or cities search input |
| `dock-scroll-area` | `index.html:157` | Engine / Map | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/stations/engine/map/parts/HarnessDock.tsx` | Scrollable harness list container |
| `harness-dock-list` | `index.html:158` | Engine / Map | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) | Listbox of harnesses |
| `dock-empty` | `index.html:160` | Engine / Map | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/data/engine.ts` (`filterText`) | Empty filter state container |
| `dock-clear-filter` | `index.html:162` | Engine / Map | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/data/engine.ts` (`filterText`) | Clear search/cluster filter button |
| `dock-scroll-fade` | `index.html:165` | Engine / Map | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/stations/engine/map/parts/HarnessDock.tsx` | Bottom scroll fade indicator |
| `harness-inspector` | `index.html:170` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`selectedHarnessId`) | Right harness inspector wing |
| `btn-orbital-to-fleet` | `index.html:174` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/shell/useStation.ts` | Jump from Map inspector to Fleet tab |
| `btn-toggle-inspector` | `index.html:176` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | Collapse/expand harness inspector |
| `harness-inspector-body` | `index.html:181` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` | Collapsible harness inspector body (scroll subtree cloned to Fleet) |
| `inspector-state-notice` | `index.html:183` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.state-notice`) | Inspector slot (cloned to `fleet-insp-state-notice`) |
| `inspector-orb-wrap` | `index.html:186` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.orb-wrap`) | Inspector slot (cloned to `fleet-insp-orb-wrap`) |
| `inspector-name` | `index.html:187` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.name`) | Inspector slot (cloned to `fleet-insp-name`) |
| `inspector-role` | `index.html:187` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.role`) | Inspector slot (cloned to `fleet-insp-role`) |
| `inspector-gate-badge` | `index.html:187` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.gate-badge`) | Inspector slot (cloned to `fleet-insp-gate-badge`) |
| `inspector-model` | `index.html:190` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.model`) | Inspector slot (cloned to `fleet-insp-model`) |
| `inspector-location` | `index.html:191` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.location`) | Inspector slot (cloned to `fleet-insp-location`) |
| `inspector-latency` | `index.html:192` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.latency`) | Inspector slot (cloned to `fleet-insp-latency`) |
| `inspector-repair-count` | `index.html:193` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.repair-count`) | Inspector slot (cloned to `fleet-insp-repair-count`) |
| `inspector-verifier` | `index.html:194` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.verifier`) | Inspector slot (cloned to `fleet-insp-verifier`) |
| `inspector-workspace-mode` | `index.html:195` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.workspace-mode`) | Inspector slot (cloned to `fleet-insp-workspace-mode`) |
| `inspector-context-value` | `index.html:201` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.context-value`) | Inspector slot (cloned to `fleet-insp-context-value`) |
| `inspector-context-fill` | `index.html:202` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.context-fill`) | Inspector slot (cloned to `fleet-insp-context-fill`) |
| `btn-orbital-approve` | `index.html:210` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`gateState`) | Approve epistemic gate action |
| `btn-orbital-reject` | `index.html:211` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`gateState`) | Block epistemic gate action |
| `btn-orbital-pause` | `index.html:212` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`holoStatus`) | Pause harness action |
| `btn-orbital-dispatch` | `index.html:213` | Engine / Map | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`sampleTask`) | Dispatch workflow action |
| `harness-comm-dock` | `index.html:222` | Engine / Map | `web/src/stations/engine/map/parts/HarnessCommDock.tsx` | `web/src/data/engine.ts` (`HARNESS_COMM_SEED`) | Bottom harness comm section |
| `harness-comm-stream` | `index.html:223` | Engine / Map | `web/src/stations/engine/map/parts/HarnessCommDock.tsx` | `web/src/data/engine.ts` (`harnessCommLog`) | Scrollable harness message log |
| `harness-comm-bar` | `index.html:224` | Engine / Map | `web/src/stations/engine/map/parts/HarnessCommDock.tsx` | `web/src/data/engine.ts` (`harnessCommLog`) | Comm message form |
| `harness-comm-target` | `index.html:225` | Engine / Map | `web/src/stations/engine/map/parts/HarnessCommDock.tsx` | `web/src/data/engine.ts` (`selectedHarnessId`) | Active target harness pill |
| `harness-comm-orb` | `index.html:226` | Engine / Map | `web/src/stations/engine/map/parts/HarnessCommDock.tsx` | `web/src/data/engine.ts` (`harness.orb`) | Active target orb sprite |
| `harness-comm-target-name` | `index.html:227` | Engine / Map | `web/src/stations/engine/map/parts/HarnessCommDock.tsx` | `web/src/data/engine.ts` (`harness.name`) | Active target harness display name |
| `harness-comm-target-mode` | `index.html:228` | Engine / Map | `web/src/stations/engine/map/parts/HarnessCommDock.tsx` | `web/src/data/engine.ts` (`harness.cluster`) | Direct vs Local badge |
| `harness-comm-input` | `index.html:231` | Engine / Map | `web/src/stations/engine/map/parts/HarnessCommDock.tsx` | `web/src/data/engine.ts` (`harnessCommLog`) | Comm message input |
| `btn-harness-comm-send` | `index.html:232` | Engine / Map | `web/src/stations/engine/map/parts/HarnessCommDock.tsx` | `web/src/data/engine.ts` (`harnessCommLog`) | Send message to harness button |
| `panel-pipelines` | `index.html:243` | Engine / Pipelines | `web/src/stations/engine/pipelines/EnginePipelinesView.tsx` | `web/src/data/savant.ts` | Engine Pipelines panel |
| `v4-pipelines-stage` | `index.html:244` | Engine / Pipelines | `web/src/stations/engine/pipelines/EnginePipelinesView.tsx` | `web/src/data/savant.ts` | Spatial pipeline stage wrapper |
| `pipeline-flow-canvas` | `index.html:246` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`viewport`) | Pan/zoom interactive canvas |
| `pipeline-svg` | `index.html:247` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`layoutCache`) | Topological DAG SVG root |
| `pipeline-canvas-overlay` | `index.html:249` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`status`, `error`) | Loading/empty/offline overlay card |
| `pipeline-overlay-title` | `index.html:251` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`status`) | Overlay state heading |
| `pipeline-overlay-body` | `index.html:252` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`error`) | Overlay state message |
| `pipeline-overlay-actions` | `index.html:253` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`status`) | Overlay action buttons wrapper |
| `btn-overlay-retry` | `index.html:254` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/hooks/useSavantSnapshot.ts` | Retry snapshot fetch button |
| `btn-overlay-demo` | `index.html:255` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`mode`) | Switch to Snapshot/Demo mode button |
| `pipeline-left-nav` | `index.html:262` | Engine / Workspaces | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`workspaces`) | Left workspace navigator wing |
| `pipeline-ws-count` | `index.html:265` | Engine / Workspaces | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`workspaces.length`) | Workspace count span |
| `pipeline-workspace-subtitle` | `index.html:266` | Engine / Workspaces | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`summary`) | Workspaces subtitle |
| `btn-pipeline-refresh` | `index.html:268` | Engine / Workspaces | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/hooks/useSavantSnapshot.ts` | Refresh pipeline graph/snapshot button |
| `pipeline-workspace-search` | `index.html:282` | Engine / Workspaces | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`searchQuery`) | Filter pipelines search input |
| `pipeline-filter-bar` | `index.html:286` | Engine / Workspaces | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`workspaceFilter`, `statusFilters`, `priorityFilters`) | Faceted workspace/status/priority filters |
| `pipeline-project-list` | `index.html:312` | Engine / Workspaces | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`workspaces`) | Workspace listbox |
| `demo-ws-observatory` | `index.html:314` | Engine / Workspaces | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`DEMO_SNAPSHOT`) | Static HTML id on initial workspace row |
| `demo-ws-shader` | `index.html:324` | Engine / Workspaces | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`DEMO_SNAPSHOT`) | Static HTML id on initial workspace row |
| `pipeline-ws-empty` | `index.html:348` | Engine / Workspaces | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`workspaces`) | Empty workspace filter state |
| `pipeline-ws-empty-text` | `index.html:349` | Engine / Workspaces | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` | Empty filter copy |
| `btn-pipeline-ws-reset` | `index.html:350` | Engine / Workspaces | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` | Reset all pipeline filters |
| `pipeline-top-capsule` | `index.html:356` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`mode`, `selectedWorkspaceId`) | Floating mode & active workspace capsule |
| `btn-workspace-picker` | `index.html:357` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`selectedWorkspaceId`) | Active workspace popover trigger |
| `pipeline-active-ws-name` | `index.html:359` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`ws.name`) | Active workspace title in capsule |
| `pipeline-active-ws-counts` | `index.html:360` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`ws.taskCount`, `ws.edgeCount`) | Task & edge counts in capsule |
| `btn-mode-demo` | `index.html:364` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`mode='demo'`) | Snapshot data source tab |
| `btn-mode-live` | `index.html:365` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`mode='live'`) | Live data source tab |
| `pipeline-status-indicator` | `index.html:369` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`mode`) | SR-only data-source live status |
| `pipeline-workspace-popover` | `index.html:371` | Engine / Workspaces | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` | Quick workspace switcher popover |
| `pipeline-canvas-notice` | `index.html:375` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` | Filtered-empty / constellation notice pill |
| `pipeline-canvas-notice-text` | `index.html:376` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` | Notice pill message text |
| `pipeline-unlinked-ribbon` | `index.html:379` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`unlinkedExpanded`) | Peripheral unlinked tasks ribbon |
| `btn-toggle-unlinked` | `index.html:381` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`unlinkedExpanded`) | Expand/collapse unlinked drawer |
| `pipeline-unlinked-summary` | `index.html:382` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`unlinkedTasks`) | Unlinked tasks summary count |
| `pipeline-unlinked-list` | `index.html:389` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`unlinkedTasks`) | Unlinked tasks drawer list |
| `pipeline-utility-bar` | `index.html:392` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`viewport`) | Bottom zoom/fit/legend toolbar |
| `btn-pipeline-fit` | `index.html:393` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`viewport`) | Center and auto-frame DAG button |
| `pipeline-zoom-readout` | `index.html:396` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`viewport.scale`) | Zoom percentage readout |
| `btn-pipeline-scope` | `index.html:397` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`unlinkedExpanded`) | Show all / Hide unlinked scope toggle |
| `pipeline-stage-legend` | `index.html:398` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`STAGES`) | Critical/Ready/Done legend |
| `pipeline-task-inspector` | `index.html:406` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`selectedTaskId`) | Right task inspector wing |
| `pipeline-inspector-subtitle` | `index.html:410` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` | Inspector subtitle |
| `btn-toggle-pipeline-inspector` | `index.html:412` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | Collapse/expand task inspector |
| `pipeline-inspector-body` | `index.html:417` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` | Collapsible task inspector body |
| `pipeline-inspector-empty` | `index.html:419` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`selectedTaskId`) | Empty task selection state |
| `pipeline-inspector-content` | `index.html:423` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`selectedTaskId`) | Task inspector content sections |
| `pipeline-task-title` | `index.html:425` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.title`) | Selected task title |
| `pipeline-task-status` | `index.html:427` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.status`) | Task status badge |
| `pipeline-task-priority` | `index.html:428` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.priority`) | Task priority badge |
| `pipeline-task-depth` | `index.html:429` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`depthMap`) | Topological depth badge |
| `pipeline-task-gate` | `index.html:430` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.gateState`) | Task gate state pill |
| `pipeline-timeline` | `index.html:437` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.elapsed`, `task.budget`) | Stage duration timeline bars |
| `pipeline-time-axis` | `index.html:438` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` | Timeline axis ticks |
| `pipeline-task-id` | `index.html:445` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.task_id`) | Task identifier dd |
| `pipeline-task-stage` | `index.html:449` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.status`) | Pipeline stage dd |
| `pipeline-task-harness-note` | `index.html:453` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.harness`) | Assigned harness dd |
| `pipeline-task-isolation` | `index.html:457` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.workspaceMode`, `task.verifier`) | Isolation & verifier dd |
| `pipeline-task-workspace` | `index.html:461` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`ws.name`) | Workspace name dd |
| `pipeline-task-timestamps` | `index.html:465` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.elapsed`, `task.budget`) | Elapsed & budget dd |
| `pipeline-task-deps` | `index.html:472` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.depends_on`) | Upstream dependencies chip list |
| `pipeline-task-dependents` | `index.html:477` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`tasks`) | Downstream unlocked tasks list |
| `pipeline-run-log` | `index.html:482` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.stepLog`) | Workspace log tail pre |
| `btn-pipeline-approve` | `index.html:496` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.gateState`) | Approve / Unblock selected task |
| `btn-pipeline-reassign` | `index.html:499` | Engine / Pipelines | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.harness`) | Reassign selected task to next harness |
| `panel-fleet` | `index.html:513` | Engine / Fleet | `web/src/stations/engine/fleet/EngineFleetView.tsx` | `web/src/data/engine.ts` | Engine Fleet panel |
| `fleet-roster` | `index.html:516` | Engine / Fleet | `web/src/stations/engine/fleet/parts/FleetRoster.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) | Left fleet roster wing |
| `fleet-filter-group` | `index.html:525` | Engine / Fleet | `web/src/stations/engine/fleet/parts/FleetRoster.tsx` | `web/src/data/engine.ts` (`fleetFilter`) | All/Mapped/Local/Brand filter pills |
| `btn-fleet-view-table` | `index.html:554` | Engine / Fleet | `web/src/stations/engine/fleet/EngineFleetView.tsx` | `web/src/data/engine.ts` (`fleetView='table'`) | Switch Fleet to Table view |
| `btn-fleet-view-cards` | `index.html:555` | Engine / Fleet | `web/src/stations/engine/fleet/EngineFleetView.tsx` | `web/src/data/engine.ts` (`fleetView='cards'`) | Switch Fleet to Cards view |
| `fleet-posture-strip` | `index.html:561` | Engine / Fleet | `web/src/stations/engine/fleet/EngineFleetView.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) | 4-metric posture strip |
| `fleet-posture-working` | `index.html:564` | Engine / Fleet | `web/src/stations/engine/fleet/EngineFleetView.tsx` | `web/src/data/engine.ts` | Working harness count |
| `fleet-posture-verified` | `index.html:568` | Engine / Fleet | `web/src/stations/engine/fleet/EngineFleetView.tsx` | `web/src/data/engine.ts` | Verified harness count |
| `fleet-posture-awaiting` | `index.html:572` | Engine / Fleet | `web/src/stations/engine/fleet/EngineFleetView.tsx` | `web/src/data/engine.ts` | Awaiting approval count |
| `fleet-posture-blocked` | `index.html:576` | Engine / Fleet | `web/src/stations/engine/fleet/EngineFleetView.tsx` | `web/src/data/engine.ts` | Blocked harness count |
| `fleet-table-wrap` | `index.html:580` | Engine / Fleet | `web/src/stations/engine/fleet/parts/FleetTable.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) | Sortable dense fleet table |
| `fleet-history` | `index.html:606` | Engine / Fleet | `web/src/stations/engine/fleet/parts/FleetHistoryCharts.tsx` | `web/src/data/engine.ts` (`FLEET_DEMO_HISTORY`) | Fleet 24h latency + 7d gates charts container |
| `fleet-latency-chart` | `index.html:607` | Engine / Fleet | `web/src/stations/engine/fleet/parts/FleetHistoryCharts.tsx` | `web/src/components/Chart.tsx` | uPlot 24h latency chart mount |
| `fleet-gates-chart` | `index.html:608` | Engine / Fleet | `web/src/stations/engine/fleet/parts/FleetHistoryCharts.tsx` | `web/src/components/Chart.tsx` | SVG 7-day stacked gate outcomes chart |
| `fleet-cards-controls` | `index.html:611` | Engine / Fleet | `web/src/stations/engine/fleet/parts/FleetGrid.tsx` | `web/src/data/engine.ts` (`fleetSimState`) | Hidden simulation state buttons for card view |
| `fleet-grid` | `index.html:618` | Engine / Fleet | `web/src/stations/engine/fleet/parts/FleetGrid.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) | Fleet cards grid container |
| `fleet-inspector` | `index.html:622` | Engine / Fleet | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` (`selectedFleetHarnessId`) | Right fleet inspector wing |
| `btn-toggle-fleet-inspector` | `index.html:627` | Engine / Fleet | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | Collapse/expand fleet inspector |
| `fleet-inspector-body` | `index.html:632` | Engine / Fleet | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` | Fleet inspector collapsible body |
| `btn-fleet-approve` | `index.html:635` | Engine / Fleet | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` (`gateState`) | Approve selected fleet harness |
| `btn-fleet-reject` | `index.html:636` | Engine / Fleet | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` (`gateState`) | Reject/block selected fleet harness |
| `btn-fleet-pause` | `index.html:637` | Engine / Fleet | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` (`holoStatus`) | Pause selected fleet harness |
| `btn-fleet-dispatch` | `index.html:638` | Engine / Fleet | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` (`sampleTask`) | Dispatch selected fleet harness |
| `panel-overview` | `index.html:648` | Engine / Overview | `web/src/stations/engine/overview/EngineOverviewView.tsx` | `web/src/data/engine.ts` | Engine Command Overview panel |
| `overview-bridge-pill` | `index.html:656` | Engine / Overview | `web/src/stations/engine/overview/EngineOverviewView.tsx` | `web/src/data/savant.ts` | Control plane status badge |
| `overview-bridge-text` | `index.html:658` | Engine / Overview | `web/src/stations/engine/overview/EngineOverviewView.tsx` | `web/src/data/savant.ts` | Bridge status label |
| `overview-workstreams` | `index.html:665` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewWorkstreams.tsx` | `web/src/data/savant.ts` (`workspaces`) | Bento Panel A: Active workstreams |
| `overview-topology-meta` | `index.html:669` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewWorkstreams.tsx` | `web/src/data/savant.ts` | Workstreams subtitle |
| `overview-topology-badge` | `index.html:672` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewWorkstreams.tsx` | `web/src/data/savant.ts` | Synced/mode badge |
| `btn-overview-retry` | `index.html:673` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewWorkstreams.tsx` | `web/src/hooks/useSavantSnapshot.ts` | Hidden retry snapshot button |
| `overview-topology-strip` | `index.html:714` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewWorkstreams.tsx` | `web/src/data/savant.ts` (`workspaces`) | Mini topology cards strip |
| `overview-topology-note` | `index.html:715` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewWorkstreams.tsx` | `web/src/data/savant.ts` | Hidden topology action note |
| `overview-status-queue` | `index.html:719` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewStatusQueue.tsx` | `web/src/data/savant.ts` (`summary`, `tasks`) | Bento Panel B: KPI strip + attention queue |
| `kpi-val-workspaces` | `index.html:727` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewStatusQueue.tsx` | `web/src/data/savant.ts` (`summary.workspaces_total`) | Workspaces KPI value |
| `kpi-sub-workspaces` | `index.html:728` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewStatusQueue.tsx` | `web/src/data/savant.ts` (`summary.workspaces_open`) | Open workspaces sublabel |
| `kpi-badge-workspaces` | `index.html:729` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewStatusQueue.tsx` | `web/src/data/savant.ts` | SR-only status badge |
| `kpi-val-tasks` | `index.html:733` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewStatusQueue.tsx` | `web/src/data/savant.ts` (`summary.tasks_total`) | Tasks KPI value |
| `kpi-sub-tasks` | `index.html:734` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewStatusQueue.tsx` | `web/src/data/savant.ts` | Active tasks sublabel |
| `kpi-badge-tasks` | `index.html:735` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewStatusQueue.tsx` | `web/src/data/savant.ts` | SR-only status badge |
| `kpi-val-edges` | `index.html:739` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewStatusQueue.tsx` | `web/src/data/savant.ts` (`summary.dependency_edges`) | Edges KPI value |
| `kpi-sub-edges` | `index.html:740` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewStatusQueue.tsx` | `web/src/data/savant.ts` | DAG links sublabel |
| `kpi-badge-edges` | `index.html:741` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewStatusQueue.tsx` | `web/src/data/savant.ts` | SR-only status badge |
| `kpi-val-harnesses` | `index.html:745` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewStatusQueue.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE.length`) | Harnesses KPI value |
| `overview-run-stream` | `index.html:793` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewRunStream.tsx` | `web/src/data/engine.ts` (`OVERVIEW_SAMPLE_RUNS`) | Bento Panel C: Comm stream |
| `overview-harness-matrix` | `index.html:852` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewHarnessMatrix.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) | Bento Panel D: Harness utilization matrix |
| `overview-schedule` | `index.html:869` | Engine / Overview | `web/src/stations/engine/overview/parts/OverviewSchedule.tsx` | `web/src/data/engine.ts` (`OVERVIEW_SAMPLE_SCHEDULE`) | Bento Panel E: Upcoming schedule |
| `panel-knowledge` | `index.html:914` | Knowledge | `web/src/stations/knowledge/KnowledgeStation.tsx` | `web/src/data/knowledge.ts` | Knowledge Obsidian-style 3-pane station |
| `knowledge-sidebar` | `index.html:917` | Knowledge | `web/src/stations/knowledge/parts/KnowledgeSidebar.tsx` | `web/src/data/knowledge.ts` | Left vault file tree sidebar |
| `knowledge-search-input` | `index.html:922` | Knowledge | `web/src/stations/knowledge/parts/KnowledgeSidebar.tsx` | `web/src/data/knowledge.ts` (`knowledgeQuery`) | Filter knowledge notes input |
| `knowledge-list` | `index.html:923` | Knowledge | `web/src/stations/knowledge/parts/KnowledgeSidebar.tsx` | `web/src/data/knowledge.ts` (`KNOWLEDGE_DOCS`) | Vault folder tree container |
| `knowledge-savant-toggle` | `index.html:970` | Knowledge | `web/src/stations/knowledge/parts/KnowledgeSidebar.tsx` | `web/src/data/knowledge.ts` (`SAVANT_STRIP_IDS`) | Savant folder toggle button |
| `knowledge-savant-strip` | `index.html:975` | Knowledge | `web/src/stations/knowledge/parts/KnowledgeSidebar.tsx` | `web/src/data/knowledge.ts` (`SAVANT_STRIP_IDS`) | Savant notes tree folder |
| `knowledge-reader` | `index.html:980` | Knowledge | `web/src/stations/knowledge/parts/KnowledgeReader.tsx` | `web/src/data/knowledge.ts` (`knowledgeDocId`) | Center note reader pane |
| `knowledge-breadcrumb` | `index.html:985` | Knowledge | `web/src/stations/knowledge/parts/KnowledgeReader.tsx` | `web/src/data/knowledge.ts` (`doc.typeLabel`, `doc.title`) | Vault breadcrumb path |
| `knowledge-article-body` | `index.html:986` | Knowledge | `web/src/stations/knowledge/parts/KnowledgeReader.tsx` | `web/src/data/knowledge.ts` (`doc.sections`) | Rendered note prose & sections |
| `knowledge-olympus-window` | `index.html:990` | Knowledge | `web/src/stations/knowledge/parts/KnowledgeOlympusRail.tsx` | `web/src/data/knowledge.ts` | Right Graph/Outline/Properties inspector |
| `olympus-stage-title` | `index.html:999` | Knowledge | `web/src/stations/knowledge/parts/KnowledgeOlympusRail.tsx` | `web/src/data/knowledge.ts` (`knowledgePane`) | Active right-rail tab heading |
| `knowledge-graph-canvas` | `index.html:1002` | Knowledge | `web/src/stations/knowledge/parts/KnowledgeGraph.tsx` | `web/src/data/knowledge.ts` (`doc.links`) | Interactive SVG knowledge graph |
| `knowledge-backlinks` | `index.html:1005` | Knowledge | `web/src/stations/knowledge/parts/KnowledgeGraph.tsx` | `web/src/data/knowledge.ts` (`doc.links`) | Backlinks chip list |
| `knowledge-outline` | `index.html:1009` | Knowledge | `web/src/stations/knowledge/parts/KnowledgeOlympusRail.tsx` | `web/src/data/knowledge.ts` (`doc.sections`) | Note headings outline |
| `knowledge-properties` | `index.html:1012` | Knowledge | `web/src/stations/knowledge/parts/KnowledgeOlympusRail.tsx` | `web/src/data/knowledge.ts` (`doc.authority`, `doc.tags`) | Note properties dl |
| `knowledge-status-text` | `index.html:1018` | Knowledge | `web/src/stations/knowledge/KnowledgeStation.tsx` | `web/src/data/knowledge.ts` | Bottom vault status bar |
| `panel-system` | `index.html:1022` | Engine / System | `web/src/stations/engine/system/EngineSystemView.tsx` | `web/src/data/engine.ts` | Engine System panel |
| `system-rig` | `index.html:1026` | Engine / System | `web/src/stations/engine/system/parts/SystemRigCard.tsx` | `web/src/data/engine.ts` (`RIG`) | Rig thedon card |
| `system-rig-details` | `index.html:1026` | Engine / System | `web/src/stations/engine/system/parts/SystemRigCard.tsx` | `web/src/data/engine.ts` (`RIG`) | Rig specs, CPU/GPU/RAM bars & 24h SVG chart |
| `system-runtimes` | `index.html:1027` | Engine / System | `web/src/stations/engine/system/parts/SystemRuntimesCard.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) | Runtimes table card |
| `system-runtime-rows` | `index.html:1027` | Engine / System | `web/src/stations/engine/system/parts/SystemRuntimesCard.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) | Runtimes tbody |
| `system-security-posture` | `index.html:1028` | Engine / System | `web/src/stations/engine/system/parts/SystemSecurityCard.tsx` | `web/src/data/engine.ts` | Security & access posture checklist |
| `system-optics-studio` | `index.html:1029` | Engine / System | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` | Appearance switches card |
| `sys-switch-earth-backdrop` | `index.html:1036` | Engine / System | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` (`earthBackdrop`) | Earth behind tabs switch |
| `sys-switch-motion` | `index.html:1046` | Engine / System | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` (`reducedMotion`) | Reduced motion switch (shared with Settings) |
| `sys-switch-contrast` | `index.html:1056` | Engine / System | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` (`highContrast`) | High contrast switch |
| `sys-switch-transparency` | `index.html:1066` | Engine / System | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` (`reduceTransparency`) | Reduce transparency switch (shared with Settings) |
| `system-storage` | `index.html:1073` | Engine / System | `web/src/stations/engine/system/parts/SystemStorageCard.tsx` | `web/src/data/knowledge.ts` (`KNOWLEDGE_SNAPSHOT_DATE`) | Storage & sync facts card |
| `system-snapshot-date` | `index.html:1073` | Engine / System | `web/src/stations/engine/system/parts/SystemStorageCard.tsx` | `web/src/data/knowledge.ts` (`KNOWLEDGE_SNAPSHOT_DATE`) | Snapshot date dd |
| `system-knowledge-count` | `index.html:1073` | Engine / System | `web/src/stations/engine/system/parts/SystemStorageCard.tsx` | `web/src/data/knowledge.ts` (`KNOWLEDGE_DOCS.length`) | Knowledge notes count dd |
| `prism-dock-wrap` | `index.html:1081` | Shell / EngineChrome | `web/src/shell/EngineChrome.tsx` | `web/src/shell/useStation.ts` | Left Engine sector vertical rail wrapper |
| `prism-dock` | `index.html:1082` | Shell / EngineChrome | `web/src/shell/EngineChrome.tsx` | `web/src/data/shell.ts` (`ENGINE_TAB_ORDER`) | Vertical Engine sector tablist |
| `tab-btn-orbital` | `index.html:1083` | Shell / EngineChrome | `web/src/shell/EngineChrome.tsx` | `web/src/data/shell.ts` (`ENGINE_TAB_ORDER`) | Prism dock button for `orbital` |
| `tab-btn-pipelines` | `index.html:1084` | Shell / EngineChrome | `web/src/shell/EngineChrome.tsx` | `web/src/data/shell.ts` (`ENGINE_TAB_ORDER`) | Prism dock button for `pipelines` |
| `tab-btn-fleet` | `index.html:1085` | Shell / EngineChrome | `web/src/shell/EngineChrome.tsx` | `web/src/data/shell.ts` (`ENGINE_TAB_ORDER`) | Prism dock button for `fleet` |
| `tab-btn-overview` | `index.html:1086` | Shell / EngineChrome | `web/src/shell/EngineChrome.tsx` | `web/src/data/shell.ts` (`ENGINE_TAB_ORDER`) | Prism dock button for `overview` |
| `tab-btn-system` | `index.html:1087` | Shell / EngineChrome | `web/src/shell/EngineChrome.tsx` | `web/src/data/shell.ts` (`ENGINE_TAB_ORDER`) | Prism dock button for `system` |
| `engine-statusbar` | `index.html:1092` | Shell / EngineChrome | `web/src/shell/EngineChrome.tsx` | `web/src/data/engine.ts` | Bottom Engine telemetry bar |
| `status-active` | `index.html:1093` | Shell / EngineChrome | `web/src/shell/EngineChrome.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) | Active runs count |
| `status-queue` | `index.html:1093` | Shell / EngineChrome | `web/src/shell/EngineChrome.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) | Total queue count |
| `status-spend` | `index.html:1093` | Shell / EngineChrome | `web/src/shell/EngineChrome.tsx` | `web/src/data/engine.ts` (`sampleSpend`) | Sample spend readout |
| `status-harnesses` | `index.html:1093` | Shell / EngineChrome | `web/src/shell/EngineChrome.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) | Harnesses mapped count |
| `engine-status-clock` | `index.html:1093` | Shell / EngineChrome | `web/src/shell/EngineChrome.tsx` | `web/src/shell/EngineChrome.tsx` (local clock) | 24h HH:MM:SS Engine clock |
| `veta-bulk-bar` | `index.html:1096` | Shell / Batch | `web/src/shell/BulkBar.tsx` | `web/src/hooks/useBatchSelection.ts` | Floating multi-select bulk actions bar |
| `veta-toast-region` | `index.html:1097` | Shell / Batch | `web/src/shell/ToastRegion.tsx` | `web/src/hooks/useBatchSelection.ts` | Undoable action toast live region |
| `engine-back` | `index.html:1099` | Shell / EngineChrome | `web/src/shell/EngineChrome.tsx` | `web/src/shell/useStation.ts` (`previousStation`) | Top-left Engine exit button (`Esc`) |
| `engine-back-label` | `index.html:1103` | Shell / EngineChrome | `web/src/shell/EngineChrome.tsx` | `web/src/shell/useStation.ts` (`previousStation`) | Previous Apple station name inside Back button |
| `veta-dock` | `index.html:1107` | Shell / Dock | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) | Bottom-center macOS Dock with magnification |
| `domain-btn-life` | `index.html:1108` | Shell / Dock | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) | Dock icon button for `life` |
| `domain-btn-school` | `index.html:1112` | Shell / Dock | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) | Dock icon button for `school` |
| `domain-btn-fitness` | `index.html:1116` | Shell / Dock | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) | Dock icon button for `fitness` |
| `domain-btn-money` | `index.html:1120` | Shell / Dock | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) | Dock icon button for `money` |
| `domain-btn-knowledge` | `index.html:1124` | Shell / Dock | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) | Dock icon button for `knowledge` |
| `domain-btn-engine` | `index.html:1128` | Shell / Dock | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) | Dock icon button for `engine` |
| `domain-btn-settings` | `index.html:1132` | Shell / Dock | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) | Dock icon button for `settings` |
| `veta-spotlight` | `index.html:1138` | Shell / Spotlight | `web/src/shell/Spotlight.tsx` | `web/src/data/athena.ts` (`ASKS`) | `Cmd+Space` quick Athena prompt dialog |
| `veta-spotlight-form` | `index.html:1139` | Shell / Spotlight | `web/src/shell/Spotlight.tsx` | `web/src/hooks/useAthena.ts` | Spotlight prompt submit form |
| `veta-spotlight-input` | `index.html:1144` | Shell / Spotlight | `web/src/shell/Spotlight.tsx` | `web/src/hooks/useAthena.ts` | Spotlight text input |
| `veta-spotlight-results` | `index.html:1146` | Shell / Spotlight | `web/src/shell/Spotlight.tsx` | `web/src/data/athena.ts` (`ASKS`) | Station-contextual suggested asks listbox |
| `veta-spotlight-empty` | `index.html:1147` | Shell / Spotlight | `web/src/shell/Spotlight.tsx` | `web/src/shell/Spotlight.tsx` | Empty submit note |
| `veta-spotlight-error` | `index.html:1148` | Shell / Spotlight | `web/src/shell/Spotlight.tsx` | `web/src/shell/Spotlight.tsx` | Error state note |
| `veta-ai-drawer` | `index.html:1152` | Shell / Athena | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` | Slide-over Athena Copilot drawer |
| `veta-ai-living-sprite` | `index.html:1154` | Shell / Athena | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` | Athena sprite/orb stage |
| `veta-ai-context-pill` | `index.html:1162` | Shell / Athena | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` | Active station pill in drawer header |
| `veta-ai-close-btn` | `index.html:1163` | Shell / Athena | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` | Close Athena drawer button |
| `veta-ai-chips` | `index.html:1165` | Shell / Athena | `web/src/shell/AthenaDrawer.tsx` | `web/src/data/athena.ts` (`PILLAR_CHIPS`) | Contextual prompt chip buttons |
| `veta-ai-messages` | `index.html:1166` | Shell / Athena | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` (`history`) | Athena chat log |
| `veta-ai-form` | `index.html:1167` | Shell / Athena | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` | Athena chat form |
| `veta-ai-input` | `index.html:1168` | Shell / Athena | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` | Athena chat text input |
| `veta-ai-send` | `index.html:1169` | Shell / Athena | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` | Athena chat send button |
| `veta-ai-popup` | `index.html:1173` | Shell / Athena | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` (`lastUndoEntry`) | Floating AI Action mutation toast with Undo |
| `veta-ai-popup-summary` | `index.html:1175` | Shell / Athena | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` | Mutation summary text |
| `veta-ai-undo-btn` | `index.html:1177` | Shell / Athena | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` (`undoLastMutation`) | Undo last Athena mutation button |
| `veta-ai-popup-dismiss` | `index.html:1178` | Shell / Athena | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` | Dismiss AI Action popup button |
| `command-palette` | `index.html:1183` | Shell / CommandPalette | `web/src/shell/CommandPalette.tsx` | `web/src/hooks/useCommandPalette.ts` | `Cmd+K` `<dialog>` modal |
| `command-palette-label` | `index.html:1190` | Shell / CommandPalette | `web/src/shell/CommandPalette.tsx` | `web/src/shell/CommandPalette.tsx` | SR-only label for input |
| `command-palette-input` | `index.html:1191` | Shell / CommandPalette | `web/src/shell/CommandPalette.tsx` | `web/src/hooks/useCommandPalette.ts` | Command search input |
| `command-palette-close` | `index.html:1192` | Shell / CommandPalette | `web/src/shell/CommandPalette.tsx` | `web/src/hooks/useCommandPalette.ts` | `Esc` close button |
| `cmd-scope-banner` | `index.html:1196` | Shell / CommandPalette | `web/src/shell/CommandPalette.tsx` | `web/src/hooks/useBatchSelection.ts` | Batch-selection scope banner |
| `command-palette-results` | `index.html:1197` | Shell / CommandPalette | `web/src/shell/CommandPalette.tsx` | `web/src/hooks/useCommandPalette.ts` | Command results listbox |
| `command-palette-empty` | `index.html:1198` | Shell / CommandPalette | `web/src/shell/CommandPalette.tsx` | `web/src/hooks/useCommandPalette.ts` | Empty command results message |

### 4B. `gallery.html` DOM IDs (26 Unique IDs)

| DOM `id` | `gallery.html:line` | Scope | Target React Component | Target Data / Token | Purpose |
|---|---|---|---|---|---|
| `layers` | `gallery.html:81` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/tokens/apple.css`, `hud.css` | Two-layer comparison section (Apple Dark vs Engine HUD) |
| `button` | `gallery.html:98` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/components/Button.tsx` | Button 6-state showcase |
| `menubar` | `gallery.html:111` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/shell/MenuBar.tsx` | Menu bar showcase stage |
| `dock` | `gallery.html:133` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/shell/Dock.tsx` | Dock 7-state showcase |
| `spotlight` | `gallery.html:152` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/shell/Spotlight.tsx` | Spotlight 5-state showcase |
| `athena-panel` | `gallery.html:175` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/shell/AthenaDrawer.tsx` | Athena panel 5-state showcase |
| `glass-window` | `gallery.html:189` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/components/GlassSurface.tsx` | Glass window states |
| `card` | `gallery.html:206` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/components/Card.tsx` | Chamfered card 6-state showcase |
| `list-row` | `gallery.html:218` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/components/ListRow.tsx` | List row 5-state showcase |
| `status-chip` | `gallery.html:230` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/components/StatusChip.tsx` | 4-cue status chip showcase |
| `selection` | `gallery.html:241` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/components/Card.tsx` | Selection outline showcase |
| `metric-tile` | `gallery.html:250` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/components/Card.tsx` | Metric tile 5-state showcase |
| `task-card` | `gallery.html:262` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/components/Card.tsx` | Task card 5-state showcase |
| `athena-drawer` | `gallery.html:282` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/shell/AthenaDrawer.tsx` | Athena drawer + sprite states |
| `chat-bar` | `gallery.html:308` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/shell/AthenaDrawer.tsx` | Chat bar input states |
| `thinking-orb` | `gallery.html:327` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/components/HarnessOrb.tsx` | Thinking orb Idle/Thinking/Error |
| `layout-engine` | `gallery.html:337` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/styles/layout.css` | Dense CSS grid + Gridstack demo |
| `gallery-gridstack` | `gallery.html:346` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/styles/layout.css` | GridStack 12-col demo container |
| `charts` | `gallery.html:353` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/components/Chart.tsx` | Charts section |
| `chart-line` | `gallery.html:357` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/components/Chart.tsx` | uPlot line chart demo |
| `chart-area` | `gallery.html:358` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/components/Chart.tsx` | uPlot area chart demo |
| `chart-bar` | `gallery.html:359` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/components/Chart.tsx` | SVG bar chart demo |
| `chart-bullet` | `gallery.html:360` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/components/Chart.tsx` | SVG bullet chart demo |
| `chart-heat` | `gallery.html:361` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/components/Chart.tsx` | SVG heatmap demo |
| `chart-rings` | `gallery.html:362` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/components/Chart.tsx` | SVG activity rings demo |
| `harness-orbs` | `gallery.html:366` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/components/HarnessOrb.tsx` | Harness orbs section |
| `orb-gallery` | `gallery.html:374` | Gallery | `web/src/gallery/GalleryPage.tsx` | `web/src/data/engine.ts` (`HARNESS_SPECS`) | Mounted 9-harness x 4-state sprite grid |

### 4C. JS-Created & Dynamically Generated IDs

| DOM `id` or Template Pattern | Source (`file:line`) | Concrete Enumerated IDs | Target React Component | Target Data / Hook |
|---|---|---|---|---|
| `veta-liquid-glass` | `js/liquid-glass.js:7,19,27` | `veta-liquid-glass` (`FILTER_ID`) | `web/src/components/GlassSurface.tsx` | `web/src/hooks/useOptics.ts` |
| `school-search` | `js/domains.js:1916,1924` | `school-search` | `web/src/stations/school/parts/SchoolToolbar.tsx` | `web/src/data/school.ts` (`schoolQuery`) |
| `school-add` | `js/domains.js:1935` | `school-add` | `web/src/stations/school/parts/SchoolToolbar.tsx` | `web/src/data/school.ts` (`schoolDueItems`) |
| `school-ql-title` | `js/r18-school-quicklook.js:46,49` | `school-ql-title` | `web/src/components/QuickLook.tsx` | `web/src/data/school.ts` |
| `fitness-body-hud-svg` | `js/domains.js:2112` | `fitness-body-hud-svg` | `web/src/stations/fitness/parts/FitnessBodyScanSvg.tsx` | `web/src/data/fitness.ts` (`fitdaysMetrics`) |
| `fitness-scanlines` | `js/domains.js:2127` | `fitness-scanlines` (SVG `<pattern>`) | `web/src/stations/fitness/parts/FitnessBodyScanSvg.tsx` | `web/src/data/fitness.ts` |
| `fitness-body-clip` | `js/domains.js:2137` | `fitness-body-clip` (SVG `<clipPath>`) | `web/src/stations/fitness/parts/FitnessBodyScanSvg.tsx` | `web/src/data/fitness.ts` |
| `fitness-connectors` | `js/domains.js:2262` | `fitness-connectors` | `web/src/stations/fitness/parts/FitnessHistoryCard.tsx` | `web/src/data/fitness.ts` (`DEMO_FITNESS_HISTORY`) |
| `money-equity-svg` *(not attached in live DOM — `mountLine` runs before SVG draw)* | `js/domains.js:1402,2891` | `money-equity-svg` *(absent in React)* | `web/src/stations/money/parts/MoneyPaperPane.tsx` | `web/src/data/money.ts` (`MONEY_EQUITY_SERIES`) |
| `pipeline-svg-viewport` | `js/pipelines.js:897,1399` | `pipeline-svg-viewport` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`viewport`) |
| `veta-ai-mascot-img` | `js/assistant.js:263` | `veta-ai-mascot-img` (fallback rebuild) | `web/src/shell/AthenaDrawer.tsx` | `web/src/data/athena.ts` |
| `command-palette`, `veta-ai-*`, `veta-bulk-bar`, `veta-toast-region` | `js/tabs.js:1398`, `js/assistant.js:237-428`, `js/batch.js:146,161` | Same IDs as `index.html` (defensive fallback creation) | `web/src/shell/{CommandPalette,AthenaDrawer,BulkBar,ToastRegion}.tsx` | `web/src/hooks/*` |
| `el.id.replace(/^inspector-/, 'fleet-insp-')` | `js/shell.js:2061` (and `#${prefix}${id.slice('inspector-'.length)}` at `:1550`) | `fleet-insp-state-notice`, `fleet-insp-orb-wrap`, `fleet-insp-name`, `fleet-insp-role`, `fleet-insp-gate-badge`, `fleet-insp-model`, `fleet-insp-location`, `fleet-insp-latency`, `fleet-insp-repair-count`, `fleet-insp-verifier`, `fleet-insp-workspace-mode`, `fleet-insp-context-value`, `fleet-insp-context-fill` | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` (`selectedFleetHarnessId`) |
| `veta-bg-${id}`, `veta-shine-${id}`, `veta-rim-${id}` | `js/nav.js:368-391` | `veta-bg-life`..`settings`, `veta-shine-life`..`settings`, `veta-rim-life`..`settings`, plus `veta-life-wall`, `veta-life-door`, `veta-sch-cap`, `veta-sch-base`, `veta-fit-r1..3`, `veta-mon-area`, `veta-kn-l`, `veta-kn-r`, `veta-eng-orb`, `veta-eng-ring`, `veta-set-gear`, `veta-set-well` | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) |

### 4D. JS-Queried IDs (`getElementById`, `querySelector('#...')`, `querySelectorAll('#...')`, `closest('#...')`)

Every literal and template ID queried in `js/*.js` is listed below. Items present in `index.html` or created in JS map directly; legacy defensive queries (`if (el)`) from prior shell revisions are explicitly flagged so R3–R5 engineers can cleanly remove or alias them.

| Queried ID / Expression | Method(s) | Source (`file:line`) | Status in Old App | Target React Component | Target Data / Hook |
|---|---|---|---|---|---|
| `FILTER_ID` | `getElementById` (dynamic) | `js/liquid-glass.js:19` | Dynamic constant (`veta-liquid-glass`) | `web/src/components/GlassSurface.tsx` | `web/src/hooks/useOptics.ts` |
| ``#${prefix}${id.slice('inspector-'.length)}`` | `querySelector` (dynamic) | `js/shell.js:1549-1568` | Dynamic inspector slot (`inspector-*` / `fleet-insp-*`; all 20 legacy defensive slots also enumerated below) | `web/src/stations/engine/map/parts/HarnessInspector.tsx`, `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` |
| ``panel-${domain}`` | `getElementById` (dynamic) | `js/tabs.js:1142` | Dynamic panel ID (`panel-life`, `panel-school`, `panel-fitness`, `panel-money`, `panel-knowledge`, `panel-settings`, `panel-orbital`, `panel-pipelines`, `panel-fleet`, `panel-overview`, `panel-system`) | `web/src/shell/ViewportShell.tsx` | `web/src/shell/useStation.ts` |
| ``panel-${id}`` | `getElementById` (dynamic) | `js/r18-engine-panels.js:20`, `js/r18-engine-panels.js:26` | Dynamic panel ID (`panel-life`, `panel-school`, `panel-fitness`, `panel-money`, `panel-knowledge`, `panel-settings`, `panel-orbital`, `panel-pipelines`, `panel-fleet`, `panel-overview`, `panel-system`) | `web/src/shell/ViewportShell.tsx` | `web/src/shell/useStation.ts` |
| `apple-wallpaper` | `getElementById`, `querySelectorAll` | `js/nav.js:169`, `js/tabs.js:1015`, `js/wallpaper.js:31` | Defined in `index.html` | `web/src/shell/Wallpaper.tsx` | `web/src/data/shell.ts` (`STATION_WALLPAPERS`) |
| `btn-fleet-to-orbital` | `getElementById` | `js/tabs.js:2105` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/fleet/EngineFleetView.tsx` | `web/src/shell/useStation.ts` |
| `btn-focus-unmapped` | `getElementById` | `js/shell.js:1971` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/map/EngineMapView.tsx` | `web/src/data/engine.ts` |
| `btn-fringe-mode` | `getElementById` | `js/shell.js:789`, `js/shell.js:1120` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` |
| `btn-glass-mode` | `getElementById` | `js/shell.js:745`, `js/shell.js:1117` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` |
| `btn-globe-zoom-in` | `getElementById` | `js/shell.js:1943` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/map/parts/EarthStage.tsx` | `js/earth.js` |
| `btn-globe-zoom-out` | `getElementById` | `js/shell.js:1950` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/map/parts/EarthStage.tsx` | `js/earth.js` |
| `btn-high-contrast` | `getElementById` | `js/shell.js:941`, `js/shell.js:1178` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` |
| `btn-orbital-to-fleet` | `getElementById` | `js/shell.js:1992` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/shell/useStation.ts` |
| `btn-orbital-to-pipelines` | `getElementById` | `js/shell.js:2003` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/shell/useStation.ts` |
| `btn-overlay-demo` | `getElementById` | `js/pipelines.js:2097` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`mode`) |
| `btn-overlay-retry` | `getElementById` | `js/pipelines.js:2094` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/hooks/useSavantSnapshot.ts` |
| `btn-overview-cmd` | `getElementById` | `js/tabs.js:2448` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/overview/EngineOverviewView.tsx` | `web/src/hooks/useCommandPalette.ts` |
| `btn-overview-orbital` | `getElementById` | `js/tabs.js:2442` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/overview/EngineOverviewView.tsx` | `web/src/shell/useStation.ts` |
| `btn-overview-pipelines` | `getElementById` | `js/tabs.js:2445` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/overview/EngineOverviewView.tsx` | `web/src/shell/useStation.ts` |
| `btn-pipeline-approve` | `getElementById` | `js/pipelines.js:2159` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.gateState`) |
| `btn-pipeline-reassign` | `getElementById` | `js/pipelines.js:2164` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.harness`) |
| `btn-pipeline-refresh` | `getElementById` | `js/pipelines.js:2091` | Defined in `index.html` | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/hooks/useSavantSnapshot.ts` |
| `btn-pipeline-scope` | `getElementById` | `js/pipelines.js:1239`, `js/pipelines.js:1928`, `js/pipelines.js:2130` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`unlinkedExpanded`) |
| `btn-pipeline-ws-reset` | `getElementById` | `js/pipelines.js:2109` | Defined in `index.html` | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` |
| `btn-recheck-health` | `getElementById` | `js/tabs.js:3334` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/EngineSystemView.tsx` | `web/src/hooks/useOptics.ts` |
| `btn-reduced-motion` | `getElementById` | `js/shell.js:923`, `js/shell.js:1173` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` |
| `btn-sky-mode` | `getElementById` | `js/shell.js:847`, `js/shell.js:1126` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` |
| `btn-theme-toggle` | `getElementById` | `js/shell.js:881`, `js/shell.js:1153` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` |
| `btn-tilt-mode` | `getElementById` | `js/shell.js:818`, `js/shell.js:1123` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` |
| `btn-toggle-fleet-inspector` | `getElementById` | `js/tabs.js:460`, `js/tabs.js:2091` | Defined in `index.html` | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` |
| `btn-toggle-inspector` | `getElementById` | `js/shell.js:1701`, `js/tabs.js:446` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/stations/engine/map/parts/HarnessInspector.tsx` |
| `btn-toggle-pipeline-inspector` | `getElementById` | `js/pipelines.js:2137`, `js/pipelines.js:2271`, `js/tabs.js:453` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` |
| `btn-toggle-unlinked` | `getElementById` | `js/pipelines.js:1120`, `js/pipelines.js:2123` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`unlinkedExpanded`) |
| `btn-topbar-inspector` | `getElementById` | `js/tabs.js:475`, `js/tabs.js:870`, `js/tabs.js:1325` | Legacy defensive query (not in current HTML) | `web/src/shell/MenuBar.tsx` | `web/src/shell/useStation.ts` |
| `btn-topbar-settings` | `getElementById` | `js/tabs.js:1186` | Legacy defensive query (not in current HTML) | `web/src/shell/MenuBar.tsx` | `web/src/shell/useStation.ts` |
| `btn-veta-ai` | `closest` | `js/assistant.js:997` | Legacy defensive query (not in current HTML) | `web/src/shell/MenuBar.tsx` | `web/src/hooks/useAthena.ts` |
| `btn-veta-ai-toggle` | `getElementById` | `js/tabs.js:1177` | Defined in `index.html` | `web/src/shell/MenuBar.tsx` | `web/src/hooks/useAthena.ts` |
| `btn-workspace-picker` | `getElementById` | `js/pipelines.js:1867`, `js/pipelines.js:2077`, `js/pipelines.js:2084` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`selectedWorkspaceId`) |
| `btnId` | `getElementById` (dynamic) | `js/shell.js:2021`, `js/tabs.js:2125` | Parameterized helper (`harness-dock`, `harness-inspector`, `btn-toggle-dock`, `btn-toggle-inspector`, `btn-orbital-*`, `btn-fleet-*`, `kpi-val-*`, `kpi-sub-*`, `kpi-badge-*`, `btn-globe-*`, `panel-life`..`panel-settings`) | `web/src/stations/engine/*`, `web/src/shell/StationWindow.tsx` | `web/src/data/engine.ts`, `web/src/data/savant.ts` |
| `buttonId` | `getElementById` (dynamic) | `js/shell.js:1189` | Parameterized helper (`harness-dock`, `harness-inspector`, `btn-toggle-dock`, `btn-toggle-inspector`, `btn-orbital-*`, `btn-fleet-*`, `kpi-val-*`, `kpi-sub-*`, `kpi-badge-*`, `btn-globe-*`, `panel-life`..`panel-settings`) | `web/src/stations/engine/*`, `web/src/shell/StationWindow.tsx` | `web/src/data/engine.ts`, `web/src/data/savant.ts` |
| `cmd-scope-banner` | `getElementById` | `js/tabs.js:1402` | Defined in `index.html` | `web/src/shell/CommandPalette.tsx` | `web/src/hooks/useBatchSelection.ts` |
| `command-palette` | `getElementById` | `js/tabs.js:1347`, `js/tabs.js:1356`, `js/tabs.js:1721`, `js/tabs.js:1738`, `js/tabs.js:1751` | Defined in `index.html` | `web/src/shell/CommandPalette.tsx` | `web/src/hooks/useCommandPalette.ts` |
| `command-palette-close` | `getElementById` | `js/tabs.js:1750` | Defined in `index.html` | `web/src/shell/CommandPalette.tsx` | `web/src/hooks/useCommandPalette.ts` |
| `command-palette-empty` | `getElementById` | `js/tabs.js:1667` | Defined in `index.html` | `web/src/shell/CommandPalette.tsx` | `web/src/hooks/useCommandPalette.ts` |
| `command-palette-input` | `getElementById` | `js/tabs.js:1668`, `js/tabs.js:1722`, `js/tabs.js:1752` | Defined in `index.html` | `web/src/shell/CommandPalette.tsx` | `web/src/hooks/useCommandPalette.ts` |
| `command-palette-results` | `getElementById` | `js/tabs.js:1666` | Defined in `index.html` | `web/src/shell/CommandPalette.tsx` | `web/src/hooks/useCommandPalette.ts` |
| `command-palette-trigger` | `getElementById` | `js/tabs.js:1748` | Defined in `index.html` | `web/src/shell/MenuBar.tsx` | `web/src/hooks/useCommandPalette.ts` |
| `data-provenance-pill` | `getElementById` | `js/tabs.js:513` | Legacy defensive query (not in current HTML) | `web/src/shell/MenuBar.tsx` | `web/src/shell/useStation.ts` |
| `dock-clear-filter` | `getElementById` | `js/shell.js:1726` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/data/engine.ts` (`filterText`) |
| `dock-count` | `getElementById` | `js/shell.js:1430` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE.length`) |
| `dock-empty` | `getElementById` | `js/shell.js:1429` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/data/engine.ts` (`filterText`) |
| `dock-fan` | `getElementById` | `js/shell.js:997` | Legacy defensive query (not in current HTML) | `web/src/shell/EngineChrome.tsx` | `web/src/shell/useStation.ts` |
| `dock-lens` | `getElementById` | `js/shell.js:996` | Legacy defensive query (not in current HTML) | `web/src/shell/EngineChrome.tsx` | `web/src/shell/useStation.ts` |
| `dock-scroll-area` | `getElementById` | `js/shell.js:1236`, `js/shell.js:2051` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/stations/engine/map/parts/HarnessDock.tsx` |
| `dock-scroll-fade` | `getElementById` | `js/shell.js:1238` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/stations/engine/map/parts/HarnessDock.tsx` |
| `earth-fallback` | `getElementById` | `js/earth.js:388` | Defined in `index.html` | `web/src/stations/engine/map/parts/EarthStage.tsx` | `js/earth.js` (`simulateWebGLFallback`) |
| `earth-fallback-pins` | `getElementById` | `js/earth.js:389`, `js/shell.js:1286`, `js/shell.js:1375` | Defined in `index.html` | `web/src/stations/engine/map/parts/EarthStage.tsx` | `js/earth.js` (protected contract) |
| `earth-markers-layer` | `getElementById` | `js/earth.js:387`, `js/shell.js:1270`, `js/shell.js:1301`, `js/shell.js:1374`, `js/tabs.js:607` (+1 more) | Defined in `index.html` | `web/src/stations/engine/map/parts/EarthStage.tsx` | `js/earth.js` (protected contract) |
| `earth-stage` | `getElementById` | `js/earth.js:385`, `js/tabs.js:621` | Defined in `index.html` | `web/src/stations/engine/map/parts/EarthStage.tsx` | `js/earth.js` (protected contract) |
| `earth-webgl-canvas` | `getElementById` | `js/earth.js:386` | Defined in `index.html` | `web/src/stations/engine/map/parts/EarthStage.tsx` | `js/earth.js` (protected contract) |
| `engine-back` | `getElementById` | `js/nav.js:153`, `js/nav.js:606` | Defined in `index.html` | `web/src/shell/EngineChrome.tsx` | `web/src/shell/useStation.ts` (`previousStation`) |
| `engine-back-label` | `getElementById` | `js/nav.js:152` | Defined in `index.html` | `web/src/shell/EngineChrome.tsx` | `web/src/shell/useStation.ts` (`previousStation`) |
| `engine-status-clock` | `getElementById` | `js/shell.js:2131` | Defined in `index.html` | `web/src/shell/EngineChrome.tsx` | `web/src/shell/EngineChrome.tsx` (local clock) |
| `existingId` | `getElementById` (dynamic) | `js/settings.js:54` | Dynamic Settings->System switch mirror (`sys-switch-motion`, `sys-switch-transparency`) | `web/src/stations/settings/SettingsStation.tsx` | `web/src/hooks/useOptics.ts` |
| `fleet-gates-chart` | `getElementById` | `js/tabs.js:2023` | Defined in `index.html` | `web/src/stations/engine/fleet/parts/FleetHistoryCharts.tsx` | `web/src/components/Chart.tsx` |
| `fleet-grid` | `closest`, `getElementById` | `js/r18-engine-panels.js:47`, `js/tabs.js:1950`, `js/tabs.js:2033` | Defined in `index.html` | `web/src/stations/engine/fleet/parts/FleetGrid.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) |
| `fleet-history` | `getElementById` | `js/tabs.js:2036` | Defined in `index.html` | `web/src/stations/engine/fleet/parts/FleetHistoryCharts.tsx` | `web/src/data/engine.ts` (`FLEET_DEMO_HISTORY`) |
| `fleet-insp-brand-wrap` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1568` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` (`harness.brandSvg`) |
| `fleet-insp-coords` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1554` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` (`harness.coords`) |
| `fleet-insp-disclosure-badge` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1562` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` (`harness.mapped`) |
| `fleet-insp-loc-type` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1555` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` (`harness.locationType`) |
| `fleet-insp-orbital-note` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1557` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` (`harness.mapped`) |
| `fleet-insp-queue-summary` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1559` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` (`harness.sampleQueueSummary`) |
| `fleet-insp-routes` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1558` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` (`harness.sampleRoute`) |
| `fleet-insp-source` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1556` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` (`harness.precision`, `harness.source`) |
| `fleet-insp-tasks` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1561` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` (`harness.sampleTask`) |
| `fleet-insp-telemetry` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1560` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` (`harness.telemetryDetail`) |
| `fleet-inspector` | `getElementById` | `js/tabs.js:459`, `js/tabs.js:1993`, `js/tabs.js:2092` | Defined in `index.html` | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` (`selectedFleetHarnessId`) |
| `fleet-inspector-body` | `querySelector` | `js/shell.js:2058` | Defined in `index.html` | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | `web/src/data/engine.ts` |
| `fleet-latency-chart` | `getElementById` | `js/tabs.js:2022` | Defined in `index.html` | `web/src/stations/engine/fleet/parts/FleetHistoryCharts.tsx` | `web/src/components/Chart.tsx` |
| `fleet-roster` | `getElementById` | `js/tabs.js:1827` | Defined in `index.html` | `web/src/stations/engine/fleet/parts/FleetRoster.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) |
| `fleet-table-wrap` | `closest`, `getElementById` | `js/r18-engine-panels.js:47`, `js/tabs.js:1874`, `js/tabs.js:2032` | Defined in `index.html` | `web/src/stations/engine/fleet/parts/FleetTable.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) |
| `harness-comm-bar` | `getElementById` | `js/shell.js:1910`, `js/tabs.js:702` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessCommDock.tsx` | `web/src/data/engine.ts` (`harnessCommLog`) |
| `harness-comm-dock` | `getElementById` | `js/shell.js:1822` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessCommDock.tsx` | `web/src/data/engine.ts` (`HARNESS_COMM_SEED`) |
| `harness-comm-input` | `getElementById` | `js/shell.js:1827`, `js/shell.js:1911` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessCommDock.tsx` | `web/src/data/engine.ts` (`harnessCommLog`) |
| `harness-comm-orb` | `getElementById` | `js/shell.js:1826` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessCommDock.tsx` | `web/src/data/engine.ts` (`harness.orb`) |
| `harness-comm-stream` | `getElementById` | `js/shell.js:1823` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessCommDock.tsx` | `web/src/data/engine.ts` (`harnessCommLog`) |
| `harness-comm-target-mode` | `getElementById` | `js/shell.js:1825` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessCommDock.tsx` | `web/src/data/engine.ts` (`harness.cluster`) |
| `harness-comm-target-name` | `getElementById` | `js/shell.js:1824` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessCommDock.tsx` | `web/src/data/engine.ts` (`harness.name`) |
| `harness-dock` | `getElementById` | `js/tabs.js:665` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) |
| `harness-dock-body` | `getElementById` | `js/shell.js:1237` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/stations/engine/map/parts/HarnessDock.tsx` |
| `harness-dock-list` | `getElementById`, `querySelectorAll`, `querySelector` | `js/shell.js:1428`, `js/shell.js:1524`, `js/shell.js:1692`, `js/tabs.js:668` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) |
| `harness-inspector` | `getElementById` | `js/shell.js:1675`, `js/shell.js:1696`, `js/shell.js:1700`, `js/shell.js:2066`, `js/tabs.js:445` (+1 more) | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`selectedHarnessId`) |
| `harness-inspector-body` | `querySelector` | `js/shell.js:2057` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` |
| `harness-search` | `getElementById` | `js/shell.js:1725`, `js/shell.js:1980` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessDock.tsx` | `web/src/data/engine.ts` (`filterText`) |
| `health-checked-at` | `getElementById` | `js/tabs.js:3260` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/EngineSystemView.tsx` | `web/src/hooks/useOptics.ts` |
| `health-latency` | `getElementById` | `js/tabs.js:3259` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/EngineSystemView.tsx` | `web/src/hooks/useOptics.ts` |
| `health-reachability` | `getElementById` | `js/tabs.js:3258` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/EngineSystemView.tsx` | `web/src/hooks/useOptics.ts` |
| `health-webgl-status` | `getElementById` | `js/tabs.js:3261` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/EngineSystemView.tsx` | `web/src/hooks/useOptics.ts` |
| `id` | `getElementById` (dynamic) | `js/shell.js:1958`, `js/station-window.js:223`, `js/tabs.js:1999`, `js/tabs.js:2220` | Parameterized helper (`harness-dock`, `harness-inspector`, `btn-toggle-dock`, `btn-toggle-inspector`, `btn-orbital-*`, `btn-fleet-*`, `kpi-val-*`, `kpi-sub-*`, `kpi-badge-*`, `btn-globe-*`, `panel-life`..`panel-settings`) | `web/src/stations/engine/*`, `web/src/shell/StationWindow.tsx` | `web/src/data/engine.ts`, `web/src/data/savant.ts` |
| `inspector-brand-wrap` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1568` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.brandSvg`) |
| `inspector-coords` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1554` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.coords`) |
| `inspector-disclosure-badge` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1562` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.mapped`) |
| `inspector-loc-type` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1555` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.locationType`) |
| `inspector-name` | `getElementById` | `js/assistant.js:180` | Defined in `index.html` | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.name`) |
| `inspector-orbital-note` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1557` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.mapped`) |
| `inspector-queue-summary` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1559` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.sampleQueueSummary`) |
| `inspector-routes` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1558` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.sampleRoute`) |
| `inspector-source` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1556` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.precision`, `harness.source`) |
| `inspector-tasks` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1561` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.sampleTask`) |
| `inspector-telemetry` | `querySelector` (dynamic prefix) | `js/shell.js:1549-1550,1560` | Legacy defensive query (not in current HTML; resolved via `#${prefix}${id.slice('inspector-'.length)}`) | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | `web/src/data/engine.ts` (`harness.telemetryDetail`) |
| `knowledge-article-body` | `getElementById`, `querySelector` | `js/assistant.js:167`, `js/tabs.js:1274`, `js/tabs.js:2863` | Defined in `index.html` | `web/src/stations/knowledge/parts/KnowledgeReader.tsx` | `web/src/data/knowledge.ts` (`doc.sections`) |
| `knowledge-backlinks` | `getElementById` | `js/tabs.js:3009` | Defined in `index.html` | `web/src/stations/knowledge/parts/KnowledgeGraph.tsx` | `web/src/data/knowledge.ts` (`doc.links`) |
| `knowledge-breadcrumb` | `getElementById` | `js/tabs.js:2856` | Defined in `index.html` | `web/src/stations/knowledge/parts/KnowledgeReader.tsx` | `web/src/data/knowledge.ts` (`doc.typeLabel`, `doc.title`) |
| `knowledge-graph-canvas` | `getElementById` | `js/tabs.js:2553`, `js/tabs.js:2653`, `js/tabs.js:2844`, `js/tabs.js:2968`, `js/tabs.js:3094` | Defined in `index.html` | `web/src/stations/knowledge/parts/KnowledgeGraph.tsx` | `web/src/data/knowledge.ts` (`doc.links`) |
| `knowledge-outline` | `getElementById` | `js/tabs.js:2945` | Defined in `index.html` | `web/src/stations/knowledge/parts/KnowledgeOlympusRail.tsx` | `web/src/data/knowledge.ts` (`doc.sections`) |
| `knowledge-properties` | `getElementById` | `js/tabs.js:2980` | Defined in `index.html` | `web/src/stations/knowledge/parts/KnowledgeOlympusRail.tsx` | `web/src/data/knowledge.ts` (`doc.authority`, `doc.tags`) |
| `knowledge-reader` | `getElementById` | `js/tabs.js:466` | Defined in `index.html` | `web/src/stations/knowledge/parts/KnowledgeReader.tsx` | `web/src/data/knowledge.ts` (`knowledgeDocId`) |
| `knowledge-savant-strip` | `getElementById`, `querySelector` | `js/assistant.js:161`, `js/assistant.js:161`, `js/assistant.js:602`, `js/assistant.js:631`, `js/batch.js:478` (+1 more) | Defined in `index.html` | `web/src/stations/knowledge/parts/KnowledgeSidebar.tsx` | `web/src/data/knowledge.ts` (`SAVANT_STRIP_IDS`) |
| `knowledge-savant-toggle` | `getElementById` | `js/tabs.js:2634` | Defined in `index.html` | `web/src/stations/knowledge/parts/KnowledgeSidebar.tsx` | `web/src/data/knowledge.ts` (`SAVANT_STRIP_IDS`) |
| `knowledge-search-input` | `getElementById` | `js/batch.js:467`, `js/tabs.js:1545`, `js/tabs.js:2922`, `js/tabs.js:3107` | Defined in `index.html` | `web/src/stations/knowledge/parts/KnowledgeSidebar.tsx` | `web/src/data/knowledge.ts` (`knowledgeQuery`) |
| `knowledge-status-text` | `getElementById` | `js/tabs.js:3099` | Defined in `index.html` | `web/src/stations/knowledge/KnowledgeStation.tsx` | `web/src/data/knowledge.ts` |
| `olympus-stage-meta` | `getElementById` | `js/tabs.js:3075` | Legacy defensive query (not in current HTML) | `web/src/stations/knowledge/parts/KnowledgeOlympusRail.tsx` | `web/src/data/knowledge.ts` |
| `olympus-stage-title` | `getElementById` | `js/tabs.js:3068` | Defined in `index.html` | `web/src/stations/knowledge/parts/KnowledgeOlympusRail.tsx` | `web/src/data/knowledge.ts` (`knowledgePane`) |
| `orbital-ticker` | `getElementById` | `js/shell.js:1391` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/map/EngineMapView.tsx` | `web/src/data/engine.ts` |
| `overview-harness-matrix` | `querySelector` | `js/tabs.js:2380`, `js/tabs.js:2382` | Defined in `index.html` | `web/src/stations/engine/overview/parts/OverviewHarnessMatrix.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) |
| `overview-run-stream` | `querySelector` | `js/tabs.js:2354` | Defined in `index.html` | `web/src/stations/engine/overview/parts/OverviewRunStream.tsx` | `web/src/data/engine.ts` (`OVERVIEW_SAMPLE_RUNS`) |
| `overview-schedule` | `querySelector` | `js/tabs.js:2418` | Defined in `index.html` | `web/src/stations/engine/overview/parts/OverviewSchedule.tsx` | `web/src/data/engine.ts` (`OVERVIEW_SAMPLE_SCHEDULE`) |
| `overview-status-queue` | `querySelector` | `js/tabs.js:2315`, `js/tabs.js:2331` | Defined in `index.html` | `web/src/stations/engine/overview/parts/OverviewStatusQueue.tsx` | `web/src/data/savant.ts` (`summary`, `tasks`) |
| `overview-topology-strip` | `getElementById` | `js/tabs.js:2283` | Defined in `index.html` | `web/src/stations/engine/overview/parts/OverviewWorkstreams.tsx` | `web/src/data/savant.ts` (`workspaces`) |
| `overview-workstreams` | `getElementById`, `querySelectorAll` | `js/tabs.js:2232`, `js/tabs.js:2452`, `js/tabs.js:2462` | Defined in `index.html` | `web/src/stations/engine/overview/parts/OverviewWorkstreams.tsx` | `web/src/data/savant.ts` (`workspaces`) |
| `panel-fitness` | `getElementById` | `js/domains.js:2352`, `js/domains.js:3531`, `js/tabs.js:1002`, `js/tabs.js:1039` | Defined in `index.html` | `web/src/stations/fitness/FitnessStation.tsx` | `web/src/data/fitness.ts` |
| `panel-fleet` | `querySelector` | `js/tabs.js:2029` | Defined in `index.html` | `web/src/stations/engine/fleet/EngineFleetView.tsx` | `web/src/data/engine.ts` |
| `panel-knowledge` | `getElementById` | `js/tabs.js:3106` | Defined in `index.html` | `web/src/stations/knowledge/KnowledgeStation.tsx` | `web/src/data/knowledge.ts` |
| `panel-life` | `getElementById` | `js/domains.js:1482` | Defined in `index.html` | `web/src/stations/life/LifeStation.tsx` | `web/src/data/life.ts` |
| `panel-money` | `getElementById`, `querySelector` | `js/domains.js:2676`, `js/domains.js:2896`, `js/domains.js:3540`, `js/domains.js:3545` | Defined in `index.html` | `web/src/stations/money/MoneyStation.tsx` | `web/src/data/money.ts` |
| `panel-orbital` | `getElementById` | `js/shell.js:1319`, `js/tabs.js:752`, `js/tabs.js:996` | Defined in `index.html` | `web/src/stations/engine/map/EngineMapView.tsx` | `web/src/data/engine.ts` |
| `panel-school` | `getElementById` | `js/domains.js:1861`, `js/tabs.js:1036` | Defined in `index.html` | `web/src/stations/school/SchoolStation.tsx` | `web/src/data/school.ts` |
| `panelId` | `getElementById` (dynamic) | `js/shell.js:1188` | Parameterized helper (`harness-dock`, `harness-inspector`, `btn-toggle-dock`, `btn-toggle-inspector`, `btn-orbital-*`, `btn-fleet-*`, `kpi-val-*`, `kpi-sub-*`, `kpi-badge-*`, `btn-globe-*`, `panel-life`..`panel-settings`) | `web/src/stations/engine/*`, `web/src/shell/StationWindow.tsx` | `web/src/data/engine.ts`, `web/src/data/savant.ts` |
| `pipeline-active-ws-counts` | `getElementById` | `js/pipelines.js:1025` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`ws.taskCount`, `ws.edgeCount`) |
| `pipeline-active-ws-name` | `getElementById` | `js/pipelines.js:1024` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`ws.name`) |
| `pipeline-canvas-notice` | `getElementById` | `js/pipelines.js:1233` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` |
| `pipeline-canvas-notice-text` | `getElementById` | `js/pipelines.js:1234` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` |
| `pipeline-canvas-overlay` | `getElementById` | `js/pipelines.js:1235` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`status`, `error`) |
| `pipeline-flow-canvas` | `getElementById` | `js/pipelines.js:910`, `js/pipelines.js:1947` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`viewport`) |
| `pipeline-inspector-content` | `getElementById` | `js/pipelines.js:1704` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`selectedTaskId`) |
| `pipeline-inspector-empty` | `getElementById` | `js/pipelines.js:1703` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`selectedTaskId`) |
| `pipeline-inspector-subtitle` | `getElementById` | `js/pipelines.js:1705` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` |
| `pipeline-overlay-actions` | `getElementById` | `js/pipelines.js:1238` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`status`) |
| `pipeline-overlay-body` | `getElementById` | `js/pipelines.js:1237` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`error`) |
| `pipeline-overlay-title` | `getElementById` | `js/pipelines.js:1236` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`status`) |
| `pipeline-project-list` | `getElementById` | `js/pipelines.js:1019` | Defined in `index.html` | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`workspaces`) |
| `pipeline-run-log` | `getElementById` | `js/pipelines.js:1719` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.stepLog`) |
| `pipeline-status-indicator` | `getElementById` | `js/pipelines.js:1005` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`mode`) |
| `pipeline-svg` | `getElementById`, `querySelectorAll` | `js/pipelines.js:1196`, `js/pipelines.js:1205`, `js/pipelines.js:1232`, `js/pipelines.js:1481` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`layoutCache`) |
| `pipeline-svg-viewport` | `getElementById` | `js/pipelines.js:897` | Created dynamically in JS | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`viewport`) |
| `pipeline-task-dependents` | `getElementById` | `js/pipelines.js:1718` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`tasks`) |
| `pipeline-task-deps` | `getElementById` | `js/pipelines.js:1717` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.depends_on`) |
| `pipeline-task-depth` | `getElementById` | `js/pipelines.js:1709` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`depthMap`) |
| `pipeline-task-gate` | `getElementById` | `js/pipelines.js:1710` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.gateState`) |
| `pipeline-task-harness-note` | `getElementById` | `js/pipelines.js:1714` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.harness`) |
| `pipeline-task-id` | `getElementById` | `js/pipelines.js:1711` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.task_id`) |
| `pipeline-task-inspector` | `getElementById` | `js/pipelines.js:914`, `js/pipelines.js:2138`, `js/pipelines.js:2270`, `js/tabs.js:452` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`selectedTaskId`) |
| `pipeline-task-isolation` | `getElementById` | `js/pipelines.js:1715` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.workspaceMode`, `task.verifier`) |
| `pipeline-task-priority` | `getElementById` | `js/pipelines.js:1708` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.priority`) |
| `pipeline-task-stage` | `getElementById` | `js/pipelines.js:1713` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.status`) |
| `pipeline-task-status` | `getElementById` | `js/pipelines.js:1707` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.status`) |
| `pipeline-task-timestamps` | `getElementById` | `js/pipelines.js:1716` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.elapsed`, `task.budget`) |
| `pipeline-task-title` | `getElementById` | `js/pipelines.js:1706` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.title`) |
| `pipeline-task-workspace` | `getElementById` | `js/pipelines.js:1712` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`ws.name`) |
| `pipeline-time-axis` | `getElementById` | `js/pipelines.js:1768` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` |
| `pipeline-timeline` | `getElementById` | `js/pipelines.js:1767` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | `web/src/data/savant.ts` (`task.elapsed`, `task.budget`) |
| `pipeline-unlinked-list` | `getElementById`, `querySelectorAll` | `js/pipelines.js:1119`, `js/pipelines.js:1226` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`unlinkedTasks`) |
| `pipeline-unlinked-ribbon` | `getElementById` | `js/pipelines.js:1117` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`unlinkedExpanded`) |
| `pipeline-unlinked-summary` | `getElementById` | `js/pipelines.js:1118` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`unlinkedTasks`) |
| `pipeline-utility-bar` | `getElementById` | `js/pipelines.js:1240` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`viewport`) |
| `pipeline-workspace-popover` | `getElementById` | `js/pipelines.js:1866`, `js/pipelines.js:2083` | Defined in `index.html` | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` |
| `pipeline-workspace-search` | `getElementById` | `js/pipelines.js:1873`, `js/pipelines.js:1886`, `js/pipelines.js:2100` | Defined in `index.html` | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`searchQuery`) |
| `pipeline-workspace-subtitle` | `getElementById` | `js/pipelines.js:1021` | Defined in `index.html` | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`summary`) |
| `pipeline-ws-count` | `getElementById` | `js/pipelines.js:1020` | Defined in `index.html` | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`workspaces.length`) |
| `pipeline-ws-empty` | `getElementById` | `js/pipelines.js:1022` | Defined in `index.html` | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` (`workspaces`) |
| `pipeline-ws-empty-text` | `getElementById` | `js/pipelines.js:1023` | Defined in `index.html` | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | `web/src/data/savant.ts` |
| `pipeline-zoom-readout` | `getElementById` | `js/pipelines.js:898` | Defined in `index.html` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | `web/src/data/savant.ts` (`viewport.scale`) |
| `prism-dock` | `getElementById`, `querySelectorAll` | `js/shell.js:975`, `js/tabs.js:1228`, `js/tabs.js:1291` | Defined in `index.html` | `web/src/shell/EngineChrome.tsx` | `web/src/data/shell.ts` (`ENGINE_TAB_ORDER`) |
| `prism-dock-wrap` | `getElementById` | `js/tabs.js:869` | Defined in `index.html` | `web/src/shell/EngineChrome.tsx` | `web/src/shell/useStation.ts` |
| `rail-btn-command` | `getElementById` | `js/tabs.js:1749` | Legacy defensive query (not in current HTML) | `web/src/shell/CommandPalette.tsx` | `web/src/hooks/useCommandPalette.ts` |
| `rail-count-pipelines` | `getElementById` | `js/pipelines.js:456` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/pipelines/EnginePipelinesView.tsx` | `web/src/data/savant.ts` |
| `rail-glass-mode-label` | `getElementById` | `js/shell.js:749` | Legacy defensive query (not in current HTML) | `web/src/hooks/useOptics.ts` | `web/src/hooks/useOptics.ts` |
| `rail-theme-label` | `getElementById` | `js/shell.js:885` | Legacy defensive query (not in current HTML) | `web/src/hooks/useOptics.ts` | `web/src/hooks/useOptics.ts` |
| `school-search` | `getElementById` | `js/domains.js:1924` | Created dynamically in JS | `web/src/stations/school/parts/SchoolToolbar.tsx` | `web/src/data/school.ts` (`schoolQuery`) |
| `settings-root` | `getElementById` | `js/settings.js:5` | Defined in `index.html` | `web/src/stations/settings/SettingsStation.tsx` | `web/src/data/settings.ts` |
| `sys-switch-contrast` | `getElementById` | `js/shell.js:942`, `js/shell.js:1180` | Defined in `index.html` | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` (`highContrast`) |
| `sys-switch-earth-backdrop` | `getElementById` | `js/shell.js:910`, `js/shell.js:1166` | Defined in `index.html` | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` (`earthBackdrop`) |
| `sys-switch-motion` | `getElementById` | `js/shell.js:924`, `js/shell.js:1175` | Defined in `index.html` | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` (`reducedMotion`) |
| `sys-switch-transparency` | `getElementById` | `js/shell.js:959`, `js/shell.js:1183` | Defined in `index.html` | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` (`reduceTransparency`) |
| `system-glass-surface-readout` | `getElementById` | `js/shell.js:761`, `js/tabs.js:3219` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` |
| `system-knowledge-count` | `getElementById` | `js/tabs.js:3287` | Defined in `index.html` | `web/src/stations/engine/system/parts/SystemStorageCard.tsx` | `web/src/data/knowledge.ts` (`KNOWLEDGE_DOCS.length`) |
| `system-render-tier-readout` | `getElementById` | `js/tabs.js:3217` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` |
| `system-rig-details` | `getElementById` | `js/tabs.js:3284` | Defined in `index.html` | `web/src/stations/engine/system/parts/SystemRigCard.tsx` | `web/src/data/engine.ts` (`RIG`) |
| `system-runtime-rows` | `getElementById` | `js/tabs.js:3283` | Defined in `index.html` | `web/src/stations/engine/system/parts/SystemRuntimesCard.tsx` | `web/src/data/engine.ts` (`HARNESS_PROVENANCE`) |
| `system-snapshot-date` | `getElementById` | `js/tabs.js:3285` | Defined in `index.html` | `web/src/stations/engine/system/parts/SystemStorageCard.tsx` | `web/src/data/knowledge.ts` (`KNOWLEDGE_SNAPSHOT_DATE`) |
| `system-tier-badge` | `getElementById` | `js/shell.js:759`, `js/tabs.js:3216` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` |
| `system-wcag-primary` | `getElementById` | `js/tabs.js:3218` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/parts/SystemOpticsCard.tsx` | `web/src/hooks/useOptics.ts` |
| `tether-svg` | `getElementById` | `js/tabs.js:582`, `js/tabs.js:1149`, `js/tabs.js:1252` | Defined in `index.html` | `web/src/stations/engine/map/parts/EarthStage.tsx` | `web/src/shell/useStation.ts` |
| `tm-earth` | `getElementById` | `js/shell.js:852`, `js/shell.js:888`, `js/shell.js:913` | Legacy defensive query (not in current HTML) | `web/src/hooks/useOptics.ts` | `web/src/hooks/useOptics.ts` |
| `tm-glass` | `getElementById` | `js/shell.js:752` | Legacy defensive query (not in current HTML) | `web/src/hooks/useOptics.ts` | `web/src/hooks/useOptics.ts` |
| `tm-harnesses` | `getElementById` | `js/shell.js:1431` | Legacy defensive query (not in current HTML) | `web/src/data/engine.ts` | `web/src/data/engine.ts` |
| `tm-tasks` | `getElementById` | `js/pipelines.js:462` | Legacy defensive query (not in current HTML) | `web/src/data/savant.ts` | `web/src/data/savant.ts` |
| `tm-workspaces` | `getElementById` | `js/pipelines.js:458` | Legacy defensive query (not in current HTML) | `web/src/data/savant.ts` | `web/src/data/savant.ts` |
| `token-val-accents` | `getElementById` | `js/tabs.js:3251` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/EngineSystemView.tsx` | `web/src/tokens/tokens.css` |
| `token-val-bg-void` | `getElementById` | `js/tabs.js:3240` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/EngineSystemView.tsx` | `web/src/tokens/tokens.css` |
| `token-val-glass-bg` | `getElementById` | `js/tabs.js:3243` | Legacy defensive query (not in current HTML) | `web/src/stations/engine/system/EngineSystemView.tsx` | `web/src/tokens/tokens.css` |
| `topbar-fringe-label` | `getElementById` | `js/shell.js:791` | Legacy defensive query (not in current HTML) | `web/src/shell/MenuBar.tsx` | `web/src/hooks/useOptics.ts` |
| `topbar-glass-label` | `getElementById` | `js/shell.js:747` | Legacy defensive query (not in current HTML) | `web/src/shell/MenuBar.tsx` | `web/src/hooks/useOptics.ts` |
| `topbar-sky-label` | `getElementById` | `js/shell.js:849` | Legacy defensive query (not in current HTML) | `web/src/shell/MenuBar.tsx` | `web/src/hooks/useOptics.ts` |
| `topbar-theme-label` | `getElementById` | `js/shell.js:883` | Legacy defensive query (not in current HTML) | `web/src/shell/MenuBar.tsx` | `web/src/hooks/useOptics.ts` |
| `topbar-tilt-label` | `getElementById` | `js/shell.js:820` | Legacy defensive query (not in current HTML) | `web/src/shell/MenuBar.tsx` | `web/src/hooks/useOptics.ts` |
| `v4-active-tab-name` | `getElementById` | `js/shell.js:1026`, `js/tabs.js:514` | Defined in `index.html` | `web/src/shell/MenuBar.tsx` | `web/src/shell/useStation.ts` |
| `v4-dock` | `querySelector` | `js/assistant.js:136` | Legacy defensive query (not in current HTML) | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` |
| `v4-provenance-label` | `getElementById` | `js/tabs.js:515` | Legacy defensive query (not in current HTML) | `web/src/shell/MenuBar.tsx` | `web/src/shell/useStation.ts` |
| `v4-stage-viewport` | `querySelectorAll`, `querySelector` | `js/shell.js:1015`, `js/tabs.js:792`, `js/tabs.js:871`, `js/tabs.js:872` | Defined in `index.html` | `web/src/shell/ViewportShell.tsx` | `web/src/shell/useStation.ts` |
| `v4-viewport-shell` | `getElementById` | `js/assistant.js:142`, `js/assistant.js:149`, `js/assistant.js:233`, `js/assistant.js:396`, `js/batch.js:101` (+5 more) | Defined in `index.html` | `web/src/shell/ViewportShell.tsx` | `web/src/shell/useStation.ts` (`activeDomain`, `activeTab`) |
| `veta-ai-chips` | `getElementById` | `js/assistant.js:249`, `js/assistant.js:530` | Defined in `index.html` | `web/src/shell/AthenaDrawer.tsx` | `web/src/data/athena.ts` (`PILLAR_CHIPS`) |
| `veta-ai-close-btn` | `getElementById` | `js/assistant.js:254` | Defined in `index.html` | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` |
| `veta-ai-context-pill` | `getElementById` | `js/assistant.js:248` | Defined in `index.html` | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` |
| `veta-ai-drawer` | `getElementById` | `js/assistant.js:234`, `js/assistant.js:962`, `js/nav.js:318` | Defined in `index.html` | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` |
| `veta-ai-form` | `getElementById` | `js/assistant.js:251` | Defined in `index.html` | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` |
| `veta-ai-input` | `getElementById` | `js/assistant.js:252`, `js/nav.js:290` | Defined in `index.html` | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` |
| `veta-ai-living-sprite` | `getElementById` | `js/assistant.js:484` | Defined in `index.html` | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` |
| `veta-ai-messages` | `getElementById` | `js/assistant.js:250`, `js/assistant.js:495` | Defined in `index.html` | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` (`history`) |
| `veta-ai-popup` | `getElementById` | `js/assistant.js:397`, `js/assistant.js:455` | Defined in `index.html` | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` (`lastUndoEntry`) |
| `veta-ai-popup-dismiss` | `getElementById` | `js/assistant.js:414` | Defined in `index.html` | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` |
| `veta-ai-popup-summary` | `getElementById` | `js/assistant.js:412` | Defined in `index.html` | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` |
| `veta-ai-send` | `getElementById` | `js/assistant.js:253` | Defined in `index.html` | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` |
| `veta-ai-toggle` | `closest` | `js/assistant.js:997` | Legacy defensive query (not in current HTML) | `web/src/shell/MenuBar.tsx` | `web/src/hooks/useAthena.ts` |
| `veta-ai-undo-btn` | `getElementById` | `js/assistant.js:413` | Defined in `index.html` | `web/src/shell/AthenaDrawer.tsx` | `web/src/hooks/useAthena.ts` (`undoLastMutation`) |
| `veta-brand-logo` | `getElementById` | `js/tabs.js:1169` | Defined in `index.html` | `web/src/shell/MenuBar.tsx` | `web/src/shell/useStation.ts` |
| `veta-bulk-bar` | `getElementById` | `js/batch.js:143` | Defined in `index.html` | `web/src/shell/BulkBar.tsx` | `web/src/hooks/useBatchSelection.ts` |
| `veta-clock` | `getElementById` | `js/nav.js:235` | Defined in `index.html` | `web/src/shell/MenuBar.tsx` | `web/src/shell/MenuBar.tsx` (local clock) |
| `veta-date` | `getElementById` | `js/nav.js:234` | Defined in `index.html` | `web/src/shell/MenuBar.tsx` | `web/src/shell/MenuBar.tsx` (local clock) |
| `veta-dock` | `getElementById`, `querySelectorAll` | `js/dock-magnify.js:18`, `js/nav.js:145`, `js/nav.js:479`, `js/nav.js:497`, `js/tabs.js:892` (+1 more) | Defined in `index.html` | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` (`STATIONS`) |
| `veta-domain-nav` | `querySelectorAll`, `querySelector` | `js/assistant.js:136`, `js/assistant.js:579`, `js/tabs.js:892`, `js/tabs.js:1163` | Legacy defensive query (not in current HTML) | `web/src/shell/Dock.tsx` | `web/src/data/shell.ts` |
| `veta-menu-words` | `getElementById` | `js/nav.js:94`, `js/nav.js:111` | Defined in `index.html` | `web/src/shell/MenuBar.tsx` | `web/src/data/shell.ts` (`STATION_MENUS`) |
| `veta-spotlight` | `getElementById` | `js/nav.js:266`, `js/nav.js:277` | Defined in `index.html` | `web/src/shell/Spotlight.tsx` | `web/src/data/athena.ts` (`ASKS`) |
| `veta-spotlight-empty` | `getElementById` | `js/nav.js:283` | Defined in `index.html` | `web/src/shell/Spotlight.tsx` | `web/src/shell/Spotlight.tsx` |
| `veta-spotlight-error` | `getElementById` | `js/nav.js:284` | Defined in `index.html` | `web/src/shell/Spotlight.tsx` | `web/src/shell/Spotlight.tsx` |
| `veta-spotlight-form` | `getElementById` | `js/nav.js:608` | Defined in `index.html` | `web/src/shell/Spotlight.tsx` | `web/src/hooks/useAthena.ts` |
| `veta-spotlight-input` | `getElementById` | `js/nav.js:267`, `js/nav.js:612` | Defined in `index.html` | `web/src/shell/Spotlight.tsx` | `web/src/hooks/useAthena.ts` |
| `veta-spotlight-results` | `getElementById` | `js/nav.js:247` | Defined in `index.html` | `web/src/shell/Spotlight.tsx` | `web/src/data/athena.ts` (`ASKS`) |
| `veta-station-name` | `getElementById` | `js/nav.js:142` | Defined in `index.html` | `web/src/shell/MenuBar.tsx` | `web/src/data/shell.ts` (`STATIONS`) |
| `veta-toast-region` | `getElementById` | `js/batch.js:158`, `js/batch.js:177` | Defined in `index.html` | `web/src/shell/ToastRegion.tsx` | `web/src/hooks/useBatchSelection.ts` |

### 4E. `aria-controls`, `aria-labelledby`, and `for` ID References

| Attribute | Target ID | Source (`file:line`) | Target React Component | Notes |
|---|---|---|---|---|
| `aria-controls` | `veta-ai-drawer` | `index.html:101` | `web/src/shell/MenuBar.tsx` | Links `#btn-veta-ai-toggle` to Athena drawer |
| `aria-controls` | `command-palette` | `index.html:102` | `web/src/shell/MenuBar.tsx` | Links `#command-palette-trigger` to Command Palette dialog |
| `aria-labelledby` | `domain-btn-life` .. `domain-btn-settings` | `index.html:114-118` | `web/src/shell/Dock.tsx` | Labels Apple station panels from Dock buttons |
| `aria-labelledby` | `tab-btn-orbital`, `tab-btn-pipelines`, `tab-btn-fleet`, `tab-btn-overview`, `tab-btn-system` | `index.html:125,243,513,648,1022` | `web/src/shell/EngineChrome.tsx` | Labels Engine panels from Prism Dock tabs |
| `aria-labelledby` | `tab-btn-knowledge` | `index.html:914` | `web/src/stations/knowledge/KnowledgeStation.tsx` | Legacy ref on `#panel-knowledge` (reconcile to `domain-btn-knowledge` in R4) |
| `aria-controls` | `harness-dock-body` | `index.html:134` | `web/src/stations/engine/map/parts/HarnessDock.tsx` | Links `#btn-toggle-dock` to collapsible roster |
| `for` | `harness-search` | `index.html:147` | `web/src/stations/engine/map/parts/HarnessDock.tsx` | SR-only label for harness search input |
| `aria-controls` | `harness-inspector-body` | `index.html:176` | `web/src/stations/engine/map/parts/HarnessInspector.tsx` | Links `#btn-toggle-inspector` to inspector body |
| `for` | `harness-comm-input` | `index.html:230` | `web/src/stations/engine/map/parts/HarnessCommDock.tsx` | SR-only label for comm input |
| `for` | `pipeline-workspace-search` | `index.html:276` | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | SR-only label for pipeline search |
| `aria-controls` | `pipeline-workspace-popover` | `index.html:357` | `web/src/stations/engine/workspaces/EngineWorkspacesView.tsx` | Links `#btn-workspace-picker` to popover |
| `aria-controls` | `pipeline-unlinked-list` | `index.html:381` | `web/src/stations/engine/pipelines/parts/PipelineCanvas.tsx` | Links `#btn-toggle-unlinked` to unlinked drawer |
| `aria-controls` | `pipeline-inspector-body` | `index.html:412` | `web/src/stations/engine/pipelines/parts/PipelineTaskInspector.tsx` | Links `#btn-toggle-pipeline-inspector` to task inspector |
| `aria-controls` | `fleet-inspector-body` | `index.html:627` | `web/src/stations/engine/fleet/parts/FleetInspector.tsx` | Links `#btn-toggle-fleet-inspector` to fleet inspector |
| `aria-controls` | `panel-orbital` .. `panel-system` | `index.html:1083-1087` | `web/src/shell/EngineChrome.tsx` | Links `#tab-btn-*` to Engine tab panels |
| `aria-labelledby` | `command-palette-label` | `index.html:1184` | `web/src/shell/CommandPalette.tsx` | Dialog accessible label |
| `for` | `command-palette-input` | `index.html:1190` | `web/src/shell/CommandPalette.tsx` | SR-only label for Command Palette search |
| `aria-labelledby` | `school-ql-title` | `js/r18-school-quicklook.js:46` | `web/src/components/QuickLook.tsx` | Quick Look modal accessible heading |

---

## 5. Data Fields & State Model Map

Per v3 plan constraints: shared data lives in typed modules under `web/src/data/` so stations stay consistent (e.g., `Money` paper account equals `Life` stocks widget; `School` open due items equal `Life` glance count).

### 5A. Static Fixtures & Domain Models -> `web/src/data/*.ts`

| Legacy Identifier | Source (`file:line`) | Fields / Shape | Target File (`web/src/data/`) | Target Exported Type / Symbol |
|---|---|---|---|---|
| `STATIONS`, `STATION_MENUS` | `js/nav.js:5-13,51-90` | `id`, `label`, `color`; per-station `{ id, label, selector }` view menus | `web/src/data/shell.ts` | `STATIONS`, `STATION_MENUS`, `StationId` |
| `VETA_DOMAIN_ORDER`, `ENGINE_TAB_ORDER`, `TAB_META` | `js/tabs.js:9-29` | `label`, `shortcut`, `provenance`, `source` | `web/src/data/shell.ts` | `DOMAIN_ORDER`, `ENGINE_TABS`, `TAB_META` |
| `ASSETS` (wallpaper preload list) | `js/wallpaper.js:5-28` | 22 preloaded image asset paths | `web/src/data/shell.ts` | `PRELOAD_ASSETS` |
| `LIFE_WEEK_DAYS`, `HEATMAP_DAYS`, `state.lifeTasks`, `state.routineAnchors` | `js/domains.js:110-217,549-561` | `{ id, label, school, code, fitness, money, focus }`, `{ date, lvl, summary }`, `{ id, text, meta, done, priority?, promotedFrom? }` | `web/src/data/life.ts` | `LIFE_WEEK_DAYS`, `HEATMAP_DAYS`, `INITIAL_LIFE_TASKS`, `INITIAL_ROUTINE_ANCHORS`, `LifeTask` |
| `KNOWN_COURSES`, `BRIGHTSPACE_COURSES`, `BRIGHTSPACE_FEED`, `SCHOOL_WINDOWS`, `SCHOOL_LMS_CONNECTORS`, `SCHOOL_TIMETABLE`, `SCHOOL_VAULT_DOCS`, `state.schoolDueItems`, `makeSchoolExtras()` | `js/domains.js:12-77,219-331,562-572,1614-1642` | Course filters, LMS connectors, M–F timetable blocks, Vault docs, 7 core due items + 64 board extras (`id, course, text, meta, done, dueOffset`), course color map | `web/src/data/school.ts` | `KNOWN_COURSES`, `BRIGHTSPACE_COURSES`, `BRIGHTSPACE_FEED`, `SCHOOL_TIMETABLE`, `SCHOOL_VAULT_DOCS`, `INITIAL_SCHOOL_DUE_ITEMS`, `SCHOOL_BOARD_EXTRAS`, `COURSE_COLORS`, `SchoolItem` |
| Quick Look `colors`, `prompts`, `classify()` | `js/r18-school-quicklook.js:4-23` | Course colors + assignment study prompts keyed by `sch-1`..`sch-7` + type classifier (`lab\|quiz\|exam\|homework\|reading\|calculus\|paragraph`) | `web/src/data/school.ts` | `QUICKLOOK_PROMPTS`, `classifyAssignment()` |
| `FITNESS_DAYS`, `DEMO_ACTIVITY`, `DEMO_FITNESS_TODAY`, `DEMO_FITNESS_WEEK`, `DEMO_FITNESS_MOVE_GOAL`, `DEMO_FITNESS_WORKOUTS`, `DEMO_FITNESS_HISTORY`, `FITNESS_ZONES`, `state.fitnessMacros`, `state.hevyState`, `state.fitdaysMetrics`, `state.fitnessExercises`, `state.primalChecklist` | `js/domains.js:78,82-109,333-446,527-548,573-587` | 3 activity rings, today stats (`steps`, `distanceKm`, `flights`, `restingHr`), 7-day kcal, 3 workouts, 6 history rows, 7 EDITH body zones (`anchor`, `elbow`, `labelPos`, `readiness`), Fitdays, MFP macros, Hevy Pro, 7 exercises, 4 primal items | `web/src/data/fitness.ts` | `DEMO_ACTIVITY`, `DEMO_FITNESS_TODAY`, `DEMO_FITNESS_WEEK`, `DEMO_FITNESS_WORKOUTS`, `DEMO_FITNESS_HISTORY`, `FITNESS_ZONES`, `INITIAL_FITNESS_MACROS`, `INITIAL_HEVY_STATE`, `INITIAL_FITDAYS_METRICS`, `INITIAL_FITNESS_EXERCISES`, `INITIAL_PRIMAL_CHECKLIST`, `FitnessZone` |
| `MONEY_FILTERS`, `MONEY_EQUITY_SERIES`, `MONEY_POSITIONS`, `MONEY_AUTOMATIONS`, `DEMO_MONEY_ASOF`, `DEMO_MONEY_RANGES`, `DEMO_MONEY_QUOTES`, `DEMO_MONEY_PAPER`, `DEMO_MONEY_NEWS`, `DEMO_MONEY_BUDGET`, `state.moneyGuardrails` *(only `DEMO_*` and `MONEY_EQUITY_SERIES` rendered in `#panel-money`; `MONEY_FILTERS`/`MONEY_POSITIONS`/`MONEY_AUTOMATIONS`/`state.moneyGuardrails` are unrendered legacy macro/action data)* | `js/domains.js:79,448-509,588-594,2375-2426` | 10 stock quotes (`symbol`, `company`, `venue`, `price`, `change`, `changePct`, `open`, `high`, `low`, `vol`, `pe`, `mkt`, `hi52`, `lo52`, `avg`, `yld`, `ranges`, `sharesOutstanding`), Paper account (`cash: 79319.64`, `holdings: NVDA/MSFT/QQQ`, computed `equity: 147350.86`), 3 news cards, November budget (7 categories, 6 months), 4 guardrails, 4 automations | `web/src/data/money.ts` | `DEMO_MONEY_QUOTES`, `DEMO_MONEY_PAPER`, `DEMO_MONEY_NEWS`, `DEMO_MONEY_BUDGET`, `MONEY_EQUITY_SERIES`, `MoneyQuote` |
| `KNOWLEDGE_DOCS`, `SAVANT_STRIP_IDS`, `KNOWLEDGE_SNAPSHOT_DATE`, `KNOWLEDGE_SNAPSHOT_CREATED` | `js/tabs.js:31-363,2478-2486`, `js/orb.js:9` | 14 Markdown-structured docs (`id`, `title`, `shortTitle`, `type`, `typeLabel`, `tags`, `links`, `authority`, `scope`, `sections`), 4 Savant Olympus doc IDs, `2026-11-27` snapshot date | `web/src/data/knowledge.ts` | `KNOWLEDGE_DOCS`, `SAVANT_STRIP_IDS`, `KNOWLEDGE_SNAPSHOT_DATE`, `KnowledgeDoc` |
| Settings `pages`, `stations`, `stationColors`, `descriptions` | `js/settings.js:7-22` | 8 Settings categories (`general`, `appearance`, `harnesses`, `stations`, `wallpaper`, `notifications`, `privacy`, `about`) + `42% used` storage fixture | `web/src/data/settings.ts` | `SETTINGS_PAGES`, `SETTINGS_DESCRIPTIONS`, `SettingsPageId` |
| `VetaOrbs.harnesses` (`HARNESSES`), `HARNESS_PROVENANCE`, `HARNESS_COMM_SEED`, `MONOGRAM_SPECS`, `OVERVIEW_SAMPLE_RUNS`, `OVERVIEW_SAMPLE_SCHEDULE`, `FLEET_ROSTER_ROLES`, `FLEET_DEMO_HISTORY`, `SIM_STATE_LABELS`, `RIG`, `TOKEN_FALLBACKS` | `js/orb.js:10-21`, `js/shell.js:10-585,1775-1807`, `js/tabs.js:365-400,3162-3193,3291`, `js/charts.js:680-683` | 10 harnesses (identity, coordinates, status/holo/gate, model, spend, sample trace, orb/mascot/brand/glb assets), comm seeds, fleet history, Rig `thedon` (`CPU 34%`, `GPU 58%`, `RAM 47%` + 24h series) | `web/src/data/engine.ts` | `HARNESS_PROVENANCE`, `HARNESS_SPECS`, `HARNESS_COMM_SEED`, `OVERVIEW_SAMPLE_RUNS`, `OVERVIEW_SAMPLE_SCHEDULE`, `FLEET_DEMO_HISTORY`, `RIG_FIXTURE`, `TOKEN_FALLBACKS`, `HarnessProvenance` |
| `MAPPED_HARNESSES`, `CAMERA_PRESETS`, `TEXTURE_PATHS` | `js/earth.js:21-117` | 6 mapped Earth cities (`claude`, `codex`, `perplexity`, `xai`, `gemini`, `deepseek`), 4 camera presets (`americas`, `europe`, `asia`, `reset`), 5 Earth texture paths | `js/earth.js` (protected) + `web/src/data/engine.ts` (mirror types) | `EARTH_CAMERA_PRESETS`, `EarthState` |
| `STAGES`, `DEMO_SNAPSHOT`, `FALLBACK_WORKSPACES`, `WORKFLOW_HARNESS_CYCLE` | `js/pipelines.js:11-336`, `js/tabs.js:402-407` | 4 DAG stages (`blocked`, `active`, `todo`, `done`), 4 workspaces, 12 tasks with `depends_on` edges, `gateState`, `elapsed`, `budget`, `stepLog` | `web/src/data/savant.ts` | `PIPELINE_STAGES`, `DEMO_SNAPSHOT`, `SavantSnapshot`, `SavantWorkspace`, `SavantTask` |
| `ASKS`, `PILLAR_CHIPS`, `SAVANT_OLYMPUS_VIEWS`, `PILLAR_LABELS` | `js/nav.js:15-23`, `js/assistant.js:11-65` | Station Spotlight asks (3/station), Athena drawer chips (4/station), 4 Savant Olympus view mappings | `web/src/data/athena.ts` | `SPOTLIGHT_ASKS`, `ATHENA_PILLAR_CHIPS`, `SAVANT_OLYMPUS_VIEWS` |
| `MACROS` | `js/batch.js:14-57` | 6 batch macros (`triage-all`, `organize-school`, `organize-life`, `organize-fitness`, `organize-money`, `organize-knowledge`) | `web/src/data/batch.ts` | `BATCH_MACROS`, `BatchMacro` |

### 5B. Backend API Endpoints (`server.py`) & Browser `localStorage` Keys

| Source / Key | Origin (`file:line`) | Contract / Values | Target Hook / Module |
|---|---|---|---|
| `GET /api/health` | `server.py:387-393` | Returns `200 { status: 'ok', read_only: true }` | `web/src/data/savant.ts` (and R6 `web/server/serve.mjs` proxy test) |
| `GET /api/savant/snapshot` | `server.py:394-400` | Read-only proxy to `127.0.0.1:8090` `/api/workspaces` + `/api/tasks`; returns `200 { status:'ok', summary, workspaces, tasks }` or `503 { status:'unavailable', error }` | `web/src/hooks/useSavantSnapshot.ts` (`web/src/data/savant.ts`) |
| `localStorage['vetaos.v3.reducedMotion']` | `js/shell.js:587` | Boolean `'true' \| 'false'` (or OS `prefers-reduced-motion`) | `web/src/hooks/useOptics.ts` (`reducedMotion`) |
| `localStorage['vetaos.v3.highContrast']` | `js/shell.js:588` | Boolean `'true' \| 'false'` (`data-contrast="more"`) | `web/src/hooks/useOptics.ts` (`highContrast`) |
| `localStorage['vetaos.v4.reduceTransparency']` | `js/shell.js:589` | Boolean `'true' \| 'false'` (`data-transparency="reduced"`) | `web/src/hooks/useOptics.ts` (`reduceTransparency`) |
| `localStorage['vetaos.v5.glassMode']` | `js/shell.js:590` | `'crystal' \| 'frosted' \| 'solid'` (legacy `'clear' \| 'liquid' \| 'tinted'`) | `web/src/hooks/useOptics.ts` (`glassMode`) |
| `localStorage['vetaos.h8.fringeMode']` | `js/shell.js:591` | `'vivid' \| 'subtle' \| 'off'` | `web/src/hooks/useOptics.ts` (`fringeMode`) |
| `localStorage['vetaos.h7.tiltMode']` | `js/shell.js:592` | `'3d' \| 'flat'` | `web/src/hooks/useOptics.ts` (`tiltMode`) |
| `localStorage['vetaos.h8.skyMode']` | `js/shell.js:593` | `'studio' \| 'hubble' \| 'void'` | `web/src/hooks/useOptics.ts` (`skyMode`) |
| `localStorage['vetaos.v4.theme']` | `js/shell.js:594` | `'dark' \| 'light'` | `web/src/hooks/useOptics.ts` (`theme`) |
| `localStorage['vetaos.v4.earthBackdrop']` | `js/shell.js:595` | Boolean `'true' \| 'false'` (`data-earth-backdrop="on\|off"`) | `web/src/hooks/useOptics.ts` (`earthBackdrop`) |

### 5C. Legacy Global APIs (`window.__veta*`) -> React Hooks / Contexts

| Legacy Global | Defined In | Exposed Methods / Props | Target React Hook / Context |
|---|---|---|---|
| `window.__vetaTabs` / `window.__vetaShell` | `js/tabs.js:3392-3416` | `activeDomain`, `activeTab`, `selectTab`, `selectVetaDomain`, `renderTethers`, `openCommandPalette`, `closeCommandPalette`, `toggleActiveInspector`, `getState` | `web/src/shell/useStation.ts`, `web/src/hooks/useCommandPalette.ts` |
| `window.__vetaDomains` | `js/domains.js:3554-3573` | `renderAll`, `addLifeTask`, `filterSchoolCourse`, `selectBrightspaceCourse`, `sendBrightspaceToLife`, `routeToDomain`, `getState`, `selectFitnessZone`, `logFitnessProtein`, `syncHevyRoutines`, `selectSchoolWindow`, `selectSchoolVaultDoc`, `selectLifeDay`, `exportSnapshot`, `importSnapshot`, `getSelectableIds`, `applyBulkAction`, `runPillarMacro` | `web/src/data/domainsStore.ts` (React context/reducer) |
| `window.__vetaBatch` | `js/batch.js:592-609` | `MACROS`, `toggleSelect`, `selectAllVisible`, `clearSelection`, `isSelected`, `getSelectedCount`, `getSelectedItems`, `executeBulk`, `getMacros`, `dryRunMacro`, `runMacro`, `undo`, `getUndoStackDepth`, `renderBulkBar`, `showToast`, `dismissToast` | `web/src/hooks/useBatchSelection.ts` |
| `window.__vetaAI` | `js/assistant.js:1014-1022` | `open`, `close`, `toggle`, `isOpen`, `refreshContext`, `ask`, `getHistory` | `web/src/hooks/useAthena.ts` |
| `window.__vetaPipelines` | `js/pipelines.js:2284-2301` | `getState`, `selectWorkspace`, `selectTask`, `setMode`, `setScope`, `refresh`, `fitView`, `zoomBy`, `panBy`, `approveSelectedTask`, `reassignSelectedTask`, `setNodePosition`, `setInspectorCollapsed` | `web/src/stations/engine/pipelines/usePipelines.ts` |
| `window.VetaV3Shell` | `js/shell.js:2086-2120` | `getHarnesses`, `getBrandSvgFallback`, `getGateBadgeMeta`, `renderInspector`, `buildNotchMeter`, `selectHarness`, `applyHarnessAction`, `syncEarthMarkerLabels`, `syncViewpoint`, `setGlassMode`, `cycleGlassMode`, `setFringeMode`, `cycleFringeMode`, `setTiltMode`, `cycleTiltMode`, `setSkyMode`, `cycleSkyMode`, `syncPrismDockLens`, `setTheme`, `setEarthBackdrop`, `setReducedMotion`, `setHighContrast`, `setReduceTransparency`, `getState` | `web/src/hooks/useOptics.ts`, `web/src/data/engine.ts` |
| `window.__vetaEngine` | `js/earth.js:1167-1173` | `setPreset`, `selectHarness`, `getState`, `setReducedMotion`, `simulateWebGLFallback` | Preserved untouched via `js/earth.js`; driven by `web/src/stations/engine/map/parts/EarthStage.tsx` |
| `window.VetaCharts` | `js/charts.js:822-830` | `mountFleetHistory`, `mountLine`, `mountBar`, `mountBullet`, `mountHeatmap`, `mountRings`, `mountPrice` | `web/src/components/Chart.tsx` |
| `window.VetaOrbs` | `js/orb.js:105` | `harnesses`, `canonicalHarnessName`, `statusToOrbState`, `createOrb`, `mountGallery` | `web/src/components/HarnessOrb.tsx` |
| `window.VetaSchoolQuickLook` | `js/r18-school-quicklook.js:58` | `thumb`, `classify`, `prompt` | `web/src/components/QuickLook.tsx` |
| `window.VetaGlass`, `window.VetaGlassMap`, `window.VetaWallpaper` | `js/liquid-glass.js:95`, `vendor/liquid-glass/displacement-map.js`, `js/wallpaper.js:45` | Glass SVG filter mount, displacement data URI, wallpaper preloader | `web/src/components/GlassSurface.tsx`, `web/src/shell/Wallpaper.tsx` |

---

## 6. Tokens & Stylesheets Map

### 6A. `tokens.json` -> `web/src/tokens/tokens.css` (324 CSS Custom Properties)

`tokens.json` (v7.0.0, `v7-apple-stations-pencil-engine`) defines **324** CSS custom properties synced 1:1 with `styles/tokens.css` (verified by `tests/test_design_system.py`). In R2, a generator script emits `web/src/tokens/tokens.css` directly from `/tokens.json`, preserving all compatibility aliases.

| `tokens.json` Group | Token Count / Key CSS Variables | Target File (`web/src/tokens/`) |
|---|---|---|
| `color.backdrop.*` | `--bg-void`, `--bg-depth`, `--bg-slate-deep`, `--bg-aurora-field`, `--bg-aurora-pipelines`, `--bg-pipeline-grid`, `--bg-scrim`, `--bg-backdrop-modal`, `--bg-transparent`, `--color-black`, `--bg-radial-horizon` | `web/src/tokens/tokens.css` |
| `color.accent.*` + `color.compat.*` | `--apple-blue*`, `--apple-amber*`, `--apple-green*`, `--apple-red*`, `--status-neutral*`, `--accent-*`, `--status-*`, `--border-*-tint` | `web/src/tokens/tokens.css` |
| `glass.*` | `--glass-liquid-bg/surface/clear/tinted/hover/active`, `--glass-solid-fallback`, `--conduit-core`, `--glass-specular*`, `--glass-rim-*`, `--glass-refraction-aura`, `--glass-sheen`, `--glass-filter-*`, `--glass-shadow-liquid`, `--shadow-capsule`, `--shadow-elevation` | `web/src/tokens/tokens.css` |
| `surface.*` | `--surface-content-*`, `--surface-recessed-*`, `--surface-scrim-dark`, `--surface-node-*`, `--surface-disabled-bg`, `--surface-marker*`, `--surface-badge*`, `--orb-badge-*`, `--surface-control*`, `--dock-fade-gradient`, `--halo-ambient-ring*` | `web/src/tokens/tokens.css` |
| `text.*` & `border.*` | `--text-primary/secondary/tertiary/muted/inverse`, `--border-outline-inactive/subtle/hairline*`, `--border-badge`, `--border-specular-top`, `--scroll-edge-mask`, `--scrollbar-thumb*` | `web/src/tokens/tokens.css` |
| `radius.*`, `space.*`, `font.*`, `typography.*`, `motion.*`, `layout.*`, `pipeline.*` | `--radius-*`, `--space-*`, `--font-display/ui/mono`, `--type-min`, `--text-*`, `--motion-*`, `--ease-settle`, `--rail-width`, `--topbar-height`, `--inspector-width`, `--roster-width`, `--safe-*`, `--hit-target-min`, `--focus-ring-*`, `--pipeline-*` | `web/src/tokens/tokens.css` |
| `hv.*` (Pencil Holographic HUD) | `--hv-chamfer-*`, `--hv-accent`, `--hv-edge*`, `--hv-focus-ring`, `--hv-fringe-*`, `--hv-glass-*`, `--hv-card-*`, `--hv-surface`, `--hv-text-*`, `--hv-status-*`, `--hv-harness-*`, `--hv-motion-*` | `web/src/tokens/tokens.css` + `web/src/tokens/hud.css` |

### 6B. All 15 Stylesheets (`styles/*.css`) -> Target Files

| Legacy Stylesheet | Lines | Defined CSS Vars | Role in Old App | Target Path in `web/src/` | Migration Phase |
|---|---|---|---|---|---|
| `styles/tokens.css` | 869 | 324 | Canonical W3C CSS custom properties synced with `tokens.json` (Dark + Light theme overrides) | `web/src/tokens/tokens.css` | R2 |
| `styles/apple.css` | 148 | 67 | Apple Dark layer tokens (`--apple-font`, `--station-window-*`, `--apple-system-*`, `.apple-material-*`, `.tabular-nums`) | `web/src/tokens/apple.css` | R2 |
| `styles/hud.css` | 123 | 23 | Pencil HUD tokens scoped to Engine panels + `#prism-dock-wrap` / `#prism-dock` layout | `web/src/tokens/hud.css` + `web/src/shell/EngineChrome.module.css` | R2 / R3 |
| `styles/components.css` | 414 | 1 | Shared component gallery & HUD primitives (`.chamfer`, `.g-btn`, `.g-card`, `.g-row`, `.g-chip`, `.g-drawer`, `.g-window`, `.g-tile`, `.g-task`, `.g-chat`) | `web/src/components/*.module.css` + `web/src/gallery/Gallery.module.css` | R2 |
| `styles/layout.css` | 104 | 0 | 12-column dense grid (`.v-dense`), chart host/legend/rings layout (`.chart-*`), GridStack demo | `web/src/styles/layout.css` + `web/src/components/Chart.module.css` | R2 |
| `styles/orb.css` | 144 | 0 | Harness orb ring/disc/mark sizing (20/32/64px), thinking spin animation, offline opacity | `web/src/components/HarnessOrb.module.css` | R2 |
| `styles/liquid-glass.css` | 1,789 | 0 | Liquid glass `.glass-warp` layer, refraction highlights, and Apple/station glass overrides | `web/src/components/GlassSurface.module.css` + `web/src/styles/glass.css` | R2 / R3 |
| `styles/shell.css` | 415 | 1 | Shell layout, Athena drawer, Command Palette, Bulk bar, Toast region | `web/src/styles/shell.css` + `web/src/shell/*.module.css` | R3 |
| `styles/shell-v2.css` | 574 | 0 | Shell v2 Apple chrome: `#veta-menubar`, `#veta-dock`, `#veta-spotlight`, `#engine-back`, wallpaper crossfade, station crossfade-scale | `web/src/shell/MenuBar.module.css`, `Dock.module.css`, `Spotlight.module.css`, `Wallpaper.module.css` | R3 |
| `styles/r18-apple-motion.css` | 25 | 0 | Transform/opacity-only segmented pill indicator (`.motion-indicator`) & reduced-motion guard | `web/src/shell/StationWindow.module.css` | R3 |
| `styles/settings.css` | 83 | 1 | macOS-style Settings window, sidebar, grouped rows, switches, storage bar | `web/src/stations/settings/Settings.module.css` | R4 (Settings) |
| `styles/r18-school-quicklook.css` | 22 | 0 | School board card sizing + Quick Look scrim/card/artwork/prompt modal | `web/src/stations/school/School.module.css` + `web/src/components/QuickLook.module.css` | R4 (School) |
| `styles/engine.css` | 7,247 | 3 | Master Engine HUD & legacy Apple domain styles (Orbital, Pipelines, Fleet, Overview, Knowledge, System, Life, School, Fitness, Money) | `web/src/styles/engine.css` (split into `stations/<name>/<Name>.module.css` across R4–R5) | R4 / R5 |
| `styles/r18-engine-panels.css` | 46 | 0 | Outer-pane-only Engine backdrop blur + `.r18-enter` stagger + `.r18-panel-ring` click pulse | `web/src/stations/engine/Engine.module.css` | R5 |
| `styles/r18-engine-pipelines.css` | 49 | 0 | Pipeline project list spacing & inspector card rhythm refinement | `web/src/stations/engine/pipelines/Pipelines.module.css` | R5 |

---

## 7. Assets & Vendor Map

### 7A. `assets/` (81 Files)

| Asset Path | Category | Referenced By | Disposition & Target Path |
|---|---|---|---|
| `assets/LICENSE-hubble.txt` | Other | — | Keep in `web/public/assets/LICENSE-hubble.txt` |
| `assets/earth/LICENSE-threejs.txt` | Earth 3D Textures | License notice for Three.js / Earth textures | Keep license in `web/public/assets/earth/LICENSE-threejs.txt` |
| `assets/earth/earth_atmos_2048.jpg` | Earth 3D Textures | `js/earth.js` | Keep in `web/public/assets/earth/earth_atmos_2048.jpg` (required by protected `js/earth.js`) |
| `assets/earth/earth_clouds_1024.png` | Earth 3D Textures | `js/earth.js` | Keep in `web/public/assets/earth/earth_clouds_1024.png` (required by protected `js/earth.js`) |
| `assets/earth/earth_lights_2048.png` | Earth 3D Textures | `js/earth.js` | Keep in `web/public/assets/earth/earth_lights_2048.png` (required by protected `js/earth.js`) |
| `assets/earth/earth_normal_2048.jpg` | Earth 3D Textures | `js/earth.js` | Keep in `web/public/assets/earth/earth_normal_2048.jpg` (required by protected `js/earth.js`) |
| `assets/earth/earth_specular_2048.jpg` | Earth 3D Textures | `js/earth.js` | Keep in `web/public/assets/earth/earth_specular_2048.jpg` (required by protected `js/earth.js`) |
| `assets/fonts/LICENSE-geist.txt` | Self-Hosted Fonts | Geist SIL OFL 1.1 license | Keep license in `web/public/assets/fonts/LICENSE-geist.txt` |
| `assets/fonts/fonts.css` | Self-Hosted Fonts | `gallery.html`, `index.html` | Keep in `web/public/assets/fonts/fonts.css` (imported by Engine HUD `@font-face`) |
| `assets/fonts/geist-400.woff2` | Self-Hosted Fonts | — | Keep in `web/public/assets/fonts/geist-400.woff2` (imported by Engine HUD `@font-face`) |
| `assets/fonts/geist-500.woff2` | Self-Hosted Fonts | — | Keep in `web/public/assets/fonts/geist-500.woff2` (imported by Engine HUD `@font-face`) |
| `assets/fonts/geist-600.woff2` | Self-Hosted Fonts | — | Keep in `web/public/assets/fonts/geist-600.woff2` (imported by Engine HUD `@font-face`) |
| `assets/fonts/geist-mono-400.woff2` | Self-Hosted Fonts | — | Keep in `web/public/assets/fonts/geist-mono-400.woff2` (imported by Engine HUD `@font-face`) |
| `assets/fonts/geist-mono-500.woff2` | Self-Hosted Fonts | — | Keep in `web/public/assets/fonts/geist-mono-500.woff2` (imported by Engine HUD `@font-face`) |
| `assets/generated/PROMPTS.md` | Provenance / Prompts | Documentation | Docs-only prompt record; do not bundle into `web/dist` |
| `assets/generated/news-chips.webp` | Money News Media | `js/domains.js`, `js/wallpaper.js` | Keep in `web/public/assets/generated/news-chips.webp` (Money Stocks News cards) |
| `assets/generated/news-ev.webp` | Money News Media | `js/domains.js`, `js/wallpaper.js` | Keep in `web/public/assets/generated/news-ev.webp` (Money Stocks News cards) |
| `assets/generated/news-markets.webp` | Money News Media | `js/domains.js`, `js/wallpaper.js` | Keep in `web/public/assets/generated/news-markets.webp` (Money Stocks News cards) |
| `assets/generated/space-plate.webp` | Backdrop Plate | `styles/liquid-glass.css` | Keep in `web/public/assets/generated/space-plate.webp` (`styles/shell-v2.css`) |
| `assets/generated/wallpapers/fitness.webp` | Station Wallpapers | `js/wallpaper.js` | Keep in `web/public/assets/generated/wallpapers/fitness.webp` (served by `web/server/serve.mjs`; `server.py` currently 403s `.webp`) |
| `assets/generated/wallpapers/knowledge.webp` | Station Wallpapers | `js/wallpaper.js` | Keep in `web/public/assets/generated/wallpapers/knowledge.webp` (served by `web/server/serve.mjs`; `server.py` currently 403s `.webp`) |
| `assets/generated/wallpapers/life.webp` | Station Wallpapers | `js/wallpaper.js` | Keep in `web/public/assets/generated/wallpapers/life.webp` (served by `web/server/serve.mjs`; `server.py` currently 403s `.webp`) |
| `assets/generated/wallpapers/money.webp` | Station Wallpapers | `js/wallpaper.js` | Keep in `web/public/assets/generated/wallpapers/money.webp` (served by `web/server/serve.mjs`; `server.py` currently 403s `.webp`) |
| `assets/generated/wallpapers/school.webp` | Station Wallpapers | `js/wallpaper.js` | Keep in `web/public/assets/generated/wallpapers/school.webp` (served by `web/server/serve.mjs`; `server.py` currently 403s `.webp`) |
| `assets/generated/wallpapers/settings.webp` | Station Wallpapers | `js/wallpaper.js` | Keep in `web/public/assets/generated/wallpapers/settings.webp` (served by `web/server/serve.mjs`; `server.py` currently 403s `.webp`) |
| `assets/generated/workout-run.webp` | Fitness Workout Media | `js/domains.js`, `js/wallpaper.js` | Keep in `web/public/assets/generated/workout-run.webp` (Fitness Workouts cards) |
| `assets/generated/workout-strength.webp` | Fitness Workout Media | `js/domains.js`, `js/wallpaper.js` | Keep in `web/public/assets/generated/workout-strength.webp` (Fitness Workouts cards) |
| `assets/generated/workout-yoga.webp` | Fitness Workout Media | `js/domains.js`, `js/wallpaper.js` | Keep in `web/public/assets/generated/workout-yoga.webp` (Fitness Workouts cards) |
| `assets/harness-logos/SOURCES.md` | Harness Marks | Attribution manifest | Keep source notice in repo (`assets/harness-logos/SOURCES.md`); not bundled |
| `assets/harness-logos/antigravity.svg` | Harness Marks | `js/orb.js` | Keep in `web/public/assets/harness-logos/antigravity.svg` (`HarnessOrb.tsx`) |
| `assets/harness-logos/claude.svg` | Harness Marks | `js/orb.js` | Keep in `web/public/assets/harness-logos/claude.svg` (`HarnessOrb.tsx`) |
| `assets/harness-logos/codex.svg` | Harness Marks | `js/orb.js` | Keep in `web/public/assets/harness-logos/codex.svg` (`HarnessOrb.tsx`) |
| `assets/harness-logos/cursor.svg` | Harness Marks | `js/orb.js` | Removed in E2 (Cursor retired; `HarnessSprite` replaces the logo) |
| `assets/harness-logos/deepseek.svg` | Harness Marks | `js/orb.js` | Keep in `web/public/assets/harness-logos/deepseek.svg` (`HarnessOrb.tsx`) |
| `assets/harness-logos/gemini.svg` | Harness Marks | `js/orb.js` | Keep in `web/public/assets/harness-logos/gemini.svg` (`HarnessOrb.tsx`) |
| `assets/harness-logos/grok.svg` | Harness Marks | `js/orb.js` | Keep in `web/public/assets/harness-logos/grok.svg` (`HarnessOrb.tsx`) |
| `assets/harness-logos/hermes.png` | Harness Marks | `js/orb.js` | Keep in `web/public/assets/harness-logos/hermes.png` (`HarnessOrb.tsx`) |
| `assets/harness-logos/opencode.svg` | Harness Marks | `js/orb.js` | Keep in `web/public/assets/harness-logos/opencode.svg` (`HarnessOrb.tsx`) |
| `assets/harness-logos/perplexity.svg` | Harness Marks | `js/orb.js` | Keep in `web/public/assets/harness-logos/perplexity.svg` (`HarnessOrb.tsx`) |
| `assets/hubble-backdrop.jpg` | Sky Backdrop | `js/wallpaper.js`, `styles/tokens.css` | Keep in `web/public/assets/hubble-backdrop.jpg` (Hubble sky mode + `test_design_system.py`) |
| `assets/models/claude.glb` | 3D GLB Models | `js/shell.js` | Keep in `web/public/assets/models/claude.glb` (referenced in `HARNESS_PROVENANCE.modelAsset`; check R6 usage) |
| `assets/models/codex.glb` | 3D GLB Models | `js/shell.js` | Keep in `web/public/assets/models/codex.glb` (referenced in `HARNESS_PROVENANCE.modelAsset`; check R6 usage) |
| `assets/models/deepseek.glb` | 3D GLB Models | Unreferenced on disk | Unreferenced in DOM/JS; retire or keep archived in R6 (`assets/models/deepseek.glb`) |
| `assets/models/engine-core.glb` | 3D GLB Models | `js/shell.js` | Keep in `web/public/assets/models/engine-core.glb` (referenced in `HARNESS_PROVENANCE.modelAsset`; check R6 usage) |
| `assets/models/gemini.glb` | 3D GLB Models | `js/shell.js` | Keep in `web/public/assets/models/gemini.glb` (referenced in `HARNESS_PROVENANCE.modelAsset`; check R6 usage) |
| `assets/models/grokbot.glb` | 3D GLB Models | Unreferenced on disk | Unreferenced in DOM/JS; retire or keep archived in R6 (`assets/models/grokbot.glb`) |
| `assets/models/opencode.glb` | 3D GLB Models | Unreferenced on disk | Unreferenced in DOM/JS; retire or keep archived in R6 (`assets/models/opencode.glb`) |
| `assets/models/perplexity.glb` | 3D GLB Models | Unreferenced on disk | Unreferenced in DOM/JS; retire or keep archived in R6 (`assets/models/perplexity.glb`) |
| `assets/models/xai.glb` | 3D GLB Models | Unreferenced on disk | Unreferenced in DOM/JS; retire or keep archived in R6 (`assets/models/xai.glb`) |
| `assets/sprites/brands/LICENSE-simple-icons-CC0.md` | Brand SVG Sprites | Simple Icons CC0 license | Keep license notice (`assets/sprites/brands/LICENSE-simple-icons-CC0.md`) |
| `assets/sprites/brands/anthropic.svg` | Brand SVG Sprites | `js/shell.js` | Keep in `web/public/assets/sprites/brands/anthropic.svg` (`HARNESS_PROVENANCE.brandSvg`) |
| `assets/sprites/brands/googlegemini.svg` | Brand SVG Sprites | `js/shell.js` | Keep in `web/public/assets/sprites/brands/googlegemini.svg` (`HARNESS_PROVENANCE.brandSvg`) |
| `assets/sprites/brands/perplexity.svg` | Brand SVG Sprites | Unreferenced on disk | Unreferenced in DOM/JS (`perplexity.svg`, `x.svg`); Retire in R6 (or move to `web/public/assets/sprites/brands/perplexity.svg` if later wired) |
| `assets/sprites/brands/x.svg` | Brand SVG Sprites | Unreferenced on disk | Unreferenced in DOM/JS (`perplexity.svg`, `x.svg`); Retire in R6 (or move to `web/public/assets/sprites/brands/x.svg` if later wired) |
| `assets/sprites/mascots/LICENSE-clawd.txt` | Harness Mascots | Clawd mascot license | Keep license notice (`assets/sprites/mascots/LICENSE-clawd.txt`) |
| `assets/sprites/mascots/claude.svg` | Harness Mascots | Unreferenced on disk | Unreferenced in DOM/JS; Retire in R6 (or move to `web/public/assets/sprites/mascots/claude.svg` if later wired) |
| `assets/sprites/mascots/clawd-error.png` | Harness Mascots | Unreferenced on disk | Unreferenced in DOM/JS; Retire in R6 (or move to `web/public/assets/sprites/mascots/clawd-error.png` if later wired) |
| `assets/sprites/mascots/clawd-idle.png` | Harness Mascots | `js/assistant.js`, `js/shell.js`, `js/wallpaper.js` | Keep in `web/public/assets/sprites/mascots/clawd-idle.png` (Athena fallback & `HARNESS_PROVENANCE.mascot`) |
| `assets/sprites/mascots/clawd-thinking.png` | Harness Mascots | Unreferenced on disk | Unreferenced in DOM/JS; Retire in R6 (or move to `web/public/assets/sprites/mascots/clawd-thinking.png` if later wired) |
| `assets/sprites/mascots/clawd-typing.png` | Harness Mascots | `js/shell.js`, `js/wallpaper.js` | Keep in `web/public/assets/sprites/mascots/clawd-typing.png` (Athena fallback & `HARNESS_PROVENANCE.mascot`) |
| `assets/sprites/mascots/cursor.svg` | Harness Mascots | `js/shell.js` | Removed in E2 (Cursor retired from `HARNESS_PROVENANCE`) |
| `assets/sprites/mascots/deepseek.svg` | Harness Mascots | `js/shell.js` | Keep in `web/public/assets/sprites/mascots/deepseek.svg` (Athena fallback & `HARNESS_PROVENANCE.mascot`) |
| `assets/sprites/mascots/grokbot-blob-orange.svg` | Harness Mascots | `js/shell.js` | Keep in `web/public/assets/sprites/mascots/grokbot-blob-orange.svg` (Athena fallback & `HARNESS_PROVENANCE.mascot`) |
| `assets/sprites/mascots/grokbot-icon.svg` | Harness Mascots | `js/shell.js` | Keep in `web/public/assets/sprites/mascots/grokbot-icon.svg` (Athena fallback & `HARNESS_PROVENANCE.mascot`) |
| `assets/sprites/mascots/lh-codex.svg` | Harness Mascots | `js/shell.js` | Keep in `web/public/assets/sprites/mascots/lh-codex.svg` (Athena fallback & `HARNESS_PROVENANCE.mascot`) |
| `assets/sprites/mascots/openai.svg` | Harness Mascots | Unreferenced on disk | Unreferenced in DOM/JS; Retire in R6 (or move to `web/public/assets/sprites/mascots/openai.svg` if later wired) |
| `assets/sprites/mascots/opencode.svg` | Harness Mascots | Unreferenced on disk | Unreferenced in DOM/JS; Retire in R6 (or move to `web/public/assets/sprites/mascots/opencode.svg` if later wired) |
| `assets/sprites/orbs/LICENSE-thinking-orbs.txt` | Thinking Orb Sprites | Thinking orbs license | Keep license notice (`assets/sprites/orbs/LICENSE-thinking-orbs.txt`) |
| `assets/sprites/orbs/dark-breathing-64.png` | Thinking Orb Sprites | `js/shell.js`, `js/wallpaper.js` | Keep in `web/public/assets/sprites/orbs/dark-breathing-64.png` (`HARNESS_PROVENANCE.orb` & comm bar) |
| `assets/sprites/orbs/dark-composing-64.png` | Thinking Orb Sprites | `js/shell.js`, `js/wallpaper.js` | Keep in `web/public/assets/sprites/orbs/dark-composing-64.png` (`HARNESS_PROVENANCE.orb` & comm bar) |
| `assets/sprites/orbs/dark-connecting-64.png` | Thinking Orb Sprites | Unreferenced on disk | Unreferenced in DOM/JS (`dark-connecting-64.png`, `dark-listening-64.png`); Retire in R6 |
| `assets/sprites/orbs/dark-listening-64.png` | Thinking Orb Sprites | Unreferenced on disk | Unreferenced in DOM/JS (`dark-connecting-64.png`, `dark-listening-64.png`); Retire in R6 |
| `assets/sprites/orbs/dark-searching-64.png` | Thinking Orb Sprites | `js/shell.js`, `js/wallpaper.js` | Keep in `web/public/assets/sprites/orbs/dark-searching-64.png` (`HARNESS_PROVENANCE.orb` & comm bar) |
| `assets/sprites/orbs/dark-shaping-64.png` | Thinking Orb Sprites | `js/shell.js`, `js/wallpaper.js` | Keep in `web/public/assets/sprites/orbs/dark-shaping-64.png` (`HARNESS_PROVENANCE.orb` & comm bar) |
| `assets/sprites/orbs/dark-solving-64.png` | Thinking Orb Sprites | `js/shell.js`, `js/wallpaper.js` | Keep in `web/public/assets/sprites/orbs/dark-solving-64.png` (`HARNESS_PROVENANCE.orb` & comm bar) |
| `assets/sprites/orbs/dark-weaving-64.png` | Thinking Orb Sprites | `js/shell.js`, `js/wallpaper.js` | Keep in `web/public/assets/sprites/orbs/dark-weaving-64.png` (`HARNESS_PROVENANCE.orb` & comm bar) |
| `assets/sprites/orbs/dark-working-64.png` | Thinking Orb Sprites | `index.html`, `js/shell.js`, `js/wallpaper.js` | Keep in `web/public/assets/sprites/orbs/dark-working-64.png` (`HARNESS_PROVENANCE.orb` & comm bar) |
| `assets/sprites/vetaos-mark.svg` | Brand Favicon | `gallery.html` | Keep in `web/public/assets/sprites/vetaos-mark.svg` (`gallery.html` favicon) |
| `assets/wallpapers/local/manifest.json` | Local Wallpapers | Manifest for `sonoma-*.webp` | Keep or retire with legacy wallpaper switcher in R6 (`assets/wallpapers/local/manifest.json`) |
| `assets/wallpapers/local/sonoma-day.webp` | Local Wallpapers | — | Keep in `web/public/assets/wallpapers/local/sonoma-day.webp` (`styles/engine.css`) |
| `assets/wallpapers/local/sonoma-night.webp` | Local Wallpapers | — | Keep in `web/public/assets/wallpapers/local/sonoma-night.webp` (`styles/engine.css`) |

### 7B. `vendor/` (18 Files) + Protected `js/earth.js`

| Vendor / Script Path | Used By | Target in React Rebuild (`web/`) |
|---|---|---|
| `js/earth.js` (protected) | `index.html:1223`, `EarthStage.tsx` | Keep byte-identical at `js/earth.js` (copied/served as static ES module in R5/R6; never edited) |
| `vendor/three.module.min.js` | `index.html:22`, `js/earth.js:9` | Keep at `web/public/vendor/three.module.min.js` so unmodified `js/earth.js` relative import `../vendor/three.module.min.js` resolves |
| `vendor/three.core.min.js` | Imported by `vendor/three.module.min.js` | Keep at `web/public/vendor/three.core.min.js` alongside `three.module.min.js` |
| `vendor/OrbitControls.js` | `js/earth.js:10` | Keep at `web/public/vendor/OrbitControls.js` so unmodified `js/earth.js` import `../vendor/OrbitControls.js` resolves |
| `vendor/uplot/uPlot.iife.min.js` | `index.html:1216`, `gallery.html:378`, `js/charts.js` | Port to npm `uplot` ES import in `web/src/components/Chart.tsx` (or keep in `web/public/vendor/uplot/` until R6) |
| `vendor/uplot/uPlot.min.css` | `index.html:1215`, `gallery.html:15` | Import via `uplot/dist/uPlot.min.css` in `web/src/components/Chart.tsx` |
| `vendor/uplot/LICENSE` | Attribution | Preserve license attribution in `LICENSES/` |
| `vendor/liquid-glass/displacement-map.js` | `index.html:1211`, `js/liquid-glass.js` | Port displacement map generator into `web/src/components/GlassSurface.tsx` (MIT) |
| `vendor/liquid-glass/LICENSE` | Attribution | Preserve MIT license notice in `LICENSES/` |
| `vendor/liquid-glass/SOURCES.md` | Attribution | Preserve source provenance notice (or Retire in R6 once consolidated in `LICENSES/`) |
| `vendor/gridstack/gridstack-all.js` | `gallery.html:381` only | Retire in R6 unless Gallery Layout section keeps Gridstack demo (`web/src/gallery/GalleryPage.tsx`) |
| `vendor/gridstack/gridstack.min.css` | `gallery.html:14` only | Retire in R6 alongside `gridstack-all.js` |
| `vendor/gridstack/LICENSE` | Attribution | Retire in R6 alongside `gridstack-all.js` (or keep attribution in `LICENSES/`) |
| `vendor/macos-web/Dock.svelte` | Reference source for `shell-v2.css` & `dock-magnify.js` | Reference-only Svelte file; Retire in R6 (`web/src/shell/Dock.tsx` replaces it) |
| `vendor/macos-web/DockItem.svelte` | Reference source for `shell-v2.css` & `dock-magnify.js` | Reference-only Svelte file; Retire in R6 (`web/src/shell/Dock.tsx` replaces it) |
| `vendor/macos-web/TopBar.svelte` | Reference source for `shell-v2.css` | Reference-only Svelte file; Retire in R6 (`web/src/shell/MenuBar.tsx` replaces it) |
| `vendor/macos-web/LICENSE` | Attribution | Keep MIT attribution in `LICENSES/` |
| `vendor/macos-web/SOURCES.md` | Attribution | Keep source provenance notice (or Retire in R6 once consolidated in `LICENSES/`) |
| `vendor/README.md` | Documentation | Keep vendor index updated or Retire in R6 |

---

## 8. Self-Audit Summary

| Category | Exact Count | Coverage Proof |
|---|---|---|
| Target Routes (Section 1) | 15 routes + 11 query parameters | All 15 v3 plan routes (`/`, `/life`, `/school`, `/fitness`, `/money`, `/knowledge`, `/settings`, `/engine`, `/engine/map`, `/engine/pipelines`, `/engine/fleet`, `/engine/overview`, `/engine/system`, `/engine/workspaces`, `/gallery`) mapped |
| Keyboard Shortcuts (Section 2B) | 16 shortcut bindings | Every `keydown` handler across all 19 `js/*.js` files documented |
| Static `data-testid` values (Section 3A + `nav.js` selectors) | 34 static HTML/JS + 11 `nav.js` literal selectors + 17 journey-matched dynamic IDs = 62 unique concrete `data-testid`s | Verified 0 missing across `index.html`, `gallery.html`, `js/*.js`, and all 13 `tests/interaction/journeys/*.json` |
| Dynamic `data-testid` patterns (Section 3B) | 10 dynamic template patterns (124+ concrete values) | Every dynamic `dataset.testid` / `setAttribute('data-testid', ...)` enumerated with concrete values |
| HTML DOM IDs (`index.html` + `gallery.html`) | 289 unique IDs (263 `index.html` + 26 `gallery.html`) | Verified 0 missing in Section 4A & 4B |
| JS-Created / Cloned IDs (Section 4C) | 14 groups (13 `fleet-insp-*` + 25 SVG gradient IDs + 11 JS-created literal IDs) | Verified 0 missing in Section 4C |
| Total Checked Unique IDs (Section 4A–4E combined) | 374 unique literal/statically-resolved IDs (HTML + JS-queried + resolved `inspector-*` / `fleet-insp-*` slots + ARIA/`for` + legacy defensive queries; plus 46 JS-created SVG/template IDs in Section 4C) | Verified 0 missing across `getElementById`, `querySelector('#...')`, `querySelectorAll('#...')`, `closest('#...')`, `js/shell.js:1549-1568` prefix expansion, and ARIA refs |
| `tokens.json` & Stylesheets (Section 6) | 324 tokens + 15 `styles/*.css` files | All 324 custom properties and all 15 CSS files mapped |
| Assets & Vendor Files (Section 7) | 81 `assets/` files + 18 `vendor/` files + protected `js/earth.js` | Every file on disk categorized as Keep, Port, or Retire in R6 |

Verification command run from repo root:
```bash
python3 /Users/aayan/.hermes/cache/scratch/r0-verify-check.py
```
- Result: `missing_testids == 0`, `missing_ids == 0`, `missing_files == 0`, `missing_dispositions == 0`, exit code `0`.
