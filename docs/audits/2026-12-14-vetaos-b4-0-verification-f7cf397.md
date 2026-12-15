# Historical review: PR #66 (B4-0) startup candidate spec verification for `f7cf397`

Historical review of head `f7cf39740c837849102446201563bdf324d7e30c`. Preserved as the verifier's original verdict for that head; superseded for the current candidate by `2026-12-14-vetaos-b4-0-repair-01.md`. Host paths and internal raw-log paths sanitized; findings and verdicts unchanged.

**Overall: HOLD for the sole D1a launch.** C1 PASS, C2 PASS, C3 FAIL, C4 FAIL. Runtime first paint and startup RAM are BLOCKED (not measured).

Runtime: model `claude-haiku-5-5`, provider `anthropic`, platform macOS subagent (profile `verifier`). Lane check passed. Node `v22.23.2` (isolated).

## Subject

- Repo `AayanShabbir/vetaos`, PR 66, OPEN, base `main`, head `feat/vetaos-p6a`.
- PR head `f7cf39740c837849102446201563bdf324d7e30c` (docs-only commit over code commit `2347819…`; pre-PR head `b0442c7…`; merge-base with `main` `10e88d5…`).
- Release digest: 132 files under `web/dist`, list SHA-256 `ac28a831be9cea36732b8ea4fb66498d19bbf6e00b22d3c5bc471e7d8426ce79`.

## Verdicts

| ID | Verdict | Basis |
|---|---|---|
| C1 | PASS | Clean tree, source unchanged after code commit, PR OPEN on target head, 4/4 checks SUCCESS on that head, no reviews or unresolved threads. |
| C2 | PASS | Independent SHA256 of 132 regular files, no symlinks, digest byte-identical to reference. Scratch rebuild from committed tree reproduces it. |
| C3 | FAIL | Reduced-motion users bypass the first-paint gate (probe-confirmed). The `main.tsx` signal is untested. Runtime paint and RAM blocked. |
| C4 | FAIL | Report is accurate on verifiable facts, but omits the reduced-motion bypass and the missing signal test. |

## C1 evidence

- `git rev-parse HEAD` = `f7cf39740c837849102446201563bdf324d7e30c`; `git status --porcelain` empty.
- `git diff --name-status b0442c7...HEAD`: 8 files (1 docs, 7 web). `git diff --exit-code 2347819 HEAD -- . ':(exclude)docs/audits/**'` exit 0.
- `gh pr view 66`: state OPEN, base `main`, head `feat/vetaos-p6a`, headRefOid `f7cf397`, mergeStateStatus CLEAN, reviews `[]`.
- `gh pr checks 66`: frontend, backend, protected-files, forbidden-patterns all `pass`.
- Actions API, run 49348464767: every job `head_sha` = `f7cf397`, conclusion success.
- GraphQL review threads: 0. PR comments: 0.
- Committed report blob `858bb046…` on `f7cf397` equals the local file blob; size 4478 bytes on both.

## C2 evidence

- Walk of `web/dist`: 132 regular files, 0 symlinks, 0 other entries. Paths sorted bytewise, lines `sha256  path` LF.
- Aggregate `ac28a831…` matches; computed list byte-identical to the build's `release-files.sha256`.
- Emitted `index.html` head order: `defer` uPlot, `defer` GridStack, importmap, module `assets/index-DO8IwSl8.js`, CSS `assets/index-DL_iHfs1.css`.
- Sizes: `index.html` 968 B, JS 845659 B, CSS 344309 B. 29 `assets/planets/` files; vendor uPlot, GridStack and three present.
- `git archive HEAD web` into scratch, `npm run build` (exit 0, Node v22.23.2): same 132-file digest, identical `index.html`.
- Uncertainty: the rebuild reused the candidate's `node_modules` via symlink; dependencies were not reinstalled.

## C3 evidence and findings

- **F-C3-1 (FAIL, medium): reduced-motion bypasses the gate.** `web/src/shell/solar/solarScene.ts`: `startLoop` reduced branch and `setReducedMotion(true)` call `drainDeferredForReducedMotion()`, which runs all deferred loads without checking `deferredReady`. `SolarStage.tsx` calls `start()` on mount. `reducedMotion` comes from `prefers-reduced-motion`.
  - Probe (scratch copy, `reducedMotion: true`, never-resolving `afterFirstPaint`): 18 textures loaded synchronously after `start()`, including 16 non-hero planets. Expected: hero only.
- **F-C3-2 (FAIL, low): `main.tsx` first-paint signal untested.** Mutant replacing the final `signalAfterFirstPaint()` with `markFirstPaint()` (gate opens at load): focused tests exit 0. No test covers `main.tsx`.
- Mutant results (focused tests, unmutated base exit 0):
  - Remove `defer` from uPlot tag: exit 1, message matches the report verbatim.
  - Remove `deferredReady` from gate: exit 1, message matches the report verbatim.
  - `markFirstPaint()` at load: exit 0 (not detected).
- Assertions not weakened: test diffs are additions only (`solar4k` +40/−0; `startup.test` new file).
- Gate timing (unknown): the gate opens after two rAF callbacks following root commit. That proxies a paint; it is not a paint event. Hidden or throttled windows stop rAF, so the gate never opens and deferred loads never drain there. Not observed.
- Defer vs paint: `defer` removes parse blocking only. Document order is preserved, so uPlot and GridStack still execute before the app module. No runtime test covers this.
- Runtime first paint and RAM gates: BLOCKED. No renderer or rig run.

## C4 evidence and findings

- Reproduced: PR head, commit and tree hashes, 132-file digest, CI job IDs and results, `npm --prefix web run test` = 64 files / 479 tests (2 HEAD runs, exit 0), pre-PR base = 63 / 476 (exit 0), lint exit 0, typecheck exit 0, `git diff --check` exit 0. Red-state messages reproduced by mutants.
- **F-C4-1 (medium): omission.** Report says reduced-motion drain is "unchanged" and does not disclose the gate bypass (F-C3-1).
- **F-C4-2 (low): omission.** No test for the `main.tsx` signal (F-C3-2).
- **F-C4-3 (low): inaccuracy.** `diff-prhead-candidate.patch` is described as "app-only", but includes `docs/audits/2026-12-14-vetaos-b4-0-startup.md`.
- **F-C4-4 (low): unverified.** "TypeScript also rejected the missing `afterFirstPaint` option" was not re-run.
- **F-C4-5 (low): publishability.** Committed report defers CI evidence to the run's `build/report.md` outside the repo. No host paths or personal data found.
- **F-C4-6 (unknown): flake.** One of three full HEAD runs failed `src/stations/engine/__tests__/EarthStage.test.tsx > EarthStage > restores the exact window.addEventListener reference after loading` (`FAIL` line in `raw/c4_full_test.txt`). Two further full runs and three isolated runs passed. File is not in the PR diff. Cause unknown; the report is silent on it.
- Scope: report correctly says no merge, no rig, no GUI, and that G1, G4, C5 and 5/5 provenance remain pending.

## Failures and reproduction

1. **F-C3-1** (reduced motion): copy `web/` at `f7cf397` into scratch. Add an `it()` that creates `createSolarController({ reducedMotion: true, afterFirstPaint: new Promise(() => {}), ... })`, calls `start()`, then checks `loadedTextures.length`. Observed `18`; expected `2`.
2. **F-C3-2** (signal untested): in scratch, replace the final `signalAfterFirstPaint();` in `main.tsx` with `markFirstPaint();`. Run focused startup/solar4k tests from `web/`. Exit 0.
3. **F-C4-6** (flake): repeat `npm --prefix web run test` from a full-repo archive at `f7cf397`. Verbatim failure is in the internal raw log.

## Unverified scope

- Actual first paint of the mounted UI and the solar canvas in a real renderer.
- Startup RAM (G1, under 600 MB) and first-paint time (G4, at most 2000 ms). Pending the 5-trial D1a run. Unit tests are not runtime proof.
- Hidden or minimised window behaviour.
- Which mode (reduced motion or not) the D1a rig uses.
- Quota check: `hermes quota` is not a command in this CLI (help shows no quota subcommand). No quota receipt exists. No route changes made.
- No P6a re-audit, historical records or full W rerun by design. The suite was run only to confirm the report's counts.

## Gates for Astra

1. Hold D1a on this candidate.
2. Engineer fixes F-C3-1 (apply the `deferredReady` gate in the reduced-motion drain, or document the exemption) and adds a test for the `main.tsx` signal (F-C3-2). Verifier re-checks after the fix.
3. Correct the report (F-C4-1, F-C4-3).
4. Runtime G1/G4 evidence still required. Unit tests do not prove it.

## Files

- Ledger and raw logs were retained locally outside the repo for this historical review (internal; may contain host paths; not published).
- No edits outside the local spec area. No product, git or GitHub mutation. No merge.
