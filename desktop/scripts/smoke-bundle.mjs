import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const DESKTOP_ROOT = path.resolve(path.dirname(__filename), '..');
const REPO_ROOT = path.resolve(DESKTOP_ROOT, '..');
const MANIFEST_NAME = 'bundle-manifest.json';

export function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024);
    let bytes = 0;
    while ((bytes = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(buf.subarray(0, bytes));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function listAppAssets(bundleRoot) {
  const appRoot = path.join(bundleRoot, 'resources', 'app');
  const files = [];
  const walk = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) files.push(path.relative(bundleRoot, full).split(path.sep).join('/'));
      else throw new Error(`Unsupported app asset type: ${path.relative(bundleRoot, full)}`);
    }
  };
  walk(appRoot);
  return files;
}

export function writeManifest(bundleRoot) {
  const files = {};
  for (const rel of listAppAssets(bundleRoot)) files[rel] = sha256File(path.join(bundleRoot, rel));
  const manifest = { files };
  fs.writeFileSync(path.join(bundleRoot, MANIFEST_NAME), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

export function verifyManifest(bundleRoot, manifestArg = null) {
  const manifest =
    manifestArg ?? JSON.parse(fs.readFileSync(path.join(bundleRoot, MANIFEST_NAME), 'utf8'));
  const entries = Object.entries(manifest.files ?? {});
  if (entries.length === 0) throw new Error('Bundle manifest has no app assets');
  const realRoot = path.resolve(bundleRoot);
  for (const [rel, expected] of entries) {
    if (
      typeof rel !== 'string' ||
      rel === '' ||
      path.isAbsolute(rel) ||
      rel.split('/').includes('..')
    ) {
      throw new Error(`Invalid manifest path: ${rel}`);
    }
    const full = path.resolve(realRoot, rel);
    if (!isUnder(full, realRoot) || full === realRoot) {
      throw new Error(`Invalid manifest path: ${rel}`);
    }
    let stat = null;
    try {
      stat = fs.statSync(full);
    } catch {
      stat = null;
    }
    if (!stat || !stat.isFile()) {
      const error = new Error(`P9A_ASSET_MISSING ${rel}`);
      error.code = 'P9A_ASSET_MISSING';
      error.rel = rel;
      throw error;
    }
    if (sha256File(full) !== expected) {
      const error = new Error(`P9A_ASSET_MISMATCH ${rel}`);
      error.code = 'P9A_ASSET_MISMATCH';
      error.rel = rel;
      throw error;
    }
  }
  return { verified: entries.length, missing: 0 };
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed (status=${result.status ?? 'signal'} signal=${result.signal ?? 'none'})`);
  }
  return result;
}

function isUnder(target, root) {
  return target === root || target.startsWith(`${root}${path.sep}`);
}

function buildChildEnv(userDataDir) {
  const env = { PATH: '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin' };
  const keep = [
    'HOME',
    'USER',
    'LOGNAME',
    'LANG',
    'LC_ALL',
    'LC_CTYPE',
    'TZ',
    'DISPLAY',
    'WAYLAND_DISPLAY',
    'XDG_RUNTIME_DIR',
    'DBUS_SESSION_BUS_ADDRESS',
    'XAUTHORITY',
  ];
  for (const key of keep) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  env.VETAOS_USER_DATA_DIR = userDataDir;
  env.VETAOS_SMOKE_MODE = 'bundle';
  for (const [key, value] of Object.entries(env)) {
    if (String(value).includes(REPO_ROOT)) {
      throw new Error(`Repo path leaked into extracted app env: ${key}`);
    }
  }
  return env;
}

function resolveLoadedPath(rawUrl, staticOrigin, distDir) {
  const url = new URL(rawUrl);
  if (url.protocol === 'file:') return fileURLToPath(url);
  if (url.origin === staticOrigin) {
    const pathname = decodeURIComponent(url.pathname);
    const rel = pathname === '/' ? '/index.html' : pathname;
    const full = path.resolve(distDir, `.${rel}`);
    if (!isUnder(full, distDir)) throw new Error(`Loaded URL escapes extracted dist: ${rawUrl}`);
    return full;
  }
  throw new Error(`Loaded URL outside extracted app: ${rawUrl}`);
}

function normalizeState(label) {
  if (!label) return 'unknown';
  if (/Unavailable/i.test(label)) return 'unavailable';
  if (/Cached/i.test(label)) return 'cached';
  if (/denied/i.test(label)) return 'denied';
  if (/\bLive\b/i.test(label)) return 'live';
  if (/Checking/i.test(label)) return 'loading';
  if (/Simulated preview|Ready to read/i.test(label)) return 'preview';
  return 'unknown';
}

function main() {
  let tempRoot = null;
  try {
    run('npm', ['--prefix', path.join(REPO_ROOT, 'web'), 'run', 'build'], { cwd: REPO_ROOT });
    const builtIndex = path.join(REPO_ROOT, 'web', 'dist', 'index.html');
    if (!fs.existsSync(builtIndex)) throw new Error(`Web build missing: ${builtIndex}`);

    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-p9a-'));
    const realTemp = fs.realpathSync(tempRoot);
    const realRepo = fs.realpathSync(REPO_ROOT);
    if (isUnder(realTemp, realRepo)) throw new Error(`Temp dir is inside checkout: ${realTemp}`);

    const envBin = process.env.VETAOS_ELECTRON_BIN;
    const runtimeDir = envBin
      ? path.dirname(path.resolve(envBin))
      : path.join(DESKTOP_ROOT, 'node_modules', 'electron', 'dist');
    const binaryName = envBin ? path.basename(path.resolve(envBin)) : 'electron';
    if (!fs.existsSync(path.join(runtimeDir, binaryName)) || !fs.existsSync(path.join(runtimeDir, 'resources'))) {
      throw new Error(`Electron runtime dist not found: ${runtimeDir}`);
    }

    const stageDir = path.join(tempRoot, 'bundle');
    fs.mkdirSync(stageDir);
    run('cp', ['-a', `${runtimeDir}/.`, stageDir]);

    const appDir = path.join(stageDir, 'resources', 'app');
    fs.mkdirSync(path.join(appDir, 'desktop'), { recursive: true });
    fs.cpSync(path.join(DESKTOP_ROOT, 'src'), path.join(appDir, 'desktop', 'src'), { recursive: true });
    fs.mkdirSync(path.join(appDir, 'web'), { recursive: true });
    fs.cpSync(path.join(REPO_ROOT, 'web', 'dist'), path.join(appDir, 'web', 'dist'), { recursive: true });
    const desktopPkg = JSON.parse(fs.readFileSync(path.join(DESKTOP_ROOT, 'package.json'), 'utf8'));
    const bundlePkg = {
      name: desktopPkg.name,
      private: true,
      version: desktopPkg.version,
      type: desktopPkg.type,
      main: 'desktop/src/main.mjs',
    };
    fs.writeFileSync(path.join(appDir, 'package.json'), `${JSON.stringify(bundlePkg, null, 2)}\n`);

    const manifest = writeManifest(stageDir);
    const fileCount = Object.keys(manifest.files).length;
    const tarPath = path.join(tempRoot, 'vetaos-bundle.tar');
    run('tar', ['-cf', tarPath, '-C', stageDir, '.']);
    const tarSha = sha256File(tarPath);
    console.log(`P9A_BUNDLE path=${tarPath} files=${fileCount} sha256=${tarSha}`);

    const extractDir = path.join(tempRoot, 'extract');
    fs.mkdirSync(extractDir);
    run('tar', ['-xf', tarPath, '-C', extractDir]);

    const removeRel = process.env.SMOKE_REMOVE_ASSET || '';
    if (removeRel) {
      const target = path.resolve(extractDir, removeRel);
      if (!isUnder(target, extractDir) || target === extractDir) {
        throw new Error(`SMOKE_REMOVE_ASSET must stay inside extracted bundle: ${removeRel}`);
      }
      fs.rmSync(target, { force: true });
    }

    const assets = verifyManifest(extractDir, manifest);

    const extractedBinary = path.join(extractDir, binaryName);
    const args = [];
    if (process.platform === 'linux') {
      if (process.env.VETAOS_ELECTRON_HEADLESS === '1') {
        args.push('--ozone-platform=headless', '--enable-unsafe-swiftshader');
      } else if (process.env.WAYLAND_DISPLAY) {
        args.push('--ozone-platform=wayland');
      }
    }
    const userDataDir = path.join(tempRoot, 'userdata');
    fs.mkdirSync(userDataDir);
    const childEnv = buildChildEnv(userDataDir);
    const child = spawnSync(extractedBinary, args, {
      cwd: '/',
      env: childEnv,
      encoding: 'utf8',
      timeout: 90000,
      maxBuffer: 16 * 1024 * 1024,
    });
    if (child.error) throw child.error;
    const smokeLine = (child.stdout || '')
      .split('\n')
      .find((line) => line.startsWith('VETAOS_BUNDLE_SMOKE_JSON '));
    if (!smokeLine) {
      throw new Error(
        `No bundle smoke JSON (exit=${child.status} signal=${child.signal}); stderr=${(child.stderr || '').slice(-4000)}`,
      );
    }
    if (child.status !== 0) {
      throw new Error(`Extracted app exited ${child.status}; stderr=${(child.stderr || '').slice(-4000)}`);
    }
    const result = JSON.parse(smokeLine.slice('VETAOS_BUNDLE_SMOKE_JSON '.length));
    if (result.cwd !== '/') throw new Error(`Extracted app cwd must be /: ${result.cwd}`);

    const realExtract = fs.realpathSync(extractDir);
    const appPathReal = fs.realpathSync(result.appPath);
    const distDirReal = fs.realpathSync(result.distDir);
    const preloadReal = fs.realpathSync(result.preloadPath);
    if (!isUnder(appPathReal, realExtract)) throw new Error(`app.getAppPath() outside extracted dir: ${appPathReal}`);
    if (!isUnder(distDirReal, realExtract)) throw new Error(`Static dist outside extracted dir: ${distDirReal}`);
    if (!isUnder(preloadReal, realExtract)) throw new Error(`Preload outside extracted dir: ${preloadReal}`);
    assertNoSource(appPathReal, realRepo);
    assertNoSource(distDirReal, realRepo);
    assertNoSource(preloadReal, realRepo);
    if (!Array.isArray(result.loadedUrls) || result.loadedUrls.length === 0) {
      throw new Error('No loaded URLs reported by extracted app');
    }
    console.log(`DIAG_LOADED ${JSON.stringify((result.loadedDetail || []).filter((d) => !/\\.(js|css|woff2?|png|svg|json|map)$/.test(d.url)))}`);
    for (const rawUrl of result.loadedUrls) {
      const resolved = resolveLoadedPath(rawUrl, result.staticOrigin, distDirReal);
      const realResolved = fs.realpathSync(resolved);
      if (!isUnder(realResolved, realExtract)) {
        throw new Error(`Loaded file outside extracted dir: ${rawUrl} -> ${realResolved}`);
      }
      assertNoSource(realResolved, realRepo);
    }

    const renderer = result.renderer || {};
    if (!renderer.shellPresent) throw new Error('App shell root is not present in the DOM');
    const state = normalizeState(renderer.stateLabel);
    if (state === 'live') {
      throw new Error(`Workspace data read live without a running upstream: ${renderer.stateLabel}`);
    }
    if (!renderer.stateLabelVisible) throw new Error(`Workspace data state label is not visible: ${renderer.stateLabel}`);
    if (!['unavailable', 'cached', 'denied'].includes(state)) {
      throw new Error(`Unexpected workspace data state label: ${renderer.stateLabel}`);
    }

    console.log(`P9A_EXTRACTED dir=${extractDir} source_checkout=absent`);
    console.log(
      `P9A_SOURCE app_path=${appPathReal} cwd=${result.cwd} loaded_urls=${result.loadedUrls.length} all_under_extracted=true`,
    );
    console.log(`P9A_ASSETS verified=${assets.verified} missing=0`);
    console.log(`P9A_APP_SHOWN shell=present state=${state}`);
    console.log('P9A_RESULT pass');
  } finally {
    if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

function assertNoSource(target, sourceRoot) {
  if (isUnder(target, sourceRoot)) throw new Error(`Source checkout path referenced by extracted app: ${target}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  try {
    main();
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    if (!error || error.code !== 'P9A_ASSET_MISSING') console.error(error && error.stack ? error.stack : '');
    process.exitCode = 1;
  }
}
