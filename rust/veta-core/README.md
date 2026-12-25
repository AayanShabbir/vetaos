# veta-core

The gateway on `127.0.0.1:7820`. The desktop app talks to it, and only it talks to the engine.

    veta-core CONFIG.toml      see config.example.toml

At start it makes a new token and hands it over through an inherited pipe or socket (`fd = 3`: read one line)
or a file with mode 0600. Every request needs `Authorization: Bearer <token>`, also the WebSocket. There is no
CORS answer: the desktop's main process is the client, and the token never goes to a web page.

Types: `bindings/veta-core.ts`. After a change of `src/wire.rs`, `cargo test` writes that file and fails once.
Every error is `{ code, say, retry_after_s }`.

## Follow a topic without a gap

1. Open `GET /v1/stream?topics=runs,tools,machines` and send `{"last": {"runs": 123}}` within 5 seconds.
   Leave out a topic you have nothing of.
2. You get every frame after 123, then new ones as they come. `seq` grows by exactly 1.
3. On `{"op": "resync"}` read `GET /v1/snapshot/{topic}` and go on. Drop frames with a `seq` up to the snapshot's.
4. When the connection ends, start again at 1 with the last `seq` you have.

`put` and `remove` change the items. `state` says how good they are and comes after them. After `unknown`, forget
every item. `as_of` alone moves without a frame: `GET /v1/health` has the current one. The gateway reads the
engine every `poll_ms`, so two changes of one run within that time arrive as one.

## Do something

`POST /v1/actions/{name}/prepare` with the input from `ActionInputs`. Show `will` and `target`, then
`POST /v1/actions/{confirm_id}/confirm` within 2 minutes. It works once. `target_changed`: nothing was done,
prepare again. `outcome_unknown`: look at the target before you try again. `GET /v1/audit` lists what happened.

## The engine's own routes

They keep their paths. `src/proxy.rs` has the list: reads, the event stream of a request, and making a draft.
