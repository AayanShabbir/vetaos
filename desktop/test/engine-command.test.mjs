import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  ENGINE_COMMAND_CHANNEL,
  commandDigest,
  createDialogConfirm,
  createEngineCommandService,
} from '../src/engineCommandService.mjs';

// Slice P6, contract section 5 plus addendum A4. No Electron window is opened here:
// real-Electron tests stay skipped on this Mac by owner policy.
const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(TEST_DIR, '..', 'src');
const TRUSTED_ORIGIN = 'http://127.0.0.1:4173';
const SESSION_TOKEN = 'sess-p6-secret-token';
const WORKSPACE_ID = 'ws-p6-secret-workspace';
const SHA = 'b'.repeat(64);
const VECTORS = JSON.parse(fs.readFileSync(path.join(TEST_DIR, 'vectors', 'command_digest.json'), 'utf8')).vectors;

const RUN = Object.freeze({
  run_id: 'run-1',
  command_id: 'cmd-1',
  state: 'stopping',
  protocol_id: 'proto-1',
  task_key: 'task',
  content_sha256: SHA,
  started_at: '2026-12-16T00:00:00Z',
  ended_at: null,
  receipt_ref: null,
  error_code: null,
});

function referenceDigest({ taskKey, command, protocolId, protocolDigest }) {
  const canonical = JSON.stringify({
    command,
    protocol_digest: protocolDigest,
    protocol_id: protocolId,
    task_key: taskKey,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

function createEngineStub() {
  const hits = [];
  let respond = (_req, res) => {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  };
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const hit = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      };
      hits.push(hit);
      respond(hit, res);
    });
  });
  return {
    hits,
    reply: (fn) => {
      respond = fn;
    },
    json: (status, body) => {
      respond = (_hit, res) => {
        res.writeHead(status, { 'Content-Type': 'application/json' });
        res.end(typeof body === 'string' ? body : JSON.stringify(body));
      };
    },
    start: () => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port))),
    stop: async () => {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

async function withHarness(fn, options = {}) {
  // An explicit `confirmAnswer: undefined` must reach confirm(), so no destructuring default here.
  const confirmAnswer = 'confirmAnswer' in options ? options.confirmAnswer : true;
  const overrides = options.overrides ?? {};
  const stub = createEngineStub();
  const port = await stub.start();
  const trustedFrame = { url: `${TRUSTED_ORIGIN}/` };
  const confirms = [];
  const confirm = async (spec) => {
    confirms.push(spec);
    const answer = typeof confirmAnswer === 'function' ? confirmAnswer(spec) : confirmAnswer;
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const service = createEngineCommandService({
    engineUrl: `http://127.0.0.1:${port}`,
    sessionToken: SESSION_TOKEN,
    workspaceId: WORKSPACE_ID,
    trustedOrigin: TRUSTED_ORIGIN,
    getTrustedFrame: () => trustedFrame,
    confirm,
    ...overrides,
  });
  const invoke = (request, event = { senderFrame: trustedFrame }) => service.handleInvoke(event, request);
  try {
    await fn({ stub, port, service, invoke, confirms, trustedFrame });
  } finally {
    await stub.stop();
  }
}

const dialogText = (spec) => [spec.title, spec.message, spec.detail].filter((v) => typeof v === 'string').join('\n');

const GET_RUN = { operation: 'getRun', commandId: 'cmd-1' };
const CANCEL = { operation: 'cancel', commandId: 'cmd-1' };
const APPROVE = {
  operation: 'approve',
  commandId: 'cmd-1',
  protocolId: 'proto-1',
  protocolDigest: 'a'.repeat(64),
  taskKey: 'task',
  command: 'ls -la',
};
const RECONCILE = {
  operation: 'reconcile',
  commandId: 'cmd-1',
  runId: 'run-1',
  verdict: 'succeeded',
  evidence: 'operator saw the effect on the host',
};
const ALL_REQUESTS = [GET_RUN, CANCEL, APPROVE, RECONCILE];

// ---------------------------------------------------------------- negative case (required)

test('negative: a subframe or foreign origin is DENIED:untrusted-sender with zero requests and zero dialogs', async () => {
  await withHarness(async ({ stub, invoke, confirms, trustedFrame }) => {
    const subframe = { url: `${TRUSTED_ORIGIN}/` };
    const foreign = { url: 'http://evil.example:4173/' };
    const foreignPort = { url: 'http://127.0.0.1:9999/' };
    for (const request of ALL_REQUESTS) {
      for (const event of [
        { senderFrame: subframe },
        { senderFrame: foreign },
        { senderFrame: foreignPort },
        { senderFrame: null },
        {},
        null,
      ]) {
        await assert.rejects(invoke(request, event), /DENIED:untrusted-sender/);
      }
    }
    // The trusted frame object itself, but navigated to a foreign origin.
    const navigated = createEngineCommandService({
      engineUrl: 'http://127.0.0.1:1',
      sessionToken: SESSION_TOKEN,
      workspaceId: WORKSPACE_ID,
      trustedOrigin: TRUSTED_ORIGIN,
      getTrustedFrame: () => foreign,
      confirm: async (spec) => {
        confirms.push(spec);
        return true;
      },
    });
    for (const request of ALL_REQUESTS) {
      await assert.rejects(navigated.handleInvoke({ senderFrame: foreign }, request), /DENIED:untrusted-sender/);
    }
    const noFrame = createEngineCommandService({
      engineUrl: 'http://127.0.0.1:1',
      sessionToken: SESSION_TOKEN,
      workspaceId: WORKSPACE_ID,
      trustedOrigin: TRUSTED_ORIGIN,
      getTrustedFrame: () => null,
      confirm: async () => true,
    });
    await assert.rejects(noFrame.handleInvoke({ senderFrame: trustedFrame }, GET_RUN), /DENIED:untrusted-sender/);
    assert.equal(stub.hits.length, 0);
    assert.equal(confirms.length, 0);
  });
});

test('negative: an extra workspaceId key is DENIED:malformed-request with zero requests and zero dialogs', async () => {
  await withHarness(async ({ stub, invoke, confirms }) => {
    for (const request of ALL_REQUESTS) {
      await assert.rejects(invoke({ ...request, workspaceId: 'ws-other' }), /DENIED:malformed-request/);
      await assert.rejects(invoke({ ...request, workspaceId: WORKSPACE_ID }), /DENIED:malformed-request/);
      await assert.rejects(invoke({ ...request, workspace_id: 'x' }), /DENIED:malformed-request/);
    }
    assert.equal(stub.hits.length, 0);
    assert.equal(confirms.length, 0);
  });
});

// ---------------------------------------------------------------- validation

test('validation: wrong shape, bad ids, bad values and unknown verbs are denied before any request or dialog', async () => {
  await withHarness(async ({ stub, invoke, confirms }) => {
    const malformed = [
      undefined,
      null,
      'getRun',
      42,
      [],
      Object.create({ operation: 'getRun', commandId: 'cmd-1' }),
      {},
      { operation: 'getRun' },
      { commandId: 'cmd-1' },
      { operation: 'getRun', commandId: 'cmd-1', extra: 1 },
      { operation: 'getRun', commandId: '' },
      { operation: 'getRun', commandId: 7 },
      { operation: 'getRun', commandId: 'content:abc' },
      { operation: 'getRun', commandId: '../etc/passwd' },
      { operation: 'getRun', commandId: 'a b' },
      { operation: 'getRun', commandId: '.leading-dot' },
      { operation: 'getRun', commandId: `a${'b'.repeat(128)}` },
      { operation: 'cancel', commandId: 'cmd/1' },
      { operation: 'cancel', commandId: 'cmd-1', limit: 5 },
      { ...APPROVE, commandId: 'content:x' },
      { ...APPROVE, protocolDigest: 'A'.repeat(64) },
      { ...APPROVE, protocolDigest: 'a'.repeat(63) },
      { ...APPROVE, protocolDigest: 5 },
      { ...APPROVE, protocolId: '' },
      { ...APPROVE, protocolId: 'p'.repeat(129) },
      { ...APPROVE, taskKey: '' },
      { ...APPROVE, taskKey: 't'.repeat(129) },
      { ...APPROVE, command: '' },
      { ...APPROVE, command: 42 },
      { ...APPROVE, command: null },
      { ...APPROVE, command: 'bad \ud800 surrogate' },
      { ...APPROVE, contentSha256: 'a'.repeat(64) },
      (() => {
        const { command, ...rest } = APPROVE;
        return rest;
      })(),
      { ...RECONCILE, verdict: 'maybe' },
      { ...RECONCILE, verdict: 'SUCCEEDED' },
      { ...RECONCILE, evidence: '' },
      { ...RECONCILE, evidence: '   ' },
      { ...RECONCILE, evidence: 'é'.repeat(2049) },
      { ...RECONCILE, evidence: 5 },
      { ...RECONCILE, runId: 'bad id' },
      { ...RECONCILE, runId: 'content:r' },
      { ...RECONCILE, commandId: '' },
    ];
    for (const request of malformed) {
      await assert.rejects(invoke(request), /DENIED:malformed-request/, JSON.stringify(request));
    }
    // Symbol key, accessor and non-plain prototypes.
    const withSymbol = { ...GET_RUN, [Symbol('x')]: 1 };
    await assert.rejects(invoke(withSymbol), /DENIED:malformed-request/);
    const accessor = { operation: 'getRun' };
    Object.defineProperty(accessor, 'commandId', { enumerable: true, get: () => 'cmd-1' });
    await assert.rejects(invoke(accessor), /DENIED:malformed-request/);

    for (const operation of ['listRuns', 'submit', 'execute', 'request', 'fetch', 'revoke', '']) {
      await assert.rejects(invoke({ operation, commandId: 'cmd-1' }), /DENIED:unknown-op/, operation);
    }
    assert.equal(stub.hits.length, 0);
    assert.equal(confirms.length, 0);
  });
});

test('validation: evidence of exactly 4096 UTF-8 bytes and a command of exactly 4000 characters are accepted', async () => {
  await withHarness(async ({ stub, invoke, confirms }) => {
    stub.json(200, { status: 'reconciled' });
    const evidence = 'é'.repeat(2048);
    assert.equal(Buffer.byteLength(evidence), 4096);
    assert.deepEqual(await invoke({ ...RECONCILE, evidence }), { state: 'accepted' });
    stub.json(200, { status: 'approved' });
    // 4000 characters, each outside the BMP: 8000 UTF-16 units, still 4000 characters.
    const command = '\u{1F600}'.repeat(4000);
    assert.deepEqual(await invoke({ ...APPROVE, command }), { state: 'accepted' });
    assert.equal(stub.hits.length, 2);
    assert.equal(confirms.length, 2);
  });
});

// ---------------------------------------------------------------- config

test('config: a blank workspace, blank token or non-loopback engine sends nothing and shows nothing', async () => {
  for (const overrides of [
    { workspaceId: '' },
    { workspaceId: '   ' },
    { workspaceId: undefined },
    { sessionToken: '' },
    { sessionToken: undefined },
    { engineUrl: 'http://example.com:8000' },
    { engineUrl: 'https://127.0.0.1:8000' },
    { engineUrl: 'http://user:pw@127.0.0.1:8000' },
    { engineUrl: undefined },
  ]) {
    await withHarness(
      async ({ stub, invoke, confirms }) => {
        for (const request of ALL_REQUESTS) {
          assert.deepEqual(await invoke(request), { state: 'unavailable' }, JSON.stringify(overrides));
        }
        assert.equal(stub.hits.length, 0);
        assert.equal(confirms.length, 0);
      },
      { overrides },
    );
  }
});

test('config: a token or workspace that cannot be a header value is unavailable before any dialog', async () => {
  for (const overrides of [
    { sessionToken: 'tok\r\nX-Evil: 1' },
    { sessionToken: 'tok\u0000' },
    { workspaceId: 'ws\nx' },
    { workspaceId: 'w\u00e9' },
  ]) {
    await withHarness(
      async ({ stub, invoke, confirms }) => {
        for (const request of ALL_REQUESTS) {
          assert.deepEqual(await invoke(request), { state: 'unavailable' }, JSON.stringify(overrides));
        }
        assert.equal(stub.hits.length, 0);
        assert.equal(confirms.length, 0);
      },
      { overrides },
    );
  }
});

// ---------------------------------------------------------------- getRun

test('getRun: one GET with session headers, fixed path, projected live result, no body', async () => {
  await withHarness(async ({ stub, invoke, confirms }) => {
    stub.json(200, { run: { ...RUN }, readback: { status: 'succeeded' } });
    const result = await invoke(GET_RUN);
    assert.deepEqual(result, { state: 'live', run: { ...RUN }, readback: { status: 'succeeded' } });
    assert.equal(stub.hits.length, 1);
    const hit = stub.hits[0];
    assert.equal(hit.method, 'GET');
    assert.equal(hit.url, '/engine/v1/commands/cmd-1');
    assert.equal(hit.headers['x-session-token'], SESSION_TOKEN);
    assert.equal(hit.headers['x-workspace-id'], WORKSPACE_ID);
    assert.equal(hit.body, '');
    assert.equal(confirms.length, 0);
    assert.doesNotMatch(JSON.stringify(result), new RegExp(`${SESSION_TOKEN}|${WORKSPACE_ID}`));

    stub.json(200, { run: { ...RUN, command_id: 'cmd:1.a-b_c', state: 'unknown' }, readback: null });
    const encoded = await invoke({ operation: 'getRun', commandId: 'cmd:1.a-b_c' });
    assert.equal(encoded.state, 'live');
    assert.equal(encoded.readback, null);
    assert.equal(stub.hits[1].url, '/engine/v1/commands/cmd%3A1.a-b_c');
  });
});

test('getRun: every run state parses, and a malformed or mismatched reply is unavailable', async () => {
  await withHarness(async ({ stub, invoke }) => {
    for (const state of ['queued', 'running', 'stopping', 'succeeded', 'failed', 'cancelled', 'unknown']) {
      stub.json(200, { run: { ...RUN, state }, readback: null });
      assert.equal((await invoke(GET_RUN)).state, 'live', state);
    }
    const { error_code, ...missing } = RUN;
    const bad = [
      { run: { ...RUN, state: 'bogus' }, readback: null },
      { run: { ...RUN, extra: 1 }, readback: null },
      { run: missing, readback: null },
      { run: { ...RUN, started_at: 'yesterday' }, readback: null },
      { run: { ...RUN, content_sha256: 'zz' }, readback: null },
      { run: { ...RUN, command_id: 'someone-else' }, readback: null },
      { run: { ...RUN }, readback: { status: 'ok', extra: 1 } },
      { run: { ...RUN }, readback: 'text' },
      { run: { ...RUN } },
      { run: { ...RUN }, readback: null, extra: 1 },
      { run: null, readback: null },
      [],
      'not-an-object',
    ];
    for (const body of bad) {
      stub.json(200, body);
      assert.deepEqual(await invoke(GET_RUN), { state: 'unavailable' }, JSON.stringify(body));
    }
    stub.json(200, '{not json');
    assert.deepEqual(await invoke(GET_RUN), { state: 'unavailable' });
    stub.json(200, JSON.stringify({ run: { ...RUN }, readback: null, pad: 'x'.repeat(70_000) }));
    assert.deepEqual(await invoke(GET_RUN), { state: 'unavailable' });
  });
});

test('getRun: protocol_id, task_key and content_sha256 may be null (stopped before any claim), nothing else may', async () => {
  await withHarness(async ({ stub, invoke }) => {
    const nulls = { protocol_id: null, task_key: null, content_sha256: null };
    stub.json(200, { run: { ...RUN, ...nulls, state: 'cancelled', ended_at: '2026-12-16T00:00:00Z' }, readback: null });
    assert.deepEqual(await invoke(GET_RUN), {
      state: 'live',
      run: { ...RUN, ...nulls, state: 'cancelled', ended_at: '2026-12-16T00:00:00Z' },
      readback: null,
    });
    // A run from before schema v2: only the digest is null.
    const legacy = { ...RUN, state: 'succeeded', content_sha256: null, ended_at: '2026-12-16T00:00:01Z', receipt_ref: 'run-1' };
    stub.json(200, { run: legacy, readback: null });
    assert.deepEqual(await invoke(GET_RUN), { state: 'live', run: legacy, readback: null });
    for (const key of ['protocol_id', 'task_key', 'content_sha256']) {
      stub.json(200, { run: { ...RUN, [key]: null }, readback: null });
      const result = await invoke(GET_RUN);
      assert.equal(result.state, 'live', key);
      assert.equal(result.run[key], null, key);
    }
    // Everything else stays strict.
    const strict = [
      ...['run_id', 'command_id', 'state', 'started_at'].map((key) => ({ ...RUN, [key]: null })),
      ...['protocol_id', 'task_key'].flatMap((key) =>
        ['', '   ', 5, false, {}, [], 'x'.repeat(129)].map((value) => ({ ...RUN, [key]: value })),
      ),
      ...['', 'zz', 'A'.repeat(64), 'b'.repeat(63), 5, false, {}].map((value) => ({ ...RUN, content_sha256: value })),
    ];
    for (const run of strict) {
      stub.json(200, { run, readback: null });
      assert.deepEqual(await invoke(GET_RUN), { state: 'unavailable' }, JSON.stringify(run).slice(0, 120));
    }
  });
});

test('getRun: oversized fields and fields echoing the session token or workspace id are unavailable', async () => {
  await withHarness(async ({ stub, invoke }) => {
    const bad = [
      { run: { ...RUN, receipt_ref: SESSION_TOKEN }, readback: null },
      { run: { ...RUN, error_code: `x-${WORKSPACE_ID}-y` }, readback: null },
      { run: { ...RUN }, readback: { status: `ok ${SESSION_TOKEN}` } },
      { run: { ...RUN, receipt_ref: 'r'.repeat(257) }, readback: null },
      { run: { ...RUN, error_code: 'e'.repeat(257) }, readback: null },
      { run: { ...RUN }, readback: { status: 's'.repeat(257) } },
      { run: { ...RUN, protocol_id: 'p'.repeat(129) }, readback: null },
      { run: { ...RUN, task_key: 't'.repeat(129) }, readback: null },
      { run: { ...RUN, run_id: WORKSPACE_ID }, readback: null },
    ];
    for (const body of bad) {
      stub.json(200, body);
      assert.deepEqual(await invoke(GET_RUN), { state: 'unavailable' }, JSON.stringify(body).slice(0, 80));
    }
    stub.json(200, { run: { ...RUN, receipt_ref: 'r'.repeat(256), error_code: 'e'.repeat(256) }, readback: { status: 's'.repeat(256) } });
    assert.equal((await invoke(GET_RUN)).state, 'live');
  });
});

test('getRun: 401/403 is denied, an allowlisted code is rejected, anything else is unavailable', async () => {
  await withHarness(async ({ stub, invoke }) => {
    stub.json(403, { detail: 'forbidden' });
    assert.deepEqual(await invoke(GET_RUN), { state: 'denied' });
    stub.json(401, { detail: 'Authentication required' });
    assert.deepEqual(await invoke(GET_RUN), { state: 'denied' });
    stub.json(404, { detail: 'RunNotFound: command not found' });
    assert.deepEqual(await invoke(GET_RUN), { state: 'rejected', code: 'RunNotFound' });
    stub.json(500, { detail: 'boom' });
    assert.deepEqual(await invoke(GET_RUN), { state: 'unavailable' });
    stub.json(503, '<html>bad gateway</html>');
    assert.deepEqual(await invoke(GET_RUN), { state: 'unavailable' });
    stub.reply((_hit, res) => res.socket.destroy());
    assert.deepEqual(await invoke(GET_RUN), { state: 'unavailable' });
  });
});

test('getRun: a silent Engine ends in unavailable after the timeout, with one request and no retry', async () => {
  await withHarness(
    async ({ stub, invoke }) => {
      stub.reply(() => {});
      const started = Date.now();
      assert.deepEqual(await invoke(GET_RUN), { state: 'unavailable' });
      assert.ok(Date.now() - started < 3000);
      await new Promise((resolve) => setTimeout(resolve, 250));
      assert.equal(stub.hits.length, 1);
    },
    { overrides: { timeoutMs: 150 } },
  );
});

// ---------------------------------------------------------------- cancel

test('cancel: one POST with no dialog and an empty explicit body; 200 and 202 are accepted', async () => {
  await withHarness(async ({ stub, invoke, confirms }) => {
    stub.json(200, { status: 'cancelled', command_id: 'cmd-1' });
    assert.deepEqual(await invoke(CANCEL), { state: 'accepted' });
    stub.json(202, { status: 'stopping', command_id: 'cmd-1' });
    assert.deepEqual(await invoke(CANCEL), { state: 'accepted' });
    assert.equal(stub.hits.length, 2);
    for (const hit of stub.hits) {
      assert.equal(hit.method, 'POST');
      assert.equal(hit.url, '/engine/v1/commands/cmd-1/cancel');
      assert.equal(hit.headers['x-session-token'], SESSION_TOKEN);
      assert.equal(hit.headers['x-workspace-id'], WORKSPACE_ID);
      assert.equal(hit.headers['content-length'], '0');
      assert.equal(hit.headers['transfer-encoding'], undefined);
      assert.equal(hit.body, '');
    }
    assert.equal(confirms.length, 0);
  });
});

test('cancel: engine refusals map to rejected codes, 403 to denied, and an odd 200 to indeterminate', async () => {
  await withHarness(async ({ stub, invoke }) => {
    stub.json(409, { detail: 'CommandNotCancellable: run is unknown' });
    assert.deepEqual(await invoke(CANCEL), { state: 'rejected', code: 'CommandNotCancellable' });
    stub.json(409, { detail: 'CommandIdConflict: other workspace' });
    assert.deepEqual(await invoke(CANCEL), { state: 'rejected', code: 'CommandIdConflict' });
    stub.json(403, { detail: 'forbidden' });
    assert.deepEqual(await invoke(CANCEL), { state: 'denied' });
    stub.json(200, { status: 'weird' });
    assert.deepEqual(await invoke(CANCEL), { state: 'indeterminate' });
    stub.json(200, 'not json');
    assert.deepEqual(await invoke(CANCEL), { state: 'indeterminate' });
    assert.equal(stub.hits.length, 5);
  });
});

// ---------------------------------------------------------------- approve (addendum A4)

test('approve: the dialog shows workspace, ids and the full command, and the digest sent is the digest of that command', async () => {
  await withHarness(async ({ stub, invoke, confirms }) => {
    stub.json(200, { status: 'approved', command_id: 'cmd-1' });
    assert.deepEqual(await invoke(APPROVE), { state: 'accepted' });
    assert.equal(confirms.length, 1);
    const text = dialogText(confirms[0]);
    for (const shown of [WORKSPACE_ID, 'cmd-1', 'proto-1', 'task', 'ls -la']) {
      assert.ok(text.includes(shown), `dialog must show ${shown}`);
    }
    assert.ok(!text.includes(SESSION_TOKEN));
    const expected = referenceDigest({
      taskKey: 'task',
      command: 'ls -la',
      protocolId: 'proto-1',
      protocolDigest: APPROVE.protocolDigest,
    });
    assert.ok(text.includes(expected), 'dialog shows the digest of the command it shows');
    assert.equal(stub.hits.length, 1);
    const hit = stub.hits[0];
    assert.equal(hit.method, 'POST');
    assert.equal(hit.url, '/engine/v1/commands/cmd-1/approval');
    assert.equal(hit.headers['x-session-token'], SESSION_TOKEN);
    assert.equal(hit.headers['x-workspace-id'], WORKSPACE_ID);
    assert.match(hit.headers['content-type'], /^application\/json/);
    assert.equal(hit.headers['content-length'], String(Buffer.byteLength(hit.body)));
    assert.equal(hit.headers['transfer-encoding'], undefined);
    assert.deepEqual(JSON.parse(hit.body), { approved_digest: expected });
  });
});

test('approve: control and bidirectional characters are escaped, and the digest still covers the raw text', async () => {
  await withHarness(async ({ stub, invoke, confirms }) => {
    stub.json(200, { status: 'approved' });
    const command = 'echo hi\n\u0000\u202Ex\\y\u2028\u200B\u007F';
    assert.deepEqual(await invoke({ ...APPROVE, command }), { state: 'accepted' });
    const text = dialogText(confirms[0]);
    assert.ok(
      text.includes('echo hi\\u{A}\\u{0}\\u{202E}x\\\\y\\u{2028}\\u{200B}\\u{7F}'),
      `escaped command not found in: ${JSON.stringify(text)}`,
    );
    // Only newline separators between dialog lines may remain; the command adds none.
    assert.doesNotMatch(text.replaceAll('\n', ''), /[\p{Cc}\p{Cf}\u2028\u2029]/u);
    const lines = text.split('\n');
    assert.ok(lines.some((line) => line.includes('echo hi\\u{A}')), 'the command stays on one dialog line');
    const sent = JSON.parse(stub.hits[0].body).approved_digest;
    assert.equal(
      sent,
      referenceDigest({ taskKey: 'task', command, protocolId: 'proto-1', protocolDigest: APPROVE.protocolDigest }),
    );
    assert.ok(text.includes(sent));
  });
});

test('approve: a command over 4000 characters is rejected content_too_long with no dialog and no request', async () => {
  await withHarness(async ({ stub, invoke, confirms }) => {
    assert.deepEqual(await invoke({ ...APPROVE, command: 'x'.repeat(4001) }), {
      state: 'rejected',
      code: 'content_too_long',
    });
    assert.deepEqual(await invoke({ ...APPROVE, command: '\u{1F600}'.repeat(4001) }), {
      state: 'rejected',
      code: 'content_too_long',
    });
    assert.equal(stub.hits.length, 0);
    assert.equal(confirms.length, 0);
  });
});

test('approve: a declined, thrown, or non-true answer sends nothing', async () => {
  for (const confirmAnswer of [false, undefined, null, 'yes', 1, new Error('dialog failed')]) {
    await withHarness(
      async ({ stub, invoke, confirms }) => {
        const result = await invoke(APPROVE);
        assert.deepEqual(result, { state: 'declined' });
        assert.deepEqual(await invoke(RECONCILE), { state: 'declined' });
        assert.equal(confirms.length, 2);
        assert.equal(stub.hits.length, 0);
      },
      { confirmAnswer },
    );
  }
});

test('approve: digests match every shared vector (JS and Python agree byte for byte)', async () => {
  assert.equal(VECTORS.length, 8);
  for (const v of VECTORS) {
    const digest = commandDigest({
      taskKey: v.task_key,
      command: v.command,
      protocolId: v.protocol_id,
      protocolDigest: v.protocol_digest,
    });
    assert.equal(digest, v.sha256, JSON.stringify(v.command));
  }
  await withHarness(async ({ stub, invoke }) => {
    stub.json(200, { status: 'approved' });
    for (const v of VECTORS.filter((x) => typeof x.command === 'string' && x.command.length > 0)) {
      const before = stub.hits.length;
      const result = await invoke({
        operation: 'approve',
        commandId: 'cmd-v',
        protocolId: v.protocol_id,
        protocolDigest: v.protocol_digest,
        taskKey: v.task_key,
        command: v.command,
      });
      assert.deepEqual(result, { state: 'accepted' }, JSON.stringify(v.command));
      assert.equal(JSON.parse(stub.hits[before].body).approved_digest, v.sha256, JSON.stringify(v.command));
    }
  });
});

test('approve: refusals are rejected with an allowlisted code and never echo raw engine text', async () => {
  await withHarness(async ({ stub, invoke }) => {
    for (const [status, detail, code] of [
      [400, 'approval_expired: grant lapsed at 12:00', 'approval_expired'],
      [409, 'command_already_claimed: run exists', 'command_already_claimed'],
      [400, 'approval_content_mismatch: digest differs', 'approval_content_mismatch'],
      [503, 'owner_lost: dispatcher owner epoch is no longer held', 'owner_lost'],
      [410, 'legacy_route_removed: retired', 'legacy_route_removed'],
      [400, 'secret_internal_detail: stack at /srv/app.py', 'unspecified'],
      [400, 'no colon here at all', 'unspecified'],
    ]) {
      stub.json(status, { detail });
      const result = await invoke(APPROVE);
      assert.deepEqual(result, { state: 'rejected', code }, detail);
      assert.doesNotMatch(JSON.stringify(result), /grant lapsed|srv\/app|dispatcher|retired/);
    }
    stub.json(422, { detail: [{ loc: ['body', 'approved_digest'], msg: 'bad' }] });
    assert.deepEqual(await invoke(APPROVE), { state: 'rejected', code: 'unspecified' });
    stub.json(403, { detail: 'Approval requires role lead_engineer or architect' });
    assert.deepEqual(await invoke(APPROVE), { state: 'denied' });
  });
});

test('approve: no valid reply after the mutation is indeterminate, with exactly one request and no retry', async () => {
  const cases = {
    'garbage 200': (_hit, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('<<<not json');
    },
    'wrong 200 shape': (_hit, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'nope' }));
    },
    'oversize 200': (_hit, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'approved', pad: 'x'.repeat(70_000) }));
    },
    'dropped connection': (_hit, res) => res.socket.destroy(),
    'plain 502': (_hit, res) => {
      res.writeHead(502, { 'Content-Type': 'text/plain' });
      res.end('bad gateway');
    },
    'unparsable 500': (_hit, res) => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end('oops');
    },
    redirect: (_hit, res) => {
      res.writeHead(302, { Location: 'http://127.0.0.1:1/' });
      res.end();
    },
    silent: () => {},
  };
  for (const [name, reply] of Object.entries(cases)) {
    for (const request of [APPROVE, RECONCILE, CANCEL]) {
      // The contract fixes no reconcile reply body, so a differently shaped 200 is still accepted there.
      if (name === 'wrong 200 shape' && request === RECONCILE) continue;
      await withHarness(
        async ({ stub, invoke }) => {
          stub.reply(reply);
          assert.deepEqual(await invoke(request), { state: 'indeterminate' }, `${name} ${request.operation}`);
          await new Promise((resolve) => setTimeout(resolve, 250));
          assert.equal(stub.hits.length, 1, `${name} ${request.operation}: no retry`);
        },
        { overrides: { timeoutMs: 200 } },
      );
    }
  }
});

test('approve: an unreachable Engine after the dialog is indeterminate, one attempt only', async () => {
  const stub = createEngineStub();
  const port = await stub.start();
  await stub.stop();
  const trustedFrame = { url: `${TRUSTED_ORIGIN}/` };
  let confirmed = 0;
  const service = createEngineCommandService({
    engineUrl: `http://127.0.0.1:${port}`,
    sessionToken: SESSION_TOKEN,
    workspaceId: WORKSPACE_ID,
    trustedOrigin: TRUSTED_ORIGIN,
    getTrustedFrame: () => trustedFrame,
    confirm: async () => {
      confirmed += 1;
      return true;
    },
  });
  assert.deepEqual(await service.handleInvoke({ senderFrame: trustedFrame }, APPROVE), { state: 'indeterminate' });
  assert.equal(confirmed, 1);
});

test('approve: a non-error status never reads as a rejection, and lone surrogates in ids are malformed', async () => {
  await withHarness(async ({ stub, invoke, confirms }) => {
    for (const status of [200, 202, 302]) {
      for (const request of [APPROVE, CANCEL]) {
        stub.json(status, { detail: 'owner_lost: dispatcher owner epoch is no longer held' });
        assert.deepEqual(await invoke(request), { state: 'indeterminate' }, `${status} ${request.operation}`);
      }
    }
    assert.equal(stub.hits.length, 6);
    const before = { hits: stub.hits.length, confirms: confirms.length };
    await assert.rejects(invoke({ ...APPROVE, protocolId: 'proto-\ud800' }), /DENIED:malformed-request/);
    await assert.rejects(invoke({ ...APPROVE, taskKey: 'task-\udc00' }), /DENIED:malformed-request/);
    assert.equal(stub.hits.length, before.hits);
    assert.equal(confirms.length, before.confirms);
  });
});

// ---------------------------------------------------------------- reconcile

test('reconcile: the dialog shows workspace, ids, verdict and evidence; one POST carries the contract body', async () => {
  await withHarness(async ({ stub, invoke, confirms }) => {
    stub.json(200, { status: 'reconciled' });
    const evidence = 'host log\nshows effect\u202E';
    assert.deepEqual(await invoke({ ...RECONCILE, evidence, verdict: 'not_applied' }), { state: 'accepted' });
    assert.equal(confirms.length, 1);
    const text = dialogText(confirms[0]);
    for (const shown of [WORKSPACE_ID, 'cmd-1', 'run-1', 'not_applied', 'host log\\u{A}shows effect\\u{202E}']) {
      assert.ok(text.includes(shown), `dialog must show ${shown}`);
    }
    assert.doesNotMatch(text.replaceAll('\n', ''), /[\p{Cc}\p{Cf}\u2028\u2029]/u);
    assert.equal(stub.hits.length, 1);
    const hit = stub.hits[0];
    assert.equal(hit.method, 'POST');
    assert.equal(hit.url, '/engine/v1/commands/cmd-1/reconcile');
    assert.equal(hit.headers['content-length'], String(Buffer.byteLength(hit.body)));
    assert.deepEqual(JSON.parse(hit.body), { verdict: 'not_applied', evidence, expected_run_id: 'run-1' });
  });
});

test('reconcile: engine refusals map to codes; a stale run id is rejected, not retried', async () => {
  await withHarness(async ({ stub, invoke }) => {
    stub.json(409, { detail: 'Superseded: run changed' });
    assert.deepEqual(await invoke(RECONCILE), { state: 'rejected', code: 'Superseded' });
    stub.json(404, { detail: 'RunNotFound: x' });
    assert.deepEqual(await invoke(RECONCILE), { state: 'rejected', code: 'RunNotFound' });
    stub.json(403, { detail: 'Reconcile requires role' });
    assert.deepEqual(await invoke(RECONCILE), { state: 'denied' });
    assert.equal(stub.hits.length, 3);
  });
});

// ---------------------------------------------------------------- dialog adapter

test('createDialogConfirm: Cancel/Confirm buttons, default and cancel on Cancel, true only for Confirm', async () => {
  const calls = [];
  const make = (impl) =>
    createDialogConfirm({
      dialog: {
        showMessageBox: async (...args) => {
          calls.push(args);
          return impl(...args);
        },
      },
      getWindow: () => ({ id: 'win' }),
    });
  assert.equal(await make(() => ({ response: 1 }))({ title: 'T', message: 'M', detail: 'D' }), true);
  const options = calls[0][calls[0].length - 1];
  assert.deepEqual(options.buttons, ['Cancel', 'Confirm']);
  assert.equal(options.defaultId, 0);
  assert.equal(options.cancelId, 0);
  assert.equal(options.message, 'M');
  assert.equal(options.detail, 'D');
  assert.equal(await make(() => ({ response: 0 }))({ title: 'T', message: 'M', detail: 'D' }), false);
  assert.equal(await make(() => ({}))({ title: 'T', message: 'M', detail: 'D' }), false);
  assert.equal(
    await make(() => {
      throw new Error('no window');
    })({ title: 'T', message: 'M', detail: 'D' }),
    false,
  );
});

// ---------------------------------------------------------------- preload and main wiring

function loadPreload() {
  const exposed = {};
  const invokes = [];
  const electron = {
    contextBridge: { exposeInMainWorld: (name, value) => (exposed[name] = value) },
    ipcRenderer: {
      invoke: (channel, payload) => {
        invokes.push([channel, payload]);
        return Promise.resolve('sent');
      },
      on: () => {},
    },
  };
  const code = fs.readFileSync(path.join(SRC_DIR, 'preload.cjs'), 'utf8');
  const run = new Function('require', 'window', 'module', code);
  run(
    (name) => {
      assert.equal(name, 'electron');
      return electron;
    },
    { dispatchEvent: () => {}, postMessage: () => {} },
    {},
  );
  return { api: exposed.vetaosDesktop, invokes };
}

test('preload: engine is a frozen four-verb object that builds fixed literals and drops extra keys', async () => {
  assert.equal(ENGINE_COMMAND_CHANNEL, 'vetaos:engine-command');
  const { api, invokes } = loadPreload();
  assert.equal(typeof api.listRuns, 'function', 'the read-only ledger channel stays');
  assert.ok(Object.isFrozen(api.engine));
  assert.deepEqual(Object.keys(api.engine).sort(), ['approve', 'cancel', 'getRun', 'reconcile']);
  assert.deepEqual(
    Object.keys(api).filter((k) => /submit|execute|request|fetch|http|url|ipc/i.test(k)),
    [],
  );

  await api.engine.getRun('cmd-1');
  await api.engine.cancel('cmd-1');
  await api.engine.approve({ ...APPROVE, operation: 'submit', workspaceId: 'ws-evil', extra: 1 });
  await api.engine.reconcile({ ...RECONCILE, operation: 'execute', workspaceId: 'ws-evil', extra: 1 });
  assert.deepEqual(invokes, [
    [ENGINE_COMMAND_CHANNEL, { operation: 'getRun', commandId: 'cmd-1' }],
    [ENGINE_COMMAND_CHANNEL, { operation: 'cancel', commandId: 'cmd-1' }],
    [
      ENGINE_COMMAND_CHANNEL,
      {
        operation: 'approve',
        commandId: APPROVE.commandId,
        protocolId: APPROVE.protocolId,
        protocolDigest: APPROVE.protocolDigest,
        taskKey: APPROVE.taskKey,
        command: APPROVE.command,
      },
    ],
    [
      ENGINE_COMMAND_CHANNEL,
      {
        operation: 'reconcile',
        commandId: RECONCILE.commandId,
        runId: RECONCILE.runId,
        verdict: RECONCILE.verdict,
        evidence: RECONCILE.evidence,
      },
    ],
  ]);
  for (const [, payload] of invokes) {
    assert.ok(!('workspaceId' in payload));
  }
  // Hostile arguments cannot smuggle keys: the literal has the same keys every time.
  await api.engine.approve(null);
  await api.engine.reconcile(undefined);
  assert.deepEqual(Object.keys(invokes[4][1]), Object.keys(invokes[2][1]));
  assert.deepEqual(Object.keys(invokes[5][1]), Object.keys(invokes[3][1]));
});

test('preload: no token, workspace or Engine address appears in the preload source', () => {
  const source = fs.readFileSync(path.join(SRC_DIR, 'preload.cjs'), 'utf8');
  assert.doesNotMatch(source, /workspaceId|sessionToken|VETAOS_ENGINE|X-Session|X-Workspace/);
});

test('main: the channel is imported, registered with the shared trusted frame, and removed on cleanup', () => {
  const source = fs.readFileSync(path.join(SRC_DIR, 'main.mjs'), 'utf8');
  assert.match(source, /from '\.\/engineCommandService\.mjs'/);
  assert.match(source, /ipcMain\.handle\(ENGINE_COMMAND_CHANNEL,/);
  assert.match(source, /ipcMain\.removeHandler\(ENGINE_COMMAND_CHANNEL\)/);
  const start = source.indexOf('createEngineCommandService({');
  assert.ok(start > 0, 'service is created in main');
  const block = source.slice(start, source.indexOf('});', start));
  assert.match(block, /sessionToken: process\.env\.VETAOS_ENGINE_SESSION_TOKEN/);
  assert.match(block, /workspaceId: process\.env\.VETAOS_ENGINE_WORKSPACE_ID/);
  assert.match(block, /engineUrl: process\.env\.VETAOS_ENGINE_URL/);
  assert.match(
    block,
    /getTrustedFrame: \(\) => \(mainWindow && !mainWindow\.isDestroyed\(\) \? mainWindow\.webContents\.mainFrame : null\)/,
  );
  assert.match(block, /confirm:/);
  assert.match(source, /createDialogConfirm\(/);
});
