# PR #66 Test-Only Follow-Up: Scope VetaOS Heading to #root

## Status

- Local test-only follow-up on candidate `4f98a46e38c2f9aa6a4ace33cf54f36c53144771` (tree `3c2003a3e506fa2ff163e36f0270998ad94f33ad`, parent `0df9617aca133bc7fe0287d720c279e6700d584a`). No push, no merge, no remote CI claim.
- Strengthens `tests/test_glass_shell.py` so only an `h1` with its own inside-`#root` flag contributes to the collected heading text, matching the existing assertion message. No product, fixture, workflow, other test, dependency, or prior packet change.
- Corrects the factual build statement in `docs/audits/2026-12-14-vetaos-b4-0-fix-ci-contract-02.md`: that packet did run a successful local Vite build; it did not run a live browser, Electron, GPU, benchmark, or rig.

## Change

- `tests/test_glass_shell.py:83`: `if any(t == "h1" for t, _ in self.stack):` -> `if any(t == "h1" and inside for t, inside in self.stack):`.
- `docs/audits/2026-12-14-vetaos-b4-0-fix-ci-contract-02.md:44`: clarifies the local Vite build happened while live browser/Electron/GPU/benchmark/rig runs did not; historical test hashes in that report are unchanged.
- New hash: `tests/test_glass_shell.py` `5263f45167cb5d09d4e098aee2da8fd61edd7fb72d12d688458c3dcc8dc17717`; `tests/test_gallery.py` unchanged at `1242a04910a552d3be535d79388650d1b7c6deff8a738c4c0516aae97aa40832`.

## Evidence

| Check | Exit | Result |
|---|---|---|
| Frozen out-of-root h1 behavior probe on clean `4f98a46` archive, pre-edit tests | `1` | Mutation moved only the real VetaOS `h1` to a sibling before `#root`; actual pytest exited `0` (`4 passed, 20 subtests passed`) and probe meta-assertion failed. |
| Same frozen probe, post-edit tests | `0` | Pytest exited `1` on `#root must contain a VetaOS heading` (`'VetaOS' not found in ''`); no other error. |
| Full backend CI command on candidate with workflow-equivalent private fixture | `0` | `31 passed, 57 subtests passed`. |
| Eleven unchanged mutation inputs replayed in fresh private copies against revised hashes | `1` each | All 11 exit `1` with intended targeted assertion failures. |
| `git diff --check`; scope and privacy checks | `0` | Only the specified test predicate, the 02 report line, and this 03 report changed. |

Frozen probe SHA-256: `f40d10749bbcd0fdb28278fc4e1e0a47026101cba6fd6b231af07aacdd19265b`.

## Limitations

- Local test-only result; remote CI was not run and no live behavior was measured. No live browser, Electron, GPU, benchmark, or rig run was performed.
- The probe and mutation copies are private local evidence; the public packet contains only hashes and sanitized results.
