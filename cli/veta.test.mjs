// Slice D3: the `veta` command against a fake engine. Contract section 6.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), 'veta.mjs');
// Set to the Rust program to run the same tests against it.
const BIN = process.env.VETA_BIN;
const PASS = ['fake', 'run', 'pass', 'for', 'tests'].join('-');

function fakeEngine(t, handler) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      const entry = { method: req.method, url: req.url, headers: req.headers, body: raw ? JSON.parse(raw) : null };
      seen.push(entry);
      const answer = handler(entry, seen.length);
      if (answer === null) return; // never answer
      const [status, body] = answer;
      const text = JSON.stringify(body);
      res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) });
      res.end(text);
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      t.after(() => {
        server.closeAllConnections();
        server.close();
      });
      resolve({ url: `http://127.0.0.1:${server.address().port}`, seen });
    });
  });
}

function scratch() {
  const dir = mkdtempSync(path.join(tmpdir(), 'veta-cli-'));
  writeFileSync(path.join(dir, 'pass'), `${PASS}\n`);
  return dir;
}

function veta(args, { url, dir = scratch(), passFile } = {}) {
  return new Promise((resolve) => {
    const child = spawn(BIN ?? process.execPath, BIN ? args : [CLI, ...args], {
      env: { PATH: process.env.PATH, VETA_URL: url, VETA_PASS_FILE: passFile ?? path.join(dir, 'pass') },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => {
      assert.ok(!stdout.includes(PASS) && !stderr.includes(PASS), 'the pass reached the output');
      resolve({ code, stdout, stderr });
    });
  });
}

test('it is one file that imports only Node, reads the pass file and talks to the proxy', () => {
  const source = readFileSync(CLI, 'utf8');
  const imports = [...source.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]);
  assert.ok(imports.length > 0);
  assert.ok(imports.every((name) => name.startsWith('node:')), imports.join());
  assert.ok(source.includes("'/run/veta/pass'"));
  assert.ok(source.includes("'http://proxy:3128'"));
  assert.ok(!source.includes('/engine/v1') && !source.includes('/runner/v1'));
});

test('dispatch sends the pass and the fields, and prints the run id', async (t) => {
  const engine = await fakeEngine(t, () => [201, { run_id: 'run-1', state: 'queued', existing: false }]);
  const out = await veta(
    ['dispatch', 'codex', '--kind', 'review', '--files', 'src/a/', 'docs/', '--task', 'do it', '--minutes', '7', '--retry-of', 'run-0'],
    engine,
  );
  assert.deepEqual([out.code, out.stdout], [0, 'run-1\n']);
  assert.equal(engine.seen[0].method, 'POST');
  assert.equal(engine.seen[0].url, '/agent/v1/dispatch');
  assert.equal(engine.seen[0].headers.authorization, `Bearer ${PASS}`);
  assert.deepEqual(engine.seen[0].body, {
    harness: 'codex', kind: 'review', files: ['src/a/', 'docs/'], task: 'do it', minutes: 7, retry_of: 'run-0',
  });
});

test('dispatch reads a task file, and an existing run is still exit 0', async (t) => {
  const engine = await fakeEngine(t, () => [200, { run_id: 'run-1', state: 'running', existing: true }]);
  const dir = scratch();
  writeFileSync(path.join(dir, 'task'), 'line one\nzwei äöü\n');
  const out = await veta(['dispatch', 'codex', '--files', 'src/', '--task-file', path.join(dir, 'task')], { ...engine, dir });
  assert.deepEqual([out.code, out.stdout], [0, 'run-1\n']);
  assert.equal(engine.seen[0].body.task, 'line one\nzwei äöü\n');
});

test('a task that starts with a dash is still the task', async (t) => {
  const engine = await fakeEngine(t, () => [201, { run_id: 'run-1' }]);
  const out = await veta(['dispatch', 'codex', '--task', '- fix it', '--files', 'src/'], engine);
  assert.equal(out.code, 0, out.stderr);
  assert.deepEqual(engine.seen[0].body, { harness: 'codex', files: ['src/'], task: '- fix it' });
});

test('a task file that is not UTF-8, or a body over the limit, sends nothing', async (t) => {
  const engine = await fakeEngine(t, () => [201, { run_id: 'run-1' }]);
  const dir = scratch();
  writeFileSync(path.join(dir, 'bad'), Buffer.from([0x66, 0xff, 0xfe]));
  writeFileSync(path.join(dir, 'big'), 'x'.repeat(300000));
  const bad = await veta(['dispatch', 'codex', '--files', 'src/', '--task-file', path.join(dir, 'bad')], { ...engine, dir });
  assert.equal(bad.code, 2);
  assert.match(bad.stderr, /UTF-8/);
  const big = await veta(['dispatch', 'codex', '--files', 'src/', '--task-file', path.join(dir, 'big')], { ...engine, dir });
  assert.equal(big.code, 3);
  assert.equal(engine.seen.length, 0);
});

test('a refusal is exit 3 with the code, no room is 75, a broken engine is 1', async (t) => {
  const answers = {
    a: [403, { detail: 'role_forbidden: the parent may not dispatch this harness' }],
    b: [409, { detail: 'paths_overlap: held' }],
    c: [401, { detail: `pass_invalid: ${PASS}` }],
    d: [429, { detail: 'no_room: max_runs reached for this request' }],
    e: [502, {}],
    f: [200, false],
  };
  const engine = await fakeEngine(t, (req) => answers[req.body.task]);
  for (const [task, code, word] of [['a', 3, 'role_forbidden'], ['b', 3, 'paths_overlap'], ['c', 3, 'pass_invalid'], ['d', 75, 'no_room'], ['e', 1, '502'], ['f', 1, 'HTTP 200']]) {
    const out = await veta(['dispatch', 'codex', '--files', 'src/', '--task', task], engine);
    assert.equal(out.code, code, `${task}: ${out.stderr}`);
    assert.match(out.stderr, new RegExp(word));
    assert.equal(out.stdout, '');
  }
  const gone = await veta(['status'], { url: 'http://127.0.0.1:9' });
  assert.equal(gone.code, 1);
});

test('wait polls until every run finished', async (t) => {
  const engine = await fakeEngine(t, (req, n) => [200, { finished: n > 1, runs: [{ run_id: 'run-1', state: n > 1 ? 'succeeded' : 'running' }] }]);
  const out = await veta(['wait', 'run-1', '--for', '30'], engine);
  assert.deepEqual([out.code, out.stdout], [0, 'run-1 succeeded\n']);
  assert.equal(engine.seen[0].url, '/agent/v1/wait');
  assert.deepEqual(engine.seen[0].body, { runs: ['run-1'] });
  assert.equal(engine.seen.length, 2);
});

test('wait gives up with 75 after --for, also when the engine hangs', async (t) => {
  const running = await fakeEngine(t, () => [200, { finished: false, runs: [{ run_id: 'run-1', state: 'running' }] }]);
  let started = Date.now();
  const out = await veta(['wait', '--for', '3'], running);
  assert.equal(out.code, 75, out.stderr);
  assert.equal(out.stdout, 'run-1 running\n');
  assert.ok(Date.now() - started < 6000);
  assert.deepEqual(running.seen[0].body, { runs: [] });
  const hung = await fakeEngine(t, () => null);
  started = Date.now();
  const stuck = await veta(['wait', '--for', '2'], hung);
  assert.equal(stuck.code, 1);
  assert.ok(Date.now() - started < 5000);
});

test('wait never asks for more than 90 seconds', async () => {
  const { waitSeconds } = await import('./veta.mjs');
  assert.equal(waitSeconds(undefined) <= 90, true);
  assert.equal(waitSeconds(100000) <= 90, true);
  assert.equal(waitSeconds(5), 5);
});

test('result prints the report or the patch; not finished and unknown are 4', async (t) => {
  const runs = {
    'run-ok': { run_id: 'run-ok', state: 'succeeded', code: null, report: 'the report', patch: 'diff --git a b\n', patch_sha256: 'ab' },
    'run-fail': { run_id: 'run-fail', state: 'failed', code: 'exit_1', report: null, patch: null, patch_sha256: null },
    'run-go': { run_id: 'run-go', state: 'running', code: null, report: null, patch: null, patch_sha256: null },
    'run-lost': { run_id: 'run-lost', state: 'unknown', code: 'heartbeat_lost', report: null, patch: null, patch_sha256: null },
  };
  const engine = await fakeEngine(t, (req) => [200, runs[req.url.split('/')[4]]]);
  const report = await veta(['result', 'run-ok'], engine);
  assert.deepEqual([report.code, report.stdout], [0, 'the report']);
  assert.deepEqual([engine.seen[0].method, engine.seen[0].url], ['GET', '/agent/v1/runs/run-ok/result']);
  const patch = await veta(['result', 'run-ok', '--patch'], engine);
  assert.deepEqual([patch.code, patch.stdout], [0, 'diff --git a b\n']);
  const failed = await veta(['result', 'run-fail'], engine);
  assert.equal(failed.code, 0);
  assert.match(failed.stdout, /"state":"failed".*"code":"exit_1"/);
  assert.equal((await veta(['result', 'run-go'], engine)).code, 4);
  assert.equal((await veta(['result', 'run-lost'], engine)).code, 4);
});

test('stop and status use their own routes; a run that is not a descendant is 3', async (t) => {
  const engine = await fakeEngine(t, (req) => {
    if (req.url === '/agent/v1/status') return [200, { run_id: 'run-0', runs: [] }];
    if (req.url === '/agent/v1/runs/run-1/stop') return [200, { stopped: ['run-1'], cancelled: [] }];
    return [403, { detail: 'not_descendant: not yours' }];
  });
  const stop = await veta(['stop', 'run-1'], engine);
  assert.equal(stop.code, 0, stop.stderr);
  assert.equal(engine.seen[0].method, 'POST');
  const other = await veta(['stop', 'run-9'], engine);
  assert.equal(other.code, 3);
  assert.match(other.stderr, /not_descendant/);
  const status = await veta(['status'], engine);
  assert.equal(status.code, 0);
  assert.equal(JSON.parse(status.stdout).run_id, 'run-0');
});

test('bad usage is 2 and nothing is sent; no pass is 3', async (t) => {
  const engine = await fakeEngine(t, () => [200, {}]);
  for (const args of [
    [], ['push'], ['dispatch'], ['dispatch', 'codex', '--task', 't'], ['dispatch', 'codex', '--files', 'a'],
    ['dispatch', 'codex', '--files', 'a', '--task', 't', '--minutes', 'x'], ['dispatch', 'codex', '--bogus'],
    ['result'], ['result', '../../engine/v1/x'], ['result', 'a%2Fb'], ['stop', 'a/b'], ['wait', '..'],
    ['wait', '--for', '-1'], ['status', 'extra'],
  ]) {
    const out = await veta(args, engine);
    assert.equal(out.code, 2, `${args.join(' ')}: ${out.stderr}`);
  }
  const none = await veta(['status'], { ...engine, passFile: '/nonexistent/pass' });
  assert.equal(none.code, 3);
  assert.equal(engine.seen.length, 0);
});
