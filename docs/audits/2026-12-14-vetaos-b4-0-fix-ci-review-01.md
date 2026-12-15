# Independent Pre-Publication Verification: PR #66 Test-Only Candidate

## Verdict

- **Result:** **PASS** (local pre-publication verification; no push, merge, or remote CI claim).
- **Subject:** Candidate commit `352aa32709aeadbda4d4c6a72bd24d2a8ffb3e86` (tree `402044f09d2d2d5eae2133d86ac029f75fe0d1cc`, parent `4f98a46e38c2f9aa6a4ace33cf54f36c53144771`) over remote base `0df9617aca133bc7fe0287d720c279e6700d584a` and accepted web source `a2796fa2bcdea62566666a7e5e589183c5d88086`.
- **Production Integrity:** `web/` and `.github/` match `a2796fa` with zero diff; a clean Node `v22.23.2` build reproduces the exact `135`-file `dist/` SHA-256 manifests.

## Scope & Fingerprints

- Changed files vs `0df9617`: `tests/test_gallery.py` (`M`, scoped to `test_legacy_gallery_pruned_and_react_route_registered`), `tests/test_glass_shell.py` (`M`, adds `from html.parser import HTMLParser` and scopes `test_web_index_mounts_root_and_uses_local_assets_only`), plus five `docs/audits/2026-12-14-vetaos-b4-0-fix-*.md` audit reports (`A`).
- Verified test SHA-256:
  - `tests/test_gallery.py`: `1242a04910a552d3be535d79388650d1b7c6deff8a738c4c0516aae97aa40832`
  - `tests/test_glass_shell.py`: `5263f45167cb5d09d4e098aee2da8fd61edd7fb72d12d688458c3dcc8dc17717`
- Verified frozen out-of-root `h1` probe SHA-256: `f40d10749bbcd0fdb28278fc4e1e0a47026101cba6fd6b231af07aacdd19265b`
- Verified `dist/` manifest SHA-256 (`135` files):
  - `dist/`-prefixed: `ff2e140c8fb56734909a55b069d4cdc77d7047ba4cd4557a8d3189a2da96a37e`
  - `dist`-root-relative: `34660f96454d8d87204b238d0f6983d0ec3a898394045faff321f0dd63abd074`

## Evidence Summary

| Check | Exit | Observed Result |
|---|---|---|
| Clean tree, `git diff --check 0df9617 HEAD`, `web/` + `.github/` vs `a2796fa` | `0` | Working tree clean; no whitespace errors; `web/` and `.github/` identical to accepted source |
| Isolated CI backend mirror (`pytest -q tests/`) on unchanged `0df9617` | `1` | `2 failed, 29 passed, 37 subtests passed` (`test_gallery.py:60`, `test_glass_shell.py:41`) |
| Isolated CI backend mirror (`pytest -q tests/`) on candidate `352aa32` | `0` | `31 passed, 57 subtests passed`; `protected-files` exit `0`; `forbidden-patterns` `289` files / `0` violations |
| Candidate test bytes replayed on archived `ae4db73` | `1` | `2 failed, 29 passed` (full) / `2 failed, 5 passed` (focused); lazy-gallery and pre-JS `#root` assertions fail |
| Out-of-root `h1` control (`4f98a46` vs `352aa32`) | `0` -> `1` | Sibling `<h1>` passes on `4f98a46` (`4 passed, 20 subtests passed`), fails on `352aa32` (`#root must contain a VetaOS heading`) |
| Eleven frozen mutation inputs replayed against `352aa32` tests | `1` each | All 11 exit `1` on intended targeted assertions (root presence/content/uniqueness/comment/`<main>`, `/gallery` route/lazy wiring/member/render, legacy `gallery.html`) |
| Clean Node `v22.23.2` suite (`ci`, `test`, `check:src`, `lint`, `typecheck`, `build`) | `0` each | `69/69` test files (`505/505` tests), `preJsShell`/`deferredBoot`/`routeParity` `3/3` (`12/12`), `288` reachability (`0` unreachable), `243`-module Vite build, exact `dist/` manifests |
| Audit doc hygiene & disclosure check | `0` | Zero personal paths, credentials, session IDs, or false remote/live claims; historical `36/38` and `47/49` harness conflicts and parent CI failure preserved |

## Limitations and Unverified Items

- Local pre-publication verification only: remote GitHub CI was not executed, and parent CI remains red until publication.
- No live browser, Electron, GPU, benchmark series, or remote host execution occurred; live-only gates remain unmeasured.
- Disposable harness 03 (`36/38` legacy, `47/49` combined on two disclosed ID/FCP test conflicts) was not reopened; separate source conformance remains on record with no live trial results.
