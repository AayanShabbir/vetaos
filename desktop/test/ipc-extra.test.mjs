import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import { createWorkspaceReadService } from '../src/workspaceReadService.mjs';

const TRUSTED_ORIGIN = 'http://127.0.0.1:59002';
const FIXED_NOW = Date.parse('2026-12-15T12:00:00.000Z');

test('truncated non-gzip mid-JSON response returns unavailable malformed', async () => {
  const full = JSON.stringify({
    status: 'ok',
    source: 'savant_live_snapshot',
    metadata_only: true,
    read_only: true,
    fetched_at: new Date(FIXED_NOW - 1000).toISOString(),
    workspaces: [{ workspace_id: 'ws-1', name: 'Alpha', status: 'open' }],
    tasks: [],
  });
  const truncated = full.slice(0, Math.floor(full.length / 2));
  const server = http.createServer((_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(truncated);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    const trustedFrame = { url: `${TRUSTED_ORIGIN}/` };
    const service = createWorkspaceReadService({
      upstreamPort: port,
      trustedOrigin: TRUSTED_ORIGIN,
      getTrustedFrame: () => trustedFrame,
      now: () => FIXED_NOW,
    });
    const result = await service.handleInvoke(
      { senderFrame: trustedFrame },
      { operation: 'listWorkspaces' },
    );
    assert.deepEqual(result, { state: 'unavailable' });
    assert.equal(service.getStats().lastFailure, 'malformed');
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
});
