# Veta Engine

Canonical protocol coordinator, task graph, and execution runner for VetaOS.

## Principles
1. **Engine Enforced**: Every project intake deterministically selects a pinned workflow and materializes a canonical task DAG.
2. **Fail-Closed Security**: Sessions come from environment configuration; tasks cannot be run before explicit approval by a `lead_engineer` or `architect` with exact protocol digest verification, and a completed task cannot execute twice.
3. **No Phantom Tasks**: Tasks must satisfy dependency prerequisites before admission.

## Startup Configuration
Startup is fail closed. `VETA_ENGINE_FIXTURE=1` is the only switch for the volatile `:memory:` path and the mock executor; any other value is off. With that flag the ledger can use `:memory:`, so ledger runs are not durable across process restarts. Set `VETA_ENGINE_LEDGER_DB` to a file path for durability. Without the flag, both `VETA_ENGINE_DB` and `VETA_ENGINE_LEDGER_DB` are required and must be absolute file paths in an existing parent directory; they must not point at the same filesystem file, including symlink and hardlink aliases. Otherwise the engine exits at import with a configuration error.

## Postgres Backend
Set `VETA_ENGINE_DSN=postgresql://...` to run both the protocol store and the command ledger in schema `engine` of that Postgres database. When `VETA_ENGINE_DSN` is set, `VETA_ENGINE_DB` and `VETA_ENGINE_LEDGER_DB` must be unset; setting either fails startup with a configuration error. Startup bootstraps schema `engine` idempotently (`CREATE ... IF NOT EXISTS`, `engine.schema_version = 1`) and rehydrates the ledger: terminal runs are kept as recorded, `queued` runs stay claimable, and runs left `running` without an outcome are fenced (`lease_epoch + 1`) and set to `unknown`, never re-executed. Startup logs one line `REHYDRATE pending=<a> unknown=<b> terminal=<c>`. Rig deployment, override file and rollback (`docker compose -p veta-engine-p4b down`; the `vetaos` database is kept and dropping it is owner-gated) are documented in `deploy/rig/README.md`.

## Requests
User-session routes, Postgres only. Every harness of a new request must be switched on: a missing `modules/harnesses/<name>/module.toml`, or one with `enabled = false`, gives `400 harness_disabled`, and such a harness is never picked as reviewer. `GET /engine/v1/requests?limit=50&before=<request id>` lists the requests of the workspace, newest first; `next` is the `before` of the next page, and `run_states` of a row are the states of its runs that may still be alive (a stopped run that was proven dead is not one). `GET /engine/v1/requests/{id}/result` returns the patch or report of the last lead run, and every run with its parent, once the request is `done`, `needs_owner` or `stopped`, and `409 not_finished` before that. `checked` is true only for a `change` that passed its check and its review, and for a `report` whose claims were all found supported by a review that found no unlisted fact. A run delivers its report or review in the file `/out/report.json`, and its task says so. A report is JSON `{"text", "claims": [{"claim", "source"}]}`; without a source for every claim the request ends `needs_owner` with reason `no_sources`. The review comes from a harness of another vendor and reads the whole report, answers `supported`, `not supported` or `not found` per claim, and names every fact in the text that is not listed. A claim that is `not supported` or a fact that is not listed starts a repair round within the normal repair limits. When the only failures are `not found`, the request ends `needs_owner` with reason `sources_not_found`. Known limit: no run can open a web page yet (`rust/veta-webgate` is not connected), so a web source cannot really be checked. A `supported` for one is only the word of the reviewer. Every run carries `usage` (`tokens_in`, `tokens_out`, `tokens_cached`, `cost_usd`, `cost_source`), null when unknown. The `usage` of a request gives per number the `known` sum and `unknown_runs`, the runs that did not report it. A patch whose text does not match its hash is never returned (`409 patch_mismatch`).

`GET /engine/v1/usage/daily?days=30` (1 to 400, else `400 bad_days`) gives what the runs of the workspace used, by UTC day and harness: `days`, `from`, `to`, `longest_run_seconds` and `totals`, each with `runs`, the four numbers of `usage` as `known` and `unknown_runs`, and `cost_sources`. A run belongs to the day it started on. It counts the same runs as the `usage` of a request, also one that has not ended: its use is unknown, not 0. A run without a runner or a harness is not counted. A day without a run has no line. `model` is always null, because no run says it. The desktop app and `rust/veta-core` read it; `tests/vectors/usage_daily.json` is one real answer that both sides are tested with. `VETA_CORE_BIN=<a built veta-core> pytest tests/test_usage_daily.py` also runs the real gateway in front of the real engine.

## Execution and Health
Without `VETA_ENGINE_FIXTURE=1` there is no executor. Dispatch answers `503 executor_disabled`, while read, approve and cancel keep working, and finished commands still replay from the ledger. `GET /health/ready` returns 200, or 503 with status `not_ready` when the store is unreachable, and reports `checks.store` and `adapters`; adapter state is reported and does not gate readiness. `docker-compose.yml` binds `127.0.0.1` and sets both DB variables with no fixture flag.

## Command Approval Binding
Command submissions with a `command_id` require a live, single-use approval of the command's exact content. The approval binds `{command_id, content_sha256, approver principal, approved_at, expires_at}`; `content_sha256` is the sha256 of the canonical JSON (sorted keys, compact separators, UTF-8) of `{"task_key", "command", "protocol_id", "protocol_digest"}`. `VETA_APPROVAL_TTL_S` sets the approval lifetime in seconds (default `900`). `POST /engine/v1/commands/{command_id}/approval` with `{"approved_digest": "<content_sha256>"}` records an approval (role `lead_engineer` or `architect`; approver comes from the authenticated session, never the body). The approval is consumed in the same ledger transaction that claims the command; replaying a recorded `command_id` returns the recorded state/receipt without re-executing. Rejections carry error codes `approval_missing`, `approval_expired`, `approval_content_mismatch` (HTTP 400), `outcome_unknown` (HTTP 409) and `command_cancelled` (HTTP 409); the executor is never called on any rejection. `POST /engine/v1/commands/{command_id}/cancel` records a cancellation before claim (later submit is rejected `command_cancelled`) or fences a live claim (`lease_epoch + 1`, state `cancelled`) so a stale-epoch outcome write is rejected. Failed executor commands keep their claim in state `failed` and are never re-run; retrying needs a new `command_id` and a new approval.

## Tests
```bash
# Local testing (the suite also sets VETA_ENGINE_FIXTURE=1 itself in tests/conftest.py)
VETA_ENGINE_FIXTURE=1 PYTHONPATH=. pytest -v tests/

# Docker: the image is built from the repository root, because it holds modules/
deploy/image-smoke.sh   # builds the image, starts it with Postgres, creates and lists a request
docker compose build
docker compose up -d veta-router veta-engine
docker compose run --rm integration-test
docker compose down
```
