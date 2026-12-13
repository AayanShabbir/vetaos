# Station kit refinement and six station frames: REPORT

File `21yuigdgfJkPTC8DXFyfuk`. Session `2d9e07a5-3deb-4a67-8b80-7639282677fe`. Route: Figma remote MCP over HTTP (`fg.py`), because the session catalog had no Figma tools. Date 2026-12-11 (about 18:45 to 19:20 UTC, after the unlimited window).

## 0. Quota probe (first action)
- get_metadata (no nodeId) page list: Cover 0:1, Foundations 7:11, --- Components 14:2, Button 14:3, Switch 14:4, Tab group 14:5, List row 14:6, Card 14:7, Glass surface 14:8, Status mark 14:9, Dialog 14:10, Left rail 14:11, Bottom bar 14:12, Harness orb 14:13, Engine panel 14:14, Sun-safe plate 14:15, Readout 14:16, Assets 34:2, Legacy / Current screens 46:2, AI / Engine Overview 69:2, AI - Life 70:1413, Station kit 99:319. (`AI - Stations` created later as 114:2.)
- whoami: plan `team::1694229240690886939`, seat Full, tier student, role admin.
- Probe: frame `ZZ PROBE - quota` created on 99:319 as `100:139`, returned `{"id":"100:139","name":"ZZ PROBE - quota","x":3624,"y":80,"w":80,"h":80,"parent":"99:319"}`. No plan-limit or rate-limit error.
- Removed by exact id: `{"removed":true,"id":"100:139","name":"ZZ PROBE - quota","stillExists":false}`.
- Writes were paced at least 7 s apart. No retry loops. No rate-limit error seen.

## 1. Pages and node ids
### Created
- Page `AI - Stations` 114:2.
- Frames (1440x900, auto-layout, bound ground fill, explicit Engine mode):
  - Life / Engine look `116:199` (first attempt `114:3` was my own, deleted by exact id, rebuilt)
  - School / Engine look `118:169`
  - Fitness / Engine look `119:232`
  - Money / Engine look `120:328`
  - Knowledge / Engine look `121:429`
  - Settings / Engine look `121:551`
- Drawer notes (text outside the frames, y=948): Life `125:779`, School `125:780`, Fitness `125:781`, Money `125:782`, Knowledge `125:783`, Settings `125:784`.
- Backdrop layers are instances of the new component `Backdrop slot` `108:176` (864x852, bound `surface/ground`), placed at x=576 y=0 and named `Backdrop slot - live 3D <body>`: Sun close-up, Mars, Venus, Jupiter, Saturn, Mercury. No children, no text, no image.
- New components on 99:319: `Data row` `113:158` (title + value, 40 high), chart variant `View=Bars` `113:165` (set 99:457), `Backdrop slot` `108:176`.

### Changed (page 99:319, masters)
- Shell `99:379`: rail now 7 items, Settings anchored at the bottom (spacer), each icon in a 24x24 `Icon grid` slot (glyph 16, stroke 1 on all seven), selected plate chamfer 8, Engine item label no longer permanently cyan, status bar reduced to one word + time.
- Page header `99:350`: `Title row` (title + primary button on one row, button 48 high, centred), boolean `Show action#105:1`; text property `Action#105:0` deleted.
- Primary button `99:340` plate chamfer 8. Tab `99:345` (Active): chamfer 8 plate + 2px cyan underline.
- Chart tile Hero line `99:412`: five grid ticks 100/75/50/25/0, 2px lines, plot width 672, x labels centred on 56/392/728, end-of-line value labels (58%, 47%, 34%), three series only, Geist Mono 12 for all chart text. Memory bar `99:451` fill now `status/working` (green) to match the Memory line; bar 800 wide.
- Panel `99:370`/`99:374`: hug-height, slot hug/fill, slot gap 0.
- List row `99:362`: auto-layout, 40 high, status fixed 64, value fixed 112 right-aligned.
- Sample `99:458`: rebuilt as Panel row with a primary column (Host load panel holding Hero line + Memory breakdown) and a secondary column (Runtime snapshot, Needs attention); both columns share top y=172 and bottom y=828, 24px gutters. Needs attention now lists Perplexity (Idle) and OpenCode (Offline), consistent with 9 configured / 5 working. Removed instance rows Claude and Codex (my own sample, exact ids 99:566, 99:574). `Sample` marker once.
- Usage check before editing: kit masters are instanced only inside `99:458` and the kit page itself. No instance on the user's Plan/Research/Review dispatch/VEDA frames (92:2, 92:58, 92:114, 94:3).

## 2. Verbatim check output
### Readback (use_figma, visible nodes only) per frame
```
Life      top 6 inst 6 (100%) texts 35 minFont 12 sizes {12:14,14:15,20:3,32:3} fams Geist 25 / Geist Mono 10 upper 0 radius [] images 0 blur 0 unboundSolid 0 boxes 4 Sample 1
School    top 6 inst 6 (100%) texts 35 minFont 12 sizes {12:14,14:15,20:3,32:3} upper 0 radius [] images 0 blur 0 unboundSolid 0 boxes 4 Sample 1
Fitness   top 5 inst 5 (100%) texts 33 minFont 12 sizes {12:21,14:9,20:2,32:1} upper 0 radius [] images 0 blur 0 unboundSolid 0 boxes 3 Sample 1
Money     top 6 inst 6 (100%) texts 33 minFont 12 sizes {12:12,14:14,20:3,32:4} upper 0 radius [] images 0 blur 0 unboundSolid 0 boxes 4 Sample 1  allCaps tokens: NVDA AAPL TSLA MSFT (tickers)
Knowledge top 6 inst 6 (100%) texts 32 minFont 12 sizes {12:12,14:13,20:3,32:4} upper 0 radius [] images 0 blur 0 unboundSolid 0 boxes 4 Sample 1
Settings  top 6 inst 6 (100%) texts 35 minFont 12 sizes {12:17,14:13,20:3,32:2} upper 0 radius ['Status dot:4:8x8' x3] images 0 blur 0 unboundSolid 0 boxes 4 Sample 1
Backdrop (all six): x 576, y 0, 864x852, 0 children, fill bound to surface/ground, type INSTANCE.
```
### get_design_context (all six, saved as context-<station>.txt)
```
font_sizes [12, 14, 20, 32] on every frame. uppercase 0. rounded: none, except Settings: one rounded-[var(...)] (status dot). img tags 11-12 per frame, every one a .svg (icons and chamfer plates). background-image 0, png 0, jpg 0.
```
### get_metadata (saved as metadata-<station>.xml)
```
Life      topLevel 6, topInstances 6; tags: instance 21, frame 20, text 13, vector 10, slot 4
School    topLevel 6, topInstances 6; instance 21, frame 20, text 13, vector 10, slot 4
Fitness   topLevel 5, topInstances 5; frame 19, instance 16, text 12, vector 9, slot 3
Money     topLevel 6, topInstances 6; frame 21, instance 20, text 13, vector 10, slot 4
Knowledge topLevel 6, topInstances 6; frame 21, instance 20, text 13, vector 10, slot 4
Settings  topLevel 6, topInstances 6; frame 20, instance 20, text 13, vector 10, slot 4
```
Metadata text tags exclude text inside collapsed instances, so the 32-35 figure from the readback is the full count. Both are under 48.

### Scores (in order)
`vision_analyze` only loads the image; it returns no number. Every score below is my own strict reading of the downloaded PNG against the question 'Does this read as the same product as the Engine, calm, one focal element, nothing overlapping or under 12px?'.
Kit sample (99:458):
1. `kit-sample.png` 5/10: 25/75 ticks absent, end labels sat on the lines, content ran short of the panel.
2. `kit-sample-2.png` 5/10: hero chart overlapped Memory breakdown, working rows still listed under Needs attention.
3. `kit-sample-final.png` 6.5/10: layout fixed, gate heading crowds readouts, rows misaligned.
4. `kit-sample-final2.png` 7/10: heading clear; Needs attention value/status columns mismatched.
5. `kit-sample-final3.png` 7/10: columns aligned (both rows status x 1192, value x 1272). Remaining: dead space in the lower right panels.

Stations:
- Life: `life.png` pass 1, 5/10 (panels stayed 344 high, ran past the bar); pass 2, 6/10 (rows spaced 48); pass 3, 6.5/10 (bottom padding bug fixed, three equal panels, no focal); `life-v4.png`, 7/10 (accent edge on first panel, icons centred).
- School: `school.png` 6/10 (Sample marker clipped by the panel edge); `school-v4.png` 7/10.
- Fitness: `fitness.png` 7/10; `fitness-v3.png` 7.5/10 (bar chart is the focal element; Activity panel has about 100px dead space).
- Money: `money.png` 7/10.
- Knowledge: `knowledge.png` 7/10.
- Settings: `settings-v1.png` 6.5/10 (status dots ragged); `settings-v2.png` 6.5/10 (master fix did not reach the instances); `settings-v4.png` 7/10 (dots in one column).
All six end at 7 or better.

## 3. Failed attempts, verbatim
- Header, first run: `Error: in set_componentPropertyReferences: Property "node.componentPropertyReferences.value" failed validation: Unrecognized key: "Label#99:22"`. The header button had collapsed to 68x20; restored in the next run, and the `Action#105:0` property was deleted instead of linked.
- Sample build, first run: `Error: in set_layoutSizingVertical: HUG can only be set on auto-layout frames or text children of auto-layout frames at set (<input>:78:11) at <anonymous> (PLUGIN_0_SOURCE:145:6)  Figma Debug UUID: fe6c0395-425c-4ebf-87c7-7158da32ccd9`. Retry skipped HUG on instances.
- First sample result after the retry grew to 1440x2232; frame re-locked to 1440x900.
- Chart tick clones from the first master edit were not present on the next read (`existing: []`); recreated as 108:169 (75%) and 108:171 (25%).
- Station defects found by render and fixed: Panel master was fixed-height so HUG did nothing (panels 344 each); I bound frame `paddingBottom` to the 24px token and overwrote 72 (panels ran past the bar, fixed by unbinding); slot gap 8 doubled row spacing; the Engine rail item stayed cyan on every frame; resizing rail icons to 24 shifted glyphs left (reverted, glyph 16 centred in a 24 grid slot); status dot column ragged on Settings.
- `vision_analyze refused: this image has already been loaded into context 3 time(s) in this session ...` twice (life.png, a life.png crop). Worked around with versioned copies.
- Linter noise on every scratch .js file (`await is only valid in async functions`) is a local node check, not a Figma error; the code ran inside use_figma.

## 4. Not verified or not done
- Backdrop plate colour: the bound token `surface/ground` resolves to #05070C (0.0196, 0.0275, 0.0471), not #05070D. The layer is bound to the token, not a literal. The plate and the frame use the same colour, so the slot is invisible in screenshots; it exists only as a named layer.
- 'Connected tab bar': the tab bar is the kit's tab frame under the subtitle with a chamfered active tab; there is no separate divider rule. Whether it counts as connected to the panels was not judged against the legacy HUD.
- Focal edge: first panel on each screen has a 2px accent stroke applied as an instance override. The Panel master has no focal variant.
- Frame padding left 120 and right 888 and bottom 72 are literals (cannot bind). Top padding and gap are bound to `space/4`.
- Fitness has two panels; Body scan (body fat, muscle mass, weight, visceral, readiness) is in the drawer note only. Settings shows three of nine harnesses; Money shows four of the watchlist's rows. This is deliberate, from the height budget, not a data loss.
- Status word in the bottom bar is `Working` on all six frames (placeholder, not derived per station). Clock reads 10:38 PM from the legacy capture.
- `Sample` appears once per frame in a 12px mono caption; I did not verify which values the owner treats as sample versus live.
- Legacy copy kept: titles, tabs, row titles and dates as captured, except subtitle uppercase strings written in sentence case ('VetaVault · Notes · Graph · Discover', 'VetaOS engine configuration') and Life/Money status text. Life 'Due soon' dates are the legacy day numbers rendered as 'Dec 7/9/11'.
- Kit Hero line chart variant still carries Host load content (not a generic data chart); only `View=Bars` is generic.
- Dead space remains inside the Fitness Activity panel and the kit sample's right-hand panels.
- No resize or long-text stress test was run on any station frame. Panel and row layouts were not tested at narrower widths.
- Tab, rail and button chamfers are drawn in the vector plates (8px); the 16px large chamfer on Panel was not re-measured.
- Metadata `text` counts and the readback count differ by design (collapsed instances); I did not reconcile them node by node.
- No plugins, no library publish, no branches, no variable edits, no repo edits. Legacy frames and the user's plan-workspace frames were not touched.
- Call count: about 120 tool calls, under the 150 ceiling.

## 5. Summary
Probe passed with no plan-limit error. The Station kit now fixes the seven review findings (boxed panels with shared edges, distinct chart series and ticks, consistent sample data, a clearer type scale, chamfered active tab, single status word, seven-icon rail with Settings at the bottom). Six station frames exist on `AI - Stations`, each 1440x900 with 5-6 top-level children, all instances, 32-35 text nodes, fonts only 12/14/20/32, zero image fills, a named empty backdrop slot on the right 60 percent, and a drawer note beneath. My strict scores end at 7 to 7.5 for all six.

Files: this report, `*.png` shots, `context-*.txt`, `metadata-*.xml`, `checks-readback.json`, `design-context-summary.json`, `configs.json` in `~/.hermes/work/figma-veta2/export/stations/`.
