# VetaOS B6 P9a — Linux standalone bundle smoke

Date: 2026-12-16 (UTC) · Engineer · deepseek-v4.1-flash / opencode-go
Branch: `feat/b6-p9a-bundle-smoke` · Base: `7a4b9556089d42b1eacd91d949df44c18ba11329`

## Interface

`npm --prefix desktop run smoke:bundle` runs `node desktop/scripts/smoke-bundle.mjs`. No
dependency is added. It uses Electron's manual distribution layout:

1. Builds `web/dist` with `npm --prefix web run build`.
2. Copies the Electron runtime dist (the directory of `VETAOS_ELECTRON_BIN`, else
   `desktop/node_modules/electron/dist`) into a fresh temp directory outside the checkout.
3. Places the app in `resources/app/`: `desktop/src/**` under `resources/app/desktop/src`,
   `web/dist/**` under `resources/app/web/dist`, and a generated `resources/app/package.json`
   whose `main` is `desktop/src/main.mjs`. Mirroring the checkout's `desktop/` and `web/`
   parents keeps `main.mjs`'s existing `REPO_ROOT/web/dist` resolution unchanged.
4. Writes `bundle-manifest.json` at the bundle root with the relative path and sha256 of every
   file under `resources/app/`.
5. Tars the bundle, extracts it into a fresh temp directory outside the checkout, and verifies
   every manifest entry in the extracted copy before launch.
6. Launches the extracted binary with `cwd=/` and a whitelisted child environment. No repo path
   is present in the environment; `VETAOS_USER_DATA_DIR` points at a fresh temp directory.
7. Reads the DOM in the running app and verifies the shell root and the visible workspace data
   state label. The app is navigated to `/engine/workspace` and the live snapshot tab is clicked
   with no upstream running, so the honest label is `unavailable` (never `live`).
8. Proves the source checkout is absent: the app reports `app.getAppPath()`, the static dist
   directory, the preload path, `process.cwd()`, and every renderer resource URL observed through
   `webRequest`. The smoke requires all of them to resolve under the extracted directory and none
   under the checkout.

Pass output lines:

- `P9A_BUNDLE path=<tar> files=<n> sha256=<tar sha>`
- `P9A_EXTRACTED dir=<tmp> source_checkout=absent`
- `P9A_SOURCE app_path=<path> cwd=/ loaded_urls=<n> all_under_extracted=true`
- `P9A_ASSETS verified=<n> missing=0`
- `P9A_APP_SHOWN shell=present state=<label>`
- `P9A_RESULT pass`

The temp directory (bundle tar, extracted copy, userData) is removed at exit.

## Main smoke hook

`desktop/src/main.mjs` adds `runBundleSmoke()` and routes it only when
`VETAOS_SMOKE_MODE=bundle`. Existing smoke modes and the production launch path are unchanged.
The hook registers a `webRequest.onCompleted` listener, writes one
`VETAOS_BUNDLE_SMOKE_JSON` line with the DOM result and source-proof fields, then cleans up
through the existing `cleanupOwned()` path. No UI or upstream/loopback behavior changed.

## Missing asset check

`SMOKE_REMOVE_ASSET=<relpath>` deletes that file from the extracted copy before verification.
`verifyManifest()` throws `P9A_ASSET_MISSING <relpath>` when a manifest entry is absent (and
`P9A_ASSET_MISMATCH <relpath>` when its sha256 differs). The smoke prints the error and exits
nonzero. The unit test `desktop/test/smoke-bundle-manifest.test.mjs` covers the manifest check.

CI adds two steps to `omarchy-linux` after the native tests: the normal `smoke:bundle` run (K),
and K with `SMOKE_REMOVE_ASSET=resources/app/web/dist/index.html`; the second step passes only
when the smoke exits nonzero and prints `P9A_ASSET_MISSING resources/app/web/dist/index.html`.

## Red and green evidence

- Red on base (`7a4b9556`): `npm --prefix desktop run smoke:bundle` exited 1 with
  `npm error Missing script: "smoke:bundle"`. Log: `run-08/p9a/logs/red-base-command.log`.
- Meaningful red: test file `desktop/test/smoke-bundle-manifest.test.mjs` sha256
  `5539f4fba8a8674d7288e9ef47e1ded6b7dc485f249b12d243e730936fb702df`; command
  `node --test desktop/test/smoke-bundle-manifest.test.mjs`; exit 1. Against a verify that only
  checked the app package instead of manifest entries, both tests failed with
  `AssertionError: Missing expected exception.` (a removed or modified asset was not detected).
  Log: `run-08/p9a/logs/red-manifest-test.log`.
- Green local (same test file sha256): `node --test desktop/test/smoke-bundle-manifest.test.mjs`
  exit 0, 2 tests passed. Log: `run-08/p9a/logs/green-manifest-test.log`.
- W: `npm --prefix web run test` (80 files / 572 tests), `lint`, `typecheck`, `build` all exit 0.
  Logs under `run-08/p9a/logs/w-*.log`.
- S: `python3.12 -m unittest discover -s tests -p 'test_*security.py' -v` exit 0, 9 tests OK.
  Log: `run-08/p9a/logs/s-security.log`.

K and the red-asset CI step run only on Linux in the `omarchy-linux` job; exact-head CI results
are recorded in `run-08/p9a/SUMMARY.json`.

## Protected files and limits

No edits to `server.py`, `web/src/workspace/readContract.ts`, `web/src/workspace/readAdapter.ts`,
`tests/test_*security.py`, `desktop/test/ipc-*.test.mjs`, `desktop/test/static-server.test.mjs`,
`desktop/test/local-store*.test.mjs`, protected assertions in
`desktop/test/real-startup.test.mjs`, or `web/public/js/earth.js`. Existing `ci.yml` steps are
unchanged; only two steps were appended to `omarchy-linux`.

The installed-app upstream path stays loopback-only and owner-gated; this packet changes no
upstream or loopback rule. Mac bundle/signing/release/publishing are out of scope, and the Mac
leg is HELD (no Electron launch on the Mac).
