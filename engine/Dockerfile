# syntax=docker/dockerfile:1
# Build from the repository root, because the engine reads modules/:
#   docker build -f engine/Dockerfile .
FROM python:3.11-slim as base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PYTHONPATH=/app \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# System dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    git \
    && rm -rf /var/lib/apt/lists/*

# Install python dependencies
COPY engine/pyproject.toml engine/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

# Copy source
COPY engine/ ./

# Non-root user for security
RUN mkdir -p /app/data && useradd -m -u 1000 veta && chown -R veta:veta /app

# Roles and repo settings, owned by root: the engine reads them and cannot change them
COPY modules/ /opt/veta/modules/
ENV VETA_MODULES_DIR=/opt/veta/modules

USER veta

EXPOSE 8000

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -f http://localhost:8000/health/ready || exit 1

CMD ["uvicorn", "veta_engine.api:app", "--host", "0.0.0.0", "--port", "8000"]
