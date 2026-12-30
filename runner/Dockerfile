# syntax=docker/dockerfile:1
# Build from the repository root (the build context is runner/):
#   docker build -t veta-runner:ci runner
FROM --platform=linux/amd64 python:3.12-slim-bookworm@sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2

RUN apt-get update \
    && apt-get install -y --no-install-recommends git docker.io \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY veta_runner /app/veta_runner

ENTRYPOINT ["python", "-m", "veta_runner"]
