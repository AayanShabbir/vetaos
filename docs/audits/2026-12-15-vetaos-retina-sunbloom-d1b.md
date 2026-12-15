# VetaOS Retina Sun bloom — combined B4-1b / B4-1c audit

Date: 2026-12-15 (UTC) · Session 20261215_154045_e7a267 · Engineer · deepseek-v4.1-flash / opencode-go

Status (B4-1c): local checks are green on candidate `b5405d1e` plus this audit. Trial 2 is consistent with a visibility pause after rendering; the cause is unproven, no web defect is demonstrated, and no web edit was made. P0b regression coverage and P9b verification remain. The HOLD sections below are preserved from the B4-1b draft as the stage-03 record.

## Owner waiver (B4-1c)
B4-1b Owner-Waived (`1/2 Mac Trial 1 full pass: 36 FPS / 435.1 MB / 27.8 ms / 246.7 ms + 5/5 Linux D1b; Trial 2 paused-focus check and full both-host D1b re-soak deferred to P9b`)

Do not claim 2/2. The 5/5 Linux D1b evidence is prior work at base `491ddf2f3c8a568ac7deb42510b38606df7164a0`, not this build.

## B4-1c Trial 2 diagnosis (raw data to code)
Raw record: `retina/mac-stage-03/records/run-2.json` (SHA-256 `e0cf5642b9f7888b1bd5362c57b7e784718c7282518df1239442e9faf65b0a3a`; commit `b5405d1e`, tree `7f992a27`, dist `779e01cf`, Electron `2db5dcee`, same identity as run 1). Readiness record: `retina/mac-stage-03/records/run-2.log`.

- Readiness record `retina/mac-stage-03/records/run-2.log` reports `type:"readiness"`, `ready:true`, `attempts:2`, `waited_ms:304`, `timed_out:false`. `retina/mac-stage-03/adapter/main.cjs` sets `ready` from a probe requiring `window.__vetaSolar.getState()` to report `mode:"webgl"` and `running:true`; `run-2.json` has no top-level readiness field.
- `solar_start` and `solar_end` both report `mode:"paused"`, `running:false`, `settled:true`, `fallbackReason:null`, `frameCount:51`. The non-zero frame count differs from the no-controller fallback in `web/src/shell/SolarStage.tsx`, which reports `frameCount:0`; it is consistent with a controller that had run and was then stopped by `stopLoop()` (`running=false`), but it does not identify why.
- Preflight observations: `glass_count:30` with `glass_sample.io_ratio:0` (all 30 glass elements reported `display:flex`, `visibility:visible`, `opacity:1`) and `rAF_rate_per_s:0` while the page `__rafN` loop was installed. Later samples show frameCount advancing (`51 -> 67 -> 76`; sun probe `156 -> 165`; earth probe `165 -> 673`) while the last earth state returned to `paused`. These observations are consistent with a visibility pause that toggled during the trial, but do not prove OS occlusion, hidden state, focus loss, or a harness-only cause.
- Harness trace: `retina/mac-stage-03/adapter/scene.cjs` `observeSolarFocus` reads `window.__vetaSolar.getState()`, and `judgeTexture` reports `scene_mode_not_webgl:paused` when `mode !== 'webgl'`. Web trace: `web/src/shell/solar/solarScene.ts` `getState()` maps `failed ? 'fallback' : running ? 'webgl' : 'paused'`; `stopLoop()` sets `running=false`; `web/src/shell/ViewportShellCore.tsx` listens to `visibilitychange` and sets `documentHidden`; `web/src/shell/backdropArbiter.ts` `resolveBackdropOwner` returns `'none'` while `documentHidden`; `solarActive` becomes false and `web/src/shell/SolarStage.tsx` calls `controller.stop()`. `web/src/shell/DeferredSolarStage.tsx` also refuses to mount while `document.hidden`. This is the existing hidden-state protection path; the raw record does not include `document.hidden` or `visibilityState`.
- Conclusion: Trial 2 is consistent with a visibility pause after rendering; the cause is unproven and no startup regression or web defect is demonstrated. The identical commit, tree, dist and Electron hashes passed Trial 1 (30/30 glass, rAF 36, Sun and Earth probes, gates), and the readiness record precedes the paused samples. No speculative web edit was made and hidden-state protection was left intact. P0b regression coverage remains: add launch-visibility observation (document.hidden / visibilityState and window visibility/occlusion) to the native harness. P9b verification remains deferred per owner waiver.

## Draft record (B4-1b, preserved)

### Authority and scope
- `ac1-12-brief.md` authorizes one Mac D1b two-trial series (owner count waiver 5 -> 2, `Desktop Build Plan.md:80`) on the corrected `perf/retina-sunbloom` branch, not merged. Prior stages `mac-stage-01` and `mac-stage-02` are preserved unchanged.
- Actual power was logged: no AC connected, battery 94% discharging at stage seal (89% after cleanup) under the established `AC-1-Mac2.md` battery rule; no power/settings/assertions were changed.
- Branch `perf/retina-sunbloom` on merged main `c50720fa033983ce8ac59c5cf64fd58091693951`:
  - `b356be388f507f407f0567c7845aff185e9c039a` — original DPR2 Sun bloom cap, spotShade early-out, redundant clear skip.
  - `12933fb961303185357ba3a9bad2114576ad199a` — test-only `startup.test.ts` teardown fix.
  - `b5405d1e2e5e364efbe4f713530efb1ab1be0767` (measured HEAD) — quarter-res bloom intermediate + focused test update. Tested tree `7f992a27153baf0c7958091c543d5531c3a5a236`.
- Built dist: 135 files, SHA-256 `779e01cfc7f877ecf72dbbf2536cbb825e6d05ef769f2be97a68abc11f77c0c9`; Electron 44.10.2 SHA-256 `2db5dceea5bb6510d5f77caec2d49739e2567db4edae642e3691a161ecb2811e`. This audit file was uncommitted on the B4-1b hold; it is committed with B4-1c.

### Candidate change
- `computeSunBloomScale` returns linear scale `0.5` when the backing buffer exceeds the 4 MP native budget, so the 1440x900 DPR2 Sun close-up renders its HDR intermediate at 1440x900 (quarter pixels) while the canvas, final composite and bloom chain keep full size. DPR1 and small DPR2 windows stay at scale 1. `b356be38`'s spotShade early-out and full-target clear skip remain.

### Local verification (prior to D1b)
- Red then green: focused `solar4k.test.ts` failed expecting `0.5`, received `0.8784104611578831` (rc 1); after the change, `solar4k` + `sunBloom` passed 26/26 tests.
- Paired `main-prof.cjs` sanity (same launcher/inputs, 1440x900 DPR2, 30 glass, Apple M2): baseline main dist Sun `29,29,29` rAF/s (mean 29.0, zero tile warnings); candidate dist Sun `38,37,37` (mean 37.33, all >=34, zero tile warnings); Earth baseline `41,40` vs candidate `41,40`. Capture sharpness mean |gradient| Sun `5.356` baseline vs `5.281` candidate (-1.4%; center -3.75%, within the prior +/-5% block criterion), Earth `6.165` both. Raw: `retina/prof/runs/ac1-12-{base4,cand6}/`.
- W: `npm --prefix web run test` 69 files / 509 tests pass; `lint`, `typecheck`, `build` green (135 files, dist digest above). S: `python3.12 -m unittest discover -s tests -p 'test_*security.py' -v` 9 tests OK. Guardrails: forbidden-patterns 289 files / 0 violations; protected-files diff rc 0; `git diff --check origin/main...HEAD` rc 0. Logs: `retina/evidence/ac1-12/{red-focused,green-focused,W-test,W-rest,S-security,final-checks}.log`.

### Historical failure evidence preserved
- `mac-stage-01`: launch-11 interrupted by owner lid-close (SIGTERM 143, 0 scored); archived in place, old lock archive intact.
- `mac-stage-02` (Mac2): 2 two-trial runs, 0/2 scored, preflight `raf_rate:30` and `raf_rate:27`; G1-G5 unmeasured; see `retina/result.md`, `retina/evidence/mac2/`.
- Linux D1b evidence remains prior work at base `491ddf2f3c8a568ac7deb42510b38606df7164a0` (5/5) with documented caveats (C5 indirect via preflight + PNGs, FP==FCP, G6/G7 out of scope). No fresh Linux measurement was taken.

### Stage-03 sealed D1b result — SERIES_INCOMPLETE (1/2 scored)
- Stage `retina/mac-stage-03` sealed 20:58:26Z, manifest SHA-256 `8ac83410f3b99a3c196c40d5bcca489037a430c9efc37bd1f5378a2893360c9b` (20/20), dist 135/135 `779e01cf...`. Reused `harness-mac2-01` unchanged (16 adapters, count-only 2-trial copy of `harness-mac-04`); fresh `materialize_retina_stage_03.py` scoped to new stage/source/scratch. Launch `(cd retina/mac-stage-03 && ./launch.sh)` once 20:59:11Z -> 21:16:07Z, rc 1.
- **Run 1 (complete, scored):** preflight_ok; rAF rate 36 (>30); C1 1440x900 CSS dpr 2 zoom 1; C2 `ANGLE Metal Renderer: Apple M2`; 30/30 glass, 6x5 layout; texture settle 2 ms, texturedFrames 26 -> 35 advancing; C3 200+CSP, 403, 403, 404, 421, 403; C4 sandbox/contextIsolation true, nodeIntegration false, unknown op denied; C5 matrix pass. Gates: G1 renderer peak 435.126 MB (<600; tree peak 1219.854 MB diagnostic), G2 p95 27.8 ms (<=33), G3 5 hidden minute ticks, G4 first paint/FCP 246.7 ms (<=2000), G5 600 s idle + verified switches, settled slope 1.06 MB/min. (Series-level `g4` reports `first_paint_missing` only because run 2 produced no gates.)
- **Run 2 (preflight_failed, 0 scored):** rAF 0; `glass_valid:0/30`; texturedFrames 0 with 3061 ms settle timeout; Earth probe paused. Scene state was `paused`/`running:false`, consistent with a visibility pause after rendering; cause unproven. This was a failed preflight readiness check, not a perf measurement. Record SHA-256 `e0cf5642...`, run 1 `fbb378a9...`.
- Series SHA-256 `be77019d90c8c9300b329737c50926bb9dbf7b18abb2b60e4cf32e8e38745cec`: `SERIES_INCOMPLETE`, runs_requested 2, runs_scored 1, exit 1. The single authorized invocation is spent; no retry, no PR/publication, no merge. Raw receipts: `retina/mac-stage-03/records/{run-1,run-2,run-index,series}.json`, `state/progress/`, `evidence/c5/` (4 PNGs, 2880x1800, hashes in `retina/evidence/ac1-12/c5-sha256.txt`), `retina/evidence/ac1-12/{launch.log,per-trial-metrics.json,cleanup-verification.log}`.

### Cleanup / disposition
- Cleanup verified: zero owned processes/descendants, zero owned listeners (ports 58670/59300/49742/50228/52258/52328 closed), stage seal 20/20 + dist 135/135 intact, display awake/unlocked preflight rc 0, owner caffeinate untouched, ac1-12 owned lock released; old stages/lock archives/protected hashes intact (only `series-ledger.md` appended).
- Original B4-1b HOLD status is superseded by the B4-1c owner waiver, Trial 2 diagnosis and verification below; Root alone accepts/merges.

## B4-1c verification and publication
- Starting identity checked: `git merge-base --is-ancestor 12933fb9 HEAD` rc 0; starting HEAD `b5405d1e2e5e364efbe4f713530efb1ab1be0767`, tree `7f992a27153baf0c7958091c543d5531c3a5a236`; `origin/main` `c50720fa033983ce8ac59c5cf64fd58091693951`. Scoped diff vs main: 7 web files (startup test, solar4k test, sunBloom test, solarConfig, solarScene, solarShaders, sunBloom); this audit is the only added file. Later B4-1c audit-only commits leave the code tree unchanged.
- Re-run on the B4-1c head: W `npm --prefix web run test` 69 files / 509 tests passed; `npm --prefix web run lint` rc 0; `npm --prefix web run typecheck` rc 0; `npm --prefix web run build` rc 0 (135 files, dist SHA-256 `779e01cfc7f877ecf72dbbf2536cbb825e6d05ef769f2be97a68abc11f77c0c9`). S `python3.12 -m unittest discover -s tests -p 'test_*security.py' -v` 9 tests OK. `git diff --check origin/main...HEAD` rc 0. Tool versions: node v22.23.2, npm 10.9.8, python3.12 3.12.13.
- Local proof index, exact final head and remote publication/check readback are kept outside the repository at `run-04b/b4-1c/INDEX.md`; this audit makes no PR or CI receipt claim beyond the verification stated above.
- No tests weakened, no GUI/Electron/browser launch, no D1b trials, no rig/SSH, no merge, no desktop/ or CI/config edits.
