# VetaOS Design System

- **Version:** `7.0.0`
- **Status:** the one design sheet for this repo. `tokens.json` is the source of values; `web/src/tokens/tokens.css` is generated from it (`npm run gen:tokens`, checked by `npm run gen:tokens:check`). The live gallery is the React route `/gallery` (it replaced `gallery.html`).
- **Order of truth:** the running app, then this sheet. If they disagree, fix the one that is wrong in the same change.
- Token layers keep their old names in `tokens.json`: `styles/apple.css` is `web/src/tokens/apple.css`, `styles/hud.css` is `web/src/tokens/hud.css`.

---

## 1. Foundations

1. **One frame.** Every Engine screen has the same order: sidebar, page heading, body, bottom status bar.
2. **One kit.** Screens are built from `web/src/components/kit/kit.tsx`. A screen adds layout, not new controls.
3. **One type scale and two cuts.** Stylelint rejects raw pixel font sizes and raw cut radii.
4. **Engine corners are cut, not round:** `border-radius: <size> 0` with `corner-shape: bevel`. Never `clip-path` (it drops the border at the corner). Panels use `--cut-panel` (14px), controls `--cut-control` (6px). `--hv-chamfer-sm` stays as a legacy HUD alias.
5. **One bright element** per view carries the peak edge (`--hv-edge`).
6. **Cyan means interactive.** `--hv-accent` marks what you can act on or what is selected, only inside `[data-space="engine"]`.
7. **Clean first.** No dead buttons, no decoration that carries no information, no empty band where real information exists.

### 1.1 Backdrop

Life, School, Fitness, Money, Knowledge and Settings use station wallpapers under `web/public/assets/generated/wallpapers/`. The Hubble sky and the Earth belong to Engine only. The Overview Earth is whole, spinning and controllable: drag to turn, scroll to zoom, pause, reset. Harness pins sit on the surface, machines in a high orbit, open tasks in a low orbit.

### 1.2 Liquid glass

| Tier | Use |
| --- | --- |
| window | app panes and sheets (`--glass-window-fill`, `--glass-window-blur`) |
| card | panels (`--glass-card-fill`) |
| row | list rows, no blur (`--glass-row-fill`) |

Each has a 1px rim and a 1px top specular line. A surface either shows the room through blur or is a solid plate, never half of both. `prefers-reduced-transparency` falls back to solid `--hv-surface`.

---

## 2. Color and accessibility contract

Dark mode is the design target. Text clears 4.5:1 against its surface; focus rings clear 3:1. Cyan means interactive.

| Token | Role |
| --- | --- |
| `--hv-text-primary` | primary ink |
| `--hv-text-secondary` | labels and metadata |
| `--hv-accent` | interactive, selected |
| `--hv-surface` | ground |
| `--hv-edge-dim` | hairline |
| `--hv-status-working` | done, healthy |
| `--hv-status-idle`, `--hv-status-attention` | ready, waiting |
| `--hv-status-offline` | failure |
| `--hv-role-*` | plan lanes by role |

Status is never colour alone: a shape and a word go with it (`StateChip`). Station CSS holds no colour literals; literals live in `web/src/tokens/` only. Apple stations use the `--apple-*` system colours.

---

## 3. Typography

Engine uses Geist and Geist Mono (self-hosted). Apple stations use the system SF stack.

| Role | Token | Size / line |
| --- | --- | --- |
| display | `--type-display-size` | 32 / 40 |
| title | `--type-title-size` | 24 / 32 |
| heading | `--type-heading-size` | 16 / 24 |
| body | `--type-body-size` | 14 / 20 |
| data | `--type-data-size` | 13 / 20 |
| label | `--type-label-size` | 12 / 16 |

12 is the floor: nothing renders at 11 or below. Sentence case everywhere. Mono is for IDs, metrics, times and logs. Aligned numbers use tabular figures (`font-variant-numeric: tabular-nums`). A bigger screen never means bigger text.

---

## 4. Layout and spacing

Spacing steps are 4, 8, 12, 16, 24, 32, 48, 64; the rhythm is 8. Panels are cut with the chamfer in section 1.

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
| hover | edge or fill brightens; nothing moves more than 1px |
| selected / focus | accent edge; visible `:focus-visible` ring |
| empty | `Empty`: say what is missing and why |
| error | shape, word and the way to recover |

Sample data is marked once per screen ("Example data"). A number that was not read is shown as "Not reported" or "Not checked", never invented. A control that cannot work is not shown.

---

## 6. Motion and restraint

| Token | Value | Use |
| --- | --- | --- |
| `--hv-motion-intent` | 80ms | hover intent |
| `--hv-motion-lock` | 140ms | selection lock |
| `--hv-motion-rise` | 180ms | content rise |
| `--hv-motion-open` | 250ms | panel open |

Easing is `cubic-bezier(0.22, 1, 0.36, 1)`. `prefers-reduced-motion` stops the Earth's spin and all travel.

---

## 7. Domain boundary

Life, School, Fitness, Money, Knowledge and Settings are Apple operating surfaces. Engine is the only full space: it takes the viewport, and a back control returns to the previous station. Knowledge stays a station, not a backend call; no component calls a private service from the browser.

---

## 8. Holographic HUD layer

Engine only, `[data-space="engine"]`, tokens in `web/src/tokens/hud.css`. The visual source was the Pencil file `Vetaos.pen`; code is now where the system is built. One bright element. Core tokens: `--hv-chamfer-sm`, `--hv-accent`, `--hv-status-working`, `--hv-motion-lock`.

## Checks

```bash
cd web && npm run typecheck && npm run lint && npm run check:src && npm run gen:tokens:check && npm test && npm run build
```

`python3 tests/test_design_system.py` checks this sheet and the token sync.
