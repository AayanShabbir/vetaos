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

1. Claim a run if memory allows (2 GiB + one limit, leads 2 GiB + two limits).
2. Clone the repo at the base SHA, snapshot `.git`, build a fresh home with only the
   credential file.
3. Create an internal labelled network, the proxy and the harness container with
   `timeout -s KILL <seconds>` as process 1.
4. Stream logs to the engine as events; heartbeat tracks container state.
5. On exit: scope check, patch on the host, credential copy-back, report receipt.
6. On `stop`: kill, prove dead, tear down, report `cancelled`.
7. On `gone` or restart recovery: kill, save evidence, tear down, never report.
8. Tear down containers, network and scratch for every finished run.
