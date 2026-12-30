#!/usr/bin/env bash
# Build the engine image the way docker-compose.yml does, start it with Postgres and use a request route.
# Needs Docker. Uses its own network and names, publishes no port and removes what it started.
set -euo pipefail
cd "$(dirname "$0")/.."

name="veta-image-smoke-$$"
image="$name-veta-engine"
planted=("smoke-planted-$$.pem" "../modules/harnesses/smoke-planted-$$.key")
token=$(python3 -c 'import secrets; print(secrets.token_hex(16))')

cleanup() {
  status=$?
  rm -f "${planted[@]}"
  if [ "$status" -ne 0 ]; then docker logs "$name-engine" 2>&1 | tail -40 || true; fi
  docker rm -f "$name-engine" "$name-pg" >/dev/null 2>&1 || true
  docker network rm "$name" >/dev/null 2>&1 || true
  docker image rm "$image" >/dev/null 2>&1 || true
  exit "$status"
}
trap cleanup EXIT

# Untracked secrets in the checkout must stay out of the image.
touch "${planted[@]}"
docker compose -p "$name" -f docker-compose.yml build veta-engine
docker network create "$name" >/dev/null
docker run -d --name "$name-pg" --network "$name" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-alpine >/dev/null
for _ in $(seq 60); do
  docker exec "$name-pg" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1 && break
  sleep 1
done

export VETA_ENGINE_SESSIONS="[{\"token\":\"$token\",\"principal_id\":\"smoke\",\"role\":\"engineer\",\"allowed_workspaces\":[\"default\"],\"expires_at\":4102444800}]"
docker run -d --name "$name-engine" --network "$name" --cap-drop ALL --security-opt no-new-privileges \
  -e VETA_ENGINE_DSN="postgresql://postgres@$name-pg:5432/postgres" -e VETA_ENGINE_SESSIONS "$image" >/dev/null

ready=0
for _ in $(seq 60); do
  if docker exec "$name-engine" curl -fsS http://localhost:8000/health/ready 2>/dev/null; then ready=1; break; fi
  if [ "$(docker inspect -f '{{.State.Running}}' "$name-engine")" != true ]; then break; fi
  sleep 1
done
echo
[ "$ready" = 1 ] || { echo "FAIL: the image did not become ready"; exit 1; }

call() { docker exec "$name-engine" curl -fsS -H "X-Session-Token: $token" -H "X-Workspace-Id: default" "$@"; }

# Creating a request reads roles.toml and modules/repos/vetaos.toml inside the image.
# The tools in the repository may all be switched off, so one is switched on here, in this container only.
docker exec --user 0 "$name-engine" sh -c 'sed -i "s/^enabled = false/enabled = true/" "$VETA_MODULES_DIR/harnesses/claude/module.toml"'
call -H 'Content-Type: application/json' http://localhost:8000/engine/v1/requests -d '{
  "goal": "smoke", "kind": "report", "repo": "vetaos", "base_sha": "0000000000000000000000000000000000000000",
  "lead_harness": "claude", "harnesses": ["claude"], "paths": ["docs/"], "max_runs": 1, "max_minutes": 5}' >/dev/null
call http://localhost:8000/engine/v1/requests | grep -q '"goal":"smoke"' || { echo "FAIL: the request is not listed"; exit 1; }
# The engine user may read modules/ but not change them: the approval digest covers them.
docker exec "$name-engine" sh -c 'test -r "$VETA_MODULES_DIR/harnesses/roles.toml" && ! touch "$VETA_MODULES_DIR/x" 2>/dev/null' ||
  { echo "FAIL: modules/ is missing or writable"; exit 1; }
# roles.toml must turn up too, so a search that did not run cannot pass.
found=$(docker run --rm --user 0 --entrypoint find "$image" / -xdev -name 'smoke-planted-*' -o -xdev -name roles.toml)
case "$found" in
  *smoke-planted-*) echo "FAIL: a key file from the checkout is in the image"; exit 1 ;;
  */roles.toml*) ;;
  *) echo "FAIL: the image was not searched"; exit 1 ;;
esac
echo "PASS: the image starts with Postgres, reads modules/ and lists a request"
