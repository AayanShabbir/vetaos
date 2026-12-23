# veta

The `veta` command of a run in Rust: `dispatch`, `wait`, `result`, `stop`, `status`.
Same behaviour as `cli/veta.mjs`; `cli/veta.test.mjs` runs against both:

```
cargo build && VETA_BIN=$PWD/target/debug/veta node --test ../../cli/veta.test.mjs
```

Not used by any run yet. The tool images still copy `veta.mjs` (E3 step 4 switches them).

`veta hook before` and `veta hook after` hold the rules of Veta Brief and Veta Proof. Each reads one JSON
object on stdin; the fields are in `src/hook.rs`. Nothing calls them yet (E4 step 3).
