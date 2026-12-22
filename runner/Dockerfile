FROM python:3.12-slim-bookworm

RUN apt-get update \
    && apt-get install -y --no-install-recommends git docker.io \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY veta_runner /app/veta_runner
COPY proxy /app/proxy

ENTRYPOINT ["python", "-m", "veta_runner"]
