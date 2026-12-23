# veta

The `veta` command of a run in Rust: `dispatch`, `wait`, `result`, `stop`, `status`.
Same behaviour as `cli/veta.mjs`; `cli/veta.test.mjs` runs against both:

```
cargo build && VETA_BIN=$PWD/target/debug/veta node --test ../../cli/veta.test.mjs
```

Not used by any run yet. The tool images still copy `veta.mjs` (E3 step 4 switches them).
