# VetaOS D1 runner

A client of the engine. It never opens Postgres. It claims one run at a time, starts
one throwaway container with a per-run internal network and proxy, streams its logs
back as engine events, checks scope and builds the patch on the host, then reports
the receipt. Run it from `runner/` with `python -m veta_runner` (Python 3.11+).

## Environment

- `VETA_ENGINE_URL` engine base URL (required)
- `VETA_RUNNER_TOKEN` bearer token for `/runner/v1/*` (required)
- `VETA_RUNNER_MODULES_DIR` holds `<harness>/module.toml` (required)
- `VETA_RUNNER_STATE_DIR` holds `creds/`, `evidence/` and `runs/` scratch (required)
- `VETA_RUNNER_REPO_BASE` parent of the repo sources (required)
- `VETA_RUNNER_HEARTBEAT_S` seconds between heartbeats (default 2)
- `VETA_RUNNER_CLAIM_S` seconds between claim calls (default 1)

A missing required variable exits 2 with a one-line message naming it.

## Labels

Every container and network of a run has `vetaos.run_id=<run id>`. The harness
container also has `vetaos.role=harness` and `vetaos.deadline=<epoch seconds>`; the
proxy has `vetaos.role=proxy`.

## Lifecycle

1. Claim a run if memory allows (2 GiB + one limit, leads 2 GiB + two limits); claim is asked even when
   both flags are false, so the engine can time out a waiting child with `no_memory`.
2. Clone the repo at the base SHA with isolated git config, remove hooks, copy `.git` to a private
   0700 `git-host` folder for all host git work, snapshot `.git`, and build a fresh home with only
   the credential file.
3. Check the account from the login copy in the home against the approved `account` from the claim
   (`not verified` when the module has no `account_field` or the field is missing); mismatch fails
   with `account_changed` and starts nothing. The heartbeat reports `accounts` per harness from the
   stored logins.
4. Create an internal labelled network with `inhibit_ipv4=true` (verified by inspect; otherwise
   `runner_error`), the proxy and the harness container with `timeout -s KILL <seconds>` as process 1.
5. Stream logs to the engine as events (bounded queue); heartbeat tracks container state.
6. On exit: scope check, 16 MiB changed-file check, patch on the host, credential copy-back (regular
   file only, no link on the way, at most 1 MiB), report receipt.
7. On `stop`: kill, prove dead, tear down, report `cancelled`.
8. On `gone` or restart recovery: kill, save evidence (`container.log` capped at 1 MiB; `work.patch`
   only when `git-host` exists), tear down, never report.
9. Tear down containers, network and scratch for every finished run.

A module `image` must be a digest: `sha256:<64 lowercase hex>` or `<name>@sha256:<64 lowercase hex>`.
Special files and nested `.git` entries anywhere in `/work` are `out_of_scope`.
