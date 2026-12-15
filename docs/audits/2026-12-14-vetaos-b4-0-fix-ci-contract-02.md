# PR #66 Backend CI Test-Only Compatibility: Selected Narrower Bindings

## Status

- Local test-only candidate commit prepared for PR #66 over base `0df9617aca133bc7fe0287d720c279e6700d584a` (parent `a2796fa2bcdea62566666a7e5e589183c5d88086`). No push, no merge, no remote CI-green claim.
- Base CI remains red locally on the two stale source-layout assertions, reproduced in a clean isolated archive with the workflow fixture: **2 failed, 29 passed, 37 subtests passed**.
- The diagnosis and unapplied 229-line proposal in `ci-contract-01` remain historical. This packet selects smaller, direct regression bindings instead of applying that proposal.
- Only `tests/test_gallery.py` and `tests/test_glass_shell.py` change, plus four new audit documents. No application source, workflow, fixture, dependency, flag, skip rule, or prior packet changes.

## Selected Test Changes

- `tests/test_gallery.py` (replaces old lines 59-61, which searched `web/src/App.tsx` for free-floating route tokens):
  - Reads the known production files directly after stripping block and line comments.
  - Requires `main.tsx` to import `App` from `./ProductionApp`; production `lazy(() => import('./App').then(...))` with an exported member; the lazy component wired as `gallery={...}` into `AppRouteTree`; no static import of `./App` in `ProductionApp.tsx`.
  - Requires `App.tsx` to re-export that member from `./DirectAppRoutes`; `DirectAppRoutes.tsx` to import `GalleryPage` from `./gallery/GalleryPage`, render it from that member, and map it as the direct `gallery` prop.
  - Requires the shared route tree to accept the injected `gallery` prop and declare `/gallery` exactly once on a `Route` element rendering `{<Gallery />}`.
- `tests/test_glass_shell.py` (adds stdlib `HTMLParser` import; replaces old line 41 exact empty-root token):
  - Parses real HTML with stdlib event callbacks (comments ignored) and requires exactly one active `div#root`.
  - Requires non-empty root text, an accessible named `<main>`, `VetaOS` heading, `Horizon` text, `role="status"` with `aria-live="polite"`, local VetaOS mark, no script inside root, one module entry `/src/main.tsx`, and root before that entry.
  - All other assertions, including local-only asset links and legacy-reference checks, are byte-for-byte unchanged.

## Evidence

| Check | Exit | Result |
|---|---|---|
| `git -C <source> show -s --format='%H %T %P' HEAD` | `0` | `0df9617... 8f67414... a2796fa...`; exact base and parent confirmed |
| Baseline archive full backend CI invocation with private fixture | `1` | `2 failed, 29 passed, 37 subtests passed`; failures at original `test_gallery.py:60` and `test_glass_shell.py:41` |
| Frozen tests on old baseline `ae4db73` (focused) | `1` | `2 failed, 5 passed`; assertion reds: `production App must lazy-load a gallery route component`; `#root must contain meaningful pre-JS shell content` |
| Frozen tests on current candidate `0df9617` (focused) | `0` | `7 passed, 20 subtests passed` |
| Full backend CI invocation on scoped candidate | `0` | `31 passed, 57 subtests passed` |
| 10 frozen `ci-contract-01` negative-control input mutations replayed against new test hashes | `1` each | All 10 exit `1` with targeted assertion failures (missing/empty/duplicate/commented root, missing main, broken mapping, detached lazy wiring/member, commented route, restored legacy gallery) |
| Additional negative: `GalleryPage` still imported but no longer rendered | `1` | Targeted assertion failure: `GalleryRoute must render GalleryPage` |
| Isolated Node 22 `npm --prefix web ci --no-audit --no-fund` | `0` | `263` packages installed |
| `npm --prefix web run test` | `0` | `69 passed (69)` files, `505 passed (505)` tests |
| Three relevant Vitest suites run verbosely | `0` | `3 passed (3)` files, `12 passed (12)` tests (`deferredBoot`, `routeParity`, `preJsShell`) |
| `npm --prefix web run check:src` / `lint` / `typecheck` / `build` | `0` each | All passed; Vite build completed |
| `git diff --check`; scope and protected-path checks | `0` | Only two test files plus four audit docs; `web/` and `.github/` unchanged |

Frozen test hashes: `tests/test_gallery.py` `1242a04910a552d3be535d79388650d1b7c6deff8a738c4c0516aae97aa40832`; `tests/test_glass_shell.py` `30182b123a2373ba3db406fc8a4fbbec0e5d727924545b52a67718b2ee2b02a0`.

## Limitations and Unverified Items

- This is a local test-only change. Remote GitHub CI was not rerun for this candidate; no remote-green claim is made, and CI at the parent remains red.
- Python checks inspect real production files/HTML statically; semantic browser/lazy-route behavior relies on the existing Vitest suites and prior approved-source probes. A local Vite build was run and passed for this test-only packet (recorded above); no live browser, Electron, GPU, benchmark, or rig run was performed.
- Disposable D1a harness results remain as previously reported: accepted source only; legacy suite `36/38` and combined suite `47/49` still fail on preserved issued-ID/FCP conflicts; live-only gates remain unmeasured.
- The approved application source and disposable harness are unchanged; no series was spent.
