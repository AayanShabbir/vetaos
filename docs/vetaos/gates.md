# Verification and authority

[Program](README.md) · [Phase contracts](phases.md) · [Design](design.md) · [Engine and adapters](engine.md) · [Gates and owner decisions](gates.md)

Commands below describe future acceptance, not work performed by this PR. Run from the isolated client checkout unless otherwise specified. Require a zero exit and named observations, except for deliberate negative cases. Report skipped work. H1 and H2 refer to the [Engine and host gates](engine.md). The [client workflow](../../.github/workflows/ci.yml) runs on PRs to main, including docs. Its trusted self-hosted job is conditional. Green CI cannot prove the gallery, real devices or live effects. Token parity is explicit in [Design](design.md), not implied by W.

- **W**: `npm --prefix web run test`, `npm --prefix web run lint`, `npm --prefix web run typecheck`, `npm --prefix web run build`. All four.
- **N**: `npm --prefix desktop run test:native` in real Electron. Linux headless Ozone via omarchy-linux, actual Mac Electron when named. Browser output is not N.
- **S**: `python3.12 -m unittest discover -s tests -p 'test_*security.py' -v`, list discovered names and a nonzero count.
- **E**: from approved Engine worktree with ENGINE_PYTHON set to the approved interpreter, `PYTHONPATH=. "$ENGINE_PYTHON" -m pytest -q tests/`. Full suite with passed and skipped counts. For store and approval paths cover SQLite and isolated Postgres. Never point at production or invent a Rig interpreter.
- **K**: `npm --prefix desktop run smoke:bundle`. Require artifact hash and manifest, extraction outside checkout, cwd `/`, no source environment, app path and all loaded files inside extraction, verified assets with zero missing, actual shell and honest state. `SMOKE_REMOVE_ASSET=<manifest-relative-path>` on disposable copy must fail nonzero naming `P9A_ASSET_MISSING` and the exact path.
- **G6**: actual summon, tray, notification, push-to-talk and camera behavior or a verified named denial for each. No absent permission counted as denial without observation. Device-dependent features additionally require positive live proof. **G7**: session resume, crash recovery and monitor removal each restore route and an on-screen window. No unattended disconnects, grants, wake, unlock or logout. See the native contract below.
- **R**: the [Engine safety contract](engine.md). Prove on isolated stores before any live adapter. R is not deployment approval.
- **M**: on the Mac, N and K above. For P6a observe keyboard Life → Earth → workspace → Back and Escape; verify same selection, scroll and focus, ledger state and age, offline cached age and denial with no data. Capture dark/light, reduced motion with zero travel, 1280×800 and 900×700. Check the native journey and bundle markers. No clipping or overlap. Record each leg independently.
- **D1 / D2 in this plan only**: gallery and specification acceptance in [Design](design.md), not historical D1a/b benchmarks. **V**: apply all Plan 40 checks to changed surfaces. Fresh real captures with OS, SHA, viewport and privacy review. Before merge compare to approved frames on Rig, independent eye then Root on returned evidence. Repeat on Mac in 07/08 and for later shipped UI under fresh grant. Any deferred target remains pending until witnessed.
- **C**: Repeat R in isolation. P9b integrates the accepted heads. Repeat Mac Trial 2 and full matched both-host D1b re-soak under the native contract, not a shell re-vote. Prove authenticated read-only P3b with zero non-GET, denied without cache, ledger open has no side effect, rehydration fences unknown outcomes, duplicates and stale leases rejected. Recheck every P7 cell, privacy, scoped OS keychain, typed IPC and 4 MiB decoded cap. Verify backup in isolation by counts and ordered checksums. Roll back app and Engine in isolation, reopen previous version and confirm drafts, route and receipts intact. No deployment. Missing evidence blocks release.

## Native contract

Electron is the current desktop path. The benchmark is a release check, not authorization to switch shells. Keep sandbox, context isolation, Node disabled in the renderer, typed minimal preload and CSP. Never compare a renderer against a whole process group.

Run the same hashed Horizon assets, 30 glass surfaces, real Sun and Earth workload and corrected collector in release builds. Require five comparable runs, actual 1440×900 CSS inner viewport for drag, per-run data and median/range. Test normal launch first. Log any graphics workaround separately. Measure web-process memory and separate GPU/process attribution; unknown is not zero. Record total footprint separately; don't compare a Mac renderer alone with an entire Linux process group.

Engineering eligibility requires default launch, trusted IPC and security checks, G1 below 600 MB over 60 seconds without monotonic growth, G2 p95 at most 33 ms, G3 core heartbeat each minute for five hidden minutes, G4 median first paint at most two seconds, and G5 stable memory after ten idle minutes and twenty switches. Keep the previous 5 MB/min settled slope as a diagnostic, not proof of an infinite leak. A failed diagnostic requires a controlled longer repeat and an explicit evidence-based stability ruling before selection. Incomplete data cannot select a winner.

G6 actual summon, tray, notification, push-to-talk and camera behavior or a verified named denial; G7 session resume, crash recovery and monitor removal with restored route and on-screen window remain mandatory before release. Do not wake, unlock, log out, disconnect devices or grant permissions unattended. Gate only the work that actually needs the device. Keep the original failed result and the corrected tests separate.

The Rig owns canonical state. Veta Engine owns execution, Savant owns knowledge and policy, MCPHub connects tools, Obsidian holds documents. Keep Horizon React and TypeScript. No duplicate scheduler or knowledge database. Native reads accept typed operations, not arbitrary URLs, files or headers. Enforce timeout and a 4 MiB decoded streaming cap before parsing. Credentials stay in the OS store. No migration, publishing, paid service, live restart, protected write or desktop takeover by implication.

## MCPHub and mcpls

Earlier project evidence covered Python diagnostics and Rust symbols among 31 engineer tools on a hub with 21 servers. These are dated observations, not a capability guarantee.

### Tool admission at the point of use

The earlier engineer smoke and the later engineer route differ. The later session did not expose `mcpls` or `grep_search`. This does not imply server removal. Count configured servers, visible tools, successful calls and usable project roots separately. A fresh engineer dispatch must record profile, exact tool name, server, language, root match, revision and one useful read or explicit refusal. No permanent gate on optional tooling.

| When | Prefer | If unavailable or inapplicable |
|---|---|---|
| 01 and 02 | Existing local references and licensed fonts. Figma for a known approved frame, Pencil for a known open document, only as read-only aids. | Use the offline gallery. A tool list or an empty document response is not design evidence. |
| 04 to 08 | Savant Context for scoped discovery, GitHub exact commit for truth, Context7 for a pinned library question. | If the index has no repo or a stale revision, use exact source. Never give an external reference service private code. |
| 06 and later language changes | On an approved matching root, start with document symbols and definition, inspect references for contract changes, then diagnostics on the same revision. Compare with the real language check. | Python diagnostics and Rust symbols have historical examples only. C++, Go and SystemVerilog still need their own evidence. Neither a TypeScript server nor a matching VetaOS root is proved. Use W for TypeScript, E for Python, existing project-native checks otherwise. A clean LSP response never replaces a test. |
| Every phase | Scope each call to the worker and task. Obsidian holds decisions, GitHub holds review snapshots, the Engine owns execution. | When the mirror lags, use the current local plan. A missing required service holds only its lane. No local MCP install, root expansion, hub edits, rename, code action, credential export or tool relay. |

## Owner decisions

Before 01, authorize only the local gallery on existing routes. No new account or spend. The following rows describe decisions, not active approvals.

| Needed | Owner scope and recommendation | If absent or declined |
|---|---|---|
| 01 exit | Accept Open limb only against the displayed gallery hash. Record any changes and rejected details. | No product work. Revise the board or park. |
| 02 | Accept the matched packet, Geist hierarchy and placement, not a replacement font. Approve the daylight shell separately. Keep the designer wording correction already authorized. | Retain current tokens and light support. Revise rejected frames before building. No automatic new font or token migration. |
| 01, 02, 04, 05, 07 | Use licensed local assets. Approve any new font install, brand artwork, EDITH asset, texture, paid seat, Figma record or shared Pencil edit separately. | Use rights-cleared local studies and plain labels. Hold unlicensed final assets. |
| 03, 06, 07, 08 and each later Mac operation | Exact current grant: **Mac AFK approved for this run**. Name scope, power condition and window. Recheck before each GUI leg. | Skip no gate. Hold Mac receipts. Independent Rig work can continue. Never wake or unlock. |
| 06 | Require R before real dispatch. Approve the actual executor, operating scope and any protected API or store edits separately. Keep one active writer. | No live effects. Mock or volatile operation is fixture-only. |
| 06, 19 | Default to no new DeepSeek plugin. Require an exact publisher URL for SuperHarness, pinned digest, license review, isolation and a separately approved trial before install. | Leave the binding disabled. Preserve an explicit refusal, not a substitute orchestrator. |
| 06, 07 | Approve explicit account, host, capability, data class, cost ceiling and plugin scope per harness. Prefer existing subscriptions, no purchased fallback. Approve any added harness classification or install, not a model alias. | Block that cell with reason. Missing mandatory proof prevents P7 acceptance. Policy-blocked providers stay disabled, never rerouted. |
| 06 to 08 | Keep the four mandatory coding harnesses and every confirmed additional coding adapter on both hosts. Specials run on Rig only. Approve missing-host provisioning separately after identity checks. Authorize typed host transport and isolated execution scope, not broad shell access. Owner merges Engine after review. | Registry can report absence. No live routing on an unapproved boundary. |
| 07, 08 | Approve Electron main to named Savant and Engine tailnet endpoints with scoped OS-store credentials. Keep renderer off the network. Permit P3b read-only verification. | Keep loopback. Do not call installed live reads or P9b complete. |
| 08 | Approve Mac Trial 2 and full matched D1b re-soak. Schedule attended G6 summon, tray, notification, mic/PTT, camera and G7 crash, session and monitor recovery. | Verified named denial counts only where G6 permits it. Untested is HOLD. No monitor disconnect or permission change unattended. |
| 08, 09 | Decide release separately after candidate evidence. Approve a temporary P10 Omarchy trial and exact reversal independently. Recommend no login replacement. | No signing, tag, distribution or activation by implication. P10 waits for trial approval, not public release. |
| 10 | Approve Savant Olympus storage-port change as a separate named repository job, reviewed delivery and scoped read session. | X1 cannot start. Keep Knowledge unavailable, no substitute graph. Other branches continue. |
| 11 | Approve Engine ingest, Calendar and D2L read scopes. Require explicit **write_seam=false** on every Brightspace calendar request, including discovery calls to that tool. | Refuse tool use if false cannot be enforced. Never permit true as fallback. No LMS submissions. |
| 11 | Approve sync-token and stable event-ID contract if missing, then one exact calendar event, displacement and recovery. | Read-only preview; no live write or X2 write acceptance. Undo needs separate consent. |
| 12 | Authorize named Fitness sources individually and any OS health access. Start with one supported read-only source. | Keep each other source unavailable. No scraping around denied scopes. |
| 13 | Paper broker read-only credentials and mode only. | No positions claimed. Live or trading needs a separate program. |
| 14 | Approve token and retention change in veta-vision before use. Recommend volatile processing, zero automatic disk retention, explicit project saves with owner-set expiry. Approve each mic and bench camera. | No frames, inference or new stored photos. No deletion of prior data by implication. |
| 15 | Approve source licence, destination and storage. Approve each final export for publication by hash, platform, account and caption. | Private draft only for cleared media. No post. |
| 16 | Approve independent security review, minimal tailnet approval client first, enrolled device, revocation and exact harmless proof action. | No pairing or phone control. Broader phone functions need a new brief. |
| 17, 18 | One named camera, purpose and time window at a time. Approve test photo retention by project. | No feed or capture for that source. Stored evidence only if in scope. |
| 19 | Approve staging separately from each signed, pinned, idle-host rollout with rollback target. | Show version status only. No unattended updates. |
| Every phase | Approve new spend or model lane, external write, API/IPC or allowlist change, protected file exception, account, production database or migration, service restart/deploy, device action, release or material scope change separately. Hub wiring is operator-only. | Hold only dependent work. Never reuse prior authority, weaken a check or treat the quoted grant as consent. |
