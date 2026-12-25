import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import net from 'node:net';
import { createRequire } from 'node:module';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const DESKTOP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON_BIN = process.env.VETAOS_ELECTRON_BIN || require('electron');

function testSnapshot() {
  return JSON.stringify({
    status: 'ok',
    source: 'savant_live_snapshot',
    metadata_only: true,
    read_only: true,
    fetched_at: new Date(Date.now() - 1000).toISOString(),
    summary: { workspaces_total: 1, workspaces_open: 1, tasks_total: 0, dependency_edges: 0 },
    workspaces: [{ workspace_id: 'ws-smoke', name: 'Smoke Workspace', status: 'open' }],
    tasks: [],
  });
}

async function withUpstream(run) {
  const hits = [];
  const body = testSnapshot();
  const server = http.createServer((req, res) => {
    hits.push({ url: req.url, method: req.method });
    if (req.url === '/api/savant/snapshot') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(body);
    } else {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end('{"status":"error"}');
    }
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

function runSmoke(mode, upstreamPort, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      VETAOS_SMOKE_MODE: mode,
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
    const child = spawn(ELECTRON_BIN, args, {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`electron smoke timed out; stderr=${stderr.slice(-2000)}`));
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
      const line = stdout.split('\n').find((item) => item.startsWith('VETAOS_SMOKE_JSON '));
      if (!line) {
        reject(new Error(`no smoke JSON (exit=${code} signal=${signal}); stderr=${stderr.slice(-2000)}`));
        return;
      }
      resolve({ code, signal, stdout, stderr, result: JSON.parse(line.slice('VETAOS_SMOKE_JSON '.length)) });
    });
  });
}

async function assertPortClosed(origin) {
  const url = new URL(origin);
  await assert.rejects(
    new Promise((resolve, reject) => {
      const socket = net.connect(Number(url.port), '127.0.0.1', () => {
        socket.destroy();
        resolve();
      });
      socket.on('error', reject);
    }),
    /ECONNREFUSED/,
  );
}

function pidGone(pid) {
  if (!pid) return true;
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
}

function assertCommonHardening(result, expectedMode) {
  assert.equal(result.mode, expectedMode);
  assert.equal(result.electron, '44.10.2');
  assert.equal(result.renderer.hasBridge, true);
  assert.deepEqual(result.renderer.bridgeKeys, ['listWorkspaces', 'store', 'workshop', 'listRuns', 'machine', 'engine', 'dispatch']);
  assert.equal(result.renderer.hasRequire, false);
  assert.equal(result.renderer.hasIpcRenderer, false);
  assert.equal(result.renderer.hasProcess, false);
  assert.equal(result.renderer.visibilityState, 'visible');
  assert.equal(result.renderer.hidden, false);
  assert.equal(result.renderer.bridgeResult.state, 'live');
  assert.equal(result.renderer.bridgeResult.source, 'savant_live_snapshot');
  assert.deepEqual(result.renderer.bridgeResult.workspaces, [
    { workspace_id: 'ws-smoke', name: 'Smoke Workspace', status: 'open' },
  ]);
  assert.match(result.renderer.badOpError, /DENIED:unknown-op/);
  assert.equal(result.renderer.sameOriginApi.status, 403);
  assert.equal(
    result.renderer.sameOriginApi.body,
    '{"error":"DENIED:privileged-namespace","path":"/api/savant/snapshot"}',
  );
  assert.equal(result.renderer.loopbackFetch.ok, false);
  assert.equal(result.stats.deniedOps, 1);
  assert.equal(result.stats.upstreamCalls, 1);
  assert.equal(result.cleanup.ipcHandlerRemoved, true);
  assert.equal(result.cleanup.windowDestroyed, true);
  assert.equal(result.cleanup.staticServerClosed, true);
}

test(
  'real Electron visible startup reports visible frame/window and a non-paused boot',
  { skip: process.platform === 'darwin' ? 'Mac GUI OFF by owner policy' : false, timeout: 45000 },
  async () => {
    await withUpstream(async ({ port, hits }) => {
      const run = await runSmoke('visible', port);
      assert.equal(run.code, 0, run.stderr);
      assert.equal(run.signal, null);
      const result = run.result;
      assertCommonHardening(result, 'visible');
      assert.equal(result.windowState.visible, true);
      assert.equal(result.windowState.minimized, false);
      assert.equal(result.windowState.frameVisibilityState, 'visible');
      assert.equal(result.occluded, false);
      assert.equal(result.pausedBoot, false);
      assert.equal(hits.length, 1);
      assert.equal(hits[0].url, '/api/savant/snapshot');
      assert.equal(hits[0].method, 'GET');
      await assertPortClosed(result.staticOrigin);
      assert.ok(pidGone(result.cleanup.rendererPid), 'renderer process should be reaped');
      assert.ok(
        result.ownedPids.every((pid) => pidGone(pid)),
        `electron processes should be reaped: ${result.ownedPids.join(',')}`,
      );
    });
  },
);

test(
  'real Electron hidden startup captures hidden/visibility/occlusion and flags paused boot',
  { skip: process.platform === 'darwin' ? 'Mac GUI OFF by owner policy' : false, timeout: 45000 },
  async () => {
    await withUpstream(async ({ port, hits }) => {
      const run = await runSmoke('hidden', port);
      assert.equal(run.code, 0, run.stderr);
      assert.equal(run.signal, null);
      const result = run.result;
      assert.equal(result.mode, 'hidden');
      assert.equal(result.electron, '44.10.2');
      assert.equal(result.renderer.hasBridge, true);
      assert.deepEqual(result.renderer.bridgeKeys, ['listWorkspaces', 'store', 'workshop', 'listRuns', 'machine', 'engine', 'dispatch']);
      assert.equal(result.renderer.hasRequire, false);
      assert.equal(result.renderer.hasIpcRenderer, false);
      assert.equal(result.renderer.hasProcess, false);
      assert.equal(typeof result.renderer.hidden, 'boolean');
      assert.equal(typeof result.renderer.visibilityState, 'string');
      assert.equal(typeof result.windowState.frameVisibilityState, 'string');
      assert.equal(result.windowState.visible, false);
      assert.equal(result.occluded, true);
      assert.equal(result.pausedBoot, true);
      assert.ok(
        result.renderer.hidden ||
          result.renderer.visibilityState !== 'visible' ||
          !result.windowState.visible ||
          result.windowState.frameVisibilityState !== 'visible',
      );
      assert.equal(result.renderer.bridgeResult.state, 'live');
      assert.match(result.renderer.badOpError, /DENIED:unknown-op/);
      assert.equal(result.renderer.sameOriginApi.status, 403);
      assert.equal(result.renderer.loopbackFetch.ok, false);
      assert.equal(result.stats.deniedOps, 1);
      assert.equal(result.stats.upstreamCalls, 1);
      assert.equal(result.cleanup.ipcHandlerRemoved, true);
      assert.equal(result.cleanup.windowDestroyed, true);
      assert.equal(result.cleanup.staticServerClosed, true);
      assert.equal(hits.length, 1);
      assert.equal(hits[0].url, '/api/savant/snapshot');
      await assertPortClosed(result.staticOrigin);
      assert.ok(pidGone(result.cleanup.rendererPid), 'renderer process should be reaped');
      assert.ok(
        result.ownedPids.every((pid) => pidGone(pid)),
        `electron processes should be reaped: ${result.ownedPids.join(',')}`,
      );
    });
  },
);

function frameRate(sampleStart, sampleEnd) {
  const dtMs = sampleEnd.renderer.now - sampleStart.renderer.now;
  assert.ok(dtMs > 0, 'measurement interval must be positive');
  return {
    frames: sampleEnd.renderer.solar.frameCount - sampleStart.renderer.solar.frameCount,
    rafTicks: sampleEnd.renderer.rafTicks - sampleStart.renderer.rafTicks,
    fps: ((sampleEnd.renderer.solar.frameCount - sampleStart.renderer.solar.frameCount) * 1000) / dtMs,
  };
}

function assertSingleLoop(sampleStart, sampleEnd, label) {
  const { frames, rafTicks, fps } = frameRate(sampleStart, sampleEnd);
  assert.ok(frames > 0, `${label}: Solar frames should advance`);
  assert.ok(rafTicks > 0, `${label}: rAF should advance`);
  assert.ok(fps > 5, `${label}: expected a live frame rate, got ${fps.toFixed(1)} fps`);
  const ratio = frames / rafTicks;
  assert.ok(
    ratio >= 0.6 && ratio <= 1.4,
    `${label}: expected one Solar loop per rAF, got ${frames} frames / ${rafTicks} ticks (${ratio.toFixed(2)}x)`,
  );
  return { frames, rafTicks, fps, ratio };
}

test(
  'real Electron hidden boot keeps frames and CSS animations paused until restore',
  { skip: process.platform === 'darwin' ? 'Mac GUI OFF by owner policy' : false, timeout: 90000 },
  async () => {
    await withUpstream(async ({ port }) => {
      const run = await runSmoke('hidden-boot', port, 75000);
      assert.equal(run.code, 0, run.stderr);
      assert.equal(run.signal, null);
      const result = run.result;
      assert.equal(result.mode, 'hidden-boot');
      assert.equal(result.electron, '44.10.2');
      assert.equal(result.hiddenStart.window.visible, false);
      assert.equal(result.hiddenEnd.window.visible, false);
      assert.equal(result.hiddenStart.renderer.stageMode, 'fallback');

      if (result.hiddenStart.renderer.cssAnimation) {
        const cssTimeDelta =
          result.hiddenEnd.renderer.cssAnimation.currentTime -
          result.hiddenStart.renderer.cssAnimation.currentTime;
        assert.ok(
          Math.abs(cssTimeDelta) <= 1,
          `hidden frames continue: hidden CSS animation advanced by ${cssTimeDelta}ms`,
        );
        assert.equal(
          result.hiddenEnd.renderer.cssAnimation.transform,
          result.hiddenStart.renderer.cssAnimation.transform,
          'hidden frames continue: hidden CSS transform advanced',
        );
      }
      const hiddenRafDelta =
        result.hiddenEnd.renderer.rafTicks - result.hiddenStart.renderer.rafTicks;
      assert.equal(
        hiddenRafDelta,
        0,
        `hidden frames continue: hidden rAF ticks advanced ${result.hiddenStart.renderer.rafTicks} -> ${result.hiddenEnd.renderer.rafTicks}`,
      );
      assert.equal(
        result.hiddenStart.renderer.hidden,
        true,
        'hidden boot must expose document.hidden',
      );
      assert.equal(result.hiddenStart.renderer.visibilityState, 'hidden');
      assert.deepEqual(result.hiddenEnd.renderer.errors, []);

      assert.equal(result.visibleStart.window.visible, true);
      assert.equal(result.visibleStart.renderer.hidden, false);
      assert.equal(result.visibleStart.renderer.visibilityState, 'visible');
      assert.equal(result.visibleStart.renderer.solar.mode, 'webgl');
      assertSingleLoop(result.visibleStart, result.visibleEnd, 'hidden-boot restore');
      assert.deepEqual(result.visibleEnd.renderer.errors, []);

      assert.equal(result.cleanup.ipcHandlerRemoved, true);
      assert.equal(result.cleanup.windowDestroyed, true);
      assert.equal(result.cleanup.staticServerClosed, true);
      await assertPortClosed(result.staticOrigin);
      assert.ok(pidGone(result.cleanup.rendererPid), 'renderer process should be reaped');
      assert.ok(
        result.ownedPids.every((pid) => pidGone(pid)),
        `electron processes should be reaped: ${result.ownedPids.join(',')}`,
      );
    });
  },
);

test(
  'real Electron lifecycle pauses hidden Solar and CSS animations then restores one loop over two cycles',
  { skip: process.platform === 'darwin' ? 'Mac GUI OFF by owner policy' : false, timeout: 90000 },
  async () => {
    await withUpstream(async ({ port }) => {
      const run = await runSmoke('lifecycle', port, 75000);
      assert.equal(run.code, 0, run.stderr);
      assert.equal(run.signal, null);
      const result = run.result;
      assert.equal(result.mode, 'lifecycle');
      assert.equal(result.electron, '44.10.2');
      assert.equal(result.initial.window.visible, true);
      assert.equal(result.initial.renderer.visibilityState, 'visible');
      assert.equal(result.initial.renderer.hidden, false);
      assert.equal(result.initial.renderer.solar.mode, 'webgl');
      assert.equal(result.initial.renderer.solar.running, true);
      assertSingleLoop(result.initial, result.initialAfter, 'initial visible');
      assert.deepEqual(result.initialAfter.renderer.errors, []);

      assert.equal(result.cycles.length, 2);
      for (let i = 0; i < result.cycles.length; i += 1) {
        const { hiddenStart, hiddenEnd, visibleStart, visibleEnd } = result.cycles[i];
        const label = `cycle ${i + 1}`;
        if (i === 0) {
          assert.equal(hiddenStart.window.visible, false, `${label}: window should be hidden`);
        } else {
          assert.equal(hiddenStart.window.minimized, true, `${label}: window should be minimized`);
        }
        assert.equal(typeof hiddenStart.renderer.hidden, 'boolean');
        assert.equal(typeof hiddenStart.renderer.visibilityState, 'string');
        assert.equal(typeof hiddenStart.window.frameVisibilityState, 'string');
        assert.equal(
          hiddenEnd.renderer.solar.frameCount - hiddenStart.renderer.solar.frameCount,
          0,
          `${label}: hidden frames continue (${hiddenStart.renderer.solar.frameCount} -> ${hiddenEnd.renderer.solar.frameCount})`,
        );
        assert.equal(
          hiddenEnd.renderer.rafTicks - hiddenStart.renderer.rafTicks,
          0,
          `${label}: hidden rAF ticks should stop`,
        );
        // The glass field is gone. An endless CSS animation anywhere on the page must still rest while hidden.
        assert.equal(hiddenEnd.renderer.cssAnimationCount, hiddenStart.renderer.cssAnimationCount);
        if (hiddenStart.renderer.cssAnimation) {
          const cssTimeDelta = hiddenEnd.renderer.cssAnimation.currentTime - hiddenStart.renderer.cssAnimation.currentTime;
          assert.ok(
            Math.abs(cssTimeDelta) <= 1,
            `${label}: hidden CSS animation advanced by ${cssTimeDelta}ms`,
          );
          assert.equal(
            hiddenEnd.renderer.cssAnimation.transform,
            hiddenStart.renderer.cssAnimation.transform,
            `${label}: hidden CSS transform advanced`,
          );
        }
        assert.deepEqual(hiddenEnd.renderer.errors, [], `${label}: hidden errors`);

        assert.equal(visibleEnd.window.visible, true, `${label}: window should be restored`);
        assert.equal(visibleStart.renderer.visibilityState, 'visible');
        assert.equal(visibleStart.renderer.solar.mode, 'webgl');
        assertSingleLoop(visibleStart, visibleEnd, `${label} restored`);
        assert.deepEqual(visibleEnd.renderer.errors, [], `${label}: restored errors`);
      }

      assert.deepEqual(result.beforeLoss.renderer.errors, []);
      assert.equal(
        result.contextLoss.supported,
        true,
        `WEBGL_lose_context must be supported on CI: ${result.contextLoss.reason}`,
      );
      assert.equal(result.contextLoss.exhausted, true, 'loseContext must report the context lost');
      assert.equal(result.contextFallback.renderer.solar.fallbackReason, 'context-lost');
      assert.equal(result.contextFallback.renderer.fallbackHidden, false);
      assert.equal(result.contextFallback.renderer.solar.mode, 'fallback');
      assert.deepEqual(result.contextFallback.renderer.errors, []);
      assert.equal(result.recoveredStart.renderer.fallbackHidden, true);
      assert.equal(result.recoveredStart.renderer.solar.fallbackReason, null);
      assert.equal(result.recoveredStart.renderer.solar.mode, 'webgl');
      assertSingleLoop(result.recoveredStart, result.recoveredEnd, 'context recovery');
      assert.deepEqual(result.recoveredEnd.renderer.errors, []);
      // solarScene.ts stops on loss; SolarStage.tsx rebuilds one controller on webglcontextrestored.
      console.log(
        `P1B_CONTEXT_LOSS supported=${result.contextLoss.supported} lost=${result.contextLoss.exhausted} outcome=restored`,
      );

      assert.equal(result.cleanup.ipcHandlerRemoved, true);
      assert.equal(result.cleanup.windowDestroyed, true);
      assert.equal(result.cleanup.staticServerClosed, true);
      await assertPortClosed(result.staticOrigin);
      assert.ok(pidGone(result.cleanup.rendererPid), 'renderer process should be reaped');
      assert.ok(
        result.ownedPids.every((pid) => pidGone(pid)),
        `electron processes should be reaped: ${result.ownedPids.join(',')}`,
      );
    });
  },
);

test(
  'real Electron reduced-motion idle schedules no frames and resumes cleanly',
  { skip: process.platform === 'darwin' ? 'Mac GUI OFF by owner policy' : false, timeout: 90000 },
  async () => {
    await withUpstream(async ({ port }) => {
      const run = await runSmoke('idle', port, 75000);
      assert.equal(run.code, 0, run.stderr);
      assert.equal(run.signal, null);
      const result = run.result;
      assert.equal(result.mode, 'idle');
      assert.equal(result.electron, '44.10.2');
      assert.equal(result.idleStart.window.visible, true);
      assert.equal(result.idleStart.renderer.hidden, false);
      assert.equal(result.idleStart.renderer.visibilityState, 'visible');
      assert.equal(result.idleStart.renderer.motion, 'reduced');
      assert.equal(result.idleStart.renderer.solar.mode, 'webgl');
      assert.equal(result.idleEnd.renderer.motion, 'reduced');
      assert.equal(result.quiescent, true, 'reduced-motion textures should settle');
      assert.equal(
        result.idleEnd.renderer.solar.frameCount - result.idleStart.renderer.solar.frameCount,
        0,
        'reduced-motion idle should not render frames',
      );
      assert.equal(
        result.idleEnd.renderer.rafRequests - result.idleStart.renderer.rafRequests,
        0,
        'reduced-motion idle should not schedule animation frames',
      );
      assert.equal(result.idleEnd.renderer.cssAnimationCount, 0);
      assert.deepEqual(result.idleEnd.renderer.errors, []);

      assert.equal(result.resumedStart.renderer.motion, null);
      assert.equal(result.resumedStart.renderer.solar.mode, 'webgl');
      assertSingleLoop(result.resumedStart, result.resumedEnd, 'reduced-motion resume');
      assert.deepEqual(result.resumedEnd.renderer.errors, []);

      assert.equal(result.cleanup.ipcHandlerRemoved, true);
      assert.equal(result.cleanup.windowDestroyed, true);
      assert.equal(result.cleanup.staticServerClosed, true);
      await assertPortClosed(result.staticOrigin);
      assert.ok(pidGone(result.cleanup.rendererPid), 'renderer process should be reaped');
      assert.ok(
        result.ownedPids.every((pid) => pidGone(pid)),
        `electron processes should be reaped: ${result.ownedPids.join(',')}`,
      );
    });
  },
);
