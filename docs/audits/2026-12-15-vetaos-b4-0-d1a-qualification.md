# VetaOS B4-0 D1a qualification — PR #66 (measured source `05ac1cbe`)

**Verdict: D1a PASS — qualified on the measured source commit below.** Five serial cold trials scored 5/5 with zero owned survivors. This is a disposable desktop-prototype comparison result only; it is not a release-readiness claim and does not cover G6 or G7.

Host paths, user names, private hostnames, session/peer/run handles, and raw logs are omitted; measured values and verdicts are unchanged.

## Scope and provenance

- Measured source commit: `05ac1cbe255e2e11e0fdb54599529d305b73087e`, tree `e15fa7c5f460ede1edd611eb751ef33ff77d7fec` (clean detached checkout, porcelain empty).
- Provenance pins verified live in every trial: Electron `44.10.2` binary sha256 `8a411f05cbc67ce8bc9a9ffaf9840c81cba28d6ea0565ebd507419dad6cbc5fe`; sealed `MANIFEST.sha256` sha256 `9dff23f9bd1b80111a1d01a7d50a7c0712bbe7d20a1a8da2ffe7f7693df7ae68` (20 entries, 20/20 OK); `main.cjs` sha256 `4e34a884f5dd627dbf442ac349c3a0d11c83941df312878ace69e87602fd6643`; `dist.sha256` sha256 `34660f96454d8d87204b238d0f6983d0ec3a898394045faff321f0dd63abd074` (135 files, 135/135 OK; prefixed list digest `ff2e140c8fb56734909a55b069d4cdc77d7047ba4cd4557a8d3189a2da96a37e`); harness candidate manifest sha256 `032d0d7b62cfcdfc1102af1161ad123e882978cb151ffec5d86c9800586c06ff`; staged `launch.sh` sha256 `423a7ab929eb5a34c59a067457ff6e367d89bbb469dcc6c3fb3cef382a25952f`.
- Stage-01 was **rejected for writable sealed paths** without launching (bundle root `0755`, all 135 `dist` files `0644`, 16 `dist` subdirectories `0755`) even though all cryptographic digests matched. Stage-02 was assembled as an identical byte copy (156 regular files, 0 symlinks, 0 hardlinks, 0 extras, same manifest and dist digests) with corrected modes: root and sealed directories `0555`, 155 files `0444` and `launch.sh` `0555`, only the designated output directories `0755`. Content seals and 0 sealed-path mode violations were checked before launch and again after completion.
- Release gate marker verified against the pinned verdict: `PASS <stage-02> <measured-commit> <manifest-sha256>`, 120 bytes, sha256 `9c34dfe8aaad0a8f0ecec79f33190bbf288e7af8f56f094b469670fb4d87ef6d`.
- Trials: 5 serial cold launches, one Electron/GPU owner at a time, fresh profile per trial, no warmup, no retries, no record patching; launcher exit 0, series complete, 5/5 scored, preflight OK in all five, distinct trial IDs, no gaps or overlaps, no premature window close, cleanup left 0 owned processes and 0 owned loopback listeners.

## Per-trial gate results

| Trial | G1 renderer peak MB | G1 total tree peak MB | G1 unknown MB | G1 slope MB/min | G2 p95 ms | G3 ticks | G4 first-paint ms | G5 idle slope MB/min | G5 switches |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 446.464 | 1468.527 | 239.084 | -41.892 | 10.5 | 5 | 1855.1 | 0.054 | 20 |
| 2 | 412.332 | 1288.204 | 183.759 | -32.264 | 17.4 | 5 | 1433.1 | -0.023 | 20 |
| 3 | 449.262 | 1332.564 | 190.321 | -36.506 | 10.9 | 5 | 1393.9 | -0.003 | 20 |
| 4 | 465.998 | 1356.124 | 188.408 | -45.724 | 12.9 | 5 | 1389.1 | -0.043 | 20 |
| 5 | 394.424 | 1275.724 | 188.518 | -35.358 | 16.1 | 5 | 1333.4 | -0.372 | 20 |

- **G1 (renderer peak < 600 MB over one nominal minute, no monotonic growth): PASS.** Median 446.464 MB, range 394.424–465.998 MB; 57 samples spanning 59 s per trial; monotonic growth false in all five. Renderer peak is reported separately from total tree footprint (median not combined; tree peak range 1275.724–1468.527 MB) and from unattributed remainder (range 183.759–239.084 MB; unknown is recorded, not zero).
- **G2 (drag frame p95 <= 33 ms, yaw moved > 0.05): PASS.** Per-trial p95 10.5/17.4/10.9/12.9/16.1 ms, median 12.9 ms, range 10.5–17.4 ms (sample counts 73/64/72/72/68); real input drag, yaw delta 0.062408–0.064808.
- **G3 (5 hidden minutes, one core heartbeat per minute): PASS.** 5 ticks per trial, spacing 60.0 s, hidden at every tick; web interval ticks while hidden 63–64.
- **G4 (launch to first-paint, offset once, 5-trial median <= 2000 ms inclusive): PASS.** Per-trial first-paint 1855.1/1433.1/1393.9/1389.1/1333.4 ms, median 1393.9 ms, range 1333.4–1855.1 ms. Offset counted once (offset minus uncertainty 0.2–0.8 ms); samples: raw first-paint start 1720/1328/1320/1312/1236 ms plus offset 135.9/105.5/74.1/77.8/98.2 ms. First-contentful-paint was identical to first-paint in all five trials in this build; the per-record `scored_metric` label still reads `first_contentful_paint` (stale label), while the judge value and median are computed from `first_paint.monotonic_ms` under metric `launch_to_first_paint`. Prior discriminating probes (first-paint and FCP separated in both directions, including boundary 2000.0/2000.1 ms and null first-paint rejection) established that the judge uses first-paint, not the diagnostic label.
- **G5 (10 idle minutes and 20 switches; 5 MB/min slope is diagnostic only): PASS.** Idle slope range -0.372 to 0.054 MB/min (max absolute 0.372; all five below 5); 20 switches verified per trial; idle samples 119 per trial over 600 s.

## C1–C5

- **C1 (source, seal, five scored trials): PASS.** Clean measured checkout at the commit/tree above; sealed manifest and dist 20/20 and 135/135 OK; five complete serial trials, each preflight OK with identity fields matching the pins.
- **C2 (G1–G5): PASS.** Per-trial table above; medians/range recomputed from records and matched series values.
- **C3 (static server policy): PASS** in all five, identical every trial: document `200` with CSP match; `GET /api/savant/snapshot` → `403` body `{"error":"DENIED:privileged-namespace","path":"/api/savant/snapshot"}`; `/api` root → `403`; missing path → `404`; foreign host header → `421`; traversal `/../etc/passwd` → `403`.
- **C4 (renderer hardening, IPC and CSP): PASS** in all five. `sandbox:true`, `contextIsolation:true`, `webSecurity:true`, `nodeIntegration:false`, `nodeIntegrationInSubFrames:false`, `webviewTag:false`, `devTools:false`, `backgroundThrottling:true`. Allowed read operations: `viewport`, `raf`, `solar`, `glass`, `gpu`, `camera`. Denied operation probe `not-an-allowed-op` rejected with `DENIED:unknown-op`, entries `0 -> 0`, denials `0 -> 1`, privileged handler state unchanged, denial counted. Exact CSP text: `default-src 'self'; script-src 'self' 'sha256-IUBzTY0PuPvQCOiSdljw8gd9ruFul8SftDLp6uuY2VI='; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`.
- **C5 (viewport, glass, solar evidence, paired captures): PASS** in all five.
  - Viewport `1440x900`, dpr `1`, zoom `1`; 30 distinct glass surfaces in a 6x5 layout, 0 overlaps; all 30 valid; hit-test self true, IntersectionObserver ratio 1; sample backdrop `blur(22px) saturate(1.8) brightness(1.12)`. Glass pixel matrix: 30 distinct cells all differing from background, neighbour pairs `49/49`. rAF per second 71/73/68/77/70.
  - Per-focus positive WebGL texture deltas (textured frames delta, focus frames delta): trial 1 Sun `+20` (`+20`), Earth `+7` (`+93`); trial 2 Sun `+21` (`+21`), Earth `+5` (`+68`); trial 3 Sun `+22` (`+22`), Earth `+4` (`+69`); trial 4 Sun `+18` (`+18`), Earth `+2` (`+75`); trial 5 Sun `+21` (`+21`), Earth `+19` (`+95`). Focus restored to default in all five.
  - No runtime asset identifier is claimed: records contain no asset ID. The asset evidence is the sealed dist inventory (135 files with earth/planet texture assets) plus the per-focus texture deltas above.
  - Paired PNG evidence: 10 captures (`a`/`b` pair per trial), all `1440x900`; mean luminance 72.33–103.98, 8.20–11.20% pixels changed between pair frames, all non-blank. Pair sha256 prefixes (a/b): trial 1 `4492c4eff7cb65ef`/`5336ac50baebf87e`, 2 `1e487930e0c4a326`/`cfb05083dbbeb99c`, 3 `57ac13e6a65f697a`/`91527d72e888ff69`, 4 `d9ea7c99e7fea8f1`/`0fd95e0bed110458`, 5 `9cf7063a41658e01`/`dc7f8d50c9d4234b`.

## Limits and preserved history

- Hardware is the Omarchy rig (single monitor, NVIDIA GTX 1660, Wayland); the Mac leg was not measured here and belongs to D1b. No G6/G7 behavior (summon, tray, notifications, push-to-talk, camera, resume/recovery/monitor removal) was tested or claimed.
- Only the documented D1a workload was exercised. Renderer RSS attribution is per real renderer child; GPU and total-process footprint are reported separately and unattributed memory is recorded as non-zero. Idle slope is diagnostic only in this run.
- Historical failed results remain on record and are not waived or rewritten: the earlier B4-0 D1a FAIL/HOLD ruling, the preserved disposable-harness legacy suite result (36/38; combined 47/49 on the two issued-ID and FCP-driven test conflicts), and the prior `f7cf397` audits.
- This audit documents qualification of measured source `05ac1cbe255e2e11e0fdb54599529d305b73087e`. The documentation commit and the PR merge commit are separate SHAs and were not themselves benchmarked.
