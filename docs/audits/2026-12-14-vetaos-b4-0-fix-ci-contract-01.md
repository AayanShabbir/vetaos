# PR #66 Backend CI Compatibility Proposal (Sanitized Review Packet)

## Verdict

- **Two backend CI failures are stale source-layout assertions, not behavioral regressions.**
  - `tests/test_gallery.py:60` requires literal `path="/gallery"` in `web/src/App.tsx`; the approved lazy graph now keeps `App.tsx` as a re-export shim and routes `/gallery` through `ProductionApp.tsx` -> lazy `GalleryRoute` -> `DirectAppRoutes.tsx` -> `GalleryPage.tsx`, with the route declared in `web/src/routes.tsx`.
  - `tests/test_glass_shell.py:41` requires exact `<div id="root"></div>`; the owner-required pre-JS shell now places accessible branded content inside `#root` before the module script.
- **Proposal status**: test-only, **unapplied**, for Root review. No source, fixture, CI config, protected file, commit, or push changed. No CI-green claim.
- **Subject**: `HEAD 0df9617aca133bc7fe0287d720c279e6700d584a` (tree `8f67414ec1a8e1b5e9a60732e47682f7ef99a875`, parent `a2796fa2bcdea62566666a7e5e589183c5d88086`). `HEAD^..HEAD` touches only `docs/audits/*.md`; web/tests/CI match `a2796fa`.

## Evidence

| Check | Exit | Result |
|---|---|---|
| Isolated archive `pytest -q tests/` on candidate with private CI vault fixture | `1` | `2 failed, 29 passed, 37 subtests passed`; exactly `test_gallery.py:60` and `test_glass_shell.py:41`, matching GitHub job log |
| Same command on baseline `ae4db73` archive | `0` | `31 passed, 57 subtests passed` |
| Proposed tests on candidate | `0` | `7 passed, 20 subtests passed` |
| Proposed tests on old baseline `ae4db73` | `1` | Gallery fails lazy-route requirement; shell fails empty-`#root` requirement |
| Candidate full suite with proposed tests | `0` | `31 passed, 57 subtests passed` |
| 10 isolated negative-control mutations | `1` each | All failed for intended reasons: missing/empty/duplicate/commented root, missing main entry, broken `/gallery` mapping, detached lazy wiring/member, commented-out gallery route, restored legacy gallery |
| Original checkout status | `0` | `git status --porcelain` empty (0 lines) |

## Proposed Assertion Changes (Unapplied)

- `tests/test_gallery.py:59-61`: replace `App.tsx` text markers with a comment-stripped import/export graph walk that proves:
  1. `main.tsx` resolves `App` through any re-export shim to the production App module.
  2. Production App has an active `lazy(() => import(...).then(...))` gallery component, wires it into `AppRouteTree` as `gallery={...}`, and has no static import of its target.
  3. The lazy target resolves through re-exports to a function rendering the actual gallery component, imported from its real module (`GalleryPage`).
  4. Shared `AppRouteTree` accepts the gallery prop, declares `/gallery` exactly once, and maps it to that injected component.
  - Line 58 legacy-gallery pruning assertion remains unchanged.
- `tests/test_glass_shell.py:41`: replace exact empty-root string with stdlib `HTMLParser` check (adds only `from html.parser import HTMLParser`):
  1. Exactly one active `div#root` (comments ignored; missing/duplicate/commented-out rejected).
  2. Non-empty `#root` text and accessible `<main>` entry.
  3. VetaOS `<h1>`, `Horizon` text, `role="status"` `aria-live="polite"`, local VetaOS mark image, no script inside `#root`.
  4. Exactly one module entry `/src/main.tsx`, ordered after `#root`.
  - All other `test_glass_shell.py` checks (local asset links, legacy refs, `createRoot`/`<App />`, Earth stage, no external URLs) remain byte-for-byte unchanged.
- All other `test_gallery.py` checks (token sync, gallery sources/fonts, frontend test counterpart) remain byte-for-byte unchanged.

## Frozen Hashes

- `proposed/tests/test_gallery.py`: `6cd2361b5823d674fef5af16afab20b5c0fefbce433fb1ad031d94215e68b0fc`
- `proposed/tests/test_glass_shell.py`: `c2aedab83b5023134754d9b1ef9c06c152f448763ad9bf7668957d6c98543cc2`
- `proposal.diff`: `a2df9ab4def097429c0de1c354ca55a7e1da692732907a05362537aedb02b772`
- Original candidate `tests/test_gallery.py`: `d4ce797b9b69c1e9dc9fee2bf63b8517327e5ce109b573f348bbe47a35806873`
- Original candidate `tests/test_glass_shell.py`: `4624dbdbac1c0ff9f14a6cfc28d76ce0f839f247bb02975b8753c7f570ef248b`

## Limits / Conflicts

- Old empty-root token and `App.tsx` route-text checks conflict with owner-mandated immediate shell and lazy route; Root must review before any file replacement.
- Proposed tests are static HTML/source-graph checks; runtime behavior remains covered by existing frontend tests and prior independent `web-review-02` probes/build logs (`App-CzKKgxpT.js` lazy chunk exports `GalleryRoute`; Lightpanda `/gallery` renders `Loading gallery` with preload and no viewport shell). No build or live browser rerun in this test-only packet.
- No GitHub CI rerun, no commit, no push, no real vault/user data, no Electron/GUI/D1a, no external requests.

## Follow-Up

- The 229-line proposal described here remains unapplied. The subsequent `ci-contract-02` packet selected narrower test-only bindings for the same two stale source-layout assertions and retained this packet as diagnosis/proposal history.
