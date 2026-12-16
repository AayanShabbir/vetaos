# B5-2 P3b: real read-only Savant workspace data in the desktop app

Base `cf61bc19119da316422a8687f205e40d8c5d0df4`, branch
`feat/b5-p3b-savant-read`. Evidence root: `run-07/p3b/` (`SUMMARY.json`, `logs/`).

## Scope and files

- `web/src/data/engineStore.tsx`: renderer read wiring. On a successful `live`
  read it writes the typed snapshot to the P2 store as account `owner`; on
  `unavailable` it reads the P2 cache and shows `cached` with the snapshot's
  as-of age (absent or expired cache stays `unavailable`); on `denied` it clears
  data and never reads the cache. The web transport maps the bridge's sanitized
  503 error for Savant HTTP 401/403 to `denied` so the browser path matches.
- `web/src/desktop/bridge.ts`: one exported constant `OWNER_ACCOUNT_ID = 'owner'`
  (single-operator namespace for B5-2). Existing typed `readLocalCache` /
  `writeLocalCache` wrappers reused unchanged.
- `desktop/src/workspaceReadService.mjs`: maps the loopback bridge's sanitized
  503 error `Savant upstream returned HTTP 401/403` to `{ state: 'denied' }`.
  `server.py` is protected and returns upstream 401/403 as a 503 JSON error
  (`error` field carries only the status, no workspace content); no new IPC op
  and no new upstream host.
- `desktop/src/main.mjs`: test-only smoke mode `workspace-read` (behind
  `VETAOS_SMOKE_MODE`, same pattern as `store-write`/`store-read`) that invokes
  the existing preload `listWorkspaces` and `store.cache` methods from the
  renderer frame and prints `VETAOS_WORKSPACE_SMOKE_JSON`.
- `desktop/test/workspace-read.test.mjs` (new): N test. Plain node subtests run
  the real `server.py` bridge against a stub Savant HTTP server and the
  `workspaceReadService` stale/denied mapping against a stub bridge. The real
  Electron test (Linux headless CI; skipped on darwin by Mac GUI policy) runs the
  real `server.py` on loopback with `VETAOS_READ_PORT` pointing Electron main at
  it and a stub Savant, covering live, refresh, offline (relaunch with stub down
  and P2 cache), offline->online, denied (stub 403 with a populated cache),
  malformed and timeout.
- `web/src/data/__tests__/engineWorkspaceRead.test.tsx` (new): renderer tests for
  offline-after-live P2 cache fallback with age, denied no-fallback, absent cache
  unavailable, stale IPC/desktop bridge label, and web-path stale + 401/403
  mapping.
- No new Electron IPC operation, no write to Savant, no protected file edit.

## Binding item map

| P3b item | Implementation / proof |
|---|---|
| 1.1 source path | Savant REST GET `/api/workspaces` + `/api/tasks` -> existing `server.py` GET `/api/savant/snapshot` -> `workspaceReadService` -> preload `listWorkspaces` -> `engineStore`. `desktop/test/workspace-read.test.mjs` real-server.py subtests and Electron test. |
| 1.2 host loopback | `desktop/src/main.mjs` keeps `upstreamHost: '127.0.0.1'` and `VETAOS_READ_PORT`; `server.py` unchanged. N-live peer run result in `run-07/p3b/SUMMARY.json` (`n_live` or `n_live_hold`). |
| 1.3 schema and freshness | Frozen `readContract.ts` untouched. `workspaceReadService` stale body (`fetched_at` 120 s old) returns `cached` (new node test); future timestamp and malformed remain `unavailable`. Renderer stale test asserts badge `Cached` with age, never `Live`. |
| 1.4 auth and 401/403 -> denied | Key stays in `server.py` (`SAVANT_API_KEY` env or `~/.hermes/.env`); Electron main/renderer never receive it. Service maps bridge 503 error HTTP 401/403 -> `denied`; web transport maps the same to 403 before `readAdapter`. Electron denied test uses stub 403; service unit test covers 401/403 and 500 (500 -> unavailable). |
| 1.5 offline/cached | `engineStore.refreshLiveWorkspaces`: live writes `store.cache.write('owner', snapshot)`; unavailable reads `store.cache.read('owner')` and renders `cached` with `As of <fetched_at> · <age>`; P2 7-day TTL expiry yields `absent` -> `unavailable`. Tests: web offline-after-live + absent cache + stale; Electron offline-after-live relaunch asserts cached snapshot and age from `savedAt`. |
| 1.6 denied no fallback | `engineStore` returns before any cache read on `denied`, clears workspaces/fetchedAt. Web test asserts `cacheRead` not called and no workspace content with a seeded cache; Electron denied phase has a populated P2 cache and returns only `{state:'denied'}`. |
| 1.7 account id | Single constant `OWNER_ACCOUNT_ID = 'owner'` in `bridge.ts`; documented limitation below. |
| 2.1 renderer wiring + label/age | `engineStore.tsx`, `bridge.ts`, existing `EngineWorkspacePanel` label/age text; new vitest file. |
| 2.2 desktop N test | `desktop/test/workspace-read.test.mjs` (live, refresh, stale, denied, offline, malformed, timeout, offline->online). |
| 3 red check | See below: stale was already labelled cached on base (characterization); the red that fails on base is offline-after-live P2 cache fallback. |
| 4a no live write | Stub Savant records hits; every Electron scenario asserts only GET `/api/workspaces` and GET `/api/tasks`, `nonGet = 0` across open, refresh, offline->online and relaunch. Stub-bridge service test asserts only GET `/api/savant/snapshot`. Cache writes go only through P2 `store.cache.write`. |
| 4b parity | Table below. |
| 4c N-live | Run once on omarchy peer after exact-head CI; recorded in `run-07/p3b/SUMMARY.json` and `logs/peer-n-live.log` as `n_live` or `n_live_hold`. |
| 4d S | `python3.12 -m unittest discover -s tests -p 'test_*security.py' -v`: exit 0, Ran 9, names in `logs/green-S.log`: `test_duplicate_origins_are_rejected`, `test_host_rebinding_and_malformed_authorities_rejected`, `test_ipv6_loopback_host_and_origin`, `test_loopback_hosts_and_same_origin`, `test_non_api_and_private_paths_rejected`, `test_capture_gate_rejects_http_404`, `test_missing_or_invalid_failed_requests_rejected`, `test_requestfailed_is_recorded_for_all_pages`, `test_response_listener_records_snapshot_403`. |
| 5 scope limits | No new IPC ops; no protected file edits; existing Engine components with label text only; renderer in desktop mode uses only the preload bridge (no fetch fallback when the desktop bridge exists). |
| 6 verification | `logs/green-W.log` exit 0 (71 files, 522 tests), `logs/green-S.log` exit 0, `logs/local-desktop-native.log` exit 0 (Mac skips Electron; exact-head omarchy-linux CI result in SUMMARY.json), PR/CI in SUMMARY.json. |

## Red check evidence

- Command: `npm --prefix web run test -- src/data/__tests__/engineWorkspaceRead.test.tsx -t "offline after a live read"`
- Base: `cf61bc19119da316422a8687f205e40d8c5d0df4` (unchanged before edits).
- Exit code 1. Failing assertion: expected badge `/Cached/i`, received `⊘ Unavailable` after refreshing from a live read with the bridge returning `unavailable`; the base renderer neither wrote the live snapshot into the P2 cache nor read it on `unavailable`.
- Test file sha256: `4e538adf8a6e65efe6308bc343875b5e90937e17022f0ff82ad4f6f84ddd877b` (unchanged since red run).
- Log: `run-07/p3b/logs/red.log`.
- Stale-label characterization on the same base: `-t "stale bridge snapshot from desktop IPC"` exited 0 (`logs/red-stale-characterization.log`): base already labelled stale `cached`, so per the binding item 3 the red is the first failing integration behaviour, offline-after-live cache fallback.

## Parity table (same upstream state -> same UI label)

| Upstream state | Web path (bridge + browser fetch, vitest) | Desktop path (IPC) | Label match |
|---|---|---|---|
| live | `P6aJourney` + new stale-fetch file: `● Live · Savant snapshot`, `Confirmed <utc> (<age>)` | `P6aJourney`-equivalent engine IPC test: live result -> `● Live · Savant snapshot`, `Confirmed ...`; Electron live test returns `state: live` | yes |
| stale (`fetched_at` > 60 s) | new test: `▲ Cached snapshot`, `As of <utc> · 10m ago`, not Live | new stale IPC test: `▲ Cached snapshot`, `As of <utc> · 2m ago`, not Live; service returns `cached` | yes |
| denied (401/403) | `P6aJourney` 403: `⊘ Access denied`, no rows/detail; new 503 error map test -> denied | new denied IPC test (seeded P2 cache): `⊘ Access denied`, no rows, no cache read; Electron stub 403 -> `{state:'denied'}` | yes |
| unavailable (bridge down/malformed/timeout, no usable cache) | `P6aJourney`: `⊘ Unavailable`, no data | new absent-cache test and Electron offline/malformed/timeout phases: `unavailable`, no cache content | yes |
| cached fallback after live (P2) | web has no local store -> stays `unavailable`; cached label format matches stale row | new offline-after-live + Electron relaunch: P2 `state: cached`, snapshot rendered with `As of <fetched_at> · <age>` | format matches stale cached label; P2 fallback is desktop-only by design |

## Limitations and notes

- **Single account namespace.** B5-2 uses the constant account id `owner` (one
  operator, one Savant). Multi-account identity waits for Engine/Savant identity
  (P4b).
- **Stale via real `server.py`.** `server.py` (protected) stamps `fetched_at`
  with the request time, so it cannot emit a snapshot older than 60 s. Stale
  freshness is proven at `workspaceReadService` with a stub bridge returning an
  old `fetched_at`, and the stale UI label is proven in vitest with a desktop IPC
  result. The Electron real-server.py test covers live, refresh, offline,
  offline->online, denied, malformed and timeout.
- **Electron UI DOM labels.** Renderer labels are proven in jsdom with the real
  Engine panel and providers; the Electron N test exercises the preload bridge,
  real `server.py`, main-process `workspaceReadService`, P2 store persistence and
  GET-only Savant access. Mac GUI is off, so the Electron test runs only on the
  Linux `omarchy-linux` CI job.
- **Bridge 401/403 mapping.** Because `server.py` is protected and turns
  upstream 401/403 into a sanitized 503 `{error: "Savant upstream returned HTTP
  401|403"}`, the mapping lives at the loopback consumer
  (`workspaceReadService` and the web transport). No workspace content crosses a
  denied result; `denied` returns only the state.
- **Protected files untouched.** `server.py`, `web/src/workspace/readContract.ts`,
  `web/src/workspace/readAdapter.ts`, `tests/test_*security.py`,
  `desktop/test/ipc-*.test.mjs`, `desktop/test/static-server.test.mjs`,
  `desktop/test/local-store.test.mjs`, `desktop/test/local-store-restart.test.mjs`,
  and the protected functions/assertions in `desktop/test/real-startup.test.mjs`
  are unchanged.
- **N-live.** One omarchy peer run after exact-head CI green records workspace
  count, `fetched_at`, `state: live`, non-GET count 0 in `SUMMARY.json`; if the
  rig Savant key is unavailable, `n_live_hold` records the verbatim evidence.
