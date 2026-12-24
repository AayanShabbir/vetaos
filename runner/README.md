# VetaOS runner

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
- `VETA_RUNNER_PROXY_ENGINE_URL` the engine as the proxy container of a run reaches it (default
  `VETA_ENGINE_URL`). The proxy sits on Docker's `bridge` network, so set this when `VETA_ENGINE_URL` is a
  loopback address or a name that only the runner can resolve.
- `VETA_RUNNER_WEBGATE_URL` the web gate address as the proxy container reaches it, `http://host[:port]`
- `VETA_RUNNER_WEBGATE_PASSES` path to the gate's passes file (`VETA_WEBGATE_PASSES` of the gate).
  Set both of these to switch the gate on; set neither and nothing below happens.

## The way from a run to the engine

A run reaches the engine only through its own proxy (`http://proxy:3128`), and there only `GET`/`POST` on
`/agent/v1/...` with a plain path: no `%`, dot, backslash, empty segment or query. One request per
connection. The engine address is never taken from the run, and `CONNECT` to the engine is refused. The
engine checks the run pass itself. The `veta` command is the Rust `rust/veta` binary, built in a build
stage of each harness image and installed at `/opt/veta/veta` (`/usr/local/bin/veta`); `cli/veta.mjs`
stays in the repository as the reference client. The per-run proxy container runs the Rust `veta-proxy`
from the image built by `runner/proxy/Dockerfile`; build it from the repository root before starting the
runner: `docker build -f runner/proxy/Dockerfile -t veta-proxy:local .` (`PROXY_IMAGE` in
`runner/veta_runner/lifecycle.py`). `runner/proxy/proxy.py` stays in the repository as the reference guard.

The pass and the login tokens of a run are replaced by `[secret]` in its events, its evidence log and its
report.

## The way from a run to the web gate

Only a claimed run whose `request_kind` is `report` (its review and repair runs too) gets the gate when
both gate settings are set. The runner makes a fresh random pass, adds `<run id> <sha256 hex of pass>` to
the gate's passes file (atomically, under a sidecar lock, beside any other run's lines), writes the gate
address and pass as `/run/veta/webgate_url` and `/run/veta/webgate_pass` in that container, and gives its
proxy `PROXY_WEBGATE_URL`. The proxy forwards only `GET`/`HEAD` requests for the gate's `/v1/fetch` and
`/v1/search` on that exact `http://host[:port]` origin, carrying the container's `Authorization` header;
any other path, host, port, scheme or method gets 403. The gate itself checks the bearer pass. The runner
takes the line out of the passes file when the run ends (success, failure, stop, gone, or at the next
startup for the runs it recovers), and the pass is `[secret]` in events, evidence and reports like the run
pass. A `change` run and a check run get no line, no files and no proxy route to the gate; without the
gate settings, nothing changes. The runner never starts the gate service.

A missing required variable exits 2 with a one-line message naming it.

## Labels

Everything a runner creates has `vetaos.runner=<first 16 hex of sha256 of its state folder>`. At start it
removes leftover containers with its own label only, so runners that share one Docker leave each other
alone. `veta-stop` still ends every VetaOS container. Every container and network of a run has `vetaos.run_id=<run id>`. The harness
container also has `vetaos.role=harness` and `vetaos.deadline=<epoch seconds>`; the
proxy has `vetaos.role=proxy`; a check container has `vetaos.role=check` and its
deadline. A check container uses `--network none`.

## Stop everything

`veta-stop` (`rust/veta-stop`) ends every run container without the engine. It first leaves the file `STOP`
in `VETA_RUNNER_STATE_DIR`. While that file is there the runner claims nothing and starts no harness, proxy
or check container, removes one that was just starting, and reports the ended runs as `failed` / `runner_error`
without a verdict or a patch. Only a person removes it: `rm "$VETA_RUNNER_STATE_DIR/STOP"`.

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
   After the proxy answers on 3128 and before the harness starts, probe the network gateway from inside
   the proxy: connected or refused means the host answers, so the run fails with `runner_error`.
5. Stream logs to the engine as events (bounded queue); heartbeat tracks container state.
6. On exit: scope check, 16 MiB changed-file check, patch on the host, credential copy-back (regular
   file only, no link on the way, at most 1 MiB, and only while the stored login is still the one this run
   was given; the Rust runner does this through `veta-keeper` and hands out a login only from a private
   store: `creds/<harness>` and its folders 0700, files 0600), report receipt. A harness run gets a fresh writable
   `/out`; after a succeeded exit its `report.json` is sent as `report` on finish only if it is a
   regular file, reached without a link, of at most 256 KiB (262144 bytes).
   `/out/usage.json` (`tokens_in`, `tokens_out`, `tokens_cached`, `cost_usd` with `cost_source`) is sent as
   `usage` whatever the outcome; a missing or wrong value is left out, which the engine stores as unknown.
   Known limit: no tool folder writes `usage.json` yet, so every cost is unknown today.
7. On `stop`: kill, prove dead, tear down, report `cancelled`.
8. On `gone` or restart recovery: kill, save evidence (`container.log` capped at 1 MiB; `work.patch`
   only when `git-host` exists), tear down, never report.
9. Tear down containers, network and scratch for every finished run.

## Check and review runs

A claim with `harness: "check"` (kind `check`, paths `[]`, approved account null) carries `patch` and
`patch_sha256`. The check config is read at the base SHA with host git from the private `git-host`
folder (`git show <base_sha>:modules/repos/<repo>.toml`): `[check]` `image` (digest or local image id),
`commands`, `results` under `/results`, `tests`, and optionally `untested`. A `tests` entry is a folder prefix (`tests/`), an
exact path, or `**/<name>` for a file name in every folder (test settings such as `conftest.py` or
`pytest.ini`). No decision reads the patch text: three fresh copies of the base code run in
`--network none` containers: base, patch with everything matching `tests` removed and the base tree
version of all matches put back, then the full patch. Run 1 names are cached in memory per repo, base
SHA and config hash. A base run with a missing result file, or a failure that no result names, is
`runner_error` and is not cached. A patch with a path in a `node_modules` folder is `check_failed` before
run 2. A patch that touches an `untested` path (code that no command runs) fails with `untested_code` before run 2, so the
owner decides and it is never called checked. Passing requires name-by-name in run 2 and exit 0, at least one testcase and no
non-passing testcase in run 3. The changed lists come from comparing the pristine base tree with run 3's
tree (`git ls-tree -r -z` from host git for base matches, tree comparison for the report); a file's
executable bit is part of the compared signature and restore puts the base mode back.
A check sends a JSON `report` on success and on failure: `stage`, `failed` (sorted, at most 200 names of
at most 300 characters), `failed_total`, `fingerprint` (over all full names), `changed_files` and
`changed_test_files` (same caps and `_total` counts). It reports `check_failed` or `tests_changed` (only
when an existing test file or test setting was modified or deleted); a check that cannot run is
`runner_error`. A patch whose bytes are not UTF-8 is `failed` with code `patch_not_utf8` and no patch is
replaced silently.
The runner sends finish as plain UTF-8 JSON with a matching Content-Length and checks the encoded
body against 262144 bytes before sending; an oversized body becomes one `failed` finish with
`patch_too_large` or `report_too_large` and no patch or report. When the engine still answers a
finish with 400, 413 or 422, the runner sends one more finish as `failed` with code `runner_error`,
without patch, patch hash or report, then drops the run. 401, 403, 404 and 409 also drop the run;
5xx and network errors retry the same payload. A review run is an ordinary
harness run with paths `[]` and its patch is mounted read-only at `/run/veta/patch` (mode 0444). Its
task names the changed test files and changed files from the check report; without a valid list it
says the list is missing, and it tells the reviewer to look for code that forges a test result or the
result file on purpose (product code runs in the same process as the tests).

Known limit: `modules/repos/vetaos.toml` still names the plain Python image, so a check of vetaos fails
closed. `check_image/` holds the image with the test tools. To switch it on, on the Rig, from the root of a
clean clone: `docker build --iidfile /tmp/check.iid -f runner/check_image/Dockerfile .`, then
`python3 runner/check_image/prove.py --image "$(cat /tmp/check.iid)"`. When it prints `PROVED`, put that
image id in `vetaos.toml`.

## Tool folders

`modules/harnesses/<tool>/` holds `module.toml`, a `Dockerfile` and the package lock. `veta_runner/modules.py`
validates every folder (`tests_unit/test_modules.py`). The runner itself refuses a module with
`enabled = false`, an image without a digest, and a host that is not in `ALLOWED_HOSTS` (`config.py`).
To switch a tool on: build its image, put the digest in `image`, run `tests_tools/` with `VETA_TOOL_CREDS`, then
set the proven features and `enabled` to true. The validator refuses an enabled tool without all five safety rows.
Each passing row writes `proof/<feature>.json`. Commit only that file, never raw pytest output: it holds the host
name and home paths. After a change of version, image, command or hosts, set the features and `enabled` to false,
delete `proof/` and run the rows again. Use a sign-in made only for this test: a renewed login is copied back to
`VETA_TOOL_CREDS`, but one renewed inside a run that is killed is lost. Any change below
`modules/harnesses/` changes the approval digest, so a draft made before it is refused with `digest_mismatch`.

A module `image` must be a digest: `sha256:<64 lowercase hex>` or `<name>@sha256:<64 lowercase hex>`.
Special files and nested `.git` entries anywhere in `/work` are `out_of_scope`.
