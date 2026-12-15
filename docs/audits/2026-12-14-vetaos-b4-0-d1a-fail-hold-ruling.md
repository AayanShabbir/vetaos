# VetaOS B4-0 D1a ruling — FAIL / HOLD (PR #66)

- Date: 2026-12-14. Owner: Astra. Scope: B4-0 closure only. No product/test/config edit, no merge or close of PR #66, no new PR, no further execution.
- **Ruling: real blocker; D1a FAIL; PR #66 HOLD; no more trials authorized.**
- This closure is worker #14 of 50. No peers. Prior staging and collection peers are counted separately in the launch ledger. One series was already consumed; it is not reset, and no further series is granted. Later phases B4-1 onward are not started.

## Revision and provenance distinction

- Source commit measured by the rig: `1d8e2e6844e09ad333821901c052f6587bc29492`, tree `205aabb272926c19ce9e2583f94f34cdc364a084`.
- Measured docs-only head: `c4242c19689b0ef8773e3443bde36098ca0a7faa`, tree `4700ef5a4ac570b79cf0241495bb31029721beb1`. The rig built and measured the app tree from the source commit; the docs-only commit did not change `web/` or the release digest.
- This closure adds one docs-only commit on top of `c4242c1`; it adds reports under `docs/audits/` only. The historical final-head CI for the measured head is 4/4 SUCCESS (run 49352182947: frontend, backend, protected-files, forbidden-patterns). That historical run is cited here rather than any self-referential CI claim for this new docs-only commit.

## Failed / blocked acceptance items

- **C1 series completeness: FAIL.** `series.json` reports `runs_scored` 4 of 5 requested. Trial 2 wrote no record (`scored: false`, `preflight_ok: false`) despite a reported exit 0. The readiness failure reason is unknown and is not guessed.
- **G4 first paint: FAIL.** FP values on the four scored trials: 3856.3, 2338.0, 2308.8, 2385.3 ms. Median of the four scored trials is 2361.65 ms, not a five-run median. Even a hypothetical missing trial cannot rescue a five-run median: the minimum possible five-run median over any trial-2 value is 2338.0 ms, still above 2000 ms.
- **C5 textured workload: NOT PROVEN.** The 30-panel 6×5 glass grid, labels, 1440×900 viewport, and 30/30 backdrop filters are evidenced, with five PNG pair deltas. `texturedFrames` = 0 in every scored run. This means the textured Sun/Earth workload is unproven; it is not proof that textured content is visually absent.
- **C1a seal/source chain: PASS (peer-attested).** MANIFEST 12/12, dist 132/132, source and Electron pins matched; pre-launch and post-run digests agree. Rig arrays were not rehashed on the Mac.
- **G1/G2/G3/G5: PASS only on the four scored trials.** G1 max 578.818 MB (median 511.91); G2 p95 median 16.65 ms (max 17.9); G3 five beats per scored trial; G5 20/20 switches per scored trial with settled slopes −3.465 to −0.259 MB/min (the 5 MB/min slope is diagnostic only). Trial 2 is blocked for all gates.
- **C4 isolation/denial: BLOCKED.** Sandbox true, contextIsolation true, nodeIntegration false, webSecurity true reported by the peer. Unknown-op IPC denial was observed (denials 0→1, privileged handler unchanged). No HTTP 403 rejection is evidenced in any log. CSP is not quoted. Run 2 is absent.
- **FP/FCP equality**: identical FP and FCP values in all four scored runs are possible and are not by themselves a defect; the receipt alone does not demonstrate a distinct FCP.
- **Cleanup**: 0 owned processes and 0 owned windows at collection (peer-attested). Parent launcher exit code is unknown; the launcher log has no rc line. Overhead: 0 leftover agent-owned Electron processes reported.

## Earlier verifier record

- The earlier verifier's inadvertent repeated P6a baseline run and one isolated recorded `EarthStage.test.tsx` flake are included in this closure record with no extra rerun. No prior evidence, fixture, check, or historical result was weakened, deleted, or rewritten.
- Pristine historical reports (`startup`, `quality-f7cf397`, `verification-f7cf397`, `repair-01`) are preserved unchanged in `docs/audits/`. New reports in this commit add the scoped re-review, both staging outcomes, the superseded in-flight launch record, final collection, and this ruling.

## Resume boundary (no action authorized)

- No relaunch, no retry, no new series, no repair, no merge, no PR close, and no later-phase work are authorized by this closure.
- Later phases B4-1 onward are not started.
- P4a note for a later authorized session: `AayanShabbir/veta-engine` main baseline `e72533cc9955622285dc46b6e8b354d6f7f56ae4` is pre-approved; it has not yet been checked. No work was performed on it here.
- Recorded launch ledger for this batch: 1 startup; 2–3 reviews; 4 repair; 5 scoped review; 6–7 first staging; 8–9 clean staging; 10–11 launch; 12–13 collection; 14 closure.
- A fresh session must first review the current series failure and startup path before proposing any measured fix. No rerun is permitted without explicit owner authorization and a fresh immutable bundle. This is a diagnostic-only resume prompt, not an authorization to execute.
