# VetaOS

VetaOS is a local-first dual-surface desktop web interface pairing **6 stations** (Life, School, Fitness, Money, Knowledge, Settings) with the **Engine** (Overview, Plan, Pipelines, Approval, Topology, Stream, Fleet, GitHub, System), plus **Brief**, **Inbox** and **Veta** in the dock, and the command line. Every screen wears one skin, cold steel and ice on near-black: see `DESIGN-SYSTEM.md`.

The production frontend is **React 19 + TypeScript + Vite** under `web/`, served by `web/server/serve.mjs` and paired with the read-only Python Savant snapshot bridge (`server.py`).

---

## Quick Start (Production Loopback)

1. Build the React frontend once (or after `web/src/` edits):

```sh
cd web && npm ci && npm run build
```

2. From the repository root, start both the Python API bridge (`127.0.0.1:8474`) and the Node production host (`127.0.0.1:4173`):

```sh
./start.sh
```

3. Open:
   - App: `http://127.0.0.1:4173/`
   - Component Gallery: `http://127.0.0.1:4173/gallery`

### Manual Split Launch

Run each process in its own terminal if you need independent restarts:

```sh
# Terminal 1: Python Savant snapshot bridge (127.0.0.1:8474)
python3 server.py --host 127.0.0.1 --port 8474

# Terminal 2: Production Node static + SPA + /api proxy server (127.0.0.1:4173)
cd web && npm run serve
```

- `npm run serve` starts the Node server alone. Without `server.py` running on `127.0.0.1:8474`, static routes and the UI still load, while `/api/*` requests return `502 Bad Gateway` JSON errors.
- `./start.sh` requires **Python >= 3.10** and **Node 22** in `PATH`, and `web/dist/index.html` already built. It refuses to start if ports `8474` or `4173` (or `VETA_WEB_PORT`) are already in use.

### Configuration & Troubleshooting

- `VETA_WEB_HOST`: Loopback bind host for `serve.mjs` and `./start.sh` (default `127.0.0.1`; allowed: `127.0.0.1`, `::1`, `localhost`). **Loopback-only — do not deploy publicly.**
- `VETA_WEB_PORT`: Bind port for `serve.mjs` and `./start.sh` (default `4173`; `8474` is reserved for `server.py` and rejected).
- **Health check:** `curl -s http://127.0.0.1:4173/api/health` returns `{"status":"ok","read_only":true}`.
- **`502` on `/api/*`:** `server.py` is not running or unreachable on `127.0.0.1:8474`.
- **`504` on `/api/*`:** Upstream bridge exceeded the 12-second request deadline.

---

## Development & Verification

Frontend gates (`web/`):

```sh
cd web
npm run typecheck
npm run lint
npm test
npm run build
npm run gen:tokens:check
npm run check:src
```

Backend Python test suite (CI-equivalent with temporary vault doc fixture):

```sh
FIXTURE=$(mktemp)
python3 -c 'import pathlib,sys; pathlib.Path(sys.argv[1]).write_text("# CI Vault Fixture\n" + "frozen-mirror-fixture\n" * 20, encoding="utf-8")' "$FIXTURE"
env -u PYTHONPATH VETA_VAULT_DESIGN_DOC="$FIXTURE" uv run -q --with pytest python -m pytest -q tests/
rm -f "$FIXTURE"
```

### Legacy Vanilla Tests (`archive/pre-react`)

The pre-React vanilla HTML/CSS/JS app is preserved at tag `archive/pre-react`. The legacy `.cjs` tests (`tests/test_charts.cjs`, `tests/test_orb_status.cjs`, `tests/test_school_quicklook.cjs`, `tests/test_v4_pipeline_pointer.cjs`) and `tests/run_v4_capture.py` target that archived layout; run them from a detached worktree at `archive/pre-react` rather than the post-R6 checkout.

### Rollback to Pre-React Baseline

To inspect or roll back to the pre-R6 vanilla baseline:

```sh
git worktree add /tmp/vetaos-pre-react archive/pre-react
```

Revert the R6 merge commit on `main` via a reviewed PR if a full repository rollback is required; never force-move `archive/pre-react`.

---

## Repository Layout & Retained Compatibility Fixtures

```text
.
├── start.sh                     # Production launcher (starts server.py + web/server/serve.mjs)
├── server.py                    # Read-only loopback Savant snapshot bridge (API-only supported usage)
├── web/                         # React 19 + TypeScript + Vite application & production host
│   ├── server/serve.mjs         # Hardened Node 22 static + SPA + /api proxy server
│   ├── scripts/                 # Token generator, reachability checker (check:src), render/parity tools
│   └── src/                     # Application source and Vitest suites
├── tokens.json                  # Canonical W3C/DTCG tokens
├── DESIGN-SYSTEM.md             # Design system specification (historical v7 paths refer to archive/pre-react)
├── PROVENANCE.md                # Asset provenance and license inventory
├── LICENSES/                    # Third-party notices
└── tests/                       # Python security, design system, gallery, shell, and hygiene suites
```

- **Protected files (CI-enforced, never edit):** `server.py`, `web/public/js/earth.js`, `tests/test_bridge_host_static_security.py`, `tests/test_capture_security.py`.
- `server.py` is API-only (`/api/*`); the production UI is served by `web/server/serve.mjs`.
- Zero `innerHTML` / `outerHTML` / `insertAdjacentHTML` / `dangerouslySetInnerHTML` / `!important` / external HTTP(S) URLs in `web/src` and `web/index.html` (CI-enforced).

Legacy root app removed 2026-12-02 (see PR).
