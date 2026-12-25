#!/usr/bin/env bash
# Builds the public site for GitHub Pages into web/.artifacts/pages (ignored by git).
# It uses sample data only and does not touch web/dist, which the desktop app uses.
#   scripts/pages/build.sh [base]     base: the part after the host, default /vetaos/
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
base="${1:-/vetaos/}"
out="$root/web/.artifacts/pages"

if ! [[ "$base" =~ ^/([A-Za-z0-9._-]+/)*$ ]]; then
  echo "error: the base must look like /vetaos/, got: $base" >&2
  exit 2
fi
if [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)" -ne 22 ]; then
  echo "error: Node 22 required" >&2
  exit 2
fi
if [ ! -x "$root/web/node_modules/.bin/vite" ]; then
  echo "error: run npm ci in web/ first" >&2
  exit 2
fi

# Vite can copy VITE_* values into the site. None may come from this machine.
for name in ${!VITE_@}; do unset "$name"; done
export NODE_ENV=production

(cd "$root/web" && node_modules/.bin/vite build --mode pages --base "$base" --outDir "$out" --emptyOutDir --sourcemap false)

# The switch that keeps every /api read inside the page must be in the site.
if ! grep -rqF 'Sample data only: this site has no bridge' "$out/assets" --include='*.js'; then
  echo "error: the sample-only switch is missing from the build" >&2
  exit 1
fi

# GitHub Pages answers an unknown path with 404.html. A copy of the app there makes deep links open.
cp "$out/index.html" "$out/404.html"

"$root/scripts/check-public.sh" "$out"
echo "site: $out (base $base)"
