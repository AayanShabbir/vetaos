# Build from the repository root. Then put the image digest in module.toml:
#   docker build --build-context cli=cli -t veta-claude modules/harnesses/claude
FROM node:24-bookworm-slim@sha256:57701ab7c5e907b8a28c043c4ae5dad66156fc2016bc05602f07d688cf2c0202
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git && rm -rf /var/lib/apt/lists/*
WORKDIR /opt/tool
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
ENV PATH=/opt/tool/node_modules/.bin:$PATH
ENV ENABLE_CLAUDEAI_MCP_SERVERS=false CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1 DISABLE_UPDATES=1
COPY --from=cli --chmod=0755 veta.mjs /opt/veta/veta.mjs
RUN ln -s /opt/veta/veta.mjs /usr/local/bin/veta
USER 10001:10001
WORKDIR /work
# The build stops when the installed tool is not the locked version.
RUN HOME=/tmp claude --version | grep -F "2.1.357"
