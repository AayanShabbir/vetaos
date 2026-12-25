import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createWorkspaceReadService } from '../src/workspaceReadService.mjs';

const require = createRequire(import.meta.url);
const DESKTOP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(DESKTOP_ROOT, '..');
const SERVER_PY = path.join(REPO_ROOT, 'server.py');
const ELECTRON_BIN = process.env.VETAOS_ELECTRON_BIN || require('electron');
const TRUSTED_ORIGIN = 'http://127.0.0.1:4173';
const SAVANT_WORKSPACES = [
  { workspace_id: 'ws-rig-1', name: 'Rig Workspace', status: 'open' },
];
const SAVANT_TASKS = [
  {
    task_id: 'task-rig-1',
    workspace_id: 'ws-rig-1',
    title: 'Rig task',
    status: 'open',
    priority: 1,
    depends_on: [],
    order: 1,
    seq: 1,
    created_at: '2026-12-16T10:00:00Z',
    updated_at: '2026-12-16T10:00:00Z',
  },
];

function freePort() {
  const probe = net.createServer();
  return new Promise((resolve, reject) => {
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function httpGet(port, requestPath, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method: 'GET', path: requestPath, agent: false },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') });
        });
      },
    );
    req.setTimeout(timeoutMs, () => req.destroy(new Error('request timeout')));
    req.on('error', reject);
    req.end();
  });
}

async function waitForHealth(port, timeoutMs = 10000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await httpGet(port, '/api/health', 1000);
      if (response.status === 200) return;
    } catch {
      // Bridge not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('bridge did not become healthy');
}

function createSavantStub() {
  const hits = [];
  let behavior = 'live';
  let failNextWorkspace = false;
  const server = http.createServer((req, res) => {
    hits.push({ url: req.url, method: req.method });
    if (behavior === 'denied') {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'forbidden' }));
      return;
    }
    if (behavior === 'malformed') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{not-json');
      return;
    }
    if (behavior === 'timeout') {
      return;
    }
    if (behavior === 'flaky' && req.url === '/api/workspaces' && failNextWorkspace) {
      failNextWorkspace = false;
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'unavailable' }));
      return;
    }
    if (req.url === '/api/workspaces') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(SAVANT_WORKSPACES));
      return;
    }
    if (req.url === '/api/tasks') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(SAVANT_TASKS));
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'error' }));
  });
  return {
    hits,
    setBehavior(next) {
      behavior = next;
      failNextWorkspace = next === 'flaky';
    },
    start(port) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', resolve);
      });
    },
    stop() {
      server.closeAllConnections?.();
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

function startBridge(bridgePort, savantPort) {
  const child = spawn(
    'python3',
    [
      SERVER_PY,
      '--host',
      '127.0.0.1',
      '--port',
      String(bridgePort),
      '--savant-url',
      `http://127.0.0.1:${savantPort}`,
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  let stderr = '';
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString('utf8');
  });
  return {
    child,
    stderr: () => stderr,
    stop: () =>
      new Promise((resolve) => {
        if (child.exitCode !== null) {
          resolve();
          return;
        }
        child.once('exit', resolve);
        child.kill('SIGTERM');
      }),
  };
}

function runWorkspaceSmoke({ userDataDir, upstreamPort, readCount = 1, timeoutMs = 45000 }) {
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      VETAOS_SMOKE_MODE: 'workspace-read',
      VETAOS_SMOKE_READS: String(readCount),
      VETAOS_USER_DATA_DIR: userDataDir,
      VETAOS_READ_PORT: String(upstreamPort),
    };
    delete env.ELECTRON_RUN_AS_NODE;
    const args = [];
    if (process.platform === 'linux') {
      if (process.env.VETAOS_ELECTRON_HEADLESS === '1') {
        args.push('--ozone-platform=headless', '--enable-unsafe-swiftshader');
      } else if (process.env.WAYLAND_DISPLAY) {
        args.push('--ozone-platform=wayland');
      }
    }
    args.push(DESKTOP_ROOT);
    const child = spawn(ELECTRON_BIN, args, { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`electron workspace smoke timed out; stderr=${stderr.slice(-2000)}`));
    }, timeoutMs);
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
      const line = stdout
        .split('\n')
        .find((item) => item.startsWith('VETAOS_WORKSPACE_SMOKE_JSON '));
      if (!line) {
        reject(
          new Error(
            `no workspace smoke JSON (exit=${code} signal=${signal}); stderr=${stderr.slice(-2000)}`,
          ),
        );
        return;
      }
      resolve({
        code,
        signal,
        stdout,
        stderr,
        result: JSON.parse(line.slice('VETAOS_WORKSPACE_SMOKE_JSON '.length)),
      });
    });
  });
}

test('workspaceReadService maps stale snapshot to cached and Savant 401/403 bridge errors to denied', async () => {
  const staleAt = new Date(Date.now() - 120_000).toISOString();
  let mode = 'stale';
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push({ url: req.url, method: req.method });
    if (mode === 'stale') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          status: 'ok',
          source: 'savant_live_snapshot',
          metadata_only: true,
          read_only: true,
          fetched_at: staleAt,
          workspaces: SAVANT_WORKSPACES,
        }),
      );
      return;
    }
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        status: 'unavailable',
        source: 'savant_live_snapshot',
        metadata_only: true,
        read_only: true,
        fetched_at: new Date().toISOString(),
        error: `Savant upstream returned HTTP ${mode}`,
      }),
    );
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const trustedFrame = { url: `${TRUSTED_ORIGIN}/` };
  const service = createWorkspaceReadService({
    upstreamPort: port,
    trustedOrigin: TRUSTED_ORIGIN,
    getTrustedFrame: () => trustedFrame,
    now: Date.now,
  });
  try {
    const stale = await service.handleInvoke(
      { senderFrame: trustedFrame },
      { operation: 'listWorkspaces' },
    );
    assert.equal(stale.state, 'cached');
    assert.equal(stale.fetched_at, staleAt);
    assert.deepEqual(stale.workspaces, SAVANT_WORKSPACES);

    mode = '403';
    assert.deepEqual(
      await service.handleInvoke({ senderFrame: trustedFrame }, { operation: 'listWorkspaces' }),
      { state: 'denied' },
    );

    mode = '401';
    assert.deepEqual(
      await service.handleInvoke({ senderFrame: trustedFrame }, { operation: 'listWorkspaces' }),
      { state: 'denied' },
    );

    mode = '500';
    assert.deepEqual(
      await service.handleInvoke({ senderFrame: trustedFrame }, { operation: 'listWorkspaces' }),
      { state: 'unavailable' },
    );

    assert.equal(hits.length, 4);
    for (const hit of hits) {
      assert.equal(hit.method, 'GET');
      assert.equal(hit.url, '/api/savant/snapshot');
    }
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});

test('real server.py bridge returns live snapshot from stub Savant with GET-only upstream calls', async () => {
  const savantPort = await freePort();
  const bridgePort = await freePort();
  const stub = createSavantStub();
  stub.setBehavior('live');
  await stub.start(savantPort);
  const bridge = startBridge(bridgePort, savantPort);
  try {
    await waitForHealth(bridgePort);
    const response = await httpGet(bridgePort, '/api/savant/snapshot');
    assert.equal(response.status, 200);
    const payload = JSON.parse(response.body);
    assert.equal(payload.status, 'ok');
    assert.equal(payload.source, 'savant_live_snapshot');
    assert.equal(payload.metadata_only, true);
    assert.equal(payload.read_only, true);
    assert.deepEqual(payload.workspaces[0].workspace_id, 'ws-rig-1');
    assert.ok(Number.isFinite(Date.parse(payload.fetched_at)));
    assert.equal(stub.hits.length, 2);
    assert.deepEqual(
      stub.hits.map((hit) => hit.method),
      ['GET', 'GET'],
    );
    assert.deepEqual(
      stub.hits.map((hit) => hit.url),
      ['/api/workspaces', '/api/tasks'],
    );
  } finally {
    await bridge.stop();
    await stub.stop();
  }
});

test(
  'real Electron with real server.py covers live, refresh, offline, denied, malformed, timeout and offline->online',
  { skip: process.platform === 'darwin' ? 'Mac GUI OFF by owner policy' : false, timeout: 180000 },
  async () => {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-p3b-userdata-'));
    const malformedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-p3b-malformed-'));
    const timeoutDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-p3b-timeout-'));
    const savantPort = await freePort();
    const bridgePort = await freePort();
    const stub = createSavantStub();
    const bridge = startBridge(bridgePort, savantPort);
    try {
      await waitForHealth(bridgePort);

      // 1. live + refresh: GET-only to Savant stub, live result and P2 cache write
      stub.setBehavior('live');
      await stub.start(savantPort);
      const liveStart = stub.hits.length;
      const live = await runWorkspaceSmoke({ userDataDir, upstreamPort: bridgePort, readCount: 2 });
      assert.equal(live.code, 0, live.stderr);
      assert.equal(live.signal, null);
      const liveRenderer = live.result.renderer;
      assert.deepEqual(liveRenderer.bridgeKeys, ['listWorkspaces', 'store', 'workshop', 'listRuns', 'machine', 'engine', 'dispatch']);
      assert.deepEqual(liveRenderer.storeKeys, ['cache', 'draft']);
      assert.equal(liveRenderer.hasRequire, false);
      assert.equal(liveRenderer.hasIpcRenderer, false);
      assert.equal(liveRenderer.hasProcess, false);
      assert.equal(liveRenderer.reads.length, 2);
      for (const entry of liveRenderer.reads) {
        assert.equal(entry.result.state, 'live');
        assert.equal(entry.result.source, 'savant_live_snapshot');
        assert.deepEqual(entry.result.workspaces, SAVANT_WORKSPACES);
        assert.ok(Number.isFinite(Date.parse(entry.result.fetched_at)));
        assert.equal(entry.cacheWrite.ok, true);
        assert.equal(entry.cacheRead.state, 'cached');
        assert.equal(entry.cacheRead.savedAt, entry.cacheWrite.savedAt);
        assert.deepEqual(entry.cacheRead.snapshot.workspaces, SAVANT_WORKSPACES);
      }
      assert.equal(live.result.workspaceStats.upstreamCalls, 2);
      assert.equal(live.result.cleanup.ipcHandlerRemoved, true);
      assert.equal(live.result.cleanup.storeHandlerRemoved, true);
      assert.equal(live.result.cleanup.windowDestroyed, true);
      assert.equal(live.result.cleanup.staticServerClosed, true);
      const liveHits = stub.hits.slice(liveStart);
      assert.equal(liveHits.length, 4);
      for (const hit of liveHits) {
        assert.equal(hit.method, 'GET');
        assert.ok(['/api/workspaces', '/api/tasks'].includes(hit.url));
      }

      // 2. offline after live on relaunch: bridge up, Savant stub down -> P2 cached with age
      await stub.stop();
      const offlineStart = stub.hits.length;
      const offline = await runWorkspaceSmoke({
        userDataDir,
        upstreamPort: bridgePort,
        readCount: 1,
      });
      assert.equal(offline.code, 0, offline.stderr);
      assert.equal(offline.signal, null);
      const offlineRead = offline.result.renderer.reads[0];
      assert.deepEqual(offlineRead.result, { state: 'unavailable' });
      assert.equal(offlineRead.cacheWrite, undefined);
      assert.equal(offlineRead.cacheRead.state, 'cached');
      assert.deepEqual(offlineRead.cacheRead.snapshot.workspaces, SAVANT_WORKSPACES);
      assert.ok(Number.isFinite(Date.parse(offlineRead.cacheRead.snapshot.fetched_at)));
      const offlineAgeMs = Date.now() - Date.parse(offlineRead.cacheRead.savedAt);
      assert.ok(Number.isFinite(offlineAgeMs) && offlineAgeMs >= 0);
      assert.equal(offline.result.workspaceStats.upstreamCalls, 1);
      assert.equal(offline.result.cleanup.ipcHandlerRemoved, true);
      assert.equal(stub.hits.length, offlineStart);

      // 3. denied (stub 403) with a populated P2 cache: denied carries no content and no cache read
      await stub.start(savantPort);
      stub.setBehavior('denied');
      const deniedStart = stub.hits.length;
      const denied = await runWorkspaceSmoke({
        userDataDir,
        upstreamPort: bridgePort,
        readCount: 1,
      });
      assert.equal(denied.code, 0, denied.stderr);
      const deniedRead = denied.result.renderer.reads[0];
      assert.deepEqual(deniedRead.result, { state: 'denied' });
      assert.equal(
        Object.prototype.hasOwnProperty.call(deniedRead.result, 'workspaces'),
        false,
      );
      assert.equal(deniedRead.cacheRead, undefined);
      assert.equal(denied.result.storeStats.denials, 0);
      const deniedHits = stub.hits.slice(deniedStart);
      assert.equal(deniedHits.length, 1);
      assert.equal(deniedHits[0].method, 'GET');
      assert.equal(deniedHits[0].url, '/api/workspaces');
      assert.equal(
        fs.existsSync(path.join(userDataDir, 'vetaos-store')),
        true,
        'P2 cache file namespace remains present while denied shows no content',
      );

      // 4. malformed upstream: unavailable, no cache on a fresh profile
      stub.setBehavior('malformed');
      const malformedStart = stub.hits.length;
      const malformed = await runWorkspaceSmoke({
        userDataDir: malformedDir,
        upstreamPort: bridgePort,
        readCount: 1,
      });
      assert.equal(malformed.code, 0, malformed.stderr);
      const malformedRead = malformed.result.renderer.reads[0];
      assert.deepEqual(malformedRead.result, { state: 'unavailable' });
      assert.equal(malformedRead.cacheWrite, undefined);
      assert.equal(malformedRead.cacheRead.state, 'absent');
      const malformedHits = stub.hits.slice(malformedStart);
      assert.equal(malformedHits.length, 1);
      assert.equal(malformedHits[0].method, 'GET');
      assert.equal(malformedHits[0].url, '/api/workspaces');

      // 5. upstream timeout: bounded unavailable inside the 5 s service boundary
      stub.setBehavior('timeout');
      const timeoutStart = stub.hits.length;
      const timeoutStartedAt = Date.now();
      const timedOut = await runWorkspaceSmoke({
        userDataDir: timeoutDir,
        upstreamPort: bridgePort,
        readCount: 1,
      });
      const timeoutElapsedMs = Date.now() - timeoutStartedAt;
      assert.equal(timedOut.code, 0, timedOut.stderr);
      const timeoutRead = timedOut.result.renderer.reads[0];
      assert.deepEqual(timeoutRead.result, { state: 'unavailable' });
      assert.equal(timeoutRead.cacheRead.state, 'absent');
      assert.ok(timeoutElapsedMs >= 4500, `timeout returned too early: ${timeoutElapsedMs}ms`);
      const timeoutHits = stub.hits.slice(timeoutStart);
      assert.equal(timeoutHits.length, 1);
      assert.equal(timeoutHits[0].method, 'GET');
      assert.equal(timeoutHits[0].url, '/api/workspaces');

      // 6. offline -> online on refresh: cached fallback first, then live refresh writes cache
      stub.setBehavior('flaky');
      const flakyStart = stub.hits.length;
      const flaky = await runWorkspaceSmoke({
        userDataDir,
        upstreamPort: bridgePort,
        readCount: 2,
      });
      assert.equal(flaky.code, 0, flaky.stderr);
      const flakyReads = flaky.result.renderer.reads;
      assert.equal(flakyReads.length, 2);
      assert.deepEqual(flakyReads[0].result, { state: 'unavailable' });
      assert.equal(flakyReads[0].cacheRead.state, 'cached');
      assert.deepEqual(flakyReads[0].cacheRead.snapshot.workspaces, SAVANT_WORKSPACES);
      assert.equal(flakyReads[1].result.state, 'live');
      assert.equal(flakyReads[1].cacheWrite.ok, true);
      assert.equal(flakyReads[1].cacheRead.state, 'cached');
      const flakyHits = stub.hits.slice(flakyStart);
      assert.ok(flakyHits.length >= 3);
      for (const hit of flakyHits) {
        assert.equal(hit.method, 'GET');
        assert.ok(['/api/workspaces', '/api/tasks'].includes(hit.url));
      }

      // Whole run: zero non-GET requests reached the stub Savant.
      const nonGet = stub.hits.filter((hit) => hit.method !== 'GET');
      assert.equal(nonGet.length, 0);
      for (const hit of stub.hits) {
        assert.ok(
          ['/api/workspaces', '/api/tasks'].includes(hit.url),
          `unexpected Savant path ${hit.url}`,
        );
      }
      assert.equal(bridge.child.exitCode, null, `bridge exited: ${bridge.stderr()}`);
    } finally {
      await bridge.stop();
      try {
        await stub.stop();
      } catch {
        // Stub may already be stopped.
      }
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(malformedDir, { recursive: true, force: true });
      fs.rmSync(timeoutDir, { recursive: true, force: true });
    }
  },
);
