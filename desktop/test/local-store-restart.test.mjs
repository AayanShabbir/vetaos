import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const DESKTOP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON_BIN = process.env.VETAOS_ELECTRON_BIN || require('electron');
const accountFileName = (accountId) => `${Buffer.from(accountId, 'utf8').toString('hex')}.json`;

async function withUpstream(run) {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push({ url: req.url, method: req.method });
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end('{"status":"error"}');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    return await run({ port, hits });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

function runStoreSmoke(mode, userDataDir, upstreamPort) {
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      VETAOS_SMOKE_MODE: mode,
      VETAOS_USER_DATA_DIR: userDataDir,
      VETAOS_READ_PORT: String(upstreamPort),
    };
    delete env.ELECTRON_RUN_AS_NODE;
    const args = [];
    if (process.platform === 'linux') {
      if (process.env.VETAOS_ELECTRON_HEADLESS === '1') {
        args.push('--ozone-platform=headless');
      } else if (process.env.WAYLAND_DISPLAY) {
        args.push('--ozone-platform=wayland');
      }
    }
    args.push(DESKTOP_ROOT);
    const child = spawn(ELECTRON_BIN, args, {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`electron store smoke timed out; stderr=${stderr.slice(-2000)}`));
    }, 45000);
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      const line = stdout.split('\n').find((item) => item.startsWith('VETAOS_STORE_SMOKE_JSON '));
      if (!line) {
        reject(new Error(`no store smoke JSON (exit=${code} signal=${signal}); stderr=${stderr.slice(-2000)}`));
        return;
      }
      resolve({
        code,
        signal,
        stdout,
        stderr,
        result: JSON.parse(line.slice('VETAOS_STORE_SMOKE_JSON '.length)),
      });
    });
  });
}

function assertBridgeShape(renderer) {
  assert.deepEqual(renderer.bridgeKeys, ['listWorkspaces', 'store', 'workshop', 'listRuns', 'machine', 'engine', 'dispatch']);
  assert.deepEqual(renderer.storeKeys, ['cache', 'draft']);
  assert.deepEqual(renderer.cacheKeys, ['read', 'write']);
  assert.deepEqual(renderer.draftKeys, ['read', 'reserve', 'write', 'writeOwned', 'complete', 'delete', 'deleteOwned', 'cancel']);
  assert.equal(renderer.hasRequire, false);
  assert.equal(renderer.hasIpcRenderer, false);
  assert.equal(renderer.hasProcess, false);
}

test(
  'real Electron persists cache and draft across two launches with zero upstream calls',
  { skip: process.platform === 'darwin' ? 'Mac GUI OFF by owner policy' : false, timeout: 120000 },
  async () => {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-p2-userdata-'));
    try {
      await withUpstream(async ({ port, hits }) => {
        const first = await runStoreSmoke('store-write', userDataDir, port);
        assert.equal(first.code, 0, first.stderr);
        assert.equal(first.signal, null);
        const firstResult = first.result;
        assert.equal(firstResult.mode, 'store-write');
        assert.equal(firstResult.electron, '44.10.2');
        assertBridgeShape(firstResult.renderer);
        assert.equal(firstResult.renderer.cacheWrite.ok, true);
        assert.equal(firstResult.renderer.draftWrite.ok, true);
        assert.equal(firstResult.renderer.cacheRead.state, 'cached');
        assert.deepEqual(firstResult.renderer.cacheRead.snapshot, {
          source: 'savant_live_snapshot',
          fetched_at: '2026-12-15T12:00:00Z',
          workspaces: [{ workspace_id: 'ws-persist', name: 'Persisted', status: 'open' }],
        });
        assert.deepEqual(firstResult.renderer.draftRead.draft, {
          workspace_id: 'ws-persist',
          title: 'Offline draft',
          body: 'persists across two Electron launches',
        });
        assert.equal(firstResult.workspaceStats.upstreamCalls, 0);
        assert.equal(firstResult.cleanup.ipcHandlerRemoved, true);
        assert.equal(firstResult.cleanup.storeHandlerRemoved, true);

        const storeDir = path.join(userDataDir, 'vetaos-store');
        const accountPath = path.join(storeDir, accountFileName('acct-alpha'));
        assert.equal(fs.existsSync(accountPath), true);
        assert.deepEqual(fs.readdirSync(storeDir), [accountFileName('acct-alpha')]);
        assert.equal(fs.statSync(accountPath).mode & 0o777, 0o600);
        const storedBytes = fs.readFileSync(accountPath);
        const stored = JSON.parse(storedBytes.toString('utf8'));
        assert.equal(stored.schemaVersion, 1);
        assert.equal(stored.draft.draft.body, 'persists across two Electron launches');

        const second = await runStoreSmoke('store-read', userDataDir, port);
        assert.equal(second.code, 0, second.stderr);
        assert.equal(second.signal, null);
        const secondResult = second.result;
        assert.equal(secondResult.mode, 'store-read');
        assert.equal(secondResult.electron, '44.10.2');
        assertBridgeShape(secondResult.renderer);
        assert.equal(secondResult.renderer.cacheRead.state, 'cached');
        assert.deepEqual(secondResult.renderer.cacheRead.snapshot, {
          source: 'savant_live_snapshot',
          fetched_at: '2026-12-15T12:00:00Z',
          workspaces: [{ workspace_id: 'ws-persist', name: 'Persisted', status: 'open' }],
        });
        assert.equal(secondResult.renderer.draftRead.state, 'present');
        assert.deepEqual(secondResult.renderer.draftRead.draft, {
          workspace_id: 'ws-persist',
          title: 'Offline draft',
          body: 'persists across two Electron launches',
        });
        assert.deepEqual(secondResult.renderer.wrongCache, { state: 'absent' });
        assert.deepEqual(secondResult.renderer.wrongDraft, { state: 'absent' });
        assert.match(secondResult.renderer.badAccount, /DENIED:bad-account/);
        assert.equal(secondResult.storeStats.deniedAccounts, 1);
        assert.equal(secondResult.storeStats.denials, 1);
        assert.equal(secondResult.workspaceStats.upstreamCalls, 0);
        assert.equal(secondResult.cleanup.storeHandlerRemoved, true);
        assert.deepEqual(fs.readFileSync(accountPath), storedBytes);
        assert.deepEqual(fs.readdirSync(storeDir), [accountFileName('acct-alpha')]);

        const upstreamHits = hits.length;
        const automaticSubmissions = hits.filter((hit) => hit.method !== 'GET').length;
        assert.equal(upstreamHits, 0);
        assert.equal(automaticSubmissions, 0);
      });
    } finally {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  },
);
