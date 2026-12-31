#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

# tests/interaction/mac/run.sh exports PLAYWRIGHT_CORE=~/.hermes/cache/scratch/macpw/node_modules/playwright-core
# Ensure that scratch link resolves to web/node_modules/playwright-core without modifying tests/interaction/mac/run.sh.
MACPW_PW="$HOME/.hermes/cache/scratch/macpw/node_modules/playwright-core"
WEB_PW="$REPO_ROOT/web/node_modules/playwright-core"
if [ ! -e "$MACPW_PW" ] && [ -d "$WEB_PW" ]; then
  mkdir -p "$(dirname "$MACPW_PW")"
  ln -sfn "$WEB_PW" "$MACPW_PW"
fi

OUT_DIR="${1:-$REPO_ROOT/web/.artifacts/headed}"
JOURNEY="${2:-$REPO_ROOT/tests/interaction/journeys/p1-shell.json}"
VIEWPORTS="${3:-1440x900}"

exec bash "$REPO_ROOT/tests/interaction/mac/run.sh" "$REPO_ROOT" "$OUT_DIR" "$JOURNEY" "$VIEWPORTS"
