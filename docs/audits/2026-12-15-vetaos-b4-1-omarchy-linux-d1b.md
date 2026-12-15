# VetaOS B4-1 — Omarchy Linux CI job and D1b two-host Electron evidence

**Status: B4-1 workflow added; D1b Omarchy Linux leg PASS (5/5); D1b Mac leg BLOCKED at preflight (not scored).** Root retains the Go/Hold decision and any change to harness preflight/display assumptions. No guard was weakened and no merge is performed by this change.

## Scope and pinned base

- Base: `491ddf2f3c8a568ac7deb42510b38606df7164a0`, tree `3df007a2301fa5477409261e1bd6dfeec3d4e279`. The `web/` subtree is byte-identical to the previously measured source (`05ac1cbe…`), so the fresh build's dist identity is the same canonical list digest `34660f96454d8d87204b238d0f6983d0ec3a898394045faff321f0dd63abd074` (135 regular files; `dist/`-prefixed digest `ff2e140c8fb56734909a55b069d4cdc77d7047ba4cd4557a8d3189a2da96a37e`).
- Gates and thresholds are unchanged from D1a: G1 renderer peak < 600 MB over 60 s without monotonic growth, G2 drag rAF p95 <= 33 ms, G3 five hidden one-minute heartbeats, G4 five-run median launch-to-first-paint <= 2000 ms, G5 ten idle minutes + twenty switches, C3/C4/C5 receipts.
- Both host runs used the admitted disposable harness candidate 03 (`CANDIDATE.sha256` sha256 `032d0d7b62cfcdfc1102af1161ad123e882978cb151ffec5d86c9800586c06ff`, 20/20 OK; `adapter/main.cjs` `4e34a884f5dd627dbf442ac349c3a0d11c83941df312878ace69e87602fd6643`) and Electron `44.10.2` version-pinned per host.

## Workflow change: `omarchy-linux` job

- Added one job to `.github/workflows/ci.yml`, preserving `frontend`, `backend`, `protected-files`, and `forbidden-patterns` byte-for-byte.
- `runs-on: [self-hosted, omarchy]`, job env `WAYLAND_DISPLAY=wayland-1`, `XDG_RUNTIME_DIR=/run/user/1000`, job `permissions: contents: read`.
- Trusted-code gate on the self-hosted runner: the job runs only on `push` to `main` or a `pull_request` whose head repository is this repository and whose author association is `OWNER`. Fork or non-owner PR code never executes on the self-hosted runner.
- Checkout uses `persist-credentials: false`. No secrets, no runner changes, no privilege or gate relaxation.
- Steps: verify the staged Electron binary at `$HOME/veta-rig-prep/electron-44.10.2/dist/electron` (regular, executable, `dist/version` = `44.10.2`, exact SHA-256 `8a411f05cbc67ce8bc9a9ffaf9840c81cba28d6ea0565ebd507419dad6cbc5fe`, execute `--version`), then the repo's Node 22 web checks: `npm ci`, typecheck, lint, unit tests, build.
- Runner identity observed pre-flight: `omarchy-veta` online, labels `self-hosted`, `Linux`, `X64`, `omarchy`; repository workflow permissions default read.

## D1b — Omarchy Linux leg (serialized on `HDMI-A-1`): PASS

- Readiness: `HDMI-A-1` present, enabled, DPMS on, focused; active unlocked Wayland session; `hyprlock` not running; no competing Electron/GPU job; target paths absent.
- Fresh sealed stage under the private work root, built from a clean detached checkout at the pinned base; `npm ci` rc 0, `npm run build` rc 0; dist 135 files matching both digests; sealed manifest sha256 `c44e643619f93bac7de0047252c99db858592a69f1af129130d8f1134d0a8f37` (20/20 OK) and `dist.sha256` 135/135 OK before and after the run; staged `launch.sh` sha256 `605edcb5fd097fbbe363d5a39e131d627c5ff22a1c990ede7a867eeeddffa9e0`. Harness edits: only the documented path/commit/tree pin scalars in `launch.sh`; all adapter files and logic byte-identical to candidate 03.
- One launcher invocation, five serial cold trials, no warmup, no retries. `SERIES_COMPLETE`, scored 5/5, launcher rc 0, series sha256 `bed4f05f47d1c4cd0dbb3808b98c0780f18085c8cc94b3fa76509efc56e0e7bb`.

| Trial | G1 renderer peak MB | G2 p95 ms | G4 first-paint ms | G5 slope MB/min | G5 switches | G3 ticks | Record sha256 |
|---|---|---|---|---|---|---|---|
| 1 | 405.328 | 20.1 | 2110.2 | +0.064 | 20 | 5 | `ef9c5df154575785629a30e2bf6c6006da3240c5dcaeb3a9bdcbd001bda153b6` |
| 2 | 410.272 | 16.3 | 1434.3 | +0.007 | 20 | 5 | `376951d50024cf579e42efe2625caaf57419870a144365fc2ca7b99bdc705d7d` |
| 3 | 406.401 | 16.3 | 1303.8 | -0.557 | 20 | 5 | `fa474d98b04819ad8ea4a2b824c0e158f68be07a192f266752323962d3cbae53` |
| 4 | 406.622 | 12.9 | 1538.9 | -0.003 | 20 | 5 | `e17b6eeae1dc2eff8af3fc9e55a88dc27c1862583077eab535ac545a482f12c8` |
| 5 | 405.307 | 15.9 | 1554.1 | -0.007 | 20 | 5 | `42d105f1a115e9e2bb95dd3ede05385a95b7807ae9a624eb372036e55c0bbd8f` |

- Medians: G1 406.401 MB (range 405.307–410.272), G2 16.3 ms (range 12.9–20.1), G4 launch-to-first-paint 1538.9 ms (range 1303.8–2110.2). G3 5/5 beats and G5 5/5 settled/switch checks pass. FP and FCP coincide in all five trials; FCP is diagnostic only.
- Viewport `1440x900`, dpr 1, zoom 1; C3 real server receipts 200 (CSP match), 403 `/api/savant/snapshot`, 403 `/api`, 404 missing, 421 foreign Host, 403 traversal in all five. C4 sandbox/contextIsolation true, nodeIntegration false, unknown-op denial counted with privileged entries unchanged in all five. C5 30/30 valid glass panels in a 6x5 layout, matrix pass, 10 paired PNGs (C1/C2 pass). GPU: ANGLE NVIDIA GeForce GTX 1660, WebGL active.
- Cleanup and restoration: tracked children 5, alive before 0, killed 0, alive after 0, servers tracked 0/closed 0, children still tracked 0; no owned survivors or loopback listeners; 10 C5 PNGs retained. Sealed manifest/dist and modes unchanged after the run; 13 protected prior trees plus the prior sealed baseline unchanged (`PROTECTED_UNCHANGED=true`). Display after run: `HDMI-A-1` present, enabled, DPMS true, focused; `hyprlock` not running.
- Recorded stderr noise only: Vulkan/ozone Wayland notice and the deliberate `DENIED:unknown-op` IPC denial from the C4 probe.

## D1b — Mac leg (serialized after Linux, AFK preflight): BLOCKED at preflight, not scored

- Host: Mac (Apple M2, built-in Retina display, logical `1440x900`, native dpr 2, Metal). Session preflight: display awake, console unlocked, no competing benchmark process; operator authorization for the Mac AFK GUI leg recorded in the B4-1 direction; owner idle >10 minutes at launch; fresh isolated agent-owned directories and isolated user-data profiles; no user windows or data touched.
- Electron host artifact: upstream `44.10.2` darwin-arm64, extracted earlier from the official zip (zip sha256 `1ef6142549160fe8572ca989212cb5fc3efd5fade445b5ac25639bfa9408a80d`), executable sha256 `2db5dceea5bb6510d5f77caec2d49739e2567db4edae642e3691a161ecb2811e`, version file `44.10.2`, ad-hoc upstream signature (unchanged from the prior recorded Mac provenance; not re-signed, not bypassed).
- Per-host collector adaptations in the disposable harness only (no repo code, no change to G1–G5 thresholds or security guards): Darwin read-only readiness probe (CoreGraphics display sleep/active plus console lock state, no wake/unlock); Darwin `ps`-based process-tree RSS attribution; Darwin expected dpr 2 and Apple/Metal renderer check; `hyprctl` floating skipped on Darwin; simple-fullscreen on the harness's own window because the 1440x900 logical display's visible frame after menu bar/dock is only `1440x810` (no system display/session setting changed). All Linux code paths remain intact in the same source.
- Attempt 1 (launch): zero Electron launches; launcher rc 1 because the staging launcher did not export the already-parameterized Electron path (`spawn ENOENT` on the legacy rig path). Fixed by forwarding the pinned path in the command environment; fresh seal. Kept as failure evidence.
- Attempt 2 (5 trials): all five preflight-failed on `viewport:1440x810` and `layout overlap:24` because AppKit clamps a non-fullscreen window to the 1440x810 visible frame on this 1440x900 logical display. A single calibration probe confirmed that simple fullscreen on the harness's own window yields real `1440x900` CSS viewport at dpr 2; fresh seal. Kept as failure evidence.
- Attempt 3 (5 trials, final current evidence): real `1440x900` CSS viewport at dpr 2 observed in all five; 30/30 glass panels in a 6x5 non-overlapping layout pass; GPU `ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)`; C3 receipts pass (200 CSP match, 403/403/404/421/403); C4 hardening and denial pass; C5 matrix pass with 10 paired captures at 2880x1800. **Preflight failed in all five on the animation/texture sanity checks: `raf_rate` 28/28/29/29/29 (required > 30) and `texturedFrames_zero` in trials 1 and 3** (fresh deltas 2/7/4 in trials 2/4/5). Because preflight failed, G1–G5 were not measured and the series is `SERIES_INCOMPLETE` with 0 scored (series sha256 `5c0dfb7f20f0be85a78c5b9f01061acb4556441a5014f2cd65a6e80e5b734888`). No threshold or guard was lowered and no further retry was made.
- Interpretation offered to Root: on this Mac the Electron renderer runs at about 28–30 rAF/s at 1440x900 CSS dpr 2, just below the rig-pinned `> 30` preflight sanity check, with intermittently slow texture-counter advance during the short preflight sample. This is a genuine per-host measurement/preflight conflict; G2 (p95 <= 33 ms) was not reached and may also be affected at Retina pixel count. Options (not taken without Root authorization) include an explicit per-host preflight pin, a comparable DPR/pixel-workload pin (logged as a separate graphics/scale condition), or recording a Mac HOLD.
- Cleanup and restoration after the Mac attempts: 0 owned Electron/adapter processes, no owned loopback listeners, sealed manifests unchanged (20/20 and 135/135), 10 C5 PNGs retained under the sealed-stage output directory, display/session returned to normal state (readiness ready=true, awake=true, locked=no), no user window/data touched, retained source checkout clean at the pinned commit/tree.
- Failed-command record: one calibration probe was terminated cleanly after its page-evaluate call hung on an empty document; it was rerun with an explicit page load and produced the verified 1440x900 dpr 2 result. No secrets in any log or artifact.

## Limits and preserved history

- D1b is a disposable Electron shell measurement, not production `desktop/` code (B4-2). No G6/G7 behavior was tested. No selection or release-readiness claim is made.
- The Mac leg is incomplete (preflight-blocked); the Omarchy Linux leg is complete for base `491ddf2f`. Prior audits, failed results, and the legacy harness suite conflicts remain on record and were not altered or waived.
- Exact-head CI for this PR is verified separately via GitHub Actions; this audit deliberately does not embed its own run identifiers.
