# VetaOS D1a staging-01 preflight — PR #66 (blocked before sealing)

**Verdict: BLOCKED at static launcher check. No sealed bundle, no manifest, zero Electron/trial launches.**

Host paths, session identifiers, rig handles, and local filenames are omitted; verdict and evidence are unchanged.

## Identity / transport

- Local runtime: `Model: deepseek-v4.1-flash` / `Provider: opencode-go` (approved lane, no fallback).
- Peer runtime receipt: `model deepseek-v4.1-flash` / `provider opencode-go` (identity gate passed first).
- Peer target: `omarchy/engineer`; one foreground peer invocation, `replayed:false`; dispatched `2026-12-14T17:54:58Z`, completed `2026-12-14T18:00:04Z`.
- Launch ledger: local engineer session plus one peer invocation was launch #6 in the Batch 04 sequence (first staging); zero Electron/launcher/trial runs; future launch #7 reserved and unused.

## PR / source pin (verified locally and on rig)

- PR #66: state `OPEN`; head `c4242c19689b0ef8773e3443bde36098ca0a7faa`; 4/4 CI `COMPLETED/SUCCESS` (run 49352182947).
- Source commit `1d8e2e6844e09ad333821901c052f6587bc29492`, tree `205aabb272926c19ce9e2583f94f34cdc364a084`.
- Docs-only head `c4242c19689b0ef8773e3443bde36098ca0a7faa`, tree `4700ef5a4ac570b79cf0241495bb31029721beb1`; delta `1d8e2e6..c4242c1` = 4 docs files only (`docs/audits/`).
- Rig fresh clone at exact source commit built isolated production dist (`npm ci` + `npm run build`, RC 0, no Electron install) and canonical 132-file list SHA-256 matched `326ed4c66552b32d2d18e1102511f9f5fec09b99aef7f5fe4edbdba1a3cb1daa` byte-identically; `dist.sha256` (13383 B) preserved.

## Rig readiness (read-only, passed)

- HDMI-A-1 present, not disabled, `dpmsStatus: true`, available/focused; no monitor/session state changed.
- Wayland `wayland-1` with runtime socket present; session `Type=wayland Active=yes State=active LockedHint=no Remote=no`; no `hyprlock`.
- No prior launcher/Electron process alive (`existing_run_lock: none`).
- Staged Electron binary `~/veta-rig-prep/electron-44.10.2/dist/electron` executable (never executed), sha256 `8a411f05cbc67ce8bc9a9ffaf9840c81cba28d6ea0565ebd507419dad6cbc5fe`, 229031240 B.
- GPU: NVIDIA GeForce GTX 1660, 6144 MiB, 861 MiB used, driver 615.78.08. `/home` 300G available, writable.

## Blocker (verbatim static check)

The read-only corrected-01 adapter/launcher inputs hardcode prior-run paths and provenance pins. Copying them unmodified would write into the protected prior-run directory and measure the old dist; editing them is forbidden by scope and requires a collector/launcher change decision.

- `launch.sh:7` `ROOT` points at the protected prior-run `corrected-01` directory (cd + `preflight.cjs` + `run-trials.cjs` resolved from it).
- `launch.sh:15,16` provenance asserts pin the prior candidate checkout to `b0442c7` / `a20ef1a9` (not `1d8e2e6` / `205aabb`).
- `adapter/run-trials.cjs:14` `LEAN_DIST` reads the old `b0442c7` dist.
- `adapter/run-trials.cjs:3` comment and ROOT-relative outputs would land under the prior run dir.

Per STOP AND ASK: returned immediately, no redispatch, no improvised staging, no edits to adapter/launcher, no launch.

## Actual immutable hashes observed (read-only sources)

- `adapter/main.cjs` `248b960e909cbed23bab650869b482e9d4aa5bfd49f85fd3a7f43d155e30c93a`
- `adapter/preload.cjs` `c61ba7192e3ea8b7be8527b1b2d318c7682178347959819e5c52248923e7d0b6`
- `adapter/workload.cjs` `a2eee92e174c76582d979c716f15afd691f5e6117100695bba9ff82f36c63a98`
- `adapter/layout.cjs` `b67effc4d778418a770bc1774ade8ca8695e0d1c64d904cfc8c17d9a4dcb80e9`
- `adapter/run-trials.cjs` `35f3575ca0a10de79b6ee060e7965108b18b863658b25a911c3819b858b160e6`
- `launch.sh` `2c0036bfdbfc5df432091ddbd55e5325a736c57844f01374cb4eedd53748fc93`
- staged Electron binary `8a411f05cbc67ce8bc9a9ffaf9840c81cba28d6ea0565ebd507419dad6cbc5fe`
- fresh dist list digest `326ed4c66552b32d2d18e1102511f9f5fec09b99aef7f5fe4edbdba1a3cb1daa` (132 files)

Adapter staging equality is `false` only because no adapter copy was made (not a hash difference).

## Rig state created

- New rig dir `~/veta-d1a-c4242c1/batch04-01/` contains only `dist/` and `dist.sha256` (fresh build artifacts).
- No `adapter/`, `launch.sh`, `RELEASE.txt`, `MANIFEST.sha256`, or `PREFLIGHT.json`; no seal; no outputs/profiles/records/logs; no launch.

## Future launch / collection

- Launch command: **NOT ISSUED** while the read-only launcher hardcodes prior-run ROOT/LEAN_DIST and old provenance pins. A corrected batch04 launcher/adapter revision (ROOT/dist -> a fresh batch04 target dir, pins `1d8e2e6`/`205aabb`, optional docs head `c4242c1`/`4700ef5`) requires owner/Astra decision; do not improvise.
- Independent collection (once launched): recompute `dist.sha256` from `dist/` regular files (raw dist-relative paths, `LC_ALL=C` bytewise sort, `<sha256>  <path>\n`) and compare to `326ed4c6…`; recheck `MANIFEST.sha256` over sealed inputs; hash `records/series.json`, `records/run-index.json`, `records/run-1..5.json`.

## Unverified gates

- Prelaunch manifest / bundle seal: NOT PRODUCED (blocked).
- Fresh output dirs separation / cleanup proof: NOT STAGED (blocked).
- Electron/trials: NOT RUN. No launch occurred.
