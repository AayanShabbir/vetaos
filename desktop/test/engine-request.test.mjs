import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

import {
  ENGINE_REQUEST_CHANNEL,
  canonicalTerms,
  createEngineRequestService,
  parseStream,
} from '../src/engineRequestService.mjs';
import { escapeDialogValue } from '../src/engineCommandService.mjs';
import { parseEngineUrl } from '../src/ledgerReadService.mjs';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(TEST_DIR, '..', 'src');
const ORIGIN = 'http://127.0.0.1:4173';
const TOKEN = 'fake-session-token';
const WORKSPACE = 'ws-fake';
const NOW = Date.parse('2026-12-23T10:00:00.000Z');
const { vectors } = JSON.parse(fs.readFileSync(path.join(TEST_DIR, 'vectors', 'request_digest.json'), 'utf8'));
const sha = (text) => createHash('sha256').update(text, 'utf8').digest('hex');

// Given by the real Engine; engine/tests/test_e2_reports_cost.py fails when it answers something else.
const ANSWERS = JSON.parse(fs.readFileSync(path.join(TEST_DIR, 'vectors', 'engine_answers.json'), 'utf8'));
const USAGE = ANSWERS.draft.usage;
const RUN = {
  run_id: 'run-1',
  parent_run_id: null,
  harness: 'claude',
  kind: 'lead',
  state: 'running',
  retry_of: null,
  usage: { tokens_in: null, tokens_out: null, tokens_cached: null, cost_usd: null, cost_source: null },
};

function requestBody(vector = vectors[0], overrides = {}) {
  const t = vector.terms;
  return {
    request_id: 'req-1',
    state: 'draft',
    reason: null,
    checked: false,
    kind: t.kind,
    goal: t.goal,
    repo: t.repo,
    base_sha: t.base_sha,
    lead_harness: t.lead_harness,
    harnesses: t.harnesses,
    paths: t.paths,
    max_runs: t.max_runs,
    max_minutes: t.max_minutes,
    runs_used: 0,
    repair_rounds: 0,
    patch_sha256: null,
    digest: vector.digest,
    terms: t,
    runs: [],
    usage: USAGE,
    ...overrides,
  };
}

const LIST_ROW = {
  request_id: 'req-1',
  state: 'done',
  reason: null,
  checked: true,
  kind: 'change',
  goal: 'Fix it',
  repo: 'vetaos',
  lead_harness: 'claude',
  harnesses: ['claude'],
  runs_used: 2,
  max_runs: 6,
  created_at: '2026-12-23T09:00:00.000Z',
  deadline_at: null,
  run_states: [],
};

const CREATE = {
  operation: 'create',
  goal: 'Fix it',
  kind: 'change',
  repo: 'vetaos',
  baseSha: 'a'.repeat(40),
  leadHarness: 'claude',
  harnesses: ['claude'],
  paths: ['engine/'],
  maxRuns: 6,
  maxMinutes: 60,
};

async function withEngine(respond, fn, overrides = {}) {
  const hits = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const hit = { method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString() };
      hits.push(hit);
      const answer = respond(hit, res);
      if (!answer) return;
      res.writeHead(answer[0], { 'Content-Type': 'application/json', ...answer[2] });
      res.end(typeof answer[1] === 'string' ? answer[1] : JSON.stringify(answer[1]));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const frame = { url: `${ORIGIN}/` };
  const confirms = [];
  const service = createEngineRequestService({
    engineUrl: `http://127.0.0.1:${server.address().port}`,
    sessionToken: TOKEN,
    workspaceId: WORKSPACE,
    trustedOrigin: ORIGIN,
    getTrustedFrame: () => frame,
    confirm: async (spec) => {
      confirms.push(spec);
      return true;
    },
    now: () => NOW,
    watchMs: 300,
    ...overrides,
  });
  try {
    await fn({
      hits,
      confirms,
      service,
      invoke: (request, event = { senderFrame: frame }) => service.handleInvoke(event, request),
    });
  } finally {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

test('engine address: loopback or one exact Tailscale origin, nothing else', () => {
  assert.deepEqual(parseEngineUrl('http://100.64.0.1:8000'), { host: '100.64.0.1', port: 8000 });
  assert.deepEqual(parseEngineUrl('http://100.127.255.254:8000'), { host: '100.127.255.254', port: 8000 });
  assert.deepEqual(parseEngineUrl('http://127.0.0.1:8000'), { host: '127.0.0.1', port: 8000 });
  for (const bad of [
    'http://100.63.255.255:8000',
    'http://100.128.0.1:8000',
    'http://192.168.1.2:8000',
    'http://10.0.0.1:8000',
    'https://100.64.0.1:8000',
    'http://100.64.0.1:8000/',
    'http://100.64.0.1:8000/x',
    'http://user@100.64.0.1:8000',
    'http://100.64.1:8000',
    'http://100.64.0.1.example.com:8000',
    'http://rig.example.ts.net:8000',
    ' http://100.64.0.1:8000',
  ]) {
    assert.equal(parseEngineUrl(bad), null, bad);
  }
});

test('canonical terms hash to the digest the Engine computes', () => {
  for (const { name, terms, digest } of vectors) assert.equal(sha(canonicalTerms(terms)), digest, name);
});

test('untrusted senders and malformed payloads are refused before any call', async () => {
  await withEngine(
    () => [200, {}],
    async ({ invoke, hits }) => {
      await assert.rejects(invoke({ operation: 'stopAll' }, { senderFrame: { url: `${ORIGIN}/` } }), /untrusted-sender/);
      await assert.rejects(invoke({ operation: 'merge' }), /unknown-op/);
      await assert.rejects(invoke({ operation: 'toString' }), /unknown-op/);
      for (const bad of [
        null,
        [],
        { operation: 'stopAll', engineUrl: 'http://100.64.0.1:8000' },
        { operation: 'list' },
        { operation: 'list', before: 'a b' },
        { operation: 'read', requestId: '../x' },
        { operation: 'approve', requestId: 'req-1' },
        { operation: 'approve', requestId: 'req-1', digest: 'a'.repeat(63) },
        { operation: 'watch', requestId: 'req-1', after: 'run-1' },
        { operation: 'watch', requestId: 'req-1', after: 'run-1:1\r\nX: 1' },
        { operation: 'stopBranch', runId: '' },
        { operation: 'tools', days: 30 },
        { operation: 'usage' },
        { operation: 'usage', days: 0 },
        { operation: 'usage', days: 401 },
        { operation: 'usage', days: 1.5 },
        { operation: 'usage', days: '7' },
        { ...CREATE, goal: '  ' },
        { ...CREATE, goal: 'a\0b' },
        { ...CREATE, kind: 'merge' },
        { ...CREATE, baseSha: 'main' },
        { ...CREATE, leadHarness: 'codex' },
        { ...CREATE, harnesses: ['claude', 'claude'] },
        { ...CREATE, paths: [] },
        { ...CREATE, paths: ['../etc'] },
        { ...CREATE, paths: ['/etc'] },
        { ...CREATE, maxRuns: 21 },
        { ...CREATE, maxMinutes: 4 },
      ]) {
        await assert.rejects(invoke(bad), /malformed-request/, JSON.stringify(bad));
      }
      assert.deepEqual(await invoke({ ...CREATE, goal: 'x'.repeat(2001) }), { state: 'rejected', code: 'goal_too_long' });
      assert.equal(hits.length, 0);
    },
  );
});

test('create, list and stops call the exact routes with the session in main', async () => {
  await withEngine(
    ({ method, url }) => {
      if (method === 'POST' && url === '/engine/v1/requests') return [201, { request_id: 'req-1', state: 'draft' }];
      if (method === 'GET') return [200, { requests: [LIST_ROW], next: 'req-1' }];
      if (url === '/engine/v1/dispatch/stop-all') return [200, { stopped_requests: ['req-1'] }];
      if (url.startsWith('/engine/v1/requests/')) return [200, { state: 'stopped', stopped: ['run-1'], cancelled: [] }];
      return [200, { stopped: ['run-1'], cancelled: [] }];
    },
    async ({ invoke, hits }) => {
      assert.deepEqual(await invoke(CREATE), { state: 'accepted', request_id: 'req-1' });
      assert.deepEqual(await invoke({ operation: 'list', before: 'req-9' }), {
        state: 'live',
        fetched_at: '2026-12-23T10:00:00.000Z',
        requests: [LIST_ROW],
        next: 'req-1',
      });
      for (const request of [
        { operation: 'stopBranch', runId: 'run-1' },
        { operation: 'stopRequest', requestId: 'req-1' },
        { operation: 'stopAll' },
      ]) {
        assert.deepEqual(await invoke(request), { state: 'accepted' });
      }
      assert.deepEqual(
        hits.map((hit) => `${hit.method} ${hit.url}`),
        [
          'POST /engine/v1/requests',
          'GET /engine/v1/requests?before=req-9',
          'POST /engine/v1/runs/run-1/stop-branch',
          'POST /engine/v1/requests/req-1/stop',
          'POST /engine/v1/dispatch/stop-all',
        ],
      );
      assert.equal(JSON.parse(hits[0].body).base_sha, CREATE.baseSha);
      for (const hit of hits) assert.equal(hit.headers['x-session-token'], TOKEN);
    },
  );
});

test('stopping a request is accepted only when the Engine says it is stopped', async () => {
  const cases = [
    ['stopped', { state: 'accepted' }],
    ['draft', { state: 'rejected', code: 'not_stoppable' }],
    ['done', { state: 'rejected', code: 'not_stoppable' }],
    ['active', { state: 'indeterminate' }],
    ['surprise', { state: 'indeterminate' }],
    [undefined, { state: 'indeterminate' }],
  ];
  for (const [state, expected] of cases) {
    await withEngine(
      () => [200, { state, stopped: [], cancelled: [] }],
      async ({ invoke }) => {
        assert.deepEqual(await invoke({ operation: 'stopRequest', requestId: 'req-1' }), expected, String(state));
      },
    );
  }
});

test('approve shows every hashed field, then sends that digest', async () => {
  for (const vector of vectors) {
    await withEngine(
      ({ method }) =>
        method === 'GET' ? [200, requestBody(vector)] : [200, { request_id: 'req-1', state: 'active', lead_run_id: 'run-1' }],
      async ({ invoke, hits, confirms }) => {
        assert.deepEqual(await invoke({ operation: 'approve', requestId: 'req-1', digest: vector.digest }), { state: 'accepted' });
        const { detail } = confirms[0];
        const t = vector.terms;
        const show = escapeDialogValue;
        // Whole labelled lines: a bare value such as "6" is also found inside a hash.
        assert.deepEqual(detail.split('\n'), [
          `Workspace: ${WORKSPACE}`,
          'Request: req-1',
          `Goal: ${show(t.goal)}`,
          `Kind: ${t.kind}`,
          `Repository: ${t.repo}`,
          `Base commit: ${t.base_sha}`,
          `Lead harness: ${t.lead_harness}`,
          ...t.harnesses.map((name) => `Allowed harness: ${name}`),
          ...t.paths.map((item) => `Path: ${show(item)}`),
          `Max runs: ${t.max_runs}`,
          `Max minutes: ${t.max_minutes}`,
          `Host: ${show(t.host)}`,
          ...Object.keys(t.accounts)
            .sort()
            .map((name) => `Account ${name}: ${show(t.accounts[name])}`),
          `Roles hash: ${t.roles_sha256}`,
          `Harness modules hash: ${t.harnesses_dir_sha256}`,
          `Repository module hash: ${t.repo_sha256}`,
          `Digest: ${vector.digest}`,
        ]);
        if (vector.name === 'plain') assert.ok(detail.includes(`Goal: ${t.goal}\n`));
        assert.doesNotMatch(detail.replaceAll('\n', ''), /[\p{Cc}\p{Cf}\u2028\u2029]/u);
        assert.deepEqual(JSON.parse(hits[1].body), { digest: vector.digest });
      },
    );
  }
});

test('approve never sends when the terms do not match, are unknown, too long, not a draft or declined', async () => {
  const [plain] = vectors;
  const long = { terms: { ...plain.terms, goal: '\n'.repeat(1999) + 'x' } };
  long.digest = sha(canonicalTerms(long.terms));
  const cases = [
    [requestBody(plain, { terms: { ...plain.terms, max_runs: 7 } }), { state: 'rejected', code: 'digest_mismatch' }],
    [requestBody(plain, { terms: { ...plain.terms, merge: true } }), { state: 'unavailable' }],
    [requestBody(plain, { request_id: 'req-2' }), { state: 'unavailable' }],
    [requestBody(long), { state: 'rejected', code: 'content_too_long' }],
    [requestBody(plain, { state: 'active' }), { state: 'rejected', code: 'not_draft' }],
  ];
  for (const [body, expected] of cases) {
    await withEngine(
      () => [200, body],
      async ({ invoke, hits, confirms }) => {
        assert.deepEqual(await invoke({ operation: 'approve', requestId: 'req-1', digest: body.digest }), expected);
        assert.equal(confirms.length, 0);
        assert.equal(hits.length, 1);
      },
    );
  }
  for (const confirm of [async () => false, async () => 'yes', async () => Promise.reject(new Error('x'))]) {
    await withEngine(
      () => [200, requestBody()],
      async ({ invoke, hits }) => {
        assert.deepEqual(await invoke({ operation: 'approve', requestId: 'req-1', digest: requestBody().digest }), { state: 'declined' });
        assert.equal(hits.length, 1);
      },
      { confirm },
    );
  }
});

test('approve stops before the question when the terms are not the ones the page showed', async () => {
  await withEngine(
    () => [200, requestBody()],
    async ({ invoke, hits, confirms }) => {
      const reply = await invoke({ operation: 'approve', requestId: 'req-1', digest: 'a'.repeat(64) });
      assert.deepEqual(reply, { state: 'rejected', code: 'digest_changed' });
      assert.equal(confirms.length, 0);
      assert.equal(hits.length, 1);
    },
  );
});

test('read and result are checked field by field; the patch must match its hash', async () => {
  const patch = 'diff --git a/x b/x\n';
  const result = {
    request_id: 'req-1',
    kind: 'change',
    state: 'done',
    reason: null,
    checked: true,
    run_id: 'run-1',
    harness: 'claude',
    run_kind: 'lead',
    code: null,
    report: 'Done.',
    patch,
    patch_sha256: sha(patch),
    runs: [{ ...RUN, state: 'succeeded' }],
    usage: USAGE,
  };
  let body = requestBody(vectors[0], { state: 'active', runs: [RUN] });
  await withEngine(
    () => [200, body],
    async ({ invoke }) => {
      const read = await invoke({ operation: 'read', requestId: 'req-1' });
      assert.equal(read.state, 'live');
      assert.deepEqual(read.request.runs, [RUN]);
      assert.equal('terms' in read.request, false);
      body = result;
      assert.deepEqual((await invoke({ operation: 'result', requestId: 'req-1' })).result, result);
      for (const bad of [
        { ...result, patch: 'other' },
        { ...result, state: 'needs_owner' },
        { ...result, checked: false },
        { ...result, usage: { ...USAGE, cost_usd: 1 } },
        { ...result, extra: 1 },
        { ...result, report: `x ${TOKEN}` },
        'not json',
      ]) {
        body = bad;
        assert.deepEqual(await invoke({ operation: 'result', requestId: 'req-1' }), { state: 'unavailable' });
      }
    },
  );
});

test('every answer of the real Engine is read, and its draft can be approved', async () => {
  const routes = { '/engine/v1/requests': ANSWERS.list, [`/engine/v1/requests/${ANSWERS.draft.request_id}`]: ANSWERS.draft };
  for (const { read, result } of [ANSWERS.change, ANSWERS.report]) {
    routes[`/engine/v1/requests/${read.request_id}`] = read;
    routes[`/engine/v1/requests/${read.request_id}/result`] = result;
  }
  await withEngine(
    ({ method, url }) =>
      method === 'GET' ? [200, routes[url]] : [200, { request_id: ANSWERS.draft.request_id, state: 'active', lead_run_id: 'run-1' }],
    async ({ invoke }) => {
      assert.deepEqual((await invoke({ operation: 'list', before: null })).requests, ANSWERS.list.requests);
      for (const { read, result } of [ANSWERS.change, ANSWERS.report]) {
        const requestId = read.request_id;
        assert.deepEqual((await invoke({ operation: 'read', requestId })).request.usage, read.usage);
        assert.deepEqual((await invoke({ operation: 'result', requestId })).result, result);
      }
      assert.deepEqual(await invoke({ operation: 'approve', requestId: ANSWERS.draft.request_id, digest: ANSWERS.draft.digest }), { state: 'accepted' });
    },
  );
});

test('an action that never got a connection says so', async () => {
  const closed = http.createServer();
  await new Promise((resolve) => closed.listen(0, '127.0.0.1', resolve));
  const { port } = closed.address();
  await new Promise((resolve) => closed.close(resolve));
  await withEngine(
    () => null,
    async ({ invoke }) => {
      assert.deepEqual(await invoke({ operation: 'stopAll' }), { state: 'unreachable' });
      assert.deepEqual(await invoke(CREATE), { state: 'unreachable' });
    },
    { engineUrl: `http://127.0.0.1:${port}` },
  );
  await withEngine(
    () => null,
    async ({ invoke }) => assert.deepEqual(await invoke({ operation: 'stopAll' }), { state: 'indeterminate' }),
    { timeoutMs: 100 },
  );
});

test('errors are told apart; a redirect is not followed', async () => {
  const cases = [
    [[401, {}], { state: 'denied' }],
    [[404, { detail: 'request_not_found: gone' }], { state: 'rejected', code: 'request_not_found' }],
    [[503, { detail: 'dispatch_requires_postgres: x' }], { state: 'rejected', code: 'dispatch_requires_postgres' }],
    [[409, { detail: 'surprise: secret text' }], { state: 'rejected', code: 'unspecified' }],
    [[302, '', { Location: '/engine/v1/other' }], { state: 'unavailable' }],
    [[500, 'boom'], { state: 'unavailable' }],
  ];
  for (const [answer, expected] of cases) {
    await withEngine(
      () => answer,
      async ({ invoke, hits }) => {
        assert.deepEqual(await invoke({ operation: 'read', requestId: 'req-1' }), expected);
        assert.equal(hits.length, 1);
      },
    );
  }
  await withEngine(
    (_hit, res) => void res.destroy(),
    async ({ invoke }) => {
      assert.deepEqual(await invoke({ operation: 'list', before: null }), { state: 'unreachable' });
      assert.deepEqual(await invoke({ operation: 'stopAll' }), { state: 'indeterminate' });
      assert.deepEqual(await invoke(CREATE), { state: 'indeterminate' });
    },
  );
  await withEngine(
    () => [200, {}],
    async ({ invoke, hits }) => {
      assert.deepEqual(await invoke({ operation: 'stopAll' }), { state: 'unavailable' });
      assert.equal(hits.length, 0);
    },
    { engineUrl: 'http://192.168.1.2:8000' },
  );
});

const EVENT = { run_id: 'run-1', seq: 1, type: 'output', state: null, at: '2026-12-23T09:00:00.000Z', payload: { data: 'hi' } };
const message = (event) => `id: ${event.run_id}:${event.seq}\nevent: event\ndata: ${JSON.stringify(event)}\n\n`;

test('watch returns whole events with the cursor to go on from', async () => {
  await withEngine(
    ({ url }, res) => {
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      if (url.includes('after=')) {
        res.end('event: end\ndata: {}\n\n');
      } else {
        // Left open, with a cut-off second message.
        res.write(': keepalive\n\n' + message(EVENT) + message({ ...EVENT, seq: 2 }).slice(0, 30));
      }
    },
    async ({ invoke, hits }) => {
      const first = await invoke({ operation: 'watch', requestId: 'req-1', after: null });
      assert.deepEqual(first.events, [EVENT]);
      assert.equal(first.after, 'run-1:1');
      assert.equal(first.ended, false);
      const second = await invoke({ operation: 'watch', requestId: 'req-1', after: first.after });
      assert.deepEqual([second.events, second.after, second.ended], [[], 'run-1:1', true]);
      assert.equal(hits[1].url, '/engine/v1/requests/req-1/stream?after=run-1%3A1');
    },
  );
});

test('watch: a quiet stream ends the wait, a silent host is unreachable, bad events are refused', async () => {
  await withEngine(
    (_hit, res) => void res.writeHead(200).flushHeaders(),
    async ({ invoke }) => {
      const quiet = await invoke({ operation: 'watch', requestId: 'req-1', after: 'run-1:4' });
      assert.deepEqual([quiet.state, quiet.events, quiet.after], ['live', [], 'run-1:4']);
    },
  );
  await withEngine(
    () => null,
    async ({ invoke }) => {
      assert.deepEqual(await invoke({ operation: 'watch', requestId: 'req-1', after: null }), { state: 'unreachable' });
    },
    { timeoutMs: 100 },
  );
  assert.throws(() => parseStream(message({ ...EVENT, seq: 0 }), null));
  assert.throws(() => parseStream(message({ ...EVENT, workspace_id: 'x' }), null));
  assert.throws(() => parseStream('event: other\ndata: {}\n\n', null));
});

const TOOLS_ANSWER = {
  tools: [
    {
      harness: 'claude',
      enabled: true,
      version: '2.1.357',
      queued: 1,
      last_run_at: '2026-12-23T08:30:00.123456Z',
      last_run_ok: true,
      last_error: null,
    },
    {
      harness: 'codex',
      enabled: false,
      version: '0.180.0',
      queued: 0,
      last_run_at: '2026-12-23T09:00:00.000Z',
      last_run_ok: false,
      last_error: 'no_memory',
    },
    {
      harness: 'opencode',
      enabled: true,
      version: null,
      queued: 1,
      last_run_at: null,
      last_run_ok: null,
      last_error: null,
    },
  ],
};

const USAGE_ANSWER = {
  days: 30,
  from: '2026-11-24',
  to: '2026-12-23',
  longest_run_seconds: 120,
  totals: [
    {
      day: '2026-12-23',
      harness: 'claude',
      model: 'claude-sonnet-4-5-20250929',
      runs: 2,
      tokens_in: { known: 100, unknown_runs: 1 },
      tokens_out: { known: 50, unknown_runs: 0 },
      tokens_cached: { known: 50, unknown_runs: 1 },
      cost_usd: { known: 0.1, unknown_runs: 1 },
      cost_sources: ['claude_result'],
    },
    {
      day: '2026-12-23',
      harness: 'claude',
      model: null,
      runs: 1,
      tokens_in: { known: 10, unknown_runs: 0 },
      tokens_out: { known: 0, unknown_runs: 0 },
      tokens_cached: { known: 0, unknown_runs: 0 },
      cost_usd: { known: null, unknown_runs: 1 },
      cost_sources: [],
    },
  ],
};

test('tools and usage reach the exact routes and are checked field by field', async () => {
  let toolsBody = TOOLS_ANSWER;
  let usageBody = USAGE_ANSWER;
  await withEngine(
    ({ url }) => {
      if (url === '/engine/v1/tools') return [200, toolsBody];
      // A reply echoes the asked window, except for 60: a reply for another window is not believed.
      const asked = /days=(\d+)/.exec(url)?.[1];
      return [200, asked && asked !== '60' ? { ...usageBody, days: Number(asked) } : usageBody];
    },
    async ({ invoke, hits }) => {
      assert.deepEqual(await invoke({ operation: 'tools' }), {
        state: 'live',
        fetched_at: '2026-12-23T10:00:00.000Z',
        ...TOOLS_ANSWER,
      });
      assert.deepEqual(await invoke({ operation: 'usage', days: null }), {
        state: 'live',
        fetched_at: '2026-12-23T10:00:00.000Z',
        ...USAGE_ANSWER,
      });
      assert.equal((await invoke({ operation: 'usage', days: 30 })).days, 30);
      assert.equal((await invoke({ operation: 'usage', days: 400 })).state, 'live');
      assert.deepEqual(await invoke({ operation: 'usage', days: 60 }), { state: 'unavailable' });
      assert.deepEqual(
        hits.map((hit) => hit.url),
        [
          '/engine/v1/tools',
          '/engine/v1/usage/daily',
          '/engine/v1/usage/daily?days=30',
          '/engine/v1/usage/daily?days=400',
          '/engine/v1/usage/daily?days=60',
        ],
      );
      for (const hit of hits) {
        assert.equal(hit.method, 'GET');
        assert.equal(hit.headers['x-session-token'], TOKEN);
      }

      for (const bad of [
        { ...TOOLS_ANSWER, extra: [] },
        { tools: [{ ...TOOLS_ANSWER.tools[0], enabled: 'yes' }] },
        { tools: [{ ...TOOLS_ANSWER.tools[0], queued: -1 }] },
        { tools: [{ ...TOOLS_ANSWER.tools[0], last_run_at: '2026-12-23 08:30:00' }] },
        { tools: [{ ...TOOLS_ANSWER.tools[0], last_error: 'e'.repeat(257) }] },
        { tools: [TOOLS_ANSWER.tools[0], TOOLS_ANSWER.tools[0]] },
        { tools: 'none' },
        null,
      ]) {
        toolsBody = bad;
        assert.deepEqual(await invoke({ operation: 'tools' }), { state: 'unavailable' });
      }
      toolsBody = { tools: [{ ...TOOLS_ANSWER.tools[0], last_error: 'e'.repeat(256) }] };
      assert.equal((await invoke({ operation: 'tools' })).state, 'live');
      toolsBody = { tools: [{ ...TOOLS_ANSWER.tools[0], version: `v ${TOKEN}` }] };
      assert.deepEqual(await invoke({ operation: 'tools' }), { state: 'unavailable' });

      for (const bad of [
        { ...USAGE_ANSWER, extra: 1 },
        { ...USAGE_ANSWER, days: 0 },
        { ...USAGE_ANSWER, days: 401 },
        { ...USAGE_ANSWER, from: '2026-02-30' },
        { ...USAGE_ANSWER, longest_run_seconds: -1 },
        { ...USAGE_ANSWER, longest_run_seconds: 'long' },
        { ...USAGE_ANSWER, totals: [{ ...USAGE_ANSWER.totals[0], runs: 1.5 }] },
        { ...USAGE_ANSWER, totals: [{ ...USAGE_ANSWER.totals[0], tokens_in: { known: 1 } }] },
        { ...USAGE_ANSWER, totals: [{ ...USAGE_ANSWER.totals[0], model: 'm'.repeat(257) }] },
        { ...USAGE_ANSWER, totals: [{ ...USAGE_ANSWER.totals[0], cost_sources: ['bad source'] }] },
        null,
      ]) {
        usageBody = bad;
        assert.deepEqual(await invoke({ operation: 'usage', days: null }), { state: 'unavailable' });
      }
    },
  );
});

test('tools and usage report the same states as other reads, with no sample values', async () => {
  await withEngine(
    () => [401, {}],
    async ({ invoke }) => {
      assert.deepEqual(await invoke({ operation: 'tools' }), { state: 'denied' });
      assert.deepEqual(await invoke({ operation: 'usage', days: null }), { state: 'denied' });
    },
  );
  await withEngine(
    () => [503, { detail: 'dispatch_requires_postgres: x' }],
    async ({ invoke }) => {
      for (const request of [{ operation: 'tools' }, { operation: 'usage', days: null }]) {
        assert.deepEqual(await invoke(request), { state: 'rejected', code: 'dispatch_requires_postgres' });
      }
    },
  );
  await withEngine(
    () => [200, {}],
    async ({ invoke, hits }) => {
      assert.deepEqual(await invoke({ operation: 'tools' }), { state: 'unavailable' });
      assert.deepEqual(await invoke({ operation: 'usage', days: null }), { state: 'unavailable' });
      assert.equal(hits.length, 0);
    },
    { engineUrl: 'http://192.168.1.2:8000' },
  );
  const closed = http.createServer();
  await new Promise((resolve) => closed.listen(0, '127.0.0.1', resolve));
  const { port } = closed.address();
  await new Promise((resolve) => closed.close(resolve));
  await withEngine(
    () => null,
    async ({ invoke }) => {
      assert.deepEqual(await invoke({ operation: 'tools' }), { state: 'unreachable' });
      assert.deepEqual(await invoke({ operation: 'usage', days: 7 }), { state: 'unreachable' });
    },
    { engineUrl: `http://127.0.0.1:${port}` },
  );
});

test('preload sends only literal operations and main registers and removes the channel', async () => {
  const preload = fs.readFileSync(path.join(SRC_DIR, 'preload.cjs'), 'utf8');
  const invokes = [];
  let api;
  vm.runInNewContext(preload, {
    window: {},
    require: () => ({
      contextBridge: { exposeInMainWorld: (_name, value) => (api = value) },
      ipcRenderer: { on: () => {}, invoke: (...args) => void invokes.push(args) },
    }),
  });
  api.dispatch.create({ ...CREATE, operation: 'approve', engineUrl: 'http://evil.example' });
  api.dispatch.create(null);
  api.dispatch.list(null);
  api.dispatch.read('req-1');
  api.dispatch.result('req-1');
  api.dispatch.approve('req-1', 'a'.repeat(64));
  api.dispatch.watch('req-1', null);
  api.dispatch.stopBranch('run-1');
  api.dispatch.stopRequest('req-1');
  api.dispatch.stopAll();
  api.dispatch.tools();
  api.dispatch.usage(30);
  api.dispatch.usage(null);
  assert.ok(invokes.every(([channel]) => channel === ENGINE_REQUEST_CHANNEL));
  assert.deepEqual({ ...invokes[0][1] }, CREATE);
  assert.deepEqual(Object.keys(invokes[1][1]), Object.keys(CREATE));
  assert.deepEqual(
    invokes.slice(2).map(([, payload]) => payload.operation),
    ['list', 'read', 'result', 'approve', 'watch', 'stopBranch', 'stopRequest', 'stopAll', 'tools', 'usage', 'usage'],
  );
  assert.deepEqual({ ...invokes[5][1] }, { operation: 'approve', requestId: 'req-1', digest: 'a'.repeat(64) });
  assert.deepEqual(invokes.slice(10).map(([, payload]) => ({ ...payload })), [
    { operation: 'tools' },
    { operation: 'usage', days: 30 },
    { operation: 'usage', days: null },
  ]);

  const main = fs.readFileSync(path.join(SRC_DIR, 'main.mjs'), 'utf8');
  assert.match(main, /ipcMain\.handle\(ENGINE_REQUEST_CHANNEL,/);
  assert.match(main, /ipcMain\.removeHandler\(ENGINE_REQUEST_CHANNEL\)/);
  const start = main.indexOf('createEngineRequestService({');
  const block = main.slice(start, main.indexOf('});', start));
  assert.match(block, /engineUrl: process\.env\.VETAOS_ENGINE_URL/);
  assert.match(block, /confirm: engineConfirm/);
});
