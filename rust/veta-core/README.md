# veta-core

The gateway on `127.0.0.1:7820`. The desktop app talks to it, and only it talks to the engine.

    veta-core CONFIG.toml      see config.example.toml

At start it makes a new token and hands it over through an inherited pipe or socket (`fd = 3`: read one line)
or a file with mode 0600. Every request needs `Authorization: Bearer <token>`, also the WebSocket. There is no
CORS answer: the desktop's main process is the client, and the token never goes to a web page.

Types: `bindings/veta-core.ts`. After a change of `src/wire.rs` or of an answer next door, `cargo test` writes that
file and fails once. Every error is `{ code, say, retry_after_s }`.

## Follow a topic without a gap

1. Open `GET /v1/stream?topics=runs,tools,machines,health,veta` and send `{"last": {"runs": 123}}` within 5 seconds.
   Leave out a topic you have nothing of.
2. You get every frame after 123, then new ones as they come. `seq` grows by exactly 1.
3. On `{"op": "resync"}` read `GET /v1/snapshot/{topic}` and go on. Drop frames with a `seq` up to the snapshot's.
4. When the connection ends, start again at 1 with the last `seq` you have.

`put` and `remove` change the items. `state` says how good they are and comes after them. After `unknown`, forget
every item. `as_of` alone moves without a frame: `GET /v1/health` has the current one.

The gateway reads the engine's lists every `poll_ms`, so `put` can skip a state that was short. `event` does not:
it comes from the engine's own event stream of each request, once and in the order of each run, and changes no
item. The engine writes no event when a run is queued or told to stop, and none here for a run without a request.
Up to 16 requests of the newest 100 are followed at once; the others wait for a place. A snapshot has no `event`:
those before a `resync` are gone.

## Do something

`POST /v1/actions/{name}/prepare` with the input from `ActionInputs`. Show `will` and `target`, then
`POST /v1/actions/{confirm_id}/confirm` before `expires_at`, 2 minutes later. It works once. `target_changed`:
nothing was done, prepare again. `nothing_stopped`: it had ended by itself. `outcome_unknown`: look at the target
before you try again. `GET /v1/audit` lists what happened.

`stop_all` stops exactly the requests it showed, one call each. Those that ended meanwhile are left out; a new one
means `target_changed`. `partly_done` names those that may still run.

On SIGTERM no action begins any more. Those under way end and are answered, for up to 40 seconds.

## The parts next door

Each is a cargo feature that is on by default and has its own section in `config.example.toml`. Without the section it
answers `not_set_up`. A part that fails or is slow says so in its own answer, and the others go on. Heavy work has
threads of its own, four at a time.

| Feature | Address | Notes |
| --- | --- | --- |
| `health` | `GET /v1/health/summary?days=` | 1 to 730 days, 90 without it. |
| | `POST /v1/health/import` | `{ path, replace? }`, the full path. 202, then `put` frames on topic `health`: `checking`, `importing`, `done` or `failed`. The whole file is checked before anything is written. One at a time, at most 30 minutes. |
| `fit` | `GET /v1/fit/body?at=` | Now without it. Body weights come from the Health database; `problem` says why they are missing. |
| | `GET`, `POST /v1/fit/sets`, `PUT`, `DELETE /v1/fit/sets/{id}` | The log of sets, a file with mode 0600. `?limit=` up to 500, `?before=` the `next` of a page. |
| `github` | `GET /v1/github/deck` | Can take a minute. One deck for everyone, given again for 60 seconds. |
| `analyze` | `GET /v1/runs/{id}/autopsy` | For runs of the newest 100 requests. `complete: false`: the request still works. |
| | `GET /v1/tools/{id}/forecast` | From the engine's `/engine/v1/usage/daily`. The limit comes from `[[usage_limits]]`. |
| | `GET /v1/since?topic=&seq=` | What the frames after `seq` changed. `complete: false`: older ones are gone. |
| `veta` | `POST /v1/veta/ask` | `{ text, module?, screen? }`. 202, then `delta` frames on topic `veta`, the last one `done`. Two questions at a time. 503 without a local model. |
| | `POST /v1/veta/ask/{ask_id}/cancel` | Also stops a report that the engine works on for it. |

### What Veta can do

She reads with tools over the same data, and she can prepare `approve_request`, `stop_request`, `stop_branch`,
`stop_all` and `cancel_command`. Then a frame `offer` comes with the whole `Prepared`, and nothing happens until the
owner confirms it at `/v1/actions/{confirm_id}/confirm`. The model never sees that id, no tool confirms, and
`actions::confirm` takes a value that only a request with the token has. What tools find is seen only after the
plan is fixed, so text in a log cannot choose a tool.

A question that needs a report is offered too, as `veta_report` with every term from `[veta.report]`. After the yes the
gateway makes that one request at the engine, checks that the engine kept the terms, and starts it. The goal has room
for 2000 characters, so long evidence is cut there. No yes in 2 minutes is a no.

## The engine's own routes

They keep their paths. `src/proxy.rs` has the list: reads, the event stream of a request, and making a draft.
