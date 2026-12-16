# VetaOS B4-2 (`P0b`) hardened Electron desktop shell and read-only IPC bridge

**Status:** P0b implementation and native regression suite complete on branch `feat/b4-2-p0b-electron-shell` based on `main` `d1f49db89735feb9f24dbe83bd0a414d285a1153` (PR #69 merged). No merge performed. One bounded correction adds B1 assertion red/green replay evidence and the B2 Darwin guard for both real-startup cases.

Host paths, user names, secrets, and raw logs are omitted; measured values and verdicts are unchanged. Full private command evidence is retained under the local `run-04b/p0b/` packet for Root and the independent verifier.

## Scope and frozen decisions

- Added `desktop/` with a hardened Electron `44.10.2` main process, minimal sandboxed preload, local static host for `web/dist`, typed read-only IPC, upstream loopback fetch hardening, log redaction, and `npm --prefix desktop run test:native`.
- One read operation only: P0a `WorkspaceReadRequest {operation:'listWorkspaces'}` -> `WorkspaceReadResult`. No write commands, status streams, media channels, new backend endpoints, schema changes, Tauri/Rust/Python packaging, or telemetry.
- Electron window preferences: `sandbox:true`, `contextIsolation:true`, `webSecurity:true`, `nodeIntegration:false`, `nodeIntegrationInSubFrames:false`, `webviewTag:false`, `devTools:false`, `backgroundThrottling:true`. On Linux with `WAYLAND_DISPLAY` set, `npm start` uses a launcher that passes `--ozone-platform=wayland` to Electron before browser init (the native test spawn passes the same flag). Preload exposes only `window.vetaosDesktop.listWorkspaces`; no raw `ipcRenderer`, `require`, or `process` in the renderer.
- Static serving uses the D1a C3/C4 model: owned ephemeral `127.0.0.1` listener, `/api` namespace and traversal denied `403`, missing file `404`, foreign or wrong-port `Host` `421`, methods other than `GET`/`HEAD` `405`, and the exact frozen CSP:
  `default-src 'self'; script-src 'self' 'sha256-IUBzTY0PuPvQCOiSdljw8gd9ruFul8SftDLp6uuY2VI='; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`.
- Main-process upstream is a single fixed `GET /api/savant/snapshot` on loopback read service (`127.0.0.1:8474`, port `0` refused), no proxies, no redirects, no `Origin`, `Accept-Encoding: gzip`, `identity`/`gzip` allowlist, ignored `Content-Length`, streaming decoded-byte cap `4_194_304`, and a real `5000 ms` total deadline.
- IPC trust boundary requires the exact main frame object and exact loopback static origin. Malformed shapes, unknown operations, and untrusted senders are rejected with `DENIED:malformed-request`, `DENIED:unknown-op`, or `DENIED:untrusted-sender`, increment the denial counter, and never call upstream.
- Instance renderer selects the preload bridge before any transport; the standalone browser build retains its existing same-origin fetch path for `web/` deployment and tests. Inside Electron the static host denies `/api` and CSP `connect-src 'self'` blocks direct loopback fetch.

## Red-first evidence

- Frozen test file: `desktop/test/ipc-boundary.test.mjs`, SHA-256 `7779747e1194d011acdf13cfd9dc9e02b0bbd04dbe2573ce3adead8740e42785`.
- Historical red is preserved but does not count: the original pre-implementation run exited `1` with `ERR_MODULE_NOT_FOUND` for missing `desktop/src/workspaceReadService.mjs`, not an assertion failure, and is not backdated as §6.2.1 assertion-red (local packet `red-test.log` / `red-test.rc`).
- B1 assertion replay, labeled replay and not historical TDD: in disposable test-only copies outside the repository, one guard at a time was removed from a baseline with the same public call shape and loopback fixture, then the identical frozen test file ran. Untrusted-sender test: rc `1`, `AssertionError: Missing expected rejection.` Unknown-operation test: rc `1`, `AssertionError: Missing expected rejection.` Restored implementation: identical commands rc `0` (`1/1` each), full file `16/16`. Evidence: local `repair/replay/` (`provenance.txt`, `red-*.log`, `green-*.log`). No insecure baseline is in the tree.
- Original green run with the identical test file SHA: `16/16` assertions passed, exit `0`, saved as `green-ipc.log`. Additional native suites cover static policy, redaction, non-gzip truncation, and real Electron startup.

## Security and read-only regression coverage

- Trusted sender and valid operation return the exact P0a live result; stale snapshot -> `cached`; future `fetched_at` -> `unavailable`.
- Untrusted sender, foreign sender URL, trusted frame with foreign URL, unknown operations (`command_submit`, `command_status`, `workshop_stream`, empty, non-string), and malformed payloads (null, primitive, array, missing key, extra keys `url`/`headers`/`path`/`params`, inherited or non-enumerable keys) all reject with `DENIED:*`, increment the matching denial counter, and leave `upstreamCalls = 0`.
- Upstream `401`, `403`, and body `{status:'denied'|'forbidden'}` return `{state:'denied'}` with zero workspaces and no cached fallback.
- Non-200, invalid/truncated JSON (identity and gzip), wrong `source`, missing `metadata_only`/`read_only`, and duplicate workspace ids return `{state:'unavailable'}`.
- Redirects `301`/`302` return `unavailable` without following; disallowed encodings (`br`, `deflate`, `gzip, br`, `x-gzip`) are rejected before decode.
- Byte boundaries: `4 MiB - 1` and `4 MiB` accepted; `4 MiB + 1` rejected pre-parse as `too_large`; chunked response without `Content-Length` at `4 MiB + 1` rejected pre-parse; a sub-`200 KiB` gzip body expanding past `4 MiB` rejected on decoded bytes (`too_large`), while valid gzip is accepted.
- A `1 KiB / 500 ms` drip returns `unavailable` with `lastFailure='timeout'` near the real `5000 ms` deadline, not `too_large`.
- Redaction fixture containing a bearer token, a workspace title, a `/Users/...` path, and a Windows user path yields zero fixture hits; bounded error records expose only `{version, phase, error_class, command_id}`.
- Real Electron startup captures `document.hidden`, `document.visibilityState`, `window.isVisible()`, `window.isMinimized()`, window focus, frame `visibilityState`, derived occlusion and `pausedBoot`, bridge result, forbidden op denial, same-origin `/api` `403`, blocked renderer loopback fetch, absence of raw Node/IPC globals, owned static listener closure, renderer/Electron pid reaping, and quit cleanup.
- Hostile static requests exercised directly against the owned server: document `200` with exact CSP, `/api/savant/snapshot` and `/api` `403` with exact `DENIED:privileged-namespace` body, missing `404`, raw/encoded/double-encoded traversal `403`, foreign and wrong-port `Host` `421`, `POST` `405`, and `HEAD` empty body.
- Real startup visible (non-paused) and hidden coverage runs on the omarchy Linux CI runner using Electron's real `--ozone-platform=headless` startup, because the self-hosted runner has no active graphical session; headless still boots the real Electron window/static server/preload/IPC and reports coherent visibility, occlusion, and `pausedBoot` values. `npm start` on Linux with `WAYLAND_DISPLAY` set passes `--ozone-platform=wayland` before browser init.
- B2 correction and prior-launch disclosure: at previous head `843b561`, the hidden real-startup case had no Darwin guard and launched hidden Electron on macOS, contrary to Mac GUI OFF; that earlier run is disclosed in the verifier proof and is not repeated. Both visible and hidden real-startup tests now skip on Darwin before spawning Electron. On Linux CI both cases still execute; the guard is Darwin-only.

## Verification results

- `W`: `npm --prefix web run test` -> `512 passed (512)`; `lint`, `typecheck`, and `build` each exit `0`.
- `N`: on macOS after the guard, `npm --prefix desktop run test:native` -> `23` tests, `21 passed`, `2 skipped` (both real-startup cases), `0 failed`, exit `0`; the same run with `VETAOS_ELECTRON_BIN=/nonexistent/electron-must-not-run` also exited `0` with both cases skipped, confirming no spawn. Linux CI executes both visible and hidden real-startup cases (Darwin-only guard).
- `S`: `python3.12 -m unittest discover -s tests -p 'test_*security.py' -v` -> `9` tests passed, exit `0`; protected Python and web files untouched.
- Exact-head CI (`frontend`, `backend`, `protected-files`, `forbidden-patterns`, `omarchy-linux`) is recorded on the PR check run for the pushed head; no merge.

## Limitations

- No live Savant backend, credentials, or production data were used; upstream responses were owned loopback fixtures. No claim about live workspace contents is made.
- On macOS both visible and hidden Electron startup are excluded by owner policy; macOS coverage is unit/boundary suites only and no Electron process is launched there.
- Single-monitor Linux real startup is verified through the serialized `omarchy-linux` CI job using Electron's headless Ozone platform; the rig had no active graphical session at test time, so physical-display/Wayland-surface rendering was not exercised. No D1b re-soak, D1a benchmark, write path, command status, media stream, or packaging/signing work is included.
