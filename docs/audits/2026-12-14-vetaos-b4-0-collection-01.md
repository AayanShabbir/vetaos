# VetaOS D1a batch04-02 final collection and verification (PR #66)

**Overall verdict: FAIL. Not accepted.** The five-trial series is incomplete (4 of 5 runs scored). The G4 first-paint median over the four scored trials fails. The textured Sun was not shown in any scored run.

Scope: read-only collection of an already-launched series. No relaunch, rerun, repair, or edit of records. Acceptance belongs to the owner (Astra); see `2026-12-14-vetaos-b4-0-d1a-fail-hold-ruling.md`. Host paths, session identifiers, rig handles, and local filenames are omitted; verdict and evidence are unchanged.

## Time gate and terminal state

- Mac verifier: `claude-haiku-5-5 / anthropic`.
- Gate `2026-12-14T20:03:00Z`. Collection dispatch checked at 20:03:07Z. Peer clock read 20:04:29Z. **PASS.**
- At the gate, the peer found no owned launcher, harness, or Electron process. Process-table query returned no rows (grep rc=1). **PASS (peer-attested).**
- Launcher exit code: **UNKNOWN.** The parent launcher log has no rc line. Its last line is a `SERIES_INCOMPLETE` status with `scored: 4`.
- Owned windows at collection: 0. Peer-attested.

## Criteria

| Criterion | Verdict | Basis |
|---|---|---|
| C0 time gate, terminal state | PASS | Gate and peer clock verified. No owned processes or windows. Launcher rc unknown. |
| C1a seal and source chain | PASS (peer-attested) | MANIFEST 12/12 OK. dist 132/132 OK. Dist list has 132 regular files, 0 symlinks, 0 extras, byte-matches `dist.sha256`. Source `1d8e2e6…` / tree `205aabb…`, porcelain empty. Staged Electron `8a411f05…`. Pre-launch seal digests and post-run rehash agree. |
| C1b series completeness | **FAIL** | `series.json`: `runs_scored` 4 of 5 requested. Run-2 has no record (`scored: false`, `preflight_ok: false`, no closed line). The cause of the preflight failure is not captured. |
| C2 G1 renderer peak <600 MB | PASS on 4 scored trials; run-2 BLOCKED | Runs 1, 3, 4, 5: 455.741, 511.472, 512.348, 578.818 MB. Median 511.91 MB. No run-2 data. |
| C2 G2 drag yaw and frame p95 ≤33 ms | PASS on 4 scored trials; run-2 BLOCKED | p95 17.2, 15.4, 16.1, 17.9 ms. Median 16.65 ms. No run-2 data. |
| C2 G3 five hidden heartbeats | PASS on 4 scored trials; run-2 BLOCKED | 5 beats per scored run at t = 0, 60, 120, 180, 240 s. No run-2 data. |
| C2 G4 launch-to-first-paint median ≤2000 ms | **FAIL** | FP 3856.3, 2338.0, 2308.8, 2385.3 ms (4 scored). Median of the four scored trials 2361.65 ms. This is not a five-run median. Even a hypothetical run-2 value cannot rescue the five-run median: minimum possible five-run median over any run-2 value is 2338.0 ms. |
| C2 G5 ten idle min, twenty switches | PASS on 4 scored trials; run-2 BLOCKED | 20/20 switches per scored run. Settled slopes −3.465, −0.450, −0.478, −0.259 MB/min (5 MB/min is diagnostic only). No run-2 data. |
| C4 isolation and denial | BLOCKED | Sandbox true, contextIsolation true, nodeIntegration false, webSecurity true (peer-attested). Unknown-op IPC denial observed (denials 0 to 1, privileged handler unchanged) in runs 1, 3, 4, 5. No HTTP 403 rejection is evidenced in any log. CSP is not quoted. Run-2 absent. |
| C5 viewport, panels, textures | **FAIL** | 1440×900, DPR 1, zoom 1, GTX 1660, 30 unique rects in 6×5, labels OK, 30/30 backdrop filters. Five PNG pairs with pixel deltas (mean abs diff 0.767 to 0.783; 47.3% to 48.1% pixels differ). **Textured workload NOT PROVEN:** `texturedFrames` = 0 in every scored run. This is not proof that textured content is visually absent; it means the textured Sun/Earth workload is unproven. |
| GitHub PR #66 | READBACK OK | OPEN. Head `c4242c19…`. 4/4 checks SUCCESS (CI completed 17:48 to 17:50 UTC, run 49352182947). Unchanged since 17:47:49 UTC. |

## Per-run table (peer receipt, Mac-recomputed arithmetic)

| Run | Record | G1 MB | G2 p95 ms (n) | G3 beats | G4 FP ms | G5 slope MB/min | Verdict |
|---|---|---|---|---|---|---|---|
| 1 | present | 455.741 | 17.2 (63) | 5 | 3856.3 | −3.465 | FAIL (G4) |
| 2 | **absent** | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED | BLOCKED (no record) |
| 3 | present | 511.472 | 15.4 (68) | 5 | 2338.0 | −0.450 | FAIL (G4) |
| 4 | present | 512.348 | 16.1 (67) | 5 | 2308.8 | −0.478 | FAIL (G4) |
| 5 | present | 578.818 | 17.9 (64) | 5 | 2385.3 | −0.259 | FAIL (G4) |

Peer-reported launch offsets (ms): run-1 676.3, run-3 194.0, run-4 192.8, run-5 185.3. Durations: 983.2, 979.4, 979.3, 979.7 s. Launch-to-first-paint = FP `startTime` + launch offset; direct arithmetic on the summary numbers reproduces all four values and the median of the four.

## Adjudication corrections applied to the raw receipt

- **G4** is a four-value median of 2361.65 ms, not a five-run median. The missing trial cannot rescue it (minimum possible five-run median 2338.0 ms > 2000 ms; the peer's 2308.8 ms floor is a looser conservative bound).
- **G1/G2/G3/G5** pass only on the four scored trials. Trial 2 has no record despite the launcher reporting exit 0 and `preflight_ok: false`. The reason for the preflight failure is unknown.
- **C4** has unknown-op IPC denial evidence only. Real HTTP 403 rejection is not evidenced. CSP text is not quoted. Unknown-op denial and HTTP 403 are distinct; neither is inferred from the other.
- **C5**: 30-panel 6×5 glass grid, labels, and backdrop filters are evidenced; the textured workload is NOT PROVEN (`texturedFrames` = 0). This is not a claim of visual absence.
- **FP = FCP**: identical first-paint and first-contentful-paint values in all four scored runs are possible and are not by themselves a defect.
- **Hash chain**: the seal/dist/source chain matched as reported by the verifier peer. Rig arrays and rig bytes were not rehashed on the Mac (no SSH; peer-attested only).
- **Cleanup**: 0 owned processes and 0 owned windows at collection (peer-attested). Parent launcher exit code remains unknown (no rc line).
- **Earlier verifier record**: the earlier verifier's inadvertent repeated P6a baseline run and one isolated recorded `EarthStage.test.tsx` flake remain disclosed as historical; no extra rerun was made for this closure.

## Evidence chain

- Local input hash snapshot and final-output hash snapshot retained in the local closure packet; verified against the current files.
- Dispatch: one collection peer dispatch (`replayed:false`), exit 0, status `started`; earlier launch peer run was not reused.
- Status checks: 20:03:16Z running; 20:08:19Z completed (`run.completed`).
- PR #66 readback saved locally.

## Caveats

1. **Peer-attested only.** Mac had no authorized read path to the rig (no SSH). Every rig hash, record, and metric is a peer self-report. Mac did not independently re-hash rig bytes.
2. **Numeric arrays not on Mac.** The peer's raw metrics and the PNG pairs stay on the rig. Mac checked gate arithmetic from the summary numbers in the receipt only.
3. **FP equals FCP.** In all four scored runs the first-paint and first-contentful-paint times are identical to 0.1 ms. Identical values are possible; the receipt alone does not demonstrate a distinct FCP.
4. **Run-2 cause not captured.** The receipt shows `preflight_ok: false` and `exit 0` with no record. The readiness failure reason is absent.
5. **Launcher rc unknown.** No rc line exists in the launcher log.
6. **CSP not quoted.** C4 lists sandbox and unknown-op denial evidence, but no CSP text.
7. **Textured-frames metric semantics** are the peer's field name. Its exact definition was not checked.

## Missing evidence

- Run-2 record and all run-2 gate data.
- Launcher exit code.
- Real HTTP 403 rejection in any log.
- Textured Sun and Earth frames (`texturedFrames` = 0 everywhere); textured workload unproven.
- Mac-side verification of rig bytes or PNG pixels.
- Five-run median for G4 (only four values exist).

## Receipts and counts

- Local verifier: 12. Peer verifier `omarchy/verifier`: 13 (invoked once for collection).
- One collection peer dispatch. No duplicate. The earlier launch peer run was not reused.
