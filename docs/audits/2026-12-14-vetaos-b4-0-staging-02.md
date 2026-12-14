# VetaOS D1a staging-02 preflight — PR #66 (sealed, pre-launch)

**Verdict: SEALED clean pre-launch bundle. Zero Electron/benchmark trials.**
Next gate is a separately authorized launch.

Host paths, session identifiers, rig handles, and local filenames are omitted; verdict and evidence are unchanged.

## Identity / launch count

- Local runtime: `Model: deepseek-v4.1-flash` / `Provider: opencode-go`.
- Peer runtime: `model deepseek-v4.1-flash` / `provider opencode-go` (identity gate first, no GPT lane).
- Launch ledger: staging-01 accounted launch #6; this Mac relay plus one new Omarchy engineer peer completed clean staging as #8–#9. Electron/trial launches: **0**.
- Transport: `hermes -p default peer run omarchy/engineer --json`, `replayed:false`; completed `2026-12-14T18:12:44Z` (staged `18:11:00Z`).

## Target / provenance

- PR #66 `AayanShabbir/vetaos`: state `OPEN`, head `c4242c19689b0ef8773e3443bde36098ca0a7faa`, 4/4 CI `SUCCESS` (run 49352182947), unchanged.
- Measured source `1d8e2e6844e09ad333821901c052f6587bc29492`, tree `205aabb272926c19ce9e2583f94f34cdc364a084`; docs-only head `c4242c19689b0ef8773e3443bde36098ca0a7faa`, tree `4700ef5a4ac570b79cf0241495bb31029721beb1`; delta = 4 files under `docs/audits/`.
- Retained clean checkout on rig at `~/veta-d1a-c4242c1/batch04-02-source/` (detached at source commit, porcelain empty).

## Rig readiness (read-only before staging)

- HDMI-A-1 present, not disabled, `dpmsStatus:true`, focused; single monitor; no monitor/session change.
- Wayland `wayland-1`; session `Remote=no Type=wayland Active=yes State=active LockedHint=no`; `hyprlock` not running.
- No competing launcher/Electron/trial process; no prior run lock.
- Staged Electron `~/veta-rig-prep/electron-44.10.2/dist/electron` executable, never executed; sha256 `8a411f05cbc67ce8bc9a9ffaf9840c81cba28d6ea0565ebd507419dad6cbc5fe`, 229031240 B.
- GPU NVIDIA GeForce GTX 1660, driver 615.78.08; 300G available on `/home`.
- Protected state confirmed unchanged: corrected-01, batch04-01, repo.

## Measured-code identity

- `adapter/main.cjs` unchanged: `248b960e909cbed23bab650869b482e9d4aa5bfd49f85fd3a7f43d155e30c93a`.
- Fresh isolated build at `1d8e2e6…` (`npm ci` rc 0, `npm run build` rc 0): 132 regular dist files, 0 symlinks/extras, bytewise-sorted raw dist-relative paths, lowercase SHA + two spaces + path + LF. List SHA-256 `326ed4c66552b32d2d18e1102511f9f5fec09b99aef7f5fe4edbdba1a3cb1daa` = `dist.sha256` (13383 B).
- Original pins fail statically for this target (old ROOT/LEAN_DIST/git path/commit/tree vs new values); no aggregate prior digest literal existed in the two rebound files.

## Minimal relocation (only two files, fresh copies)

Relocation was limited to two freshly copied files (`launch.sh`, `adapter/run-trials.cjs`):
- Path assertions and comments moved from the prior run layout to `~/veta-d1a-c4242c1/batch04-02/` and its retained source checkout; git commit/tree pins moved to `1d8e2e68…` / `205aabb2…`.
- Substitution counts were asserted; the inverse substitution is byte-identical.
- No logic, guards, geometry, visual assets, cold launches, metrics, origin, collectors or thresholds changed.
- New hashes: `launch.sh 3f900e3e9cd3b76045ef15d29a100da061e92c82d1c6eb3ce0560a50e56dbafd`; `adapter/run-trials.cjs 5b270cbc35866131947dc08a83eca8c08703857d46aa4db7adbfef1c0cb122ec`.
- Zero stale prior refs, zero symlinks, zero escaping/colliding paths.
- `bash -n` rc 0; `node --check` rc 0 (all adapter `.cjs`); launch.sh executable; git pin tests against retained checkout rc 0 (HEAD and `HEAD^{tree}`); `preflight.cjs` included at `adapter/preflight.cjs` (source hash `aac9fdd3…1324d`) and never executed; cleanup/finally, five cold profiles and session isolation intact.

## Sealed manifest (read-only, frozen once)

`MANIFEST.sha256` (12 sealed inputs, canonical lowercase sha256sum format, sorted):
```
921383f367a1a7748822abb22d201b463d5e2071cb044b0c1885d448ebcecf2e  PREFLIGHT.json
d00e085d2ebfed6453280b9944fb908a23f883ff3f4329dbbe224686813cd34a  RELEASE.txt
72a0b621e46ae1ad96b6079dfc8d190e20765d48b196b7bcf5de9c95f5f821e1  adapter/guards.cjs
b67effc4d778418a770bc1774ade8ca8695e0d1c64d904cfc8c17d9a4dcb80e9  adapter/layout.cjs
248b960e909cbed23bab650869b482e9d4aa5bfd49f85fd3a7f43d155e30c93a  adapter/main.cjs
aac9fdd3e9aa4723913d7d72c506d34e09eafd13427dc48da97605373481324d  adapter/preflight.cjs
c61ba7192e3ea8b7be8527b1b2d318c7682178347959819e5c52248923e7d0b6  adapter/preload.cjs
5b270cbc35866131947dc08a83eca8c08703857d46aa4db7adbfef1c0cb122ec  adapter/run-trials.cjs
a6ed73cb9594cd6f858b027dea84deab0a5e081449a6b512e71a7d91f5267f93  adapter/selftest.cjs
a2eee92e174c76582d979c716f15afd691f5e6117100695bba9ff82f36c63a98  adapter/workload.cjs
326ed4c66552b32d2d18e1102511f9f5fec09b99aef7f5fe4edbdba1a3cb1daa  dist.sha256
3f900e3e9cd3b76045ef15d29a100da061e92c82d1c6eb3ce0560a50e56dbafd  launch.sh
```
- Manifest file SHA-256 = rederived `ec833226a1d7a7c4e01d00357202f1f8e70cd8046125f46d4509b5d28d0f6c98` (match true, 1003 B).
- `(cd batch04-02 && sha256sum -c MANIFEST.sha256)` rc 0, 12 OK; `(cd dist && sha256sum -c ../dist.sha256)` rc 0, 132 OK.
- Sealed inputs read-only (`0444`, launch.sh `0555`, dirs `0555`); no changes after seal.
- Fresh empty output dirs `profiles/ records/ logs/ state/ raw/ evidence/c5/` are `0755`, outside the manifest; zero trial state; `.build-tmp` removed.

## Future launch (recorded only, not run)

- Command: `cd ~/veta-d1a-c4242c1/batch04-02 && ./launch.sh 2>&1 | tee -a logs/00-launch-$(date -u +%Y%m%dT%H%M%SZ).log; echo "EXIT_RC=${PIPESTATUS[0]}" | tee -a logs/00-launch-*.log`
- Pre-Electron checks: ROOT/cwd, `node adapter/preflight.cjs` readiness (awake/unlocked; exits 3 otherwise), git HEAD/tree pins, staged Electron SHA, then `node adapter/run-trials.cjs` which re-runs readiness before spawning Electron.
- Transport limit: terminal foreground cap 600 s; series ~85 min. Long-run method: start `./launch.sh` as a tracked process under the peer runtime (`background=true, notify=true`), keep the same peer turn following its handle (`process_manage` wait) to exit; no nohup/`&`/setsid/shell-wrapped/detached agent, no second dispatch. Not executed.

## Failures / uncertainties

- No blocking errors. Peer reported self-corrected transient Python check error: `AttributeError: 'os.stat_result' object has no attribute 'is_symlink'` (rerun with `stat.S_ISLNK` gave 0 symlinks); non-fatal `datetime.utcnow()` deprecation warning for timestamp text.
- Not independently re-read from Mac: all rig values are the single peer self-report plus its raw JSON receipt saved locally. No renderer/FP/RAM/visual gate ran; preflight.cjs was not executed. Launch remains separately gated.
