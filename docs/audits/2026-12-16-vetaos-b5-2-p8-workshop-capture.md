# VetaOS B5-2 P8 — Workshop camera, push-to-talk and native controls

Date: 2026-12-16 (UTC) · Session 20261216_004734_d9931a · Engineer · deepseek-v4.1-flash / opencode-go
Branch: `feat/b5-p8-workshop-capture` · Base: `cf61bc19119da316422a8687f205e40d8c5d0df4`
Designer head: `68a80644dd456ba6d255db6b037936e2d124f788` (kept in the same branch, one PR).

## Placement and designer half (P8.1, P8.2)

- Workshop remains a pinned-project surface reachable from Life. `LifeStation.tsx` mounts the
  workshop once; no masthead, rail station or route change was added.
- The designer half at `web/src/stations/life/workshop/**` is preserved: `WorkshopCapture`,
  `PushToTalk`, `WorkshopProject`, `WorkshopLifeMount`, their CSS and the three designer tests.
  States covered in props: resting `off` (dimmed `Saved frame · hh:mm`, one Go live control, no
  auto-arm), `arming`, `live` (moving indicator, no timestamp), `released` (indicator cleared in
  the same render), `frozen` (`Frozen · Ns`, inference suppressed), `permission-denied`
  (one-sentence reason, Settings path, no retry or camera switch), `device-unavailable`, plus PTT
  `idle`/`holding`/`draft`/`permission-denied`/`device-unavailable`. Saved is never live, remote
  frame sharing is off and not offered, Stop stays visible and Escape also stops, and Stop is
  rendered before the PTT target. The designer half has no native/IPC/getUserMedia/veta-vision
  code and never arms on render or a timer.

## Engineer half (P8.3, P8.4, P8.7)

- `desktop/src/workshopCaptureService.mjs` (new): one typed IPC namespace `workshop.capture`
  with exactly two allowlisted operations, `arm({kind:'camera'|'microphone'})` and
  `release()`. Trusted sender frame and origin are required for both ops
  (`DENIED:untrusted-sender`); malformed requests are denied (`DENIED:malformed-request`);
  unknown namespaces/operations are denied (`DENIED:unknown-op`). `arm` stores one one-shot
  grant with `CAPTURE_GRANT_TTL_MS = 10000`, matched by kind to `mediaTypes`, trusted origin
  and consumed on the first granted media check/request. `release()` disarms immediately.
  Session permission handlers grant only `media` with an active matching grant from the trusted
  origin; every non-media permission (`geolocation`, `notifications`, `clipboard-read`, etc.)
  and every unarmed/foreign/mismatched request stays denied.
- `desktop/src/preload.cjs`: adds only the `workshop` bridge key containing the frozen
  `capture.arm`/`capture.release` namespace. `listWorkspaces` and `store.*` shapes are unchanged.
  It also forwards a main-process stop event (window hide/minimize/close and power suspend) to
  the renderer without exposing a third operation.
- `desktop/src/main.mjs`: wires the service to `vetaos:workshop-capture`, replaces the always-deny
  permission handlers with the grant-checked handlers (default remains deny), registers the
  handler cleanup, and releases/stops capture on window `hide`, `minimize`, `close` and
  `powerMonitor` `suspend`. Adds test-only smoke mode `VETAOS_SMOKE_MODE=workshop`; Chromium
  fake-media flag is passed only by the new desktop test spawn, never by production launch paths.
- `web/src/stations/life/workshop/WorkshopLiveMount.tsx` (new) and `index.ts` / `LifeStation.tsx`:
  the wired mount. Only explicit Go live or PTT hold calls `workshop.capture.arm` and
  `getUserMedia`; arm rejection or denied media maps to `permission-denied`, missing device to
  `device-unavailable`. Stop, Escape, visibility hidden, window hide/suspend stop event,
  `pagehide`/`beforeunload`, close-surface and route unmount stop every track and call
  `release()`; resume returns to resting `off` with no automatic re-capture. PTT hold captures
  audio only while held; release immediately stops the track, releases the grant and writes one
  inert draft through the existing `writeLocalDraft` P2 path (account `owner`, workspace
  `workshop`); Discard uses `deleteLocalDraft`. No send, upload, transcription, auto-submit or
  new network path exists.
- `WorkshopLifeMount.tsx` only forwards the close callback (`props.onClose`) after closing the
  surface so the wired mount stops tracks on close.

## Device checks (P8.5)

`desktop/test/workshop-fake-device.test.mjs` (new) launches real Electron on Linux headless
Ozone with `--use-fake-device-for-media-stream` only for that test launch, against an isolated
`VETAOS_USER_DATA_DIR` and a zero-hit loopback stub. Named assertions/log lines in the
`omarchy-linux` CI job:

- `P8_FAKE_DEVICE_BEFORE_ARM_DENIED` — (a) `getUserMedia` is denied before arm, zero streams.
- `P8_FAKE_DEVICE_NON_MEDIA_DENIED_AFTER_ARM` — (b) geolocation, notifications and
  clipboard-read stay denied while camera is armed.
- `P8_FAKE_DEVICE_STOP_ENDS_TRACKS_AND_CLEARS_INDICATOR` — (c) Stop ends every track
  (`readyState === 'ended'`) and clears the live indicator by the first animation frame.
- `P8_FAKE_DEVICE_CLOSE_LEAVES_ZERO_LIVE_TRACKS` — (d) red check "device retained after close":
  closing the surface and window `pagehide` leave zero live tracks.
- `P8_FAKE_DEVICE_HIDE_SUSPEND_STOPS_CAPTURE_RESUME_RESTING` — (e) hide and power suspend stop
  capture; resume returns to resting `off` with no re-capture.
- `P8_FAKE_DEVICE_PTT_INERT_DRAFT_ZERO_UPSTREAM` — (f) PTT writes one inert P2 draft,
  `fetch` stays unused and the loopback upstream receives zero requests.
- `P8_FAKE_DEVICE_REAL_DEVICE_G6_DEFERRED` — real camera/microphone G6 is **deferred**: it
  needs the owner present and an explicit OS permission decision; no real device or OS grant
  was touched (Mac GUI off, no peer run for this packet).

`desktop/test/workshop-capture-service.test.mjs` (new) unit-tests the allowlist, trusted-sender
and origin checks, malformed/unknown denials, deny-by-default media and non-media checks,
mediaTypes matching, one-shot consumption and the 10 s expiry boundary.

## Red and green evidence

- Red (first, immutable base `68a80644dd456ba6d255db6b037936e2d124f788`):
  test file `web/src/stations/life/workshop/__tests__/WorkshopCaptureWiring.test.tsx`
  sha256 `f99c094726dfddcc4ee01279e005985c0539218f0e4d46ac0ac1a8d00f154060`;
  command `npm --prefix web run test -- src/stations/life/workshop/__tests__/WorkshopCaptureWiring.test.tsx`;
  exit 1; failing assertion `AssertionError: expected "vi.fn()" to be called with arguments:
  [ { kind: 'camera' } ]` (behavioral wiring assertion, not a missing import). Log:
  `run-07/p8/logs/engineer-red.log`.
- Green local: W `npm --prefix web run ci` exit 0; `npm --prefix web run test` 74 files /
  540 tests passed; `lint` exit 0 (one pre-existing-style ref-cleanup warning);
  `typecheck` exit 0; `build` exit 0. S `python3.12 -m unittest discover -s tests -p
  'test_*security.py' -v` 9 tests OK. Desktop service unit tests 8/8 pass. Full omarchy-linux
  N result and exact-head CI per-job conclusions are recorded in `run-07/p8/SUMMARY.json`.
- Repair 1 (first CI run `49732214293`): the fake-device test failed its synchronous
  post-click assertion `indicatorGoneImmediately` because React 19 commits the state update
  before paint rather than synchronously inside `.click()`. The check now measures the
  requirement at the first animation frame (`indicatorGoneNextFrame` and
  `tracksEndedAtNextFrame`), without weakening the same-frame release guarantee. Run 1 log:
  `run-07/p8/logs/engineer-CI-run1-failed.log`.
- Repair 2 (CI run `49732979979`, head `6fc4cc5`): the fake-device test failed
  `workshop-fake-device.test.mjs:206` (`windowClose.state.captureState` expected `'off'`, actual
  `'live'`): the smoke phase read the DOM synchronously right after dispatching `pagehide`/
  `beforeunload`, while React commits the `off` state after the event handler returns. Tracks
  were already ended and `liveTracks=0`. Fix in `desktop/src/workshopSmoke.mjs`: after window
  close, poll for the committed resting `off` state bounded to 2 s (R5); the zero-live-tracks
  assertion stays unconditional. The Stop check now reads the indicator and track states inside
  the first animation-frame callback itself, so the same-frame requirement is measured at (not
  after) that callback. Test assertions and expected values are unchanged. Run log:
  `run-07/p8/logs/repair-42-ci-fail.log`.
- Fake-device Electron test was not run on this Mac (Mac GUI off by owner policy).

## Protected files and assertion justification (P8.6, P8.7)

No edits to `server.py`, `web/src/workspace/readContract.ts`,
`web/src/workspace/readAdapter.ts`, `tests/test_*security.py`, `desktop/test/ipc-*.test.mjs`,
`desktop/test/static-server.test.mjs`, `desktop/test/local-store.test.mjs`.

The only change to previously protected test files is the bridge-key assertion shape, exactly
the additive `workshop.capture` namespace key allowed by P8 item 7 (same rule as P2 item 3):
`desktop/test/real-startup.test.mjs` lines 127 and 192 and
`desktop/test/local-store-restart.test.mjs` line 90 change
`['listWorkspaces', 'store']` to `['listWorkspaces', 'store', 'workshop']`. No other assertion
in those files changed (protected `assertCommonHardening` logic, P0b `pidGone` checks and the
`P1B_CONTEXT_LOSS outcome=restored` assertion are intact).

## Limitations and out of scope

- Real-device G6 is deferred to a run with owner presence (Mac GUI is off).
- No new IPC op, no audio/video network upload, no transcription, no veta-vision call, no OS
  permission grant, no real camera/microphone use, no designer restyle, no merge/rebase.
- No frame-persistence operation was specified; resting shows a caller-provided saved frame
  when present, otherwise the honest "No frame saved yet" plate.
- The P2 account namespace stays the single constant `owner` for B5-2.

## Merge resolution (origin/main P3b + P5a)

Merged `origin/main` `0508b547b3eccc7c0bed2efa2db55166de336654` (P3b workspace read and P5a
ledger reader) into `feat/b5-p8-workshop-capture` at `1dd2d3e3a4ac0a49130377a70b5411dfcc15fcb2`
with one merge commit. One conflicted file: `desktop/src/main.mjs` smoke-mode dispatch. Both
sides appended a branch to the same `else if` chain; resolved by keeping both: `workshop` ->
`runWorkshopCaptureSmoke` and `workspace-read` -> `runWorkspaceReadSmoke`. Both smoke functions
and services merged cleanly. Because the P8 preload exposes the additive `workshop` bridge key,
main's new `desktop/test/workspace-read.test.mjs` bridgeKeys assertion takes the merge-union
`['listWorkspaces', 'store', 'workshop']`. No assertion was removed or loosened. P3b/P5a wiring
(`workspaceReadService`, `LedgerProvider` in `routes.tsx`, `EngineChrome` ledger status) and P8
wiring (`WorkshopLiveMount` in `LifeStation.tsx`) are all present.
