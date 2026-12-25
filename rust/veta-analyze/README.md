# veta-analyze

Turns run data into answers with plain rules. No model, no network, no clock, no files.

    veta-analyze COMMAND < input.json > answer.json

| Command | Input |
|---|---|
| `autopsy` | `{run, events}`: a `RequestRun` and `RequestEvent`s of `web/src/requests/requestContract.ts`. `run.request_state` is optional and helps to say who stopped a run |
| `fingerprint` | the answer of `autopsy` |
| `critical-path` | `{tasks: [{task_key, predecessors, minutes}]}`. `cycles` has one circle for each group of tasks that wait for each other, `cycle_groups` all their tasks |
| `forecast` | `{samples: [{at, used}], limit, reset}`: `used` counts up since the last reset |
| `cost-per-accepted` | `{requests}` as the engine gives them, with `usage`, or `{runs: [{request_id, accepted, started, run}]}`. `started` is false when no runner took the run |
| `since` | `{last_seen, events, requests}`: a time, the `after` of a stream or null; `requests` is optional |
| `risk` | `{changed_files, protected, changed_lines, reviews: [{reviewer, verdict}], new_dependencies, test_touched}` |
| `blast` | `{edges: [{caller, callee, caller_is_test}], changed}` |
| `waterfall` | `{events, lanes, width}`: `lanes` are run ids, none means all |

`tests/golden` has an input and its answer for each. Null means unknown, never 0.
Exit: 0 ok, 1 system error, 2 wrong use, 3 bad input. An error never quotes the input.

From Rust or a WebAssembly wrapper, call the functions, or `answer(command, json)`.
Speed: `cargo run --release --locked --example speed`.

## Browser build

`scripts/build-wasm.sh` in the root builds it with the feature `wasm` and the profile `web` (small, not fastest).
It exports `answer(command, json)` and the class `Events`. That class holds an `EventList`: events go in once, in
pieces, a repeated `run_id` and `seq` is dropped, and `autopsy`, `since` and `waterfall` are then asked without
sending the events again. The app calls it through `web/src/wasm`, and `/lab/wasm` shows every function.
