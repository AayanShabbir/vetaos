# VetaOS B6 H6 — Client hardening

Date: 2026-12-16 (UTC) · Engineer · deepseek-v4.1-flash / opencode-go
Branch: `fix/b6-h6-client-hardening` · Base: `7a4b9556089d42b1eacd91d949df44c18ba11329`

Closes the four client hardening findings: P8 F-01, P5b F1, F2 and F4. No new IPC
operation, no contract change, no protected file touched.

## 1. P8 F-01 — capture grant check requires a known matching kind

`desktop/src/workshopCaptureService.mjs` permission check path (formerly lines 234-243).
The check granted and consumed the armed grant when `mediaTypes` was absent. It now grants
and consumes only when the requested media type is known and matches the armed kind.
Absent, unknown or different type denies and leaves the grant armed (not consumed).
`allowMediaPermissionRequest` and the `mediaTypesMatch` helper are unchanged.

Red on base: `desktop/test/workshop-capture-service.test.mjs`
`permission check without a known matching kind is denied and leaves the grant armed`
failed with `AssertionError: expected false, actual true` on the absent-type check.

The existing P8 fake-device flow still obtains the media types through
`details.mediaTypes` or `details.mediaType` in the same handlers; its named
`P8_FAKE_DEVICE` CI lines are the regression check.

## 2. P5b F1 — dead `'::1'` loopback entry removed

`desktop/src/ledgerReadService.mjs` `LOOPBACK_HOSTS` no longer lists `'::1'`. Node's
`URL.hostname` returns `'[::1]'` for `http://[::1]:PORT`, so the entry was dead; the
Engine binds IPv4 loopback, and removing the entry narrows the declared surface.
`http://[::1]:PORT` stays refused as `{state:'unavailable'}`, now by decision rather than
by accident, and the refusal is covered in the test suite.

## 3. P5b F2 — userinfo upstream URLs refused

`parseLoopbackEngineUrl` returns `null` when `url.username` or `url.password` is non-empty.
A URL such as `http://user:pass@127.0.0.1:PORT` is refused before any request leaves main,
on the existing config-refusal path, with no new state.

Red on base: the refusal case `http://user:pass@127.0.0.1:PORT` reached the recording stub
and returned `state: 'live'` instead of `{state:'unavailable'}`.

## 4. P5b F4 — refusal cases extended

`desktop/test/ledger-read.test.mjs` config-refusal test now also covers
`http://127.0.0.1.evil.com:PORT`, `http://10.0.0.1:PORT`, `file:///etc/passwd`,
`http://user:pass@127.0.0.1:PORT` and `http://[::1]:PORT`. Existing cases are unchanged.

## Gates

- W: `npm --prefix web run test` (80 files, 572 tests passed), `lint`, `typecheck`, `build`, all exit 0.
- S: `python3.12 -m unittest discover -s tests -p 'test_*security.py' -v`, 9 tests OK.
- Unit: `node --test desktop/test/workshop-capture-service.test.mjs` 9/9 pass;
  `node --test desktop/test/ledger-read.test.mjs` 4 pass, 1 darwin skip (Electron test), 0 fail.
- N: real Electron runs on omarchy-linux CI only; no Electron launch on the Mac.
- Exact-head CI 5/5.

## Out of scope

P5b F3 (`fetched_at` format), P8 F-02/F-03, and `'::1'` in `workshopCaptureService.mjs`
(unchanged; that file's own loopback set is not part of F1).
