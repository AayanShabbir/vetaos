# Figma export: VetaOS Design System

Snapshot of Figma file `21yuigdgfJkPTC8DXFyfuk` (VetaOS Design System), exported 2026-12-12.
This is reference material. Nothing here is imported by `web/`.

## Contents
- `veda-code-layer/`: source of the Figma agent's code layer "VEDA Plan Workspace" (node `94:3` on page "Legacy / Current screens"). A standalone Vite + React app (Plan / Research / Review dispatch). `vite.config.ts` is left out because it is Figma Make scaffolding that needs a `.figma/` folder we do not have. `public/assets/engine-space.png` is a photo backdrop that the Veta 2 contract rejects; do not reuse it.
- `frames/`: 1024x640 renders of the frames below.
- `STATIONS-REPORT.md`: designer's build report for the kit and the six stations (node ids, checks, known gaps).

## Frames
| File | Node | Page |
| --- | --- | --- |
| engine-plan.png | 92:2 | Legacy / Current screens |
| engine-research.png | 92:58 | Legacy / Current screens |
| engine-review-dispatch.png | 92:114 | Legacy / Current screens |
| engine-overview-ai.png | 69:3 | AI / Engine Overview |
| station-kit-sample.png | 99:458 | Station kit |
| life / school / fitness / money / knowledge / settings.png | 116:199 / 118:169 / 119:232 / 120:328 / 121:429 / 121:551 | AI - Stations |

## Status
- Plan / Research / Review dispatch are already ported to `web/src/stations/engine/plan/` (see commits on this branch). The code layer here uses the same sample data (P-01..P-04) and is kept only as the source of that port.
- Stations frames are the target look for porting Life, School, Fitness, Money, Knowledge and Settings. Not ported yet.
- Reviewer scores: Plan 5.5/10, Life 6/10, School 6/10 (designer self-scored 7). Known defects: button louder than the data, stray "Sample" labels, 6px text inset, data mismatches (School: 18 overdue, 3 listed).
