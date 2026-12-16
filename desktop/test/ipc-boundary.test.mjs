import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import zlib from 'node:zlib';

import {
  createWorkspaceReadService,
  MAX_READ_BYTES,
  UPSTREAM_TIMEOUT_MS,
} from '../src/workspaceReadService.mjs';

const FIXED_NOW = Date.parse('2026-12-15T12:00:00.000Z');
const TRUSTED_ORIGIN = 'http://127.0.0.1:59001';

function snapshotObject(overrides = {}) {
  return {
    status: 'ok',
    source: 'savant_live_snapshot',
    metadata_only: true,
    read_only: true,
    fetched_at: new Date(FIXED_NOW - 1000).toISOString(),
    summary: { workspaces_total: 1, workspaces_open: 1, tasks_total: 0, dependency_edges: 0 },
    workspaces: [{ workspace_id: 'ws-1', name: 'Alpha', status: 'open' }],
    tasks: [],
    ...overrides,
  };
}

function snapshotJson(overrides) {
  return JSON.stringify(snapshotObject(overrides));
}

function snapshotOfSize(totalBytes) {
  const obj = snapshotObject({ pad: '' });
  const empty = JSON.stringify(obj);
  const padLen = totalBytes - Buffer.byteLength(empty);
  assert.ok(padLen >= 0);
  obj.pad = 'x'.repeat(padLen);
  const json = JSON.stringify(obj);
  assert.equal(Buffer.byteLength(json), totalBytes);
  return json;
}

async function withUpstream(handler, run) {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push({ url: req.url, method: req.method, headers: req.headers });
    handler(req, res);
  });
  server.on('clientError', (_err, socket) => socket.destroy());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    return await run({ port, hits });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

function makeService(port) {
  const trustedFrame = { url: `${TRUSTED_ORIGIN}/` };
  const service = createWorkspaceReadService({
    upstreamPort: port,
    trustedOrigin: TRUSTED_ORIGIN,
    getTrustedFrame: () => trustedFrame,
    now: () => FIXED_NOW,
  });
  return { service, trustedFrame, trustedEvent: { senderFrame: trustedFrame } };
}

function okHandler(body, contentType = 'application/json') {
  return (_req, res) => {
    res.writeHead(200, { 'Content-Type': contentType });
    res.end(body);
  };
}

test('default upstream timeout is the frozen 5000 ms boundary', () => {
  assert.equal(UPSTREAM_TIMEOUT_MS, 5000);
  assert.equal(MAX_READ_BYTES, 4_194_304);
});

test('trusted sender and valid operation return the P0a live result', async () => {
  await withUpstream(okHandler(snapshotJson()), async ({ port, hits }) => {
    const { service, trustedEvent } = makeService(port);
    const result = await service.handleInvoke(trustedEvent, { operation: 'listWorkspaces' });
    assert.deepEqual(result, {
      state: 'live',
      source: 'savant_live_snapshot',
      fetched_at: new Date(FIXED_NOW - 1000).toISOString(),
      workspaces: [{ workspace_id: 'ws-1', name: 'Alpha', status: 'open' }],
    });
    assert.equal(hits.length, 1);
    assert.equal(hits[0].method, 'GET');
    assert.equal(hits[0].url, '/api/savant/snapshot');
    assert.equal(hits[0].headers.origin, undefined);
    assert.equal(hits[0].headers['accept-encoding'], 'gzip');
    assert.equal(service.getStats().denials, 0);
  });
});

test('stale trusted snapshot returns cached, future fetched_at returns unavailable', async () => {
  const stale = snapshotJson({ fetched_at: new Date(FIXED_NOW - 120_000).toISOString() });
  await withUpstream(okHandler(stale), async ({ port }) => {
    const { service, trustedEvent } = makeService(port);
    const result = await service.handleInvoke(trustedEvent, { operation: 'listWorkspaces' });
    assert.equal(result.state, 'cached');
  });
  const future = snapshotJson({ fetched_at: new Date(FIXED_NOW + 60_000).toISOString() });
  await withUpstream(okHandler(future), async ({ port }) => {
    const { service, trustedEvent } = makeService(port);
    const result = await service.handleInvoke(trustedEvent, { operation: 'listWorkspaces' });
    assert.deepEqual(result, { state: 'unavailable' });
  });
});

test('untrusted sender frame is rejected, counted, and never calls upstream', async () => {
  await withUpstream(okHandler(snapshotJson()), async ({ port, hits }) => {
    const { service } = makeService(port);
    const foreignFrame = { url: 'https://evil.example/' };
    await assert.rejects(
      service.handleInvoke({ senderFrame: foreignFrame }, { operation: 'listWorkspaces' }),
      /DENIED:untrusted-sender/,
    );
    const untrustedUrlFrame = { url: 'http://127.0.0.1:59001.evil.example/' };
    await assert.rejects(
      service.handleInvoke({ senderFrame: untrustedUrlFrame }, { operation: 'listWorkspaces' }),
      /DENIED:untrusted-sender/,
    );
    await assert.rejects(service.handleInvoke(null, { operation: 'listWorkspaces' }), /DENIED:untrusted-sender/);
    const stats = service.getStats();
    assert.equal(stats.denials, 3);
    assert.equal(stats.deniedSenders, 3);
    assert.equal(stats.upstreamCalls, 0);
    assert.equal(stats.lastDenial, 'DENIED:untrusted-sender');
    assert.equal(hits.length, 0);
  });
});

test('trusted frame with foreign URL is rejected before upstream', async () => {
  await withUpstream(okHandler(snapshotJson()), async ({ port, hits }) => {
    const trustedFrame = { url: 'http://127.0.0.1:59001.evil.example/' };
    const service = createWorkspaceReadService({
      upstreamPort: port,
      trustedOrigin: TRUSTED_ORIGIN,
      getTrustedFrame: () => trustedFrame,
      now: () => FIXED_NOW,
    });
    await assert.rejects(
      service.handleInvoke({ senderFrame: trustedFrame }, { operation: 'listWorkspaces' }),
      /DENIED:untrusted-sender/,
    );
    assert.equal(service.getStats().denials, 1);
    assert.equal(service.getStats().upstreamCalls, 0);
    assert.equal(hits.length, 0);
  });
});

test('unknown operation and malformed payloads are denied, counted, and never call upstream', async () => {
  await withUpstream(okHandler(snapshotJson()), async ({ port, hits }) => {
    const { service, trustedEvent } = makeService(port);
    const unknownOps = [
      { operation: 'command_submit' },
      { operation: 'command_status' },
      { operation: 'workshop_stream' },
      { operation: '' },
      { operation: 42 },
    ];
    for (const req of unknownOps) {
      await assert.rejects(service.handleInvoke(trustedEvent, req), /DENIED:unknown-op/);
    }
    const malformed = [
      null,
      'listWorkspaces',
      ['listWorkspaces'],
      {},
      { operation: 'listWorkspaces', url: 'http://127.0.0.1:8474/api/savant/snapshot' },
      { operation: 'listWorkspaces', headers: {} },
      { operation: 'listWorkspaces', path: '/api/savant/snapshot' },
      { operation: 'listWorkspaces', params: {} },
      { op: 'listWorkspaces' },
      Object.assign(Object.create({ inherited: true }), { operation: 'listWorkspaces' }),
      (() => {
        const obj = { operation: 'listWorkspaces' };
        Object.defineProperty(obj, 'hidden', { value: true, enumerable: false });
        return obj;
      })(),
    ];
    for (const req of malformed) {
      await assert.rejects(service.handleInvoke(trustedEvent, req), /DENIED:malformed-request/);
    }
    const stats = service.getStats();
    assert.equal(stats.deniedOps, unknownOps.length);
    assert.equal(stats.deniedMalformed, malformed.length);
    assert.equal(stats.denials, unknownOps.length + malformed.length);
    assert.equal(stats.upstreamCalls, 0);
    assert.equal(hits.length, 0);
  });
});

test('upstream 401/403 returns denied with zero workspaces and no cached fallback', async () => {
  for (const status of [401, 403]) {
    await withUpstream(
      (_req, res) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ status: 'forbidden', workspaces: [{ workspace_id: 'leak', name: 'Leak', status: 'open' }] }));
      },
      async ({ port }) => {
        const { service, trustedEvent } = makeService(port);
        const result = await service.handleInvoke(trustedEvent, { operation: 'listWorkspaces' });
        assert.deepEqual(result, { state: 'denied' });
      },
    );
  }
  await withUpstream(
    okHandler(JSON.stringify({ status: 'denied' })),
    async ({ port }) => {
      const { service, trustedEvent } = makeService(port);
      assert.deepEqual(await service.handleInvoke(trustedEvent, { operation: 'listWorkspaces' }), {
        state: 'denied',
      });
    },
  );
});

test('non-200, invalid JSON, wrong source, missing metadata flags, and duplicate ids are unavailable', async () => {
  const bodies = [
    { status: 503, body: snapshotJson() },
    { status: 200, body: '{truncated' },
    { status: 200, body: snapshotJson({ source: 'other' }) },
    { status: 200, body: snapshotJson({ metadata_only: false }) },
    { status: 200, body: snapshotJson({ read_only: false }) },
    {
      status: 200,
      body: snapshotJson({
        workspaces: [
          { workspace_id: 'dup', name: 'A', status: 'open' },
          { workspace_id: 'dup', name: 'B', status: 'open' },
        ],
      }),
    },
  ];
  for (const { status, body } of bodies) {
    await withUpstream(
      (_req, res) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(body);
      },
      async ({ port }) => {
        const { service, trustedEvent } = makeService(port);
        assert.deepEqual(await service.handleInvoke(trustedEvent, { operation: 'listWorkspaces' }), {
          state: 'unavailable',
        });
      },
    );
  }
});

test('redirects are not followed and return unavailable', async () => {
  for (const status of [301, 302]) {
    let redirected = 0;
    await withUpstream(
      (req, res) => {
        if (req.url === '/api/savant/snapshot') {
          res.writeHead(status, { Location: '/redirected' });
          res.end();
        } else {
          redirected += 1;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(snapshotJson());
        }
      },
      async ({ port }) => {
        const { service, trustedEvent } = makeService(port);
        assert.deepEqual(await service.handleInvoke(trustedEvent, { operation: 'listWorkspaces' }), {
          state: 'unavailable',
        });
        assert.equal(redirected, 0);
        assert.equal(service.getStats().lastFailure, 'redirect');
      },
    );
  }
});

test('decoded byte cap boundaries: 4 MiB - 1 and 4 MiB accepted, 4 MiB + 1 rejected pre-parse', async () => {
  for (const size of [MAX_READ_BYTES - 1, MAX_READ_BYTES]) {
    const body = snapshotOfSize(size);
    await withUpstream(okHandler(body), async ({ port }) => {
      const { service, trustedEvent } = makeService(port);
      const result = await service.handleInvoke(trustedEvent, { operation: 'listWorkspaces' });
      assert.equal(result.state, 'live');
    });
  }

  const tooLarge = snapshotOfSize(MAX_READ_BYTES + 1);
  await withUpstream(
    (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      const step = 64 * 1024;
      for (let i = 0; i < tooLarge.length; i += step) {
        res.write(tooLarge.slice(i, i + step));
      }
      res.end();
    },
    async ({ port }) => {
      const { service, trustedEvent } = makeService(port);
      assert.deepEqual(await service.handleInvoke(trustedEvent, { operation: 'listWorkspaces' }), {
        state: 'unavailable',
      });
      assert.equal(service.getStats().lastFailure, 'too_large');
    },
  );
});

test('chunked response without Content-Length over 4 MiB is rejected pre-parse', async () => {
  const tooLarge = snapshotOfSize(MAX_READ_BYTES + 1);
  await withUpstream(
    (_req, res) => {
      res.removeHeader('Content-Length');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      const step = 32 * 1024;
      for (let i = 0; i < tooLarge.length; i += step) {
        res.write(tooLarge.slice(i, i + step));
      }
      res.end();
    },
    async ({ port }) => {
      const { service, trustedEvent } = makeService(port);
      assert.deepEqual(await service.handleInvoke(trustedEvent, { operation: 'listWorkspaces' }), {
        state: 'unavailable',
      });
      assert.equal(service.getStats().lastFailure, 'too_large');
    },
  );
});

test('gzip decoded cap rejects a 200 KiB body expanding past 4 MiB and accepts valid gzip', async () => {
  const valid = Buffer.from(snapshotJson());
  const gzValid = zlib.gzipSync(valid);
  await withUpstream(
    (_req, res) => {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Content-Encoding': 'gzip',
        'Content-Length': String(gzValid.length),
      });
      res.end(gzValid);
    },
    async ({ port }) => {
      const { service, trustedEvent } = makeService(port);
      const result = await service.handleInvoke(trustedEvent, { operation: 'listWorkspaces' });
      assert.equal(result.state, 'live');
    },
  );

  const huge = Buffer.from(snapshotOfSize(MAX_READ_BYTES + 1));
  const gzHuge = zlib.gzipSync(huge, { level: 9 });
  assert.ok(gzHuge.length < 200 * 1024, `expected <=200 KiB compressed bomb, got ${gzHuge.length}`);
  await withUpstream(
    (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' });
      res.end(gzHuge);
    },
    async ({ port }) => {
      const { service, trustedEvent } = makeService(port);
      assert.deepEqual(await service.handleInvoke(trustedEvent, { operation: 'listWorkspaces' }), {
        state: 'unavailable',
      });
      assert.equal(service.getStats().lastFailure, 'too_large');
    },
  );
});

test('disallowed Content-Encoding values are rejected before decode', async () => {
  for (const encoding of ['br', 'deflate', 'gzip, br', 'x-gzip']) {
    const body = zlib.gzipSync(Buffer.from(snapshotJson()));
    await withUpstream(
      (_req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': encoding });
        res.end(body);
      },
      async ({ port }) => {
        const { service, trustedEvent } = makeService(port);
        assert.deepEqual(await service.handleInvoke(trustedEvent, { operation: 'listWorkspaces' }), {
          state: 'unavailable',
        });
        assert.equal(service.getStats().lastFailure, 'encoding');
      },
    );
  }
});

test('truncated mid-JSON gzip stream returns unavailable malformed', async () => {
  const gz = zlib.gzipSync(Buffer.from(snapshotJson()));
  const truncated = gz.subarray(0, Math.floor(gz.length / 2));
  await withUpstream(
    (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Encoding': 'gzip' });
      res.end(truncated);
    },
    async ({ port }) => {
      const { service, trustedEvent } = makeService(port);
      assert.deepEqual(await service.handleInvoke(trustedEvent, { operation: 'listWorkspaces' }), {
        state: 'unavailable',
      });
      assert.equal(service.getStats().lastFailure, 'malformed');
    },
  );
});

test('1 KiB per 500 ms drip hits the real 5 s deadline and returns unavailable timeout, not too_large', { timeout: 9000 }, async () => {
  await withUpstream(
    (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      const chunk = Buffer.alloc(1024, 0x20);
      const timer = setInterval(() => {
        if (!res.destroyed) res.write(chunk);
      }, 500);
      res.on('close', () => clearInterval(timer));
    },
    async ({ port }) => {
      const { service, trustedEvent } = makeService(port);
      const started = Date.now();
      const result = await service.handleInvoke(trustedEvent, { operation: 'listWorkspaces' });
      const elapsed = Date.now() - started;
      assert.deepEqual(result, { state: 'unavailable' });
      assert.equal(service.getStats().lastFailure, 'timeout');
      assert.ok(elapsed >= 4500 && elapsed < 7500, `elapsed ${elapsed} ms should be near 5000 ms`);
    },
  );
});

test('upstream port 0 and non-loopback hosts are refused at construction', () => {
  const base = {
    trustedOrigin: TRUSTED_ORIGIN,
    getTrustedFrame: () => ({ url: `${TRUSTED_ORIGIN}/` }),
    now: () => FIXED_NOW,
  };
  assert.throws(() => createWorkspaceReadService({ ...base, upstreamPort: 0 }), /port/i);
  assert.throws(() => createWorkspaceReadService({ ...base, upstreamPort: 8474, upstreamHost: '192.0.2.10' }), /host/i);
});
