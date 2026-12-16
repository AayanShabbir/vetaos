# B5-1 Wave 1 P2: isolated local cache and offline drafts

## Scope

Electron main process owns two client-side records per account under
`app.getPath('userData')/vetaos-store/`: a cached read snapshot and an offline
draft. One JSON file per account, plain `node:fs`, atomic temp file plus rename.
No renderer storage, paths, URLs, headers, network calls, sync, submit path,
timers, queues, or database dependency. No UI product flow; `readContract.ts`,
`readAdapter.ts`, `server.py`, `listWorkspaces`, and web Python security tests
are unchanged.

## Files

- `desktop/src/localStoreService.mjs` (new): allowlisted operations
  `cache.read`, `cache.write`, `draft.read`, `draft.write`, `draft.delete`;
  sender/origin validation, account and payload validation, per-account file
  storage (file name = lowercase hex of the exact `accountId` UTF-8 bytes plus
  `.json`, so case-only ids never collide on case-insensitive volumes), atomic
  write, one explicit schema migrator, named 7-day cache TTL.
- `desktop/src/preload.cjs`: exposes one frozen `store` namespace on
  `window.vetaosDesktop` with only the five typed methods. No raw
  `ipcRenderer`, paths, or arbitrary keys.
- `desktop/src/main.mjs`: test-only `VETAOS_USER_DATA_DIR` override applied with
  `app.setPath('userData', ...)` before `app.whenReady`; wires the store service
  on `vetaos:local-store`; removes the handler on cleanup; adds isolated
  `store-write` and `store-read` smoke modes for the two-launch test.
- `web/src/desktop/bridge.ts`: typed renderer wrappers for the store namespace;
  validates account ids and response shapes, fails closed.
- `desktop/test/local-store.test.mjs` (new): account isolation, wrong-account
  restore, round trips, corrupt records, migration/rollback/future version,
  TTL boundary, draft non-expiry, size limits, denials, sender validation.
- `desktop/test/local-store-restart.test.mjs` (new): two real Electron launches
  sharing one isolated temporary user-data dir, zero upstream calls and zero
  automatic submissions.
- `web/src/desktop/bridge.test.ts`: renderer bridge typed forwarding and
  fail-closed tests.
- `desktop/test/real-startup.test.mjs`: bridge-key shape assertion only.

## Red check (wrong-account restore)

A temporary single shared namespace baseline (`store.json` for every account)
was run against the frozen tests before restoring the final per-account
`<accountId>.json` file mapping. The first failure was:

- Test: `wrong-account restore: account B never restores account A cache or draft`
- Assertion: `expected: { state: 'absent' }`, `actual: state: 'cached'` with
  account A's snapshot.
- Command: `cd desktop && node --test test/local-store.test.mjs`
- Result: exit 1, 8 pass, 9 fail; test file sha256
  `d07b681bcfe4d35ddc1eee9672390077bc4ceaf906bda99c656dd25626b88e5c`.
- Unchanged tests rerun on the final tree: exit 0, 17 pass, 0 fail, same test
  file sha256.
- Evidence: `logs/red-wrong-account-restore.log`, `logs/green-store-unit.log`,
  `evidence/baseline-shared-namespace.patch` under the run-05/p2 directory.

No insecure baseline is present in the committed tree.

## Main-process validation

Before any disk write (and for reads/deletes): trusted frame identity and origin
check (`DENIED:untrusted-sender`), exact request keys, allowlisted operation
(`DENIED:unknown-op`), account id `^[A-Za-z0-9_-]{1,64}$`
(`DENIED:bad-account`, `deniedAccounts` counter), typed snapshot or draft shape,
and byte caps on the decoded JSON payload: snapshot 4 MiB inclusive, draft
256 KiB inclusive (`DENIED:too-large` beyond). Snapshot payloads are
`savant_live_snapshot` results (`source`, `fetched_at`, `workspaces`) with no
`state` field; cache reads always return `state: 'cached'` or `'absent'`, never
`live`.

## Schema, migration, rollback, expiry

- Account record carries `schemaVersion: 1`. One migrator (`migrateRecord`)
  handles `0 -> 1`. The v0 cache is the bare snapshot, so migration carries the
  snapshot's own `fetched_at` into `savedAt`; a missing or invalid timestamp
  fails migration and reads absent, never fresh. `savedAt` is never restamped
  to migration time.
- A failing migration returns absent, increments `migrationFailures`, and
  leaves the original file bytes untouched. Writes also refuse to clobber a
  migration-failing, corrupt, or future-version file.
- A future/unknown schema version returns absent and is never overwritten.
- Cached snapshots carry `savedAt` and use `CACHE_TTL_MS = 7 days` with an
  injectable clock. Boundary: age `TTL-1` and `TTL` load, `TTL+1` is absent.
- Drafts have no TTL and are removed only by explicit `draft.delete`.
- Corrupt JSON returns absent without crashing and without touching any other
  account file.

## Persistence and no replay

`desktop/test/local-store-restart.test.mjs` launches Electron twice against the
same isolated `VETAOS_USER_DATA_DIR`: first launch writes cache and draft for
`acct-alpha` through the preload bridge; second launch reads both back, confirms
`acct-beta` sees absent cache/draft, confirms a bad account is denied with
`DENIED:bad-account` and `deniedAccounts = 1`, and confirms the account file
bytes were unchanged by the read launch. Across both launches a loopback
HTTP server receives zero requests (`upstreamHits = 0`) and zero non-GET
requests (`automaticSubmissions = 0`); workspace read stats report
`upstreamCalls = 0`.

## Protected files and assertion change

Protected paths not modified: `web/src/workspace/readContract.ts`,
`web/src/workspace/readAdapter.ts`, `server.py`,
`tests/test_bridge_host_static_security.py`, `tests/test_capture_security.py`,
`web/public/js/earth.js`, and the existing `listWorkspaces` behavior and
desktop P0b hardening assertions.

Justified change: `desktop/test/real-startup.test.mjs` `bridgeKeys` assertions
changed from `['listWorkspaces']` to `['listWorkspaces', 'store']` because the
preload now exposes the one new allowlisted store namespace. No other assertion
in that file changed.

## Verification

- `npm --prefix web run test` (516 passed)
- `npm --prefix web run lint`
- `npm --prefix web run typecheck`
- `npm --prefix web run build`
- `npm --prefix desktop run test:native` on Linux headless Ozone
  (`VETAOS_ELECTRON_HEADLESS=1`) in omarchy-linux CI; local macOS run skips the
  three real Electron tests by owner policy and runs 38 unit tests.
- Exact-head PR CI must be 5/5 green.

## Limitations and overlap

- Real Electron persistence is proven on the Linux headless Ozone CI runner
  (`omarchy-linux`); macOS GUI/Electron is off by owner policy and those tests
  skip before spawn on darwin.
- P2 ships the store, bridge, and tests only; UI wiring and live read integration
  belong to later phases.
- Likely overlap with parallel P1b work: `desktop/src/main.mjs`,
  `desktop/src/preload.cjs`, `desktop/test/real-startup.test.mjs`, and
  `web/src/desktop/bridge.ts`. Merge order should account for both PRs touching
  these files.
- N1 (deferred, non-blocking): a corrupt account file has no recovery path;
  reads return absent and writes for that account are refused while the original
  bytes stay untouched. Recovery is out of scope for P2.
- N3 (merge order): Root merges serially, PR #72 first, then PR #71.
- N4: `restart-proof.log` in the run-05/p2 `logs/` directory is a CI excerpt
  from the omarchy-linux headless Ozone job, not a local run; Darwin skips the
  three real-Electron tests.

## Repair 27 (head 977600b0 -> repair commits)

Verifier 25 blockers B1 and B2 repaired on `feat/b5-p2-isolated-store`; PR base
and all other files unchanged.

- **B1 fixed.** `fileFor` now names each account file lowercase hex of the
  exact `accountId` UTF-8 bytes plus `.json`. Case-only ids (e.g. `AccountA` and
  `accounta`) map to distinct names even after `.toLowerCase()`, and the account
  id regex is unchanged. Case-only-variant regression test added to
  `desktop/test/local-store.test.mjs`; the restart test's hardcoded file name
  now uses the same encoding (fixture only, no behavior change).
- **B2 fixed.** v0 migration sets `savedAt` from the v0 snapshot's `fetched_at`.
  Missing or invalid timestamps fail migration and read absent. The two
  restamp assertions in `desktop/test/local-store.test.mjs` now expect the
  original `fetched_at`; a new test covers a 46-day-old v0 cache reading absent,
  a v0 cache inside TTL keeping its original timestamp, and a v0 cache with no
  timestamp reading absent with the file untouched.
- **Red.** New tests run against `977600b0`'s `localStoreService.mjs` fail:
  19 tests, 8 pass, 11 fail (`repair-27/logs/red-local-store-old-service.log`);
  an isolated run using the old fixture naming fails exactly the case-collision
  test and the two v0 tests (`repair-27/logs/red-b2-old-service.log`).
- **Green.** `node --test desktop/test/local-store.test.mjs` on the repair tree:
  19 tests, 19 pass, 0 fail (`repair-27/logs/green-local-store.log`).
- **Probes.** Reviewer case-collision probe rerun on the repair code: writing
  `AccountA`, reading `accounta` -> absent, store holds one hex-named file; the
  v0 TTL probe adapted only for the new fixture file name: the 46-day v0
  snapshot reads absent and the migrated file keeps `2026-10-30T12:00:00Z`.
- **N2 corrected.** `VETAOS_USER_DATA_DIR` and the `VETAOS_SMOKE_MODE` store
  modes are env-gated and live in production code; the code does not enforce
  that they are test-only. This is a known limit, not a test-only guarantee.
