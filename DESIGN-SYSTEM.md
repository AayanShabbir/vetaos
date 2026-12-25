# VetaOS Design System

- **Version:** `9.0.0`
- **Status:** the one design sheet for this repo. `tokens.json` is the source of values; `web/src/tokens/tokens.css` is generated from it (`npm run gen:tokens`, checked by `npm run gen:tokens:check`). The live gallery is the React route `/gallery` (it replaced `gallery.html`).
- **Order of truth:** the running app, then this sheet. If they disagree, fix the one that is wrong in the same change.
- Token layers keep their old names in `tokens.json`: `styles/apple.css` is `web/src/tokens/apple.css`, `styles/hud.css` is `web/src/tokens/hud.css`.

---

## 1. Foundations

1. **One frame.** Every Engine screen has the same order: sidebar, page heading, body, bottom status bar.
2. **One kit.** Screens are built from `web/src/components/kit/kit.tsx`. A screen adds layout, not new controls.
3. **One type scale.** Stylelint rejects raw pixel font sizes. Corners come from three tokens: `--radius-panel` 8px, `--radius-row` 6px for controls, `--radius-sm` 3px for what sits inside a control.
4. **Instrument and terminal.** A precise instrument that is used all day. Graphite planes on a darker ground, no frame round a panel, no decoration. Words are in Geist. Numbers, times, tables, logs, code and keys are in Geist Mono, set as tight as in a terminal. One main graphic for each screen, and it always shows data.
5. **Colour has a meaning.** See section 2. The one bright element in a view is what is chosen or the main button, in inverse video (`--hv-text-primary` ground, `--hv-surface-obsidian` ink). A filled red block always means failure. Broken but safe, such as a ledger that cannot be read, is amber with `◆`.
6. **Ice means here, red means critical.** `--hv-accent` (ice) marks what you can act on, what is chosen, and keyboard focus. Red is only for failed, dangerous and stop: a healthy screen has no red pixel.
7. **Nothing is drawn unless it carries a fact.** No glow, bloom, scanlines, corner brackets, segmented bars, rings of light, beams, dust or leader lines that lead nowhere. A bar is one solid 3px line on a quiet track. Unknown is a dotted line. One thin outline marks keyboard focus or the panel Veta points at. Reduced motion shows a still frame that still updates. No dead buttons and no invented numbers.

### 1.1 Backdrop

The ground of the whole app is `--bg-void`, flat. No photo, wallpaper, starfield or planet behind the work, and nothing is drawn there: no station has an Earth, globe or planet, also not in a name.

**One 3D context in the app.** A 3D picture asks `hooks/use3dTurn.ts` first and lets its context go in the same effect. Veta on `/veta` comes first, then the hero of the screen, then Veta in the dock; who waits shows a still. Without WebGL, with a lost context or under reduced motion there is a still as well, and a hidden window draws nothing.

### 1.2 Grounds and lines (once liquid glass)

| Tier | Dark | Light | Token |
| --- | --- | --- | --- |
| window | `#0e0f10` | `#f2f6f8` | `--bg-void` |
| card, panel | `#161718` | `#f8fafb` | `--hv-surface`, `--glass-card-fill` |
| row, control | `#1e1f21` | `#edf2f5` | `--glass-row-fill`, `--surface-control` |
| hover | `#26282b` | `#e8eff3` | `--surface-control-hover` |
| selected | `#33363a` | `#d9eef5` | `--surface-node-selected` |
| line | `#2b2d30` | `#bccad4` | `--hv-edge-dim`, `--border-hairline` |
| strong line | `#5c6064` | `#7d909e` | `--border-hairline-strong` |

No blur, glass, sheen, tilt or specular edge. The `--glass-*`, fringe and tilt tokens keep their names, and every saved glass, fringe or tilt setting gives this same solid skin, so `prefers-reduced-transparency` has nothing left to remove.

---

## 2. Color and accessibility contract

Dark mode is the design target; light follows the same rules. Text clears 4.5:1 on window, panel, row, hover and selected grounds; focus lines clear 3:1.

| Meaning | Dark | Light | Token |
| --- | --- | --- | --- |
| act on it, chosen, focus | `#9cc7d4` | `#0a5f7a` | `--hv-accent` |
| healthy, done | `#b0b4b8` | `#41535f` | `--hv-status-working`, `--apple-green` |
| waiting, needs you | `#dfa94e` | `#8a5a00` | `--hv-status-idle`, `--hv-status-attention`, `--apple-amber` |
| failed, dangerous | `#ea5b52` | `#b3161c` | `--hv-status-offline`, `--apple-red` |
| running now | `#f7f7f7` | `#111c24` | `--apple-blue` |
| primary ink | `#ececec` | `#111c24` | `--hv-text-primary` |
| secondary ink | `#a8acb0` | `#3b4d5b` | `--hv-text-secondary` |
| lowest ink | `#878c91` | `#566a78` | `--hv-text-tertiary` |

Roles, harnesses, courses, stations and chart series have no colour of their own: they use neutral ink and are told apart by name, icon and place (`--hv-role-*`, `--hv-harness-*`). Danger buttons have a red line and red ink. Other buttons are a filled shape (`--surface-control`) with no line. Selected tabs and rows are a lighter fill, never a coloured line.

Status is never colour alone: a shape and a word go with it (`StateChip`: `●` done, `►` running, `◆` waits for you, `▲` failed, `○` not known or idle). Station CSS holds no colour literals; literals live in `web/src/tokens/` only. The `--apple-*` and `--p2r3-*` names point at the tokens above.

---

## 3. Typography

Two faces of one family, self-hosted. Geist (`--font-ui`, `--font-display`) is for words: titles, labels, buttons, sentences. Geist Mono (`--font-mono`) is for data: numbers, times, tables, timelines, logs, code, paths and keys. No added letter spacing.

| Role | Token | Size / line |
| --- | --- | --- |
| display | `--type-display-size` | 28 / 40 |
| title | `--type-title-size` | 20 / 32 |
| heading | `--type-heading-size` | 14 / 24 |
| body | `--type-body-size` | 13 / 20 |
| data | `--type-data-size` | 12 / 20 |
| label | `--type-label-size` | 12 / 16 |

12 is the floor: nothing renders at 11 or below. Sentence case everywhere. Aligned numbers use tabular figures (`font-variant-numeric: tabular-nums`). A bigger screen never means bigger text.

---

## 4. Layout and spacing

Spacing steps are 4, 8, 12, 16, 24, 32, 48, 64; the rhythm is 8. Panels are square boxes with a 1px line.

**Frame** (`stations/engine/EngineStation.tsx`):

| Part | Holds |
| --- | --- |
| sidebar | Work tabs, Machines tabs, search, Veta |
| page heading | title, facts, diagnostics, actions (`EnginePageHeading`) |
| body | list column, main, detail rail |
| status bar | workspace, task counts, ledger (`shared/EngineStatusBar.tsx`) |

**Columns.** A list column is `--screen-list`; a detail rail is `--screen-rail`.

**Ultrawide** (`width >= 2400px`, `shared/useWide.ts`): show more real information in more columns. Never stretch rows or scale text to fill space. Screens do not scroll the page; long panels scroll inside themselves.

| Screen | Ultrawide adds |
| --- | --- |
| Overview | GitHub and tokens column |
| Plan | evidence column |
| Pipelines | docked task inspector |
| Approval | dependency lanes, both outputs, evidence rail |
| Topology | work and services per machine, agent log lines |
| Fleet | current task, load and context in each rack row; all lower panels open |
| System | checked-in config files |

**Dependency graphs** (`shared/FlowGraph.tsx`): `LaneGraph` (one lane per role, left to right by prerequisite) where there is room; it tightens its cards, then falls back to `RailGraph` (branching rail rows), so it never runs off its panel. Pipelines keeps its stage-column canvas. Text in a graph is never larger than the screen's.

**Guard** (`stations/engine/__tests__/kitGuard.test.ts`): a tab may not add its own button or panel frame. Use `Btn` and `Panel`; rows, chips, graph nodes and markers are listed there as exceptions.

---

## 5. Components and states

Kit components: `Btn`, `Segments`, `SearchField`, `Panel`, `PageHeading`, `SectionTitle`, `Meta`, `Row`, `RowList`, `DataTable`, `StateChip`, `KeyValue`, `Meter`, `Count`, `TaskCard`, `Empty`, `SlideIn`, `GateLadder`.

| State | Rule |
| --- | --- |
| default | quiet hairline |
| hover | the ground goes to the hover tier or the line gets strong; nothing moves |
| selected | selected ground or inverse video |
| focus | 1px solid ice outline on `:focus-visible`, no halo |
| empty | `Empty`: say what is missing and why |
| error | shape, word and the way to recover |

Sample data is marked once per screen ("Example data"). A number that was not read is shown as "Not reported" or "Not checked", never invented. A control that cannot work is not shown.

---

## 6. Motion and restraint

| Token | Value | Use |
| --- | --- | --- |
| `--hv-motion-intent` | 80ms | hover intent |
| `--hv-motion-lock` | 100ms | selection lock |
| `--hv-motion-rise` | 120ms | content rise |
| `--hv-motion-open` | 120ms | panel open |
| `--move-snap` | 80ms | answer to a press or hover |
| `--move-draw` | 240ms | a line or panel edge draws |
| `--move-assemble` | 420ms, `--move-step` 30ms apart | a screen's panels open, once a session |
| `--move-settle` | 400ms | a gauge moves to its new value |
| `--move-cut` | 180ms | a value that breaks changes once |

Motion only where it tells something. Controls stay at 120ms or less. No fake typing or falling code. Easing is `cubic-bezier(0.22, 1, 0.36, 1)`. `prefers-reduced-motion` stops all travel; values still update.

The `--move-*` values live in `web/src/motion/motion.css`. `useMotionLevel()` gives full, calm (fades only) or still. The owner sets it with `motion full|calm|still` in the command line; Reduce motion in Settings is still. The computer's own reduced motion always wins.

**Start.** The app opens under a plain start: the name, then each check as a log line with its real answer. Nothing moves. It ends 0.4 s after the last answer, and at the latest after 2.6 s the first time each day and 0.6 s after that. With motion still it is one quiet line of text. Any key or click ends it. Then the page heading has the focus. `/gallery` and `/lab` open at once.

**Sound.** Off until the first key or click. `m` turns it off and on, and a line of text says which. A sound never stands alone: there is always a mark or a word.

### 6.1 Keys

`web/src/hooks/useKeyboardShortcuts.ts` answers them; `?` lists them in the app. Single keys rest while a field, a dialog or the command line has the focus. Escape closes one layer at a time: command line or search, Ask Veta, the Veta drawer while the focus is in it, an open panel, the drawer, then the screen. When a new screen takes the focused element away, the focus goes to its heading.

A named action that sets `outside: false` changes only this window and runs on one Enter in the command line. Every other action asks for a second Enter.

---

## 7. Domain boundary

Life, School, Fitness, Money, Knowledge and Settings wear the same skin as Engine. Engine is the only full space: it takes the viewport, and a back control returns to the previous station. Knowledge stays a station, not a backend call; no component calls a private service from the browser.

`/veta` is Veta over the whole station area, with the rail and the status bar around it. It is a place of its own with its own name in both, and it replaces the drawer, so there is one avatar at a time. The screen it was opened from stays alive below it, hidden and inert: it is not drawn and hears no key, but a camera or a chosen task is still there. Veta is told that screen, not her own page, and she says when a camera runs there. Escape goes back to it. While the chat is empty her picture takes at most 45% of the height; with messages it settles to 38%.

`/brief` and `/inbox` are stations of one screen each, first and second in the dock. Their keys are `b` and `i`; Ctrl or Cmd with 1 to 7 stay with the other stations.

---

## 8. HUD layer

The holographic look and its Pencil source, `Vetaos.pen`, are history; the scopes stay. `[data-space="engine"]` and `[data-hud="on"]` set panel sizes in `web/src/tokens/hud.css`; the `--hud-*` colours are on the root. They no longer repin colours, so the theme and contrast settings reach every surface. Core tokens: `--hv-chamfer-sm`, `--hv-accent`, `--hv-status-working`, `--hv-motion-lock`.

## Checks

```bash
cd web && npm run typecheck && npm run lint && npm run check:src && npm run gen:tokens:check && npm test && npm run build
```

`python3 tests/test_design_system.py` checks this sheet and the token sync.
