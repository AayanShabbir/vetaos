# syntax=docker/dockerfile:1
# Build from the repository root. Then put the image digest in module.toml:
#   docker build -f modules/harnesses/claude/Dockerfile -t veta-claude .
FROM --platform=linux/amd64 rust:1.98-bookworm@sha256:93ce27a88655056a51dbdd8f5f2d7ddc071c7b0070fb288a37b5a285fc83971e AS cli
WORKDIR /src
COPY rust/veta ./veta
RUN cargo build --release --locked --manifest-path veta/Cargo.toml

FROM --platform=linux/amd64 node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/tool
COPY modules/harnesses/claude/package.json modules/harnesses/claude/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
ENV PATH=/opt/tool/node_modules/.bin:$PATH
ENV ENABLE_CLAUDEAI_MCP_SERVERS=false CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 DISABLE_UPDATES=1
COPY --from=cli --chmod=0755 /src/veta/target/release/veta /opt/veta/veta
RUN ln -s /opt/veta/veta /usr/local/bin/veta \
    && printf '%s' '{"goal":"g","done_when":"d","task":"t","account":"fine"}' | veta hook before > /dev/null
USER 10001:10001
WORKDIR /work
# The build stops when the installed tool is not the locked version.
RUN HOME=/tmp claude --version | grep -F "2.1.357"
