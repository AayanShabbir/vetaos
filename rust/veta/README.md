# veta

The `veta` command of a run in Rust: `dispatch`, `wait`, `result`, `stop`, `status`.
Same behaviour as `cli/veta.mjs`; `cli/veta.test.mjs` runs against both:

```
cargo build && VETA_BIN=$PWD/target/debug/veta node --test ../../cli/veta.test.mjs
```

The harness images build this binary in a build stage from `rust:1.98-bookworm` and copy it to
`/opt/veta/veta`; `cli/veta.mjs` stays in the repository as the reference client.

`veta hook before` and `veta hook after` hold the rules of Veta Brief and Veta Proof. Each reads one JSON
object on stdin; the fields are in `src/hook.rs`. Each harness image build runs `veta hook before` once to
check the copied binary starts. Nothing in a run calls them yet (E4 step 3).
