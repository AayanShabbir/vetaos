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

const require = createRequire(import.meta.url);
const DESKTOP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(DESKTOP_ROOT, '..');
const SERVER_PY = path.join(REPO_ROOT, 'server.py');
const MAIN_APP_DIR = path.join(DESKTOP_ROOT, 'test', 'p6a-app');
const ELECTRON_BIN = process.env.VETAOS_ELECTRON_BIN || require('electron');
const SCREEN_DIR =
  process.env.VETAOS_P6A_SCREEN_DIR || path.join(DESKTOP_ROOT, 'test-artifacts', 'p6a-native-screens');

const SAVANT_WORKSPACES = [
  { workspace_id: 'ws-rig-1', name: 'Rig Workspace', status: 'open' },
  { workspace_id: 'ws-earth-shader', name: 'Earth Shader Calibration', status: 'open' },
];

const ENGINE_RUNS = [
  {
    run_id: 'run-p6a-1',
    command_id: 'cmd-p6a-1',
    state: 'running',
    started_at: '2026-12-16T00:00:00Z',
    ended_at: null,
    receipt_ref: null,
  },
  {
    run_id: 'run-p6a-2',
    command_id: 'cmd-p6a-2',
    state: 'queued',
    started_at: '2026-12-16T00:00:01Z',
    ended_at: null,
    receipt_ref: null,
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
  const server = http.createServer((req, res) => {
    hits.push({ url: req.url, method: req.method });
    if (behavior === 'denied' && req.url === '/api/workspaces') {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'forbidden' }));
      return;
    }
    if (behavior === 'unavailable') {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'unavailable' }));
      return;
    }
    if (req.method === 'GET' && req.url === '/api/workspaces') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(SAVANT_WORKSPACES));
      return;
    }
    if (req.method === 'GET' && req.url === '/api/tasks') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('[]');
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'error' }));
  });
  return {
    hits,
    setBehavior(next) {
      behavior = next;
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

function createEngineStub() {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push({ url: req.url, method: req.method });
    if (req.method === 'GET' && req.url === '/api/ledger/runs?limit=200') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          state: 'live',
          source: 'engine_ledger',
          fetched_at: new Date().toISOString(),
          runs: ENGINE_RUNS,
        }),
      );
      return;
    }
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ detail: 'not found' }));
  });
  return {
    hits,
    start() {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => resolve(server.address().port));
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
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          clearTimeout(killTimer);
          resolve();
        };
        const killTimer = setTimeout(() => {
          try {
            child.kill('SIGKILL');
          } catch {
            // Process already gone.
          }
          finish();
        }, 3000);
        if (killTimer.unref) killTimer.unref();
        child.once('exit', finish);
        child.kill('SIGTERM');
      }),
  };
}

function runP6aScenario({
  scenario,
  userDataDir,
  readPort,
  enginePort,
  theme,
  width,
  height,
  reduced,
  resultFile,
  timeoutMs = 60000,
}) {
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      VETAOS_READ_PORT: String(readPort),
      VETAOS_USER_DATA_DIR: userDataDir,
      VETAOS_ENGINE_URL: `http://127.0.0.1:${enginePort}`,
      VETAOS_ENGINE_SESSION_TOKEN: 'sess-p6a-stub',
      VETAOS_ENGINE_WORKSPACE_ID: 'ws-earth-shader',
      VETAOS_P6A_SCENARIO: scenario,
      VETAOS_P6A_THEME: theme || 'dark',
      VETAOS_P6A_WIDTH: String(width || 1280),
      VETAOS_P6A_HEIGHT: String(height || 800),
      VETAOS_P6A_REDUCED: reduced ? '1' : '0',
      VETAOS_P6A_OUT_DIR: SCREEN_DIR,
      VETAOS_P6A_RESULT_FILE: resultFile,
    };
    delete env.ELECTRON_RUN_AS_NODE;
    delete env.VETAOS_SMOKE_MODE;
    const args = [];
    if (process.platform === 'linux') {
      if (process.env.VETAOS_ELECTRON_HEADLESS === '1') {
        args.push('--ozone-platform=headless', '--enable-unsafe-swiftshader');
      } else if (process.env.WAYLAND_DISPLAY) {
        args.push('--ozone-platform=wayland');
      }
    }
    args.push(MAIN_APP_DIR);
    const child = spawn(ELECTRON_BIN, args, {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    });
    const killGroup = () => {
      if (process.platform !== 'win32') {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          // Process group already gone.
        }
      }
      try {
        child.kill('SIGKILL');
      } catch {
        // Process already gone.
      }
    };
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      killGroup();
      try {
        child.stdout.destroy();
        child.stderr.destroy();
      } catch {
        // Streams already closed.
      }
      reject(new Error(`P6a journey Electron timed out (${scenario}); stderr=${stderr.slice(-2000)}`));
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
      // Reap any Electron child processes in the same process group and close pipes.
      killGroup();
      try {
        child.stdout.destroy();
        child.stderr.destroy();
      } catch {
        // Streams already closed.
      }
      let result = null;
      try {
        result = JSON.parse(fs.readFileSync(resultFile, 'utf8'));
      } catch (error) {
        reject(
          new Error(
            `no P6a result JSON for ${scenario} (exit=${code} signal=${signal}): ${
              error && error.message ? error.message : error
            }; stdout=${stdout.slice(-1000)}; stderr=${stderr.slice(-2000)}`,
          ),
        );
        return;
      }
      resolve({ code, signal, stdout, stderr, result });
    });
  });
}

async function runScenarioOrThrow(params) {
  const run = await runP6aScenario(params);
  assert.equal(run.code, 0, `scenario ${params.scenario} exited ${run.code}; stderr=${run.stderr.slice(-2000)}`);
  assert.ok(
    run.result && run.result.ok === true,
    `scenario ${params.scenario} failed: ${
      run.result && run.result.error ? run.result.error : 'no result'
    }; stderr=${run.stderr.slice(-1800)}`,
  );
  return run.result;
}

test(
  'real Electron keyboard-only P6a journey (Life -> Earth -> workspace -> Back) with theme, reduced-motion, viewport, ledger, offline and denied states',
  { skip: process.platform === 'darwin' ? 'Mac GUI OFF by owner policy' : false, timeout: 1500000 },
  async () => {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-p6a-userdata-'));
    const resultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-p6a-results-'));
    fs.rmSync(SCREEN_DIR, { recursive: true, force: true });
    fs.mkdirSync(SCREEN_DIR, { recursive: true });
    const savantPort = await freePort();
    const bridgePort = await freePort();
    const savant = createSavantStub();
    const engine = createEngineStub();
    await savant.start(savantPort);
    const enginePort = await engine.start();
    const bridge = startBridge(bridgePort, savantPort);

    const launch = (scenario, extra = {}) =>
      runScenarioOrThrow({
        scenario,
        userDataDir,
        readPort: bridgePort,
        enginePort,
        resultFile: path.join(resultDir, `${scenario}.json`),
        ...extra,
      });

    try {
      await waitForHealth(bridgePort);

      // 1. Dark 1280x800: the full keyboard journey, live workspace selection, Back (control + Escape),
      //    ledger label/age on Earth, viewport geometry and dark screenshots.
      savant.setBehavior('live');
      const tally = {};
      const busy = [];
      for (let i = 0; i < 120; i += 1) {
        const loaded = true;
        if (loaded && !busy.length) for (let n = 0; n < 8; n += 1) busy.push(spawn(process.execPath, ['-e', 'for(;;);'], { stdio: 'ignore' }));
        const arm = ['old', 'new', 'paint'][i % 3];
        process.env.PROBE_ARM = arm;
        const key = `${arm} ${loaded ? 'loaded' : 'idle'}`;
        tally[key] ??= { ok: 0, fail: 0, early: 0, unpaintedOk: 0, unpaintedFail: 0 };
        const run = await runP6aScenario({ scenario: 'probe', userDataDir, readPort: bridgePort, enginePort, theme: 'dark', width: 1280, height: 800, resultFile: path.join(resultDir, 'probe.json') });
        if (run.result.reloadedAfterWait === false) tally[key].early += 1;
        if (run.result.before && !run.result.before.paints.length) tally[key][run.result.ok ? 'unpaintedOk' : 'unpaintedFail'] += 1;
        if (run.result.ok) tally[key].ok += 1;
        else {
          tally[key].fail += 1;
          console.log(`PROBE_FAIL ${key} ${run.result.error}`);
        }
      }
      for (const child of busy) child.kill('SIGKILL');
      delete process.env.PROBE_ARM;
      console.log(`PROBE_TALLY ${JSON.stringify(tally)}`);
      const dark = await launch('journey-dark', {
        theme: 'dark',
        width: 1280,
        height: 800,
        reduced: false,
      });
      assert.deepEqual(dark.steps, ['life', 'earth', 'workspace', 'back']);
      assert.equal(dark.themeActual, 'dark');
      assert.equal(dark.backs.length, 2);
      for (const back of dark.backs) {
        assert.equal(back.selection, 'ws-earth-shader');
        assert.equal(back.restored, true);
        assert.equal(back.focus, '[data-testid="earth-open-workspace"]');
      }
      assert.equal(dark.ledger.state, 'live');
      assert.ok(Number.isFinite(dark.ledger.ageSeconds) && dark.ledger.ageSeconds >= 0);
      assert.deepEqual(
        dark.viewports.map((item) => item.name),
        ['1280x800', '900x700'],
      );
      assert.ok(dark.screenshots.some((shot) => shot.name === 'dark-1280x800.png'));
      assert.ok(dark.screenshots.some((shot) => shot.name === 'dark-900x700.png'));

      for (const step of dark.steps) console.log(`P6A_STEP ${step}`);
      for (const back of dark.backs) {
        console.log(
          `P6A_BACK selection=${back.selection} restored=${back.restored} focus=${back.focus}`,
        );
      }
      console.log('P6A_THEME dark ok');
      console.log(`P6A_LEDGER label=${dark.ledger.state} age=${dark.ledger.ageSeconds}`);
      for (const viewport of dark.viewports) {
        console.log(`P6A_VIEWPORT ${viewport.name} ok`);
      }

      // 2. Light 1280x800 and 900x700 screenshots with the same journey.
      const light = await launch('journey-light', {
        theme: 'light',
        width: 1280,
        height: 800,
        reduced: false,
      });
      assert.equal(light.themeActual, 'light');
      assert.deepEqual(light.steps, ['life', 'earth', 'workspace', 'back']);
      assert.ok(light.screenshots.some((shot) => shot.name === 'light-1280x800.png'));
      assert.ok(light.screenshots.some((shot) => shot.name === 'light-900x700.png'));
      console.log('P6A_THEME light ok');

      // 3. Reduced motion: instant cut, zero scripted animations/transitions, reduced-motion Earth PNG.
      const reduced = await launch('reduced-motion', {
        theme: 'dark',
        width: 1280,
        height: 800,
        reduced: true,
      });
      assert.deepEqual(reduced.steps, ['life', 'earth']);
      assert.equal(reduced.reducedMotion.transitions, 0);
      assert.equal(reduced.reducedMotion.animateCalls, 0);
      assert.ok(reduced.screenshots.some((shot) => shot.name === 'reduced-motion-earth.png'));
      console.log('P6A_REDUCED_MOTION transitions=0');

      // 4. Offline workspace data: stub Savant unavailable -> P3b/P2 cached fallback with saved age.
      savant.setBehavior('unavailable');
      const offline = await launch('offline', {
        theme: 'dark',
        width: 1280,
        height: 800,
        reduced: false,
      });
      assert.equal(offline.offline.label, 'cached');
      assert.ok(Number.isFinite(offline.offline.ageSeconds) && offline.offline.ageSeconds >= 0);
      console.log(`P6A_OFFLINE label=${offline.offline.label} age=${offline.offline.ageSeconds}`);

      // 5. Denied workspace data: stub Savant 403 -> denied with zero data despite populated cache.
      savant.setBehavior('denied');
      const denied = await launch('denied', {
        theme: 'dark',
        width: 1280,
        height: 800,
        reduced: false,
      });
      assert.equal(denied.denied.data, 'none');
      assert.equal(denied.denied.rows, 0);
      console.log(`P6A_DENIED data=${denied.denied.data}`);

      const expectedShots = [
        'dark-1280x800.png',
        'dark-900x700.png',
        'light-1280x800.png',
        'light-900x700.png',
        'reduced-motion-earth.png',
      ];
      for (const name of expectedShots) {
        const file = path.join(SCREEN_DIR, name);
        assert.ok(fs.existsSync(file), `missing screenshot ${name}`);
        const bytes = fs.readFileSync(file);
        assert.ok(bytes.length > 1000, `screenshot ${name} too small: ${bytes.length}`);
        assert.deepEqual([...bytes.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
      }

      const unexpectedSavant = savant.hits.filter(
        (hit) =>
          hit.method !== 'GET' || !['/api/workspaces', '/api/tasks'].includes(hit.url),
      );
      assert.deepEqual(unexpectedSavant, [], 'stub Savant must only see GET /api/workspaces|/api/tasks');
      assert.ok(savant.hits.length > 0, 'stub Savant must be reached through the real bridge');
      const unexpectedEngine = engine.hits.filter(
        (hit) => hit.method !== 'GET' || hit.url !== '/api/ledger/runs?limit=200',
      );
      assert.deepEqual(unexpectedEngine, [], 'stub Engine must only see GET /api/ledger/runs?limit=200');
      assert.ok(engine.hits.length > 0, 'stub Engine must be reached by the ledger reader');
    } finally {
      await bridge.stop();
      try {
        await savant.stop();
      } catch {
        // Stub may already be stopped.
      }
      try {
        await engine.stop();
      } catch {
        // Stub may already be stopped.
      }
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(resultDir, { recursive: true, force: true });
    }
  },
);
