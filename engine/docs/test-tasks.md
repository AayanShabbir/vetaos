# Test tasks

Ten fixes already merged into `origin/main` of VetaOS. Each task names the base commit (the
commit before the fix), the fix commit, a goal written as a request to an AI tool, the files the
fix touched, the new test file the fix added, the exact test command, and the result lines that
show the new test fails on the base commit and passes on the fix commit.

All ten tests run offline on macOS without Docker or a database.

## How the base proof was made

1. Export or check out the base commit (`<fix>^`).
2. Copy the new test file named in the task from the fix commit into the same path on the base
   tree. Only that new test file is taken from the fix; all other files stay at the base commit.
3. Run the task command from the repository root. It must fail with the listed result lines and a
   non-zero exit code.
4. On the fix commit run the same command. It must pass with the listed result lines and exit 0.

Prerequisites for the commands below:

- Engine and runner tests: Python 3.11+ with `engine/requirements.txt` installed (pytest, fastapi,
  httpx, pydantic, psycopg) and run from the `engine/` or `runner/` directory.
- Desktop tests: Node 22, no package install needed (built-in `node --test`).
- Web tests: run `cd web && npm ci` once.

## 1. Engine: dispatcher sweeper thread ends before shutdown and interpreter exit

- Base commit: `1777435e2f257cb578071ea80a4f9eb5908615c9`
- Fix commit: `a1b66d08bcadeb00c1a9159c886d0c3f16f3dbb7`
- Goal: Make the background dispatch sweeper thread stop when the application shuts down and
  before the Python interpreter finalizes, so an exiting process does not abort while the
  sweeper thread is still alive.
- Files touched: `engine/tests/test_d3_sweeper.py` (new), `engine/veta_engine/api.py`,
  `engine/veta_engine/dispatch.py`
- New test file: `engine/tests/test_d3_sweeper.py` with
  `test_the_sweeper_has_ended_before_the_interpreter_finalizes` and
  `test_app_shutdown_ends_the_sweeper`
- Command: `cd engine && python -m pytest -q -p no:cacheprovider tests/test_d3_sweeper.py`
- Base result (exit 1):
  `E       AssertionError: assert 'alive=2\n' == 'alive=0\n'`
  `2 failed, 1 warning in 0.56s`
- Fix result (exit 0): `2 passed, 1 warning in 0.38s`

## 2. Runner: a rejected finish drops the run once

- Base commit: `283757647461d38f3489c5ef6fd3d8e296c90acb`
- Fix commit: `bbf9ad9fb6dee6187a3d064bb600cfd7d24c5e8d`
- Goal: When the engine rejects a run's finish call with 401, make the runner drop that run once
  instead of retrying the failed finish forever.
- Files touched: `engine/tests/test_d_matrix.py`, `engine/veta_engine/dispatch.py`,
  `modules/repos/vetaos.toml`, `runner/README.md`, `runner/tests_unit/test_d2_check.py`,
  `runner/tests_unit/test_d2_extra_finish_drop.py` (new), `runner/veta_runner/check.py`,
  `runner/veta_runner/lifecycle.py`
- New test file: `runner/tests_unit/test_d2_extra_finish_drop.py`; this task runs
  `test_d2x_a_401_finish_drops_the_run_once` (the file also adds
  `test_d2x_restore_tests_puts_a_folder_back_where_a_file_stood`)
- Command: `cd runner && python -m pytest -q -p no:cacheprovider tests_unit/test_d2_extra_finish_drop.py::test_d2x_a_401_finish_drops_the_run_once`
- Base result (exit 1):
  `E       AssertionError: assert not True`
  `1 failed in 0.03s`
- Fix result (exit 0): `1 passed in 0.01s`

## 3. Desktop: completed workshop drafts finalize and clear rollback history

- Base commit: `7058fc762b759499fb887b69b7d6a2f10471ff67`
- Fix commit: `ca11d67364968899bf4df7ee64939d2b8fd19f59`
- Goal: Make repeated acknowledged workshop draft saves keep succeeding over time and across a
  service restart, and make a matching discard clear completed draft state and restore the
  previous draft without touching newer drafts.
- Files touched: `desktop/src/localStoreService.mjs`, `desktop/src/preload.cjs`,
  `desktop/test/local-store-draft-completion.test.mjs` (new),
  `desktop/test/local-store-draft-ownership.test.mjs`, `desktop/test/local-store-restart.test.mjs`,
  `web/src/desktop/bridge.test.ts`, `web/src/desktop/bridge.ts`,
  `web/src/stations/life/__tests__/LifeOverlayCoordination.test.tsx`,
  `web/src/stations/life/workshop/WorkshopLiveMount.tsx`,
  `web/src/stations/life/workshop/__tests__/WorkshopCaptureWiring.test.tsx`,
  `web/src/stations/life/workshop/__tests__/WorkshopDraftCompletionAdapter.test.tsx` (new),
  `web/src/stations/life/workshop/__tests__/WorkshopDraftOwnership.test.tsx`,
  `web/src/stations/life/workshop/__tests__/WorkshopLifecycle.test.tsx`
- New test file: `desktop/test/local-store-draft-completion.test.mjs` with six tests, including
  `twelve sequential acknowledged saves succeed and one discard leaves the store absent`,
  `twelve acknowledged saves over an ordinary prior draft keep prior and cache, and discard restores exact prior`,
  `twelve acknowledged saves with a service restart between saves all succeed and discard restores prior`,
  `stale completion cannot clear newer owned history or touch a newer ordinary draft`
- Command: `cd desktop && node --test test/local-store-draft-completion.test.mjs`
- Base result (exit 1):
  `save 10 failed: {"ok":false,"reason":"overloaded"}`
  `# pass 3` / `# fail 3`
- Fix result (exit 0): `# pass 6` / `# fail 0`

## 4. Desktop: workshop draft writes require a current service-issued reservation

- Base commit: `77e8f246a0b6d8c822b5a5780348d28eda9deb1e`
- Fix commit: `7058fc762b759499fb887b69b7d6a2f10471ff67`
- Goal: Make workshop draft writes require the service-issued reservation that is current at
  write time, so an ordinary write, a stale owner replay, a newer grant, or a cancel makes
  earlier reservations unable to write, including after a service restart.
- Files touched: `desktop/src/localStoreService.mjs`, `desktop/src/preload.cjs`,
  `desktop/test/local-store-draft-ownership.test.mjs`,
  `desktop/test/local-store-draft-reservation.test.mjs` (new),
  `desktop/test/local-store-restart.test.mjs`, `web/src/desktop/bridge.test.ts`,
  `web/src/desktop/bridge.ts`,
  `web/src/stations/life/__tests__/LifeOverlayCoordination.test.tsx`,
  `web/src/stations/life/workshop/WorkshopLiveMount.tsx`,
  `web/src/stations/life/workshop/__tests__/WorkshopCaptureWiring.test.tsx`,
  `web/src/stations/life/workshop/__tests__/WorkshopDraftOwnership.test.tsx`,
  `web/src/stations/life/workshop/__tests__/WorkshopLifecycle.test.tsx`
- New test file: `desktop/test/local-store-draft-reservation.test.mjs` with ten tests, including
  `ordinary write between grant and save invalidates the reservation`,
  `stale owner replay after newer ordinary commit keeps the newer draft`,
  `only the current reservation may write and a newer grant invalidates the older one`,
  `a late write after cancel stays rejected after service restart`,
  `current-owner discard restores the exact prior ordinary draft and keeps cache`
- Command: `cd desktop && node --test test/local-store-draft-reservation.test.mjs`
- Base result (exit 1): `# pass 1` / `# fail 9`
- Fix result (exit 0): `# pass 10` / `# fail 0`

## 5. Desktop: owned workshop draft writes and cancellations stay isolated

- Base commit: `88382131ea33b4ae723a4fa774b20e794a50765f`
- Fix commit: `77e8f246a0b6d8c822b5a5780348d28eda9deb1e`
- Goal: Give workshop draft writes, cancels, and discards an explicit owner so a stale owner can
  never overwrite or remove a newer draft, and reject malformed or untrusted owned requests
  before any disk access.
- Files touched: `desktop/src/localStoreService.mjs`, `desktop/src/preload.cjs`,
  `desktop/test/local-store-draft-ownership.test.mjs` (new), `web/src/desktop/bridge.test.ts`,
  `web/src/desktop/bridge.ts`,
  `web/src/stations/life/__tests__/LifeOverlayCoordination.test.tsx`,
  `web/src/stations/life/workshop/WorkshopLiveMount.tsx`,
  `web/src/stations/life/workshop/__tests__/WorkshopCaptureWiring.test.tsx`,
  `web/src/stations/life/workshop/__tests__/WorkshopDraftOwnership.test.tsx` (new),
  `web/src/stations/life/workshop/__tests__/WorkshopLifecycle.test.tsx`
- New test file: `desktop/test/local-store-draft-ownership.test.mjs` with seven tests, including
  `owned write, cancel and matching discard preserve prior draft and cache`,
  `cancel before a late owned write rejects it and preserves a newer draft`,
  `stale cancel and discard never touch newer identical-time identical-content drafts`,
  `malformed and untrusted owned requests are denied before disk access`
- Command: `cd desktop && node --test test/local-store-draft-ownership.test.mjs`
- Base result (exit 1): `error: 'DENIED:unknown-op'`; `# pass 0` / `# fail 7`
- Fix result (exit 0): `# pass 7` / `# fail 0`

## 6. Web: school date-only due dates keep the local day and invalid dates are rejected

- Base commit: `ea52906c1b773fd9a7ad4e8e848969475c1a6c48`
- Fix commit: `42a63c6a5c805394c6168adf2c4ee29b3980eefa`
- Goal: Parse `YYYY-MM-DD` school due dates as the same local calendar day in every time zone,
  and reject impossible date-only dates such as `2026-02-31` instead of rolling them forward.
- Files touched: `web/src/data/__tests__/schoolDueDate.test.ts` (new), `web/src/data/school.ts`,
  `web/src/shell/useStation.ts`, `web/src/stations/life/LifeHome.tsx`,
  `web/src/stations/life/__tests__/LifeHome.test.tsx`, `web/src/stations/life/lifeHomeModel.ts`
- New test file: `web/src/data/__tests__/schoolDueDate.test.ts` (`schoolDueDate date-only and timestamp semantics`):
  `parses YYYY-MM-DD as the same local calendar day in every time zone`,
  `keeps timestamp strings as instants resolved to the local calendar day`,
  `rejects an impossible date-only string instead of rolling it forward`,
  `still resolves dueOffset and invalid timestamps as before`
- Command: `cd web && npm test -- --reporter=dot src/data/__tests__/schoolDueDate.test.ts`
- Base result (exit 1): `Test Files  1 failed (1)` / `Tests  2 failed | 2 passed (4)`
- Fix result (exit 0): `Test Files  1 passed (1)` / `Tests  4 passed (4)`

## 7. Web: G03 ledger freshness and honest unavailable wording

- Base commit: `f3e7ca861b75683c04937d6e728ae8a7fbfef58d`
- Fix commit: `3e2cc00cd85f1193280f58ce3a7428f7a4c0a0d4`
- Goal: Make the G03 run and approval ledger view show an in-flight re-read as Checking, downgrade
  Live to Cached after 60 seconds without a ledger read (including on its own timer), and use one
  honest Unavailable wording for failed reads instead of claiming the ledger is not connected.
- Files touched: `web/src/ledger/ledgerReader.test.ts`, `web/src/ledger/ledgerStore.tsx`,
  `web/src/stations/engine/__tests__/G03Freshness.test.tsx` (new),
  `web/src/stations/engine/__tests__/G03RunApproval.test.tsx`,
  `web/src/stations/engine/approval/EngineApprovalView.tsx`
- New test file: `web/src/stations/engine/__tests__/G03Freshness.test.tsx`
  (`G03 ledger freshness and error states`) with eight tests, including
  `downgrades live to Cached once age passes 60 s without a ledger read, keeping UTC age`,
  `keeps the 60-second boundary: live at 60 s and cached at 60 s + 1 ms`,
  `shows honest generic Unavailable wording for HTTP 500 and never claims not connected`,
  `labels cancelled without an end time as Cancelled, not Stop requested`
- Command: `cd web && npm test -- --reporter=dot src/stations/engine/__tests__/G03Freshness.test.tsx`
- Base result (exit 1): `Test Files  1 failed (1)` / `Tests  7 failed | 1 passed (8)`
- Fix result (exit 0): `Test Files  1 passed (1)` / `Tests  8 passed (8)`

## 8. Web: EarthStage listener ownership and wrapper restore

- Base commit: `eaafab7a10edfe310d4d1ff71f09373e292ead80`
- Fix commit: `2b130825e349bbbe70f2b1d8cc0185e9304ff399`
- Goal: Scope EarthStage listener ownership to each mounted instance so injected listeners are
  recorded and removed only by their owner, overlapping or out-of-order loads do not detach
  another owner's listeners, and a foreign `window.addEventListener` wrapper installed while
  pending is restored intact.
- Files touched: `web/src/shell/EarthStage.tsx`,
  `web/src/stations/engine/__tests__/EarthStageOwnership.test.tsx` (new)
- New test file: `web/src/stations/engine/__tests__/EarthStageOwnership.test.tsx`
  (`EarthStage listener ownership`) with six tests, including
  `removes only the unmounted owner listener when overlapping injected loads settle earlier first`,
  `does not own an injected listener added after the loader awaits`,
  `preserves a foreign window.addEventListener wrapper installed while pending`,
  `keeps shared module listeners for a live waiter when a pending owner unmounts`
- Command: `cd web && npm test -- --reporter=dot src/stations/engine/__tests__/EarthStageOwnership.test.tsx`
- Base result (exit 1): `Test Files  1 failed (1)` / `Tests  6 failed (6)`
- Fix result (exit 0): `Test Files  1 passed (1)` / `Tests  6 passed (6)`

## 9. Web: injected listener batch stays with its owner after a rejected default import

- Base commit: `504bb831bae21c78200572810c2a7adc65850a39`
- Fix commit: `b6cab81d29fe1e091932a96fcfd48df3471bf2eb`
- Goal: When a pending default EarthStage import rejects, keep a fully injected custom bootstrap
  listener group owned by the instance that injected it so every listener still fires and is
  removed with that owner.
- Files touched: `web/src/shell/EarthStage.tsx`,
  `web/src/stations/engine/__tests__/EarthStageMixedOwner.test.tsx` (new),
  `web/src/stations/engine/__tests__/EarthStageOwnership.test.tsx`
- New test file: `web/src/stations/engine/__tests__/EarthStageMixedOwner.test.tsx`
  (`EarthStage mixed owner`): `keeps a full custom bootstrap group when a pending default import rejects`
- Command: `cd web && npm test -- --reporter=dot src/stations/engine/__tests__/EarthStageMixedOwner.test.tsx`
- Base result (exit 1): `Test Files  1 failed (1)` / `Tests  1 failed (1)`
  (`AssertionError: expected "vi.fn()" to be called 4 times, but got 3 times`)
- Fix result (exit 0): `Test Files  1 passed (1)` / `Tests  1 passed (1)`

## 10. Web: atomic school snapshot import and provenance-gated fixture prompts

- Base commit: `f312e5545f6c28cde660bf493f9f3a7890516777`
- Fix commit: `22935fbf4f6169c35cbc4fe948b6bbc0ed668d34`
- Goal: Validate school snapshot imports atomically: reject malformed, duplicate or colliding
  rows and non-object snapshots without changing prior state or leaking snapshot contents, and
  show QuickLook fixture prompts only for rows with verified fixture provenance.
- Files touched: `web/src/components/QuickLook.tsx`,
  `web/src/data/__tests__/domainsImport.test.tsx` (new), `web/src/data/domainsStore.tsx`,
  `web/src/stations/school/__tests__/schoolQuickLook.test.tsx`
- New test file: `web/src/data/__tests__/domainsImport.test.tsx`
  (`domains snapshot import validation` and `QuickLook provenance prompts`) with ten tests,
  including `rejects a mixed valid/invalid list atomically without dropping prior rows`,
  `returns a clear failure without leaking private snapshot content`,
  `uses fixture prompts only for verified fixture origin`,
  `never shows fixture prompts for an imported row colliding with a fixture id`
- Command: `cd web && npm test -- --reporter=dot src/data/__tests__/domainsImport.test.tsx`
- Base result (exit 1): `Test Files  1 failed (1)` / `Tests  10 failed (10)`
- Fix result (exit 0): `Test Files  1 passed (1)` / `Tests  10 passed (10)`
