import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createLedgerReadService, readEngineLedger } from '../src/ledgerReadService.mjs';

const require = createRequire(import.meta.url);
const DESKTOP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON_BIN = process.env.VETAOS_ELECTRON_BIN || require('electron');
const TRUSTED_ORIGIN = 'http://127.0.0.1:4173';
const SESSION_TOKEN = 'sess-stub-token-p5b';
const WORKSPACE_ID = 'ws-stub-p5b';
const ENGINE_FETCHED_AT = '2026-12-16T00:00:00.000Z';
const STUB_RUNS = [
  {
    run_id: 'run-stub-1',
    command_id: 'cmd-stub-1',
    state: 'succeeded',
    started_at: '2026-12-16T00:00:00Z',
    ended_at: '2026-12-16T00:00:01Z',
    receipt_ref: 'run-stub-1',
  },
];

function createEngineStub() {
  const hits = [];
  let mode = 'live';
  const server = http.createServer((req, res) => {
    hits.push({ url: req.url, method: req.method });
    if (mode === 'denied') {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ detail: 'forbidden' }));
      return;
    }
    if (mode === 'error') {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ detail: 'boom' }));
      return;
    }
    if (mode === 'malformed') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ state: 'live', source: 'engine_ledger', runs: STUB_RUNS }));
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        state: 'live',
        source: 'engine_ledger',
        fetched_at: ENGINE_FETCHED_AT,
        runs: STUB_RUNS,
      }),
    );
  });
  return {
    hits,
    setMode: (next) => {
      mode = next;
    },
    start: () => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port))),
    stop: async () => {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

function serviceFor(port, overrides = {}) {
  const trustedFrame = { url: `${TRUSTED_ORIGIN}/` };
  const service = createLedgerReadService({
    engineUrl: `http://127.0.0.1:${port}`,
    sessionToken: SESSION_TOKEN,
    workspaceId: WORKSPACE_ID,
    trustedOrigin: TRUSTED_ORIGIN,
    getTrustedFrame: () => trustedFrame,
    now: Date.now,
    ...overrides,
  });
  return { service, call: () => service.handleInvoke({ senderFrame: trustedFrame }, { operation: 'listRuns', limit: 200 }) };
}

test('open plus two refreshes issue only GET /api/ledger/runs and map to the P5a contract', async () => {
  const stub = createEngineStub();
  const port = await stub.start();
  const { call, service } = serviceFor(port);
  try {
    const startedAt = Date.now();
    const first = await call();
    const second = await call();
    const third = await call();

    assert.equal(stub.hits.length, 3);
    for (const hit of stub.hits) {
      assert.equal(hit.method, 'GET');
      assert.equal(hit.url, '/api/ledger/runs?limit=200');
    }

    for (const result of [first, second, third]) {
      assert.deepEqual(Object.keys(result).sort(), ['fetched_at', 'runs', 'source', 'state']);
      assert.equal(result.state, 'live');
      assert.equal(result.source, 'engine_ledger');
      assert.deepEqual(result.runs, STUB_RUNS);
      // R8: main stamps its own receipt time; the Engine's last-write value is never reused.
      assert.notEqual(result.fetched_at, ENGINE_FETCHED_AT);
      assert.ok(Date.parse(result.fetched_at) >= startedAt);
    }
    assert.equal(service.getStats().calls, 3);
  } finally {
    await stub.stop();
  }
});

test('denied and unavailable states carry no entries', async () => {
  const stub = createEngineStub();
  const port = await stub.start();
  const { call } = serviceFor(port);
  try {
    stub.setMode('denied');
    const denied = await call();
    assert.deepEqual(denied, { state: 'denied' });
    assert.equal(JSON.stringify(denied).includes('run-stub-1'), false);

    stub.setMode('error');
    assert.deepEqual(await call(), { state: 'unavailable' });

    stub.setMode('malformed');
    assert.deepEqual(await call(), { state: 'unavailable' });

    assert.equal(stub.hits.length, 3);
    for (const hit of stub.hits) assert.equal(hit.method, 'GET');
  } finally {
    await stub.stop();
  }
});

test('config is refused before any request leaves main', async () => {
  const stub = createEngineStub();
  const port = await stub.start();
  try {
    const cases = [
      `http://example.com:${port}`,
      `https://127.0.0.1:${port}`,
      `http://[::2]:${port}`,
      'not-a-url',
      `http://127.0.0.1.evil.com:${port}`,
      `http://10.0.0.1:${port}`,
      'file:///etc/passwd',
      `http://user:pass@127.0.0.1:${port}`,
      `http://[::1]:${port}`,
    ];
    for (const engineUrl of cases) {
      assert.deepEqual(
        await readEngineLedger({
          engineUrl,
          sessionToken: SESSION_TOKEN,
          workspaceId: WORKSPACE_ID,
        }),
        { state: 'unavailable' },
      );
    }
    assert.deepEqual(
      await readEngineLedger({ engineUrl: `http://127.0.0.1:${port}`, workspaceId: WORKSPACE_ID }),
      { state: 'unavailable' },
    );
    assert.deepEqual(
      await readEngineLedger({ engineUrl: `http://127.0.0.1:${port}`, sessionToken: SESSION_TOKEN }),
      { state: 'unavailable' },
    );
    assert.deepEqual(
      await readEngineLedger({
        engineUrl: `http://localhost:${port}`,
        sessionToken: SESSION_TOKEN,
        workspaceId: WORKSPACE_ID,
        limit: 201,
      }),
      { state: 'unavailable' },
    );
    assert.equal(stub.hits.length, 0);

    const { service } = serviceFor(port, { engineUrl: 'http://example.com:9999' });
    assert.equal(service.getStats().refusedConfig, true);
  } finally {
    await stub.stop();
  }
});

test('only listRuns from the trusted frame reaches the Engine, and secrets stay in main', async () => {
  const stub = createEngineStub();
  const port = await stub.start();
  const trustedFrame = { url: `${TRUSTED_ORIGIN}/` };
  const service = createLedgerReadService({
    engineUrl: `http://127.0.0.1:${port}`,
    sessionToken: SESSION_TOKEN,
    workspaceId: WORKSPACE_ID,
    trustedOrigin: TRUSTED_ORIGIN,
    getTrustedFrame: () => trustedFrame,
    now: Date.now,
  });
  try {
    await assert.rejects(
      service.handleInvoke({ senderFrame: trustedFrame }, { operation: 'command_submit', limit: 1 }),
      /DENIED:unknown-op/,
    );
    await assert.rejects(
      service.handleInvoke({ senderFrame: { url: 'http://127.0.0.1:9999/' } }, { operation: 'listRuns', limit: 200 }),
      /DENIED:untrusted-sender/,
    );
    await assert.rejects(service.handleInvoke({ senderFrame: trustedFrame }, { operation: 'listRuns' }), /DENIED:malformed-request/);

    const result = await service.handleInvoke({ senderFrame: trustedFrame }, { operation: 'listRuns', limit: 200 });
    assert.equal(stub.hits.length, 1);
    const exposed = JSON.stringify([result, service.getStats()]);
    assert.equal(exposed.includes(SESSION_TOKEN), false);
    assert.equal(exposed.includes(WORKSPACE_ID), false);
  } finally {
    await stub.stop();
  }
});

function runLedgerSmoke(enginePort, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      VETAOS_SMOKE_MODE: 'ledger-read',
      VETAOS_READ_PORT: '1',
      VETAOS_ENGINE_URL: `http://127.0.0.1:${enginePort}`,
      VETAOS_ENGINE_SESSION_TOKEN: SESSION_TOKEN,
      VETAOS_ENGINE_WORKSPACE_ID: WORKSPACE_ID,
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
      reject(new Error(`ledger smoke timed out; stderr=${stderr.slice(-2000)}`));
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
      const line = stdout.split('\n').find((item) => item.startsWith('VETAOS_LEDGER_SMOKE_JSON '));
      if (!line) {
        reject(new Error(`no ledger smoke JSON (exit=${code} signal=${signal}); stderr=${stderr.slice(-2000)}`));
        return;
      }
      resolve({ code, signal, stdout, stderr, result: JSON.parse(line.slice('VETAOS_LEDGER_SMOKE_JSON '.length)) });
    });
  });
}

test(
  'real Electron: open, two refreshes and a relaunch deliver only GET /api/ledger/runs',
  { skip: process.platform === 'darwin' ? 'Mac GUI OFF by owner policy' : false, timeout: 120000 },
  async () => {
    const stub = createEngineStub();
    const port = await stub.start();
    try {
      const firstLaunch = await runLedgerSmoke(port);
      assert.equal(firstLaunch.code, 0, firstLaunch.stderr);
      const first = firstLaunch.result;
      assert.deepEqual(first.renderer.bridgeKeys, ['listWorkspaces', 'store', 'workshop', 'listRuns', 'machine', 'engine', 'dispatch']);
      assert.equal(first.renderer.hasRequire, false);
      assert.equal(first.renderer.hasIpcRenderer, false);
      assert.equal(first.renderer.hasProcess, false);
      assert.equal(first.renderer.snaps[0].state, 'live');
      assert.deepEqual(first.renderer.snaps[0].runs, ['ledger-run-run-stub-1']);
      assert.equal(first.renderer.refreshClicks, 2);
      assert.equal(first.renderer.snaps[1].state, 'live');
      assert.ok(first.ledgerStats.calls >= 3);
      assert.equal(first.cleanup.ledgerHandlerRemoved, true);

      const relaunch = await runLedgerSmoke(port);
      assert.equal(relaunch.code, 0, relaunch.stderr);
      assert.equal(relaunch.result.renderer.snaps[0].state, 'live');

      const nonGet = stub.hits.filter((hit) => hit.method !== 'GET');
      const otherPaths = stub.hits.filter((hit) => !hit.url.startsWith('/api/ledger/runs?limit=200'));
      assert.deepEqual(nonGet, []);
      assert.deepEqual(otherPaths, []);
      assert.ok(stub.hits.length >= 6);

      // The loopback token and workspace id never reach the renderer or either stdio stream.
      for (const run of [firstLaunch, relaunch]) {
        assert.equal(JSON.stringify(run.result).includes(SESSION_TOKEN), false);
        assert.equal(JSON.stringify(run.result).includes(WORKSPACE_ID), false);
        assert.equal(run.stdout.includes(SESSION_TOKEN), false);
        assert.equal(run.stderr.includes(SESSION_TOKEN), false);
      }
    } finally {
      await stub.stop();
    }
  },
);

test('a stopping run is live and an unlisted run state stays unavailable', async () => {
  const stoppingRun = {
    run_id: 'run-stopping-1',
    command_id: 'cmd-stopping-1',
    state: 'stopping',
    started_at: '2026-12-16T00:00:00Z',
    ended_at: null,
    receipt_ref: null,
  };
  const unlistedRun = { ...stoppingRun, run_id: 'run-unlisted-1', state: 'paused' };
  let runs = [stoppingRun];
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        state: 'live',
        source: 'engine_ledger',
        fetched_at: ENGINE_FETCHED_AT,
        runs,
      }),
    );
  });
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  const { call } = serviceFor(port);
  try {
    const live = await call();
    assert.equal(live.state, 'live');
    assert.equal(live.source, 'engine_ledger');
    assert.deepEqual(live.runs, [stoppingRun]);

    runs = [unlistedRun];
    assert.deepEqual(await call(), { state: 'unavailable' });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});
