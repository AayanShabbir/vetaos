# veta-proxy

The proxy of one run in Rust: `CONNECT` to listed hosts on port 443, and the engine's `/agent/v1/` routes.
Same rules and environment names as `runner/proxy/proxy.py`; `runner/tests_unit/test_d3_proxy.py` runs against both:

```
cargo build && VETA_PROXY_BIN=$PWD/target/debug/veta-proxy pytest ../../runner/tests_unit/test_d3_proxy.py
```

One difference: a name is reached over its public IPv4 addresses only, as in `veta-webgate`, whose
address list it shares.

Not used by any run yet. The runner still starts `proxy.py` (E3 step 4 switches it). A tunnel to a real
public host has no automated test here or in Python: E3 step 3 adds it on the Rig.
