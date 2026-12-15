# VetaOS D1a batch04-02 launch — in-flight record (superseded)

**Status: in flight. Peer turn returned before the five-trial series completed; no per-run verdicts, completion verification, or cleanup proof were collected in this record. No retry and no second launch were triggered.**

**Superseded by** `2026-12-14-vetaos-b4-0-collection-01.md` and the D1a FAIL/HOLD ruling in `2026-12-14-vetaos-b4-0-d1a-fail-hold-ruling.md`. Preserved as the truthful state at launch handoff. This record makes no acceptance claim.

Host paths, session identifiers, rig handles, and local filenames are omitted; status and evidence are unchanged.

## Provenance

- PR #66 `AayanShabbir/vetaos`: head `c4242c19689b0ef8773e3443bde36098ca0a7faa`, state `OPEN`, 4/4 checks `COMPLETED`/`SUCCESS` (run 49352182947).
- Sealed bundle: batch04-02; source commit `1d8e2e6844e09ad333821901c052f6587bc29492`, tree `205aabb272926c19ce9e2583f94f34cdc364a084`.
- Local runtime: model `deepseek-v4.1-flash`, provider `opencode-go` (launch #10).
- Peer runtime: model `deepseek-v4.1-flash`, provider `opencode-go` (launch #11, peer `omarchy`, profile `engineer`).
- Peer dispatch: one idempotent launch invocation (`replayed:false`), single launch, no second dispatch.

## Pre-launch readbacks (peer, read-only)

- Display: HDMI-A-1 present, not disabled, DPMS true, 3440x1440, single monitor.
- Session: Wayland `wayland-1`, active/unlocked, no hyprlock; GPU NVIDIA GeForce GTX 1660, 615.78.08.
- Competing jobs: none. Output dirs empty before launch.
- Seal digests: MANIFEST.sha256 `ec833226a1d7a7c4e01d00357202f1f8e70cd8046125f46d4509b5d28d0f6c98`; adapter/main.cjs `248b960e909cbed23bab650869b482e9d4aa5bfd49f85fd3a7f43d155e30c93a`; dist.sha256 `326ed4c66552b32d2d18e1102511f9f5fec09b99aef7f5fe4edbdba1a3cb1daa`; Electron `8a411f05cbc67ce8bc9a9ffaf9840c81cba28d6ea0565ebd507419dad6cbc5fe`.
- Checks: `MANIFEST.sha256` 12/12 OK (rc 0); dist 132/132 OK (rc 0); extras 0; symlinks 0.
- Source checkout clean at pinned HEAD/tree.

## Launch

- One launcher invocation started from the sealed bundle with direct redirection to one fresh log file (no tee, no rerun).
- Tracked handle, launcher PID, and log path are retained in the local closure packet.
- At peer handoff: run 1 of 5 in flight; readiness true/awake/unlocked; Electron running with cold profile r1.
- Peer-reported earliest safe collection time: `2026-12-14T20:03:00Z`.

## Not yet verified (at this record)

- Launcher rc/terminal state, raw run-1..5 records, index, series, five distinct cold profiles, 30 glass panels 6x5 at 1440x900 animated textured scene, denial evidence, G1-G5 data including FP vs FCP, cleanup confirmation, and post-exit seal rehash/drift.
- Risk: peer turn ended while the tracked process was in flight; process survival after peer turn end was unverified at this record.
- Follow-up: post-gate collection under `collection-01` later confirmed 4 of 5 scored runs, no owned processes or windows at collection, and an unknown parent launcher exit code.
