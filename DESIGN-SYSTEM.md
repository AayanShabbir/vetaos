# VetaOS Design System

- **Version:** `8.0.0`
- **Status:** the one design sheet for this repo. `tokens.json` is the source of values; `web/src/tokens/tokens.css` is generated from it (`npm run gen:tokens`, checked by `npm run gen:tokens:check`). The live gallery is the React route `/gallery` (it replaced `gallery.html`).
- **Order of truth:** the running app, then this sheet. If they disagree, fix the one that is wrong in the same change.
- Token layers keep their old names in `tokens.json`: `styles/apple.css` is `web/src/tokens/apple.css`, `styles/hud.css` is `web/src/tokens/hud.css`.

---

## 1. Foundations

1. **One frame.** Every Engine screen has the same order: sidebar, page heading, body, bottom status bar.
2. **One kit.** Screens are built from `web/src/components/kit/kit.tsx`. A screen adds layout, not new controls.
3. **One type scale and two cuts.** Stylelint rejects raw pixel font sizes and raw cut radii. Both cuts are 0.
4. **Terminal, not game HUD.** The model is tmux, btop, lazygit and k9s: solid near-black ground, 1px solid lines, square corners. A status dot may stay round. The cut and chamfer tokens keep their names (`--cut-panel`, `--cut-control`, `--hv-chamfer-sm`) and are all 0.
5. **Colour has a meaning.** See section 2. The one bright element in a view is what is chosen or the main button, in inverse video (`--hv-text-primary` ground, `--hv-surface-obsidian` ink). A filled red block always means failure.
6. **Red means here.** `--hv-accent` marks what you can act on, what is chosen, and keyboard focus, on every screen.
7. **Clean first.** No dead buttons, no decoration that carries no information, no empty band where real information exists.

### 1.1 Backdrop

The ground is `--bg-void`, flat. No photo, wallpaper, starfield or planet behind the work. The Overview Earth is content, not a backdrop, and stays: drag to turn, scroll to zoom, pause, reset. Harness pins sit on the surface, machines in a high orbit, open tasks in a low orbit.

### 1.2 Grounds and lines (once liquid glass)

| Tier | Dark | Light | Token |
| --- | --- | --- | --- |
| window | `#080606` | `#f6f2f2` | `--bg-void` |
| card, panel | `#0e0a0a` | `#fbf9f9` | `--hv-surface`, `--glass-card-fill` |
| row, control | `#160f0f` | `#f3eeee` | `--glass-row-fill`, `--surface-control` |
| hover | `#221515` | `#f1ebeb` | `--surface-control-hover` |
| selected | `#3a1215` | `#fbe6e6` | `--surface-node-selected` |
| line | `#332020` | `#cfc2c2` | `--hv-edge-dim`, `--border-hairline` |
| strong line | `#5e3838` | `#8d7676` | `--border-hairline-strong` |

No glow, blur, shadow, gradient, sheen, tilt or specular edge. The `--glass-*`, fringe and tilt tokens keep their names, and every saved glass, fringe or tilt setting gives this same solid skin, so `prefers-reduced-transparency` has nothing left to remove. A token that was a shadow, blur, gradient or picture is `none`. Do not put one in a comma list: `none` there drops the whole declaration.

---

## 2. Color and accessibility contract

Dark mode is the design target; light follows the same rules. Text clears 4.5:1 on window, panel, row, hover and selected grounds; focus lines clear 3:1.

| Meaning | Dark | Light | Token |
| --- | --- | --- | --- |
| act on it, chosen, focus | `#ff4b45` | `#b3161c` | `--hv-accent` |
| healthy, done | `#cbbcbc` | `#5a4646` | `--hv-status-working`, `--apple-green` |
| waiting, needs you | `#e3b341` | `#8a5a00` | `--hv-status-idle`, `--hv-status-attention`, `--apple-amber` |
| failed, dangerous | `#ff4b45` | `#b3161c` | `--hv-status-offline`, `--apple-red` |
| running now | `#ffffff` | `#1f1818` | `--apple-blue` |
| primary ink | `#ece2e2` | `#1f1818` | `--hv-text-primary` |
| secondary ink | `#bdaaaa` | `#4d3b3b` | `--hv-text-secondary` |
| lowest ink | `#9e8a8a` | `#6b5555` | `--hv-text-tertiary` |

Roles, harnesses, courses, stations and chart series have no colour of their own: they use neutral ink and are told apart by name, icon and place (`--hv-role-*`, `--hv-harness-*`). Danger buttons have a red line and red ink. Other buttons have a 1px line on a transparent ground.

Status is never colour alone: a shape and a word go with it (`StateChip`). Station CSS holds no colour literals; literals live in `web/src/tokens/` only. The `--apple-*` and `--p2r3-*` names point at the tokens above.

---

## 3. Typography

One font on every screen: Geist Mono, self-hosted, in two weights, 400 and 600, with no added letter spacing. It runs wider than the old face, so each size went down one step and the line heights stayed: the same words fit the same boxes.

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
| Overview | GitHub and tokens column beside the Earth |
| Plan | evidence column |
| Pipelines | docked task inspector |
| Approval | dependency lanes, both outputs, evidence rail |
| Map | work and services per machine, agent log lines |
| Fleet | harness load panel |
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
| focus | 1px solid red outline on `:focus-visible`, no halo |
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

Motion only where it tells something, 120ms or less. No fake typing, scanlines, glitch or falling code. Easing is `cubic-bezier(0.22, 1, 0.36, 1)`. `prefers-reduced-motion` stops the Earth's spin and all travel.

---

## 7. Domain boundary

Life, School, Fitness, Money, Knowledge and Settings wear the same skin as Engine. Engine is the only full space: it takes the viewport, and a back control returns to the previous station. Knowledge stays a station, not a backend call; no component calls a private service from the browser.

---

## 8. HUD layer

The holographic look and its Pencil source, `Vetaos.pen`, are history; the scopes stay. `[data-space="engine"]` and `[data-hud="on"]` set panel sizes in `web/src/tokens/hud.css`; the `--hud-*` colours are on the root. They no longer repin colours, so the theme and contrast settings reach every surface. Core tokens: `--hv-chamfer-sm`, `--hv-accent`, `--hv-status-working`, `--hv-motion-lock`.

## Checks

```bash
cd web && npm run typecheck && npm run lint && npm run check:src && npm run gen:tokens:check && npm test && npm run build
```

`python3 tests/test_design_system.py` checks this sheet and the token sync.
