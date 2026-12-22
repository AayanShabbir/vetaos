import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const DESKTOP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON_BIN = process.env.VETAOS_ELECTRON_BIN || require('electron');

async function withUpstream(run) {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push({ url: req.url, method: req.method });
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end('{"status":"error"}');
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

function runWorkshopSmoke(userDataDir, upstreamPort, timeoutMs = 90000) {
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      VETAOS_SMOKE_MODE: 'workshop',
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
    // Test-only Chromium fake media; never added by production launch paths.
    args.push('--use-fake-device-for-media-stream');
    args.push(DESKTOP_ROOT);
    const child = spawn(ELECTRON_BIN, args, {
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`workshop smoke timed out; stderr=${stderr.slice(-3000)}`));
    }, timeoutMs);
    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      const line = stdout
        .split('\n')
        .find((item) => item.startsWith('VETAOS_WORKSHOP_SMOKE_JSON '));
      if (!line) {
        reject(
          new Error(
            `no workshop smoke JSON (exit=${code} signal=${signal}); stdout=${stdout.slice(-2000)} stderr=${stderr.slice(-3000)}`,
          ),
        );
        return;
      }
      resolve({
        code,
        signal,
        stdout,
        stderr,
        result: JSON.parse(line.slice('VETAOS_WORKSHOP_SMOKE_JSON '.length)),
      });
    });
  });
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

async function waitPidsGone(pids, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (pids.every((pid) => pidGone(pid))) return true;
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

function allEnded(tracks) {
  return Array.isArray(tracks) && tracks.length > 0 && tracks.every((track) => track.readyState === 'ended');
}

test(
  'real Electron fake-device Workshop capture, deny-by-default permissions, lifecycle release and inert PTT draft',
  { skip: process.platform === 'darwin' ? 'Mac GUI OFF by owner policy' : false, timeout: 120000 },
  async () => {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-p8-workshop-'));
    try {
      await withUpstream(async ({ port, hits }) => {
        const run = await runWorkshopSmoke(userDataDir, port);
        assert.equal(run.code, 0, run.stderr);
        assert.equal(run.signal, null);
        const result = run.result;
        assert.equal(result.mode, 'workshop');
        assert.equal(result.electron, '44.10.2');
        assert.equal(result.fakeMediaDevice, true);
        assert.equal(result.boot.gumPatched, true);

        // (a) before arm: getUserMedia denied, no stream created
        assert.ok(
          ['NotAllowedError', 'SecurityError'].includes(result.boot.beforeArmError?.name),
          `before arm error: ${JSON.stringify(result.boot.beforeArmError)}`,
        );
        assert.equal(result.boot.beforeArmStreams, 0);
        assert.equal(result.boot.armResult.armed, true);
        assert.equal(result.boot.armResult.kind, 'camera');
        assert.equal(result.boot.directRelease.released, true);

        // (b) non-media permissions stay denied while armed
        for (const permission of ['geolocation', 'notifications', 'clipboard-read']) {
          assert.equal(
            result.boot.nonMediaAfterArm[permission],
            'denied',
            `${permission} must stay denied after arm: ${JSON.stringify(result.boot.nonMediaAfterArm)}`,
          );
        }
        assert.equal(result.boot.initial.captureState, 'off');
        assert.equal(result.boot.initial.surface, true);
        assert.equal(result.boot.initial.liveIndicator, false);
        assert.equal(result.boot.initial.goLive, true);
        assert.equal(result.boot.gumCalls, 0);
        console.log(`P8_FAKE_DEVICE_BEFORE_ARM_DENIED ${result.boot.beforeArmError.name}`);
        console.log(
          `P8_FAKE_DEVICE_NON_MEDIA_DENIED_AFTER_ARM ${JSON.stringify(result.boot.nonMediaAfterArm)}`,
        );

        // explicit Go live arms camera then attaches a live fake video track
        assert.equal(result.goLive.state.captureState, 'live');
        assert.equal(result.goLive.state.liveIndicator, true);
        assert.equal(result.goLive.gumCalls, 1);
        assert.match(result.goLive.latestConstraints, /"video":true/);
        assert.match(result.goLive.latestConstraints, /"audio":false/);
        assert.deepEqual(result.goLive.latestTracks, [{ kind: 'video', readyState: 'live' }]);

        // (c) Stop ends every track and clears the live indicator in the same frame
        assert.equal(result.stopCheck.indicatorGoneNextFrame, true);
        assert.equal(result.stopCheck.tracksEndedAtNextFrame, true);
        assert.equal(result.stopCheck.state.captureState, 'released');
        assert.equal(result.stopCheck.state.liveIndicator, false);
        assert.equal(result.stopCheck.liveTracks, 0);
        assert.ok(allEnded(result.stopCheck.stoppedTracks));
        console.log(
          `P8_FAKE_DEVICE_STOP_ENDS_TRACKS_AND_CLEARS_INDICATOR liveTracks=${result.stopCheck.liveTracks} tracks=${JSON.stringify(result.stopCheck.stoppedTracks)}`,
        );

        // (e) hide stops capture and resuming returns to Resting without re-capture
        assert.equal(result.liveBeforeHide.liveTracks, 1);
        assert.equal(result.hiddenCheck.liveTracks, 0);
        assert.ok(allEnded(result.hiddenCheck.latestTracks));
        assert.equal(result.hiddenCheck.state.captureState, 'off');
        assert.equal(result.hiddenCheck.state.liveIndicator, false);
        assert.equal(result.hiddenCheck.state.goLive, true);
        assert.equal(result.hideResumeCheck.liveTracks, 0);
        assert.equal(result.hideResumeCheck.state.captureState, 'off');
        assert.equal(result.hideResumeCheck.state.liveIndicator, false);
        assert.equal(result.hideResumeCheck.gumCalls, result.liveBeforeHide.gumCalls);

        // suspend stops capture and resume returns to Resting without re-capture
        assert.equal(result.liveBeforeSuspend.liveTracks, 1);
        assert.equal(result.suspendCheck.liveTracks, 0);
        assert.ok(allEnded(result.suspendCheck.latestTracks));
        assert.equal(result.suspendCheck.state.captureState, 'off');
        assert.equal(result.suspendCheck.state.liveIndicator, false);
        assert.equal(result.suspendCheck.state.goLive, true);
        assert.equal(result.suspendResumeCheck.liveTracks, 0);
        assert.equal(result.suspendResumeCheck.state.captureState, 'off');
        assert.equal(result.suspendResumeCheck.gumCalls, result.liveBeforeSuspend.gumCalls);
        console.log(
          `P8_FAKE_DEVICE_HIDE_SUSPEND_STOPS_CAPTURE_RESUME_RESTING hideLive=${result.hiddenCheck.liveTracks} suspendLive=${result.suspendCheck.liveTracks} resumed=${result.suspendResumeCheck.state.captureState}`,
        );

        // (d) close surface or window leaves zero live tracks (red check: device retained after close)
        assert.equal(result.closeAndWindowClose.closeSurface.liveTracks, 0);
        assert.ok(allEnded(result.closeAndWindowClose.closeSurface.latestTracks));
        assert.equal(result.closeAndWindowClose.closeSurface.state.surface, false);
        assert.equal(result.closeAndWindowClose.closeSurface.state.liveIndicator, false);
        assert.equal(result.closeAndWindowClose.windowClose.liveTracks, 0);
        assert.ok(allEnded(result.closeAndWindowClose.windowClose.latestTracks));
        assert.equal(result.closeAndWindowClose.windowClose.state.captureState, 'off');
        assert.equal(result.closeAndWindowClose.windowClose.state.liveIndicator, false);
        console.log(
          `P8_FAKE_DEVICE_CLOSE_LEAVES_ZERO_LIVE_TRACKS closeLive=${result.closeAndWindowClose.closeSurface.liveTracks} windowCloseLive=${result.closeAndWindowClose.windowClose.liveTracks}`,
        );

        // (f) PTT produces one inert P2 draft and zero upstream requests
        const ptt = result.ptt;
        assert.equal(ptt.state.pttState, 'draft');
        assert.equal(ptt.state.liveIndicator, false);
        assert.match(ptt.latestConstraints, /"audio":true/);
        assert.match(ptt.latestConstraints, /"video":false/);
        assert.deepEqual(ptt.latestTracks, [{ kind: 'audio', readyState: 'ended' }]);
        assert.equal(ptt.liveTracks, 0);
        assert.match(ptt.draftText, /Draft · \d{2}:\d{2} · not sent/);
        assert.match(ptt.draftText, /not uploaded|Nothing is uploaded/i);
        assert.deepEqual(ptt.draftButtons, ['Discard draft']);
        const nonAssetFetches = ptt.fetchCalls.filter((call) => {
          if (call.method !== 'GET') return true;
          return !/^(?:\/assets\/|https?:\/\/127\.0\.0\.1:\d+\/assets\/)/.test(call.url);
        });
        assert.deepEqual(
          nonAssetFetches,
          [],
          `PTT must make zero non-asset network requests: ${JSON.stringify(ptt.fetchCalls)}`,
        );
        assert.equal(ptt.storedDraft.state, 'present');
        assert.equal(ptt.storedDraft.workspace_id, 'workshop');
        assert.match(ptt.storedDraft.title, /push-to-talk/i);
        assert.match(ptt.storedDraft.body, /inert|not uploaded|not transcribed/i);
        assert.equal(hits.length, 0, `upstream hits must be zero: ${JSON.stringify(hits)}`);
        assert.ok(result.workshopStats.grants >= 3);
        assert.ok(result.workshopStats.armsByKind.camera >= 3);
        assert.equal(result.workshopStats.armsByKind.microphone, 1);
        assert.ok(result.workshopStats.deniedNonMedia >= 3);
        console.log(
          `P8_FAKE_DEVICE_PTT_INERT_DRAFT_ZERO_UPSTREAM drafts=1 upstreamHits=${hits.length} fetchCalls=${ptt.fetchCalls.length} stored=${ptt.storedDraft.state}`,
        );

        assert.equal(result.cleanup.ipcHandlerRemoved, true);
        assert.equal(result.cleanup.storeHandlerRemoved, true);
        assert.equal(result.cleanup.workshopHandlerRemoved, true);
        assert.equal(result.cleanup.windowDestroyed, true);
        assert.equal(result.cleanup.staticServerClosed, true);
        assert.ok(await waitPidsGone([result.cleanup.rendererPid]), 'renderer process should be reaped');
        assert.ok(await waitPidsGone(result.ownedPids), `electron processes should be reaped: ${result.ownedPids.join(',')}`);
        console.log('P8_FAKE_DEVICE_REAL_DEVICE_G6_DEFERRED owner-presence-required');
      });
    } finally {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    }
  },
);
