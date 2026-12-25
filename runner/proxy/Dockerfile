# syntax=docker/dockerfile:1
# Build from the repository root. The runner starts this image as veta-proxy:local (PROXY_IMAGE in
# runner/veta_runner/lifecycle.py):
#   docker build -f runner/proxy/Dockerfile -t veta-proxy:local .
FROM --platform=linux/amd64 rust:1.98-bookworm@sha256:93ce27a88655056a51dbdd8f5f2d7ddc071c7b0070fb288a37b5a285fc83971e AS build
RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential cmake \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /src
COPY rust/veta-proxy ./veta-proxy
COPY rust/veta-webgate/src/address.rs ./veta-webgate/src/address.rs
RUN cargo build --release --locked --manifest-path veta-proxy/Cargo.toml

FROM --platform=linux/amd64 python:3.12-slim-bookworm@sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2
COPY --from=build /src/veta-proxy/target/release/veta-proxy /usr/local/bin/veta-proxy
USER 10001:10001
ENTRYPOINT ["/usr/local/bin/veta-proxy"]
