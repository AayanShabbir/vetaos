# VetaOS Human-Verified Polish Plan

> **For agentic workers:** Each phase runs the same loop: **Decide → Engineer → Verify**. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every VetaOS screen looks, reads and *feels* right to a person clicking through it. That covers Apple-grade stations, a calm and deliberate Engine HUD, and smooth 60 fps motion. Each part is proven by a verifier that really clicks, types and watches, not by static screenshots.

**Architecture:**
- The work is split into 12 phases, one per part of the product.
- Every phase opens with a **Decision Point**: a designer audits the live build by clicking, then Root locks a numbered change list and asks Aayan only about taste calls.
- An **Engineer** then fixes the whole list in depth in an isolated git worktree.
- An independent **Verifier** then walks scripted and free-form click journeys, scores the phase on a human rubric, and passes or fails it.
- Failures go back to the Engineer, with at most 2 repair loops before Root escalates.

**Tech Stack:**
- Repo: plain HTML/CSS/JS (no build step), at `~/code/vetaos-engine-design`, branch `design/wip-2026-11-27` (HEAD `2c30eac`).
- Test runners: Python pytest and Node `.cjs` tests.
- Interaction testing: Playwright on the rig `thedon` (GTX 1660, Chromium with Vulkan).
- Real-GPU feel check: Aayan's Mac browser via `browser_exec local=true`.

**Spec:**
- Aayan's feedback of 2026-11-28 (quoted under Source Requirements).
- `VetaVault/VetaOS/VetaOS Design/10-Design-Canon.md`.
- Run log: `VetaVault/VetaOS/VetaOS Design/22-Autonomous-Run.md`.

---

## Source Requirements (Aayan's feedback, 2026-11-28)

| # | Requirement | Phase |
|---|---|---|
| R1 | "It's slow, we need to fix that." Must stay fast through every later change | P0 gate, every phase |
| R2 | Top bar "Athena Search" looks weird | P1 |
| R3 | Bottom Dock looks old; needs Apple-like, proper Liquid Glass | P1 |
| R4 | Background should relate to the station theme and show through liquid glass | P1 |
| R5 | Fonts need adjustment (e.g. "Weekly Move kcal" jammed against 800) | P2–P7, P8–P10 |
| R6 | Life and Engine: improve each part | P2, P8–P10 |
| R7 | Tabs slightly see-through | P1 (system), each station |
| R8 | Too much empty space at the sides | every station phase |
| R9 | Font spacing needs fixing | every station phase |
| R10 | Apple-style animations when clicking | P1 (system), each station |
| R11 | Workspaces / Harness / Orchestration / Earth Shader Calibration look awkward and overlap | P9 |
| R12 | School: an image of the actual assignment next to each assignment | P3 |

**Known open defects carried in** (from the R18 merge, Root's screenshot review):
- **Life:** Activity labels are squeezed against the right edge.
- **School:** half-cut thumbnails at the column scroll edges.
- **Station switch:** no outgoing fade.
- **Motion:** none of it has been verified by real interaction yet.
- **Dock:** Liquid Glass quality not yet confirmed by Aayan.

## Global Constraints (apply to every phase)

**Look and type**
- Engine keeps its HUD identity: Geist / Geist Mono, 45° chamfers, cyan `#6FE3FF`, dense, sharp starfield and Earth, no iOS blue.
- Non-Engine stations are macOS Tahoe dark: `-apple-system` font, Apple dark system colours, rounded corners, Liquid Glass.
- Minimum type is 11px for DOM text and SVG `<text>` (`tests/type_floor.cjs`).

**Data and copy**
- Sample data stays realistic with no DEMO/SAMPLE labels on screen (Canon line 90).
- Numbers agree across stations (paper portfolio, harness gate states, counts).

**Code**
- No `innerHTML` / `insertAdjacentHTML` outside `js/earth.js`.
- No CDNs, remote fonts or network fetches.
- Wallpapers live in `assets/generated/wallpapers/`; personal wallpapers stay git-ignored.
- These files must stay byte-identical: `js/earth.js`, `server.py`, `tests/test_bridge_host_static_security.py`, `tests/test_capture_security.py`.

**Performance budget** (checked in every Verify step)
- Idle: ≥ 58 fps on Life and Engine.
- During any click animation: ≥ 50 fps, with no frame over 50 ms.
- No long task over 250 ms after load.
- Animate only transform and opacity.
- No backdrop-filter nested inside another backdrop-filter, and none on repeated small elements such as orbs or cards.

**Motion**
- Every animation has a `prefers-reduced-motion` off switch.

**Gates and process**
- Existing gates stay green: pytest; `test_charts`, `test_earth_location_mapping`, `test_engine_ui`, `test_v4_pipeline_pointer`, `test_life_today`, `test_orb_status` and `test_school_quicklook`; and the alignment and type-floor gate (`rig_gate.sh`) on every route the phase touches, at 1440×900 and 1920×1080.
- No agent pushes or merges. Root merges after the Verifier passes.

## The Phase Loop (identical for every phase)

**Step A: Decision Point.** Owner: `designer` audits, Root decides.
- [ ] The designer runs the phase's click journeys (Interaction Harness, P0) on the current build.
- [ ] The designer reads the frame strips and screenshots and returns a **Findings list**. Each finding carries a number, the screen, what a person would notice, a severity (blocker / major / minor) and the fix it proposes.
- [ ] Root turns the Findings list into a **Change List** (`VetaVault/.../Phases/Pn-change-list.md`). Each item gets an ID, a precise spec (values, not adjectives) and an acceptance check the Verifier can perform by clicking.
- [ ] **Taste calls go to Aayan** in one `clarify` form, with choices and a recommended option. Examples: Dock glass strength, wallpaper choice, how dense a card is. Engineering calls Root makes itself.
- [ ] The Change List is frozen. Anything found later becomes a new item in the next loop, not mid-fix scope creep.

**Step B: Engineer.** Owner: `engineer` profile (`gpt-6.1-terra` via openai-codex; falls back to `grok-4.7` via xai-oauth on 429).
- [ ] Work in its own worktree: `git worktree add -b pn/<phase> ../vetaos-pn-<phase> HEAD`.
- [ ] Fix **every** Change List item to its root cause, not with cosmetic patches. Where a value repeats, move it into a shared token or helper.
- [ ] Add or extend a test for each item a script can check: DOM geometry, state, text, timing.
- [ ] Run the full local gates plus the phase's harness journeys, then commit per item group.
- [ ] Return a ledger with one row per Change List ID: status (done / partial / blocked), commit, test name and evidence path. **A "done" row without evidence counts as not done.**

**Step C: Verifier.** Owner: `verifier` profile (`claude-haiku-5-5` via anthropic). It must be independent: it never sees the Engineer's reasoning, only the build and the Change List.
- [ ] **Scripted journeys:** run every journey for the phase through the Interaction Harness at 1440×900 and 1920×1080. Collect the frame strips, fps during interaction, console errors and failed requests.
- [ ] **Free exploration:** at least 10 minutes of unscripted clicking. Click everything that looks clickable, try the keyboard (Tab, Enter, Esc, arrow keys), resize the window, switch away and back. Report anything that surprises a person.
- [ ] **Real-GPU feel check:** open the build on Aayan's Mac with `browser_exec local=true` and repeat the 3 most important journeys. Record screenshots and click results.
- [ ] **Change List check:** confirm each item by performing its acceptance check: PASS / FAIL with evidence.
- [ ] **Human Rubric:** score every screen in the phase (rubric below).
- [ ] Write the verdict to `VetaVault/.../Phases/Pn-verify.md`. The phase **passes** only if all of these hold:
  - every Change List item passes;
  - every rubric line is ≥ 4/5;
  - the performance budget holds;
  - all gates are green;
  - there are no blockers or majors from free exploration.
- [ ] On FAIL, the failed items go back to Step B (repair loop). The cap is **2 repair loops**; after that Root escalates to Aayan with the evidence and options.

**Step D: Root accept.**
- [ ] Root re-runs the gates on the merged result itself and looks at the key frames.
- [ ] Root merges the worktree, updates `22-Autonomous-Run.md`, and sends Aayan a short phase report with before and after screenshots.

### Human Rubric (Verifier scores 1–5 per screen; pass = ≥ 4 on every line)

| Line | Question a real person would ask |
|---|---|
| H1 First glance | Within 3 seconds, do I know what this screen is for and where to look first? |
| H2 Readability | Is every word comfortable to read: size, contrast on the glass, nothing squeezed, clipped or touching? |
| H3 Spacing and balance | Do the margins and gutters feel intentional, with no big empty bands and nothing crammed? Does it use 1920 well? |
| H4 Clickability | Can I tell what is clickable, does it respond the instant I click, and does it do what I expected? |
| H5 Motion | Do animations feel native (Apple) or crisp (Engine) — smooth, short, never janky or in the way? |
| H6 Consistency | Do the same things look and behave the same across screens, and do the numbers agree? |
| H7 Polish | Would I believe a top Apple or design team shipped this? Any element look cheap, old or off-theme? |
| H8 Speed | Does it ever feel slow: on load, while switching, scrolling or hovering? |

---

## Phase 0: Interaction Harness and Baseline

**Covers:** the tooling every later Verifier depends on, plus a scored "before" baseline of the current build.

**Files:**
- Create: `tests/interaction/harness.cjs`
  - `runJourney(page, journey) -> {steps, frames, fps, errors}`
  - `captureStrip(page, ms, everyMs) -> png[]`
  - `measureFps(page, ms) -> {fps, worstFrameMs}`
- Create: `tests/interaction/journeys/*.json`, one file per phase. Each journey is a list of `{action: click|hover|key|scroll|resize|wait, target: selector|text, expect: {...}}`.
- Create: `~/.hermes/cache/scratch/vetaos-run/rig_journey.sh <repo> <out> <journey.json>`. It syncs the repo to the rig, serves it, runs the harness in GPU Chromium and copies the results back.
- Create: `tests/test_interaction_harness.cjs`. It is a self-test against a fixture page and checks that click, expect and fps capture work.

**Decision Point:** Root defines the journey list per phase and the strip timing: 0–600 ms after each click, one frame every 40 ms, contact-sheet PNG.

**Engineer:** builds the harness and journeys. It also exposes stable `data-testid` hooks where selectors are brittle; that is the only product-code change allowed in this phase.

**Verifier:**
- Proves the harness catches a planted regression on a throwaway branch: it adds a 300 ms layout-thrash animation and a clipped label, and confirms the harness reports both.
- Runs the Human Rubric on all 14 screens of `2c30eac`. The result is the **baseline scorecard** that later phases must beat.

**Exit:** harness self-test green; planted regressions detected; baseline scorecard saved.

## Phase 1: Shell (Menu Bar, Dock, Wallpapers, Glass System, Station Switching)

**Covers:** R1, R2, R3, R4, R7 and R10 at the system level. This must land before the station phases, because every station inherits it.

**Journeys:**
- Hover across the whole Dock slowly, then fast.
- Click each of the 7 Dock icons in turn, then quickly back and forth.
- Open and close Athena and Search with the mouse and with the keyboard (⌘K, Esc).
- Resize between 1280, 1440 and 1920.
- Turn on reduced motion and repeat.

**Decision Point focus:**
- **Dock:** glass strength, magnification, label pill and bounce. Aayan picks between 2–3 rendered variants.
- **Menu bar:** icon set, clock format, per-station menu words.
- **Wallpapers:** whether each station's wallpaper reads correctly through its window, and crossfade timing.
- **Shared glass tokens** for window, sidebar, tab bar and segmented control, so every station draws from one set of values.
- **Station switch:** incoming spring plus the missing outgoing fade.

**Verifier must see in the frame strips:**
- Dock magnification is continuous with no jumps.
- Switching shows both the outgoing and incoming animation, with no blank frame between them.
- Wallpaper crossfades without flashing.
- ≥ 50 fps while hovering the Dock and switching.

## Phase 2: Life (Today, Week, Goals)

**Covers:** R5, R6, R8, R9 and R10, plus the known Activity-card defect.

**Journeys:**
- Today → Week → Goals using the segmented control (the pill should slide).
- Click every widget.
- Check every cross-station widget opens the right station.
- Tick and untick a task.
- Hover cards.
- Compare at 1920.

**Decision Point focus:**
- Card hierarchy and density.
- The hero glance tiles.
- Activity row alignment.
- Week focus-bar data (the 7.0 h note vs 7.1 / 6.4 / 6.9 on screen — Aayan's call).
- The Goals layout.
- How 1920 fills the extra width.

## Phase 3: School (Board, Calendar, Courses, Assignment Previews)

**Covers:** R12, R5, R8 and R9.

**Journeys:**
- Click every assignment's preview and close it with the ✕, with Esc and by clicking outside; focus must return to the card.
- Scroll each column; the scroll edges should fade, not cut a preview in half.
- Use the course filter chips, search and quick-add.
- Switch between the Board, Calendar and Courses tabs.

**Decision Point focus:**
- **What "an image of the actual assignment" means: an owner decision with three options.**
  - **(a)** Keep the drawn previews shaped like each assignment type.
  - **(b)** Generate a realistic page image per assignment with `image_generate`.
  - **(c)** Use real files: Aayan drops PDFs into a git-ignored `assets/private/school/` folder, and the app renders their first page locally.
  - Root recommends (c) if the files are available, otherwise (b).
- Thumbnail size and placement.
- Quick Look content and motion.

## Phase 4: Fitness (Summary, Workouts, Trends, Body Scan)

**Covers:** R5 ("Weekly Move kcal" and other chart typography), R8, R9 and R10.

**Journeys:**
- Click through the tabs.
- Hover the chart bars and points for tooltips.
- Open each workout card.
- Interact with the body scan.
- Check every chart's axes, units and labels at both widths.

**Decision Point focus:**
- Chart type scale (axis 11px, values tabular).
- Where units live.
- Ring and legend alignment.
- Workout card imagery and sizing.

## Phase 5: Money (Watchlist, Chart, Stats, Position, News)

**Journeys:**
- Click every watchlist row: the chart, stats and header must update together.
- Click every range pill.
- Hover the chart crosshair.
- Open the news cards.
- Compare at 1920.

**Decision Point focus:**
- Watchlist density.
- Chart axis typography.
- Stats grid spacing.
- Agreement of the paper-account numbers with Life.
- Whether hover and press motion feels like Apple Stocks.

## Phase 6: Knowledge (Tree, Note, Graph, Backlinks, Outline/Properties)

**Journeys:**
- Expand and collapse folders.
- Open several notes.
- Click graph nodes and backlinks; the note must change.
- Switch between the Outline and Properties tabs.
- Hover long titles to see the full title.

**Decision Point focus:**
- Reading width and line height of the note.
- Graph label legibility.
- Removing the "Snapshot checks" bullets.
- Sidebar ellipsis behaviour.

## Phase 7: Settings

**Journeys:**
- Click every sidebar item.
- Change every control (toggles, pickers, wallpaper choice) and confirm it takes effect elsewhere in the app.
- Open About and the credits.

**Decision Point focus:**
- Fidelity to macOS System Settings.
- Controls that look interactive but do nothing; the fix is to wire them up or remove them.
- The Storage bar colour.

## Phase 8: Engine Map and System

**Covers:** R6 and R10 (HUD motion).

**Journeys:**
- Click every icon-rail item.
- Select each harness in the roster; the inspector should update.
- Hover the Earth markers.
- Open the System cards.
- Check the footer and status bar.
- Turn on reduced motion.

**Decision Point focus:**
- Inspector density.
- Orb states being readable at a glance.
- System load chart axis title and ticks.
- Removing the host name from the footer.
- Pill and search shapes matching the chamfer language.

## Phase 9: Engine Pipelines and Workspaces

**Covers:** R11 directly.

**Journeys:**
- Click each workspace (Harness Orchestration, Earth Shader Calibration, Inventory, Empty).
- Use every filter segment.
- Toggle Snapshot | Live.
- Click every DAG node and check the pulse and the inspector.
- Collapse and expand the inspector below 1600.
- Zoom and centre the graph.
- Check the empty-workspace state.

**Decision Point focus:**
- Workspace card layout with **zero overlap at any width from 1280 to 1920**.
- Toolbar alignment to the DAG frame.
- Legend and zoom placement.
- How the inspector drawer behaves.

## Phase 10: Engine Fleet and Overview

**Journeys:**
- Switch Fleet between table and cards.
- Sort and hover rows; clicking a row should pulse.
- Read the KPI strip and charts.
- Click every Overview queue item; it must land on the right pipeline task.
- Check that gate states agree with Pipelines.

**Decision Point focus:**
- Column widths at 1440 and 1920.
- The single source of truth for gate states (Fleet and Pipelines read one record).
- Bento balance.

## Phase 11: Whole-Product Human Review and Aayan Walkthrough

**Covers:** cross-station consistency and the final sign-off.

- **Decision Point:** a fresh designer runs *all* journeys end to end and lists cross-station inconsistencies (type scale, glass, motion timing, numbers). Root locks the final Change List.
- **Engineer:** fixes it.
- **Verifier:**
  - full regression of every journey;
  - a 30-minute free exploration "as a first-time user";
  - the full Human Rubric, which must beat the P0 baseline on every screen;
  - all 28 gate views green;
  - the performance budget holding everywhere.
- **Aayan walkthrough:**
  - Aayan clicks through `http://127.0.0.1:8474` on his own Mac, and his notes become the last Change List: one loop, same rules.
  - After that, the branch is tidied (squashed into logical commits), and the merge or push decision goes to Aayan.

---

## Ordering and Parallelism

- P0 → P1 run strictly in order; every other phase depends on the harness and the shell.
- After P1, phases run **two at a time** as long as they own different files:
  - (P2 Life ‖ P8 Engine Map/System)
  - (P3 School ‖ P9 Pipelines)
  - (P4 Fitness ‖ P10 Fleet/Overview)
  - (P5 Money ‖ P6 Knowledge)
  - then P7 Settings
- Each pair shares a Decision Point form, so Aayan answers taste questions in one sitting.
- P11 runs last, alone.

## Review Focus (risks no single phase's journeys obviously cover)

1. **Fast repeated clicking:** double-clicks, or switching stations mid-animation, must never leave a half-faded window, a stuck Dock bounce or two stations visible. Covered in the P1 journeys ("quickly back and forth") and in P11 free exploration.
2. **Odd window sizes:** at 1280, 1600 (the breakpoint) and 2560, layouts must not overlap or leave gutters. Covered by adding these sizes to the P1 and P9 resize journeys.
3. **Keyboard-only use:** every interactive element needs a visible focus ring, and Esc must close every overlay. Covered by a keyboard pass in every phase's free exploration.
4. **Slow first load and a cold font cache:** fonts must not visibly swap and the layout must not shift. Covered by a P0 harness metric: layout shift after load at most 0.05.
5. **Long or real data later:** long assignment titles, long note names and large dollar values must degrade gracefully. Covered by each phase's Decision Point adding one stress fixture per station.

## Phase Table (session-autonomy handoff)

**Common to every phase:**
- **Repair cap:** 2 loops.
- **Escalation:** after 2 failed loops, Root escalates to Aayan with the evidence and options.
- **Verification command:**
  - `rig_journey.sh <repo> <out> tests/interaction/journeys/<phase>.json`
  - the gates: `rig_gate.sh` on the phase routes, pytest and the node tests
  - `rig_perf2.sh` with `PROBE=perf_probe_gpu.cjs`
  - the Human Rubric file

| Phase | Owners (Decide / Fix / Verify) | Deliverables | Red check (must fail before the fix) |
|---|---|---|---|
| P0 | Root / engineer / verifier | Harness, journeys, baseline scorecard | Planted regression undetected → harness incomplete |
| P1 | designer+Root / engineer / verifier | Shell Change List done | Frame strip shows no outgoing fade |
| P2 | designer+Root / engineer / verifier | Life Change List done | Activity labels right-jammed (geometry test) |
| P3 | designer+Root / engineer / verifier | School Change List done | Thumbnail cut at the column edge (visibleRect test) |
| P4 | designer+Root / engineer / verifier | Fitness Change List done | Baseline rubric H2 below 4 on Fitness |
| P5 | designer+Root / engineer / verifier | Money Change List done | Baseline rubric failures |
| P6 | designer+Root / engineer / verifier | Knowledge Change List done | "Snapshot checks" bullets present |
| P7 | designer+Root / engineer / verifier | Settings Change List done | A control with no effect found by the journey |
| P8 | designer+Root / engineer / verifier | Engine Map/System Change List done | Load chart has no axis title |
| P9 | designer+Root / engineer / verifier | Pipelines Change List done | Workspace overlap at 1280 |
| P10 | designer+Root / engineer / verifier | Fleet/Overview Change List done | Gate states sourced from two literals |
| P11 | designer+Root / engineer / verifier + Aayan | Final rubric above baseline, walkthrough notes closed | Any rubric line below 4 |

**Trigger:** WAIT until Aayan says **"run the plan"**. Execution then starts at P0.
