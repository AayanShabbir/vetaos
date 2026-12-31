import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { readEngineLedger } from '../src/ledgerReadService.mjs';

// P5b item 6: the real Engine at the merged P4a SHA, loopback only, no Electron.
// Skips cleanly where the private checkout does not exist so vetaos CI stays green.
const ENGINE_DIR = process.env.VETAOS_ENGINE_DIR || path.join(os.homedir(), 'code', 'veta-engine');
const ENGINE_SHA = '05f92db17a1f957bc583afc60ad8009d38b576b6';
const PYTHON = path.join(ENGINE_DIR, '.venv', 'bin', 'python');
const SESSION_TOKEN = 'sess-aayan-01';
const WORKSPACE_ID = 'ws-vetaos-2026';
const COMMAND_ID = 'cmd-p5b-live-source-0001';
const AUTH = { 'X-Session-Token': SESSION_TOKEN, 'X-Workspace-Id': WORKSPACE_ID };
const ENTRY_KEYS = ['command_id', 'ended_at', 'receipt_ref', 'run_id', 'started_at', 'state'];

const LEDGER_HASH_PY = [
  'import hashlib, json, sqlite3, sys',
  'conn = sqlite3.connect(sys.argv[1], timeout=30)',
  'tables = [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type=\'table\' AND name NOT LIKE \'sqlite_%\' ORDER BY name")]',
  'out = {}',
  'for table in tables:',
  '    cur = conn.execute(f"SELECT * FROM {table}")',
  '    cols = [d[0] for d in cur.description]',
  '    out[table] = {"cols": cols, "rows": sorted((list(r) for r in cur.fetchall()), key=lambda r: json.dumps(r, default=str))}',
  'print(hashlib.sha256(json.dumps(out, sort_keys=True, default=str).encode()).hexdigest())',
].join('\n');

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

async function request(base, method, requestPath, body, headers) {
  const response = await fetch(`${base}${requestPath}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(headers || {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text };
}

async function waitForHealth(base, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await request(base, 'GET', '/health/live');
      if (response.status === 200) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error('engine did not become healthy');
}

function ledgerHash(python, dbPath) {
  return execFileSync(python, ['-c', LEDGER_HASH_PY, dbPath], { encoding: 'utf8' }).trim();
}

test(
  'real Engine ledger read is live, read-only and hash-stable',
  { timeout: 180000 },
  async (t) => {
    if (!fs.existsSync(ENGINE_DIR) || !fs.existsSync(PYTHON)) {
      t.skip(`engine checkout absent at ${ENGINE_DIR}`);
      return;
    }
    const headSha = execFileSync('git', ['-C', ENGINE_DIR, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    assert.equal(headSha, ENGINE_SHA, 'engine checkout must be at the merged P4A/P5a SHA');

    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-p5b-live-'));
    const ledgerDb = path.join(dataDir, 'ledger.db');
    const engineDb = path.join(dataDir, 'engine.db');
    const logFile = path.join(dataDir, 'server.log');
    const port = await freePort();
    const base = `http://127.0.0.1:${port}`;
    const logFd = fs.openSync(logFile, 'w');
    const server = spawn(
      PYTHON,
      ['-m', 'uvicorn', 'veta_engine.api:app', '--host', '127.0.0.1', '--port', String(port), '--log-level', 'info'],
      {
        cwd: ENGINE_DIR,
        env: { ...process.env, PYTHONPATH: '.', VETA_ENGINE_DB: engineDb, VETA_ENGINE_LEDGER_DB: ledgerDb },
        stdio: ['ignore', logFd, logFd],
      },
    );

    let live1;
    let live2;
    let hashBefore;
    let hashAfter;
    let submit = null;
    try {
      await waitForHealth(base);

      const intake = await request(base, 'POST', '/engine/v1/projects/intake', {
        project_id: 'proj-p5b-live-source',
        title: 'P5b live source',
        project_type: 'software',
        declared_intent: 'loopback real-source verification',
      }, AUTH);
      assert.equal(intake.status, 201, intake.body);
      const info = JSON.parse(intake.body);

      const approval = await request(
        base,
        'POST',
        `/engine/v1/protocols/${info.protocol_id}/approval`,
        { approved_digest: info.protocol_digest, approver: 'aayan' },
        AUTH,
      );
      assert.equal(approval.status, 200, approval.body);

      submit = await request(base, 'POST', '/engine/v1/tasks/submit', {
        task_key: 'context_repo_inventory',
        protocol_id: info.protocol_id,
        protocol_digest: info.protocol_digest,
        command_id: COMMAND_ID,
      }, AUTH);
      assert.equal(submit.status, 200, submit.body);

      hashBefore = ledgerHash(PYTHON, ledgerDb);
      live1 = await readEngineLedger({
        engineUrl: base,
        sessionToken: SESSION_TOKEN,
        workspaceId: WORKSPACE_ID,
      });
      live2 = await readEngineLedger({
        engineUrl: base,
        sessionToken: SESSION_TOKEN,
        workspaceId: WORKSPACE_ID,
      });
      hashAfter = ledgerHash(PYTHON, ledgerDb);
    } finally {
      server.kill('SIGTERM');
      await new Promise((resolve) => {
        server.once('exit', resolve);
        setTimeout(resolve, 10000);
      });
      fs.closeSync(logFd);
    }

    const log = fs.readFileSync(logFile, 'utf8');
    const requests = [...log.matchAll(/"(GET|POST|PUT|PATCH|DELETE) ([^ ]+) HTTP\/1\.1" (\d+)/g)].map((m) => ({
      method: m[1],
      path: m[2],
      status: Number(m[3]),
    }));
    const lastSubmitIndex = requests.map((r) => r.method === 'POST' && r.path === '/engine/v1/tasks/submit').lastIndexOf(true);
    const afterSubmit = requests.slice(lastSubmitIndex + 1);

    console.log(`engine_sha=${headSha}`);
    console.log(`uvicorn=uvicorn veta_engine.api:app --host 127.0.0.1 --port ${port} --log-level info (VETA_ENGINE_DB=${engineDb}, VETA_ENGINE_LEDGER_DB=${ledgerDb})`);
    console.log(`submit=POST /engine/v1/tasks/submit command_id=${COMMAND_ID} status=${submit && submit.status}`);
    console.log(`get_paths=${afterSubmit.map((r) => `${r.method} ${r.path} ${r.status}`).join(' | ')}`);
    console.log(`live1=${JSON.stringify(live1)}`);
    console.log(`live2=${JSON.stringify(live2)}`);
    console.log(`ledger_sha256_before=${hashBefore}`);
    console.log(`ledger_sha256_after=${hashAfter}`);
    console.log(`equal=${hashBefore === hashAfter}`);
    console.log(`non_get_count=${afterSubmit.filter((r) => r.method !== 'GET').length}`);
    console.log(`other_paths=${afterSubmit.filter((r) => r.method === 'GET' && r.path !== '/api/ledger/runs?limit=200').length}`);

    for (const live of [live1, live2]) {
      assert.equal(live.state, 'live');
      assert.equal(live.source, 'engine_ledger');
      assert.equal(typeof live.fetched_at, 'string');
      assert.equal(live.runs.length, 1);
      assert.deepEqual(Object.keys(live.runs[0]).sort(), ENTRY_KEYS);
      assert.equal(live.runs[0].command_id, COMMAND_ID);
      assert.equal(live.runs[0].state, 'succeeded');
    }
    assert.equal(hashBefore, hashAfter);
    assert.equal(afterSubmit.filter((r) => r.method !== 'GET').length, 0);
    assert.equal(afterSubmit.filter((r) => r.method === 'GET' && r.path !== '/api/ledger/runs?limit=200').length, 0);
    assert.equal(afterSubmit.filter((r) => r.method === 'GET' && r.path === '/api/ledger/runs?limit=200').length, 2);
    fs.rmSync(dataDir, { recursive: true, force: true });
  },
);
