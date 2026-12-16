# VetaOS B5-2 P5b — live Engine ledger binding

Date: 2026-12-16 (UTC) · Engineer · deepseek-v4.1-flash / opencode-go
Branch: `feat/b5-p5b-live-ledger`
Base: `main` `0508b547b3eccc7c0bed2efa2db55166de336654` (P3b + P5a merged)
Binding: `run-07/p5b-root-decisions.md` items 1-11; `run-07/root-rulings.md` R8
Engine source: `veta-engine` at `05f92db17a1f957bc583afc60ad8009d38b576b6` (P4a merged)

## Scope

One read-only desktop IPC op, `listRuns`. Electron main performs one loopback
`GET /api/ledger/runs?limit=200` against the Engine, maps the response onto the unchanged
P5a ledger contract, and stamps its own receipt time. The renderer injects a live
`LedgerTransport` only when the preload bridge is present; web/browser mode keeps
`unavailableLedgerTransport`. No other op, host, auth scheme, Engine change or cache.

## Files changed

- `desktop/src/ledgerReadService.mjs` (new, no Electron import):
  - `parseLoopbackEngineUrl` (`:78`) accepts only `http:` with host exactly
    `127.0.0.1`, `::1` or `localhost`; every other value is refused before a request.
  - `readEngineLedger` (`:236`) performs one `GET /api/ledger/runs?limit=<1..200>`
    with `X-Session-Token` and `X-Workspace-Id` read from arguments supplied by main's
    env; missing token, missing workspace, unset/invalid URL and invalid limit return
    `{state:'unavailable'}` with zero requests.
  - 401/403 return `{state:'denied'}` and the body is never read (`:196-199`).
    Non-200, network error, 5 s timeout, malformed, oversize → `{state:'unavailable'}`.
  - `parseEngineLedger` (`:128`) mirrors the P5a parser exactly: exact top-level keys
    `state|source|fetched_at|runs`, `state==='live'`, `source==='engine_ledger'`, entry
    keys `run_id|command_id|state|started_at|ended_at|receipt_ref`, UTC instants,
    duplicate run ids rejected. Any deviation rejects the whole response.
  - `fetched_at` is `new Date(nowMs).toISOString()` — main's receipt time (R8); the
    Engine's last-write value is read only for validation, never used for freshness.
  - `createLedgerReadService` (`:275`): trusted-frame + exact-key `{operation,limit}`
    check; any op other than `listRuns` is `DENIED:unknown-op`. Errors carry fixed codes
    only, never the token or workspace id.
- `desktop/src/main.mjs`: import + `ledgerService` (`:41`), handler removal in
  `cleanupOwned` (`:84-88`), service construction from `VETAOS_ENGINE_URL`,
  `VETAOS_ENGINE_SESSION_TOKEN`, `VETAOS_ENGINE_WORKSPACE_ID` and
  `ipcMain.handle('vetaos:ledger-read')` (`:710-719`), plus the `ledger-read` smoke mode
  (`:662`).
- `desktop/src/preload.cjs` (`:29`): additive `listRuns` key. Existing keys keep their
  shape and order; `bridgeKeys` becomes `['listWorkspaces','store','listRuns']`.
- `web/src/desktop/bridge.ts` (`:80-100`): `desktopLedgerTransport()` returns `null`
  when the bridge is absent (browser mode) and otherwise returns a `LedgerTransport`
  that sends the typed `{operation:'listRuns',limit:200}` request, parses the result
  with `parseLedgerReadResult`, and maps denied to 401 and everything else to 503.
  No URL literal exists in `web/src`; the renderer never learns the Engine address.
- `web/src/routes.tsx` (`:6`, `:23`, `:50`): resolves the transport per render and
  passes it to `LedgerProvider`; `undefined` keeps the P5a unavailable default.
- `desktop/test/ledger-read.test.mjs` (new): loopback stub Engine recording every
  request. Local (non-Electron) proofs plus a real-Electron proof skipped on darwin and
  run by the `omarchy-linux` CI job.
- `desktop/test/ledger-live-source.test.mjs` (new): real Engine, no Electron, skip when
  the private checkout is absent.
- `web/src/ledger/__tests__/liveLedgerWiring.test.tsx` (new): red/green renderer wiring.
- `desktop/test/real-startup.test.mjs`, `desktop/test/local-store-restart.test.mjs`:
  the one additive `'listRuns'` bridgeKeys entry authorized by binding item 7 under R4.
  Nothing else in those files changed. `desktop/test/workspace-read.test.mjs` (not
  protected) carries the same additive key because it asserts the bridge shape.

## Red check (unchanged base `0508b547`)

- Test file: `web/src/ledger/__tests__/liveLedgerWiring.test.tsx`
  sha256 `5027edc7da83489249118979b5630d1d22fbd6f066f4d06ec8288545e100d7a0`.
  It imports only base-present modules (`routes.tsx`, `EngineChrome`,
  `EngineOverviewView`), so the base failure is behavioral, not a missing import.
- Command: `npm --prefix web run test -- src/ledger/__tests__/liveLedgerWiring.test.tsx`
- Exit code: 1.
- Failing assertion: `expect(listRuns).toHaveBeenCalled()` →
  `AssertionError: expected "vi.fn()" to be called at least once`. On base the renderer
  makes zero bridge calls and keeps rendering
  `Unavailable · Engine ledger not connected`.
- Log: `run-07/p5b/logs/red.log`. The same file passes after implementation
  (`logs/green-W-wiring.log`, 2 passed, exit 0).

## Binding item coverage

1. **One typed op + allowlist.** `listRuns` in `preload.cjs:29`, handler
   `main.mjs:719`, one `GET /api/ledger/runs?limit=200` per call
   (`ledgerReadService.mjs:181`). Renderer injects the live transport in desktop only
   (`routes.tsx:23`). Proof: `ledger-read.test.mjs` test 1 asserts three calls produce
   exactly three `GET /api/ledger/runs?limit=200` hits and P5a-shaped results;
   `liveLedgerWiring.test.tsx` asserts the browser mode keeps the unavailable panel and
   makes zero fetches.
2. **Loopback only.** `parseLoopbackEngineUrl` (`:78`). Proof: test 3 of
   `ledger-read.test.mjs` refuses `http://example.com:N`, `https://127.0.0.1:N`,
   `http://[::2]:N`, `not-a-url`, a missing token, a missing workspace and `limit:201`
   with zero requests reaching the stub.
3. **Auth stays in main.** Env is read only in `main.mjs:712-714`; the preload exposes
   no token. Proof: test 4 asserts neither the token nor the workspace id appears in
   any result or stats payload, and the Electron test asserts the same for the renderer
   payload and both stdio streams. Error strings are fixed codes
   (`DENIED:untrusted-sender`, `DENIED:unknown-op`, `DENIED:malformed-request`).
4. **States.** live/cached/denied/unavailable per the P5a contract; main returns
   `live` with its own `fetched_at`, and `ledgerReader` applies the staleness rule
   (unchanged). Proof: `ledger-read.test.mjs` tests 1-3 (live, denied without entries,
   unavailable on 500/malformed), `liveLedgerWiring.test.tsx` (live panel, unavailable
   panel).
5. **Read-only proof.** Stub records every request. Local: `ledger-read.test.mjs`
   non-Electron tests assert GET-only and denied/unavailable carry no entries.
   Electron (open, two refreshes, relaunch): test 5 asserts every hit is
   `GET /api/ledger/runs?limit=200`, `nonGet` empty, `otherPaths` empty, and the panel
   live with `ledger-run-run-stub-1` on both launches; runs in `omarchy-linux` CI and is
   skipped on darwin.
6. **Real-source proof.** `ledger-live-source.test.mjs`: engine SHA asserted
   `05f92db1…`, uvicorn on `127.0.0.1` ephemeral port with temp `VETA_ENGINE_DB` and
   `VETA_ENGINE_LEDGER_DB`, one `POST /engine/v1/tasks/submit` with
   `command_id=cmd-p5b-live-source-0001`, two direct `readEngineLedger` calls, canonical
   SQLite hash before and after, access-log request counting after the submit. Log
   `run-07/p5b/logs/real-source.log`: `state=live`, entry keys exact, `equal=true`,
   `non_get_count=0`, `other_paths=0`, two `GET /api/ledger/runs?limit=200` lines.
   Skips cleanly (exit 0) when `/Users/aayan/code/veta-engine` is absent, so vetaos CI
   stays green.
7. **Protected additions.** `ledgerContract.ts` and `ledgerReader.ts` are untouched
   (their additive change allowance was not needed). Only the one `'listRuns'`
   bridgeKeys entry was added. `git diff --name-only 0508b547..HEAD` touches no
   protected path otherwise.
8. **Red.** Item above.
9. **Verification.** W (`test`, `lint`, `typecheck`, `build` all exit 0), N local
   (55 tests, 47 pass, 0 fail, 8 darwin skips), S (9 security tests, OK), the item 6
   log, and exact-head CI 5/5 including the omarchy-linux Electron stub test.
10. **Stop conditions.** None encountered: loopback only, one op, no Engine change, no
    migration, no deployment, no protected change beyond item 7.
11. **Evidence.** `run-07/p5b/` SUMMARY.json, logs/, plan.md, this audit.

## Limitations

- The Electron read-only proof is skipped on darwin by owner policy; macOS evidence is
  the non-Electron half plus the `omarchy-linux` CI job.
- `workspace-read.test.mjs` is not in the protected list but had to carry the additive
  bridgeKeys key, because it asserts the bridge shape the new op extends.
- `src/shell/__tests__/startup.test.ts` failed once in a full-suite run and passed on
  rerun and in isolation (paint-entry timing); unrelated to this change and pre-existing.

## Merge resolution (origin/main P3b + P5a + P8)

Merged `origin/main` `28bab06a1155ae08b52d22413372202bb440930c` (P3b, P5a and P8)
into `feat/b5-p5b-live-ledger` at `86686be8c1faefeb6929dfb454c2a093922a2e6b` with one
merge commit that keeps both verified sides. Conflicts and resolutions:

- `desktop/src/preload.cjs`: kept both the `workshop` namespace (P8) and the `listRuns`
  op (P5b). Merged bridge key order: `listWorkspaces`, `store`, `workshop`, `listRuns`.
- `desktop/src/main.mjs`: kept both import sets, state variables, cleanup report fields
  and try/catch handler removals, both the ledger and workshop smoke functions, both
  IPC handler registrations, and every smoke-mode branch (`workshop`, `workspace-read`,
  `ledger-read`).
- `desktop/test/real-startup.test.mjs`, `desktop/test/local-store-restart.test.mjs`,
  `desktop/test/workspace-read.test.mjs`, `desktop/test/ledger-read.test.mjs`: each
  `bridgeKeys` assertion becomes the exact ordered union
  `['listWorkspaces', 'store', 'workshop', 'listRuns']`. No assertion was weakened or
  deleted; this is the authorized additive-only union (Root ruling R4, P5b item 7).
