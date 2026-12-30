# veta-proxy

The proxy of one run in Rust: `CONNECT` to listed hosts on port 443, and the engine's `/agent/v1/` routes.
Same rules and environment names as `runner/proxy/proxy.py`; `runner/tests_unit/test_d3_proxy.py` runs against both:

```
cargo build && VETA_PROXY_BIN=$PWD/target/debug/veta-proxy pytest ../../runner/tests_unit/test_d3_proxy.py
```

One difference: a name is reached over its public IPv4 addresses only, as in `veta-webgate`, whose
address list it shares.

The runner starts this binary in the per-run proxy container from the image built by
`runner/proxy/Dockerfile` (tag `veta-proxy:local`). `runner/proxy/proxy.py` stays in the repository as the
reference guard. `runner/tests/test_proxy_docker.py` checks a tunnel to a listed public host and a 403 for
an unlisted one; it skips only when the host has no public internet.
