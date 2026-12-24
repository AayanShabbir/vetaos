# syntax=docker/dockerfile:1
# The check container of this repository: every test tool, no source, no network at run time.
# Build from the repository root:
#   docker build -f runner/check_image/Dockerfile .
FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS web
WORKDIR /deps
COPY web/package.json web/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund

FROM python:3.11-slim-bookworm@sha256:239247b4474bd06f64928957080b8b3f0e6b889288c1d1c9cbe77ad489628254
# shortcut: Debian packages are not version-locked, the image id is the lock; use snapshot.debian.org if rebuilds must match.
RUN apt-get update \
    && apt-get install -y --no-install-recommends git postgresql \
    && rm -rf /var/lib/apt/lists/* \
    && test -x /usr/lib/postgresql/15/bin/initdb
COPY runner/check_image/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir --require-hashes -r /tmp/requirements.txt && rm /tmp/requirements.txt
COPY --from=web /usr/local/bin/node /usr/local/bin/node
# At the root, Node finds it from /work/web without a link inside the checkout.
COPY --from=web /deps/node_modules /node_modules
# initdb needs a name for the user id that the runner uses.
RUN useradd --uid 10001 --no-create-home --home-dir /home/agent agent \
    && mkdir -p /opt/veta \
    && python -c "print('# CI Vault Fixture\n' + 'frozen-mirror-fixture\n' * 20)" > /opt/veta/vetaos-design-system.md
ENV PATH=/node_modules/.bin:/usr/local/bin:/usr/bin:/bin \
    PG_BIN=/usr/lib/postgresql/15/bin \
    VETA_VAULT_DESIGN_DOC=/opt/veta/vetaos-design-system.md \
    PYTHONDONTWRITEBYTECODE=1
USER 10001:10001
