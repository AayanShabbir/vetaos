import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const DESKTOP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAIN_APP_DIR = path.join(DESKTOP_ROOT, 'test', 'p6b-app');
const ELECTRON_BIN = process.env.VETAOS_ELECTRON_BIN || require('electron');
const SCREEN_DIR =
  process.env.VETAOS_P6B_SCREEN_DIR || path.join(DESKTOP_ROOT, 'test-artifacts', 'p6b-native-screens');

const STATIONS = [
  {
    id: 'school',
    title: 'School',
    source: 'Brightspace via MCPHub · Unavailable · not connected · as of —',
  },
  {
    id: 'fitness',
    title: 'Fitness',
    source: 'Hevy / MyFitnessPal / Fitdays · Unavailable · not connected · as of —',
  },
  {
    id: 'money',
    title: 'Money',
    source: 'Alpaca paper (unverified) · Unavailable · not connected · as of —',
  },
  {
    id: 'knowledge',
    title: 'Knowledge',
    source: 'Savant Olympus · Unavailable · Olympus read port not built · as of —',
  },
  {
    id: 'settings',
    title: 'Settings',
    source: 'VetaOS built-in roster · Static list · not live status',
  },
];

const EXPECTED_NAV = { restored: true, focus: '[data-testid="dock-life"]' };

function assertStationNav(nav, label) {
  assert.deepEqual(Object.keys(nav || {}), STATIONS.map((station) => station.id), `${label} nav keys`);
  for (const station of STATIONS) {
    assert.deepEqual(nav[station.id]?.back, EXPECTED_NAV, `${label} ${station.id} Back restore`);
    assert.deepEqual(nav[station.id]?.escape, EXPECTED_NAV, `${label} ${station.id} Escape restore`);
  }
}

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

function runP6bScenario({
  scenario,
  userDataDir,
  readPort,
  theme,
  width,
  height,
  resultFile,
  timeoutMs = 180000,
}) {
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      VETAOS_READ_PORT: String(readPort),
      VETAOS_USER_DATA_DIR: userDataDir,
      VETAOS_P6B_SCENARIO: scenario,
      VETAOS_P6B_THEME: theme || 'dark',
      VETAOS_P6B_WIDTH: String(width || 1280),
      VETAOS_P6B_HEIGHT: String(height || 800),
      VETAOS_P6B_OUT_DIR: SCREEN_DIR,
      VETAOS_P6B_RESULT_FILE: resultFile,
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
      reject(new Error(`P6b station Electron timed out (${scenario}); stderr=${stderr.slice(-2000)}`));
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
            `no P6b result JSON for ${scenario} (exit=${code} signal=${signal}): ${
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
  const run = await runP6bScenario(params);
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
  'real Electron keyboard P6b stations (5 stations, dark/light, 1280x800/900x700, empty, denied, Back and Escape restore focus)',
  { skip: process.platform === 'darwin' ? 'Mac GUI OFF by owner policy' : false, timeout: 420000 },
  async () => {
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-p6b-userdata-'));
    const resultDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-p6b-results-'));
    fs.rmSync(SCREEN_DIR, { recursive: true, force: true });
    fs.mkdirSync(SCREEN_DIR, { recursive: true });
    const readPort = await freePort();

    const launch = (scenario, extra = {}) =>
      runScenarioOrThrow({
        scenario,
        userDataDir,
        readPort,
        resultFile: path.join(resultDir, `${scenario}.json`),
        ...extra,
      });

    try {
      // 1. Dark 1280x800: keyboard journey through all five stations plus Back restore focus.
      const dark = await launch('journey-dark', { theme: 'dark', width: 1280, height: 800 });
      assert.equal(dark.themeActual, 'dark');
      assert.deepEqual(
        Object.keys(dark.stations),
        STATIONS.map((station) => station.id),
      );
      for (const station of STATIONS) {
        assert.equal(dark.stations[station.id].ok, true, `dark ${station.id} must be ok`);
        assert.equal(
          dark.stations[station.id].sourceLabel,
          station.source,
          `dark ${station.id} source label`,
        );
      }
      assertStationNav(dark.nav, 'dark');
      for (const station of STATIONS) {
        assert.ok(
          dark.viewports.some((item) => item.station === station.id && item.name === '1280x800' && item.ok),
          `1280x800 geometry missing for ${station.id}`,
        );
      }

      for (const station of STATIONS) console.log(`P6B_STATION ${station.id} ok`);
      for (const station of STATIONS) {
        console.log(`P6B_SOURCE_LABEL ${station.id} ${dark.stations[station.id].sourceLabel}`);
      }
      for (const station of STATIONS) {
        for (const action of ['back', 'escape']) {
          const nav = dark.nav[station.id][action];
          console.log(`P6B_NAV ${station.id} ${action} restored=${nav.restored} focus=${nav.focus}`);
        }
      }
      console.log('P6B_THEME dark ok');

      // 2. Light 1280x800: same five stations, light theme screenshots.
      const light = await launch('journey-light', { theme: 'light', width: 1280, height: 800 });
      assert.equal(light.themeActual, 'light');
      for (const station of STATIONS) {
        assert.equal(light.stations[station.id].ok, true, `light ${station.id} must be ok`);
        assert.equal(
          light.stations[station.id].sourceLabel,
          station.source,
          `light ${station.id} source label`,
        );
        assert.ok(
          light.viewports.some((item) => item.station === station.id && item.name === '1280x800' && item.ok),
          `light 1280x800 geometry missing for ${station.id}`,
        );
      }
      assertStationNav(light.nav, 'light');
      console.log('P6B_THEME light ok');

      // 3. 900x700 in both themes: every station fits without clipped or overlapping controls.
      const viewportDark = await launch('viewport-dark', { theme: 'dark', width: 900, height: 700 });
      const viewportLight = await launch('viewport-light', { theme: 'light', width: 900, height: 700 });
      for (const [label, result] of [
        ['dark', viewportDark],
        ['light', viewportLight],
      ]) {
        assert.equal(result.themeActual, label);
        for (const station of STATIONS) {
          assert.equal(result.stations[station.id].ok, true, `${label} 900x700 ${station.id} must be ok`);
          assert.ok(
            result.viewports.some(
              (item) => item.station === station.id && item.name === '900x700' && item.ok,
            ),
            `${label} 900x700 geometry missing for ${station.id}`,
          );
        }
      }

      // 4. Empty state for every station.
      const empty = await launch('empty', { theme: 'dark', width: 1280, height: 800 });
      for (const station of STATIONS) {
        assert.equal(empty.empty[station.id]?.ok, true, `empty ${station.id} must be ok`);
      }
      for (const station of STATIONS) console.log(`P6B_EMPTY ${station.id} ok`);

      // 5. Denied state for every station: denial text, zero data, no cached fallback.
      const denied = await launch('denied', { theme: 'dark', width: 1280, height: 800 });
      for (const station of STATIONS) {
        assert.equal(denied.denied[station.id]?.data, 'none', `denied ${station.id} must show no data`);
      }
      for (const station of STATIONS) console.log(`P6B_DENIED ${station.id} data=none`);

      const expectedShots = [];
      for (const theme of ['dark', 'light']) {
        for (const station of STATIONS) {
          expectedShots.push(`${theme}-${station.id}-1280x800.png`);
          expectedShots.push(`${theme}-${station.id}-900x700.png`);
        }
      }
      for (const station of STATIONS) expectedShots.push(`denied-${station.id}.png`);
      for (const name of expectedShots) {
        const file = path.join(SCREEN_DIR, name);
        assert.ok(fs.existsSync(file), `missing screenshot ${name}`);
        const bytes = fs.readFileSync(file);
        assert.ok(bytes.length > 1000, `screenshot ${name} too small: ${bytes.length}`);
        assert.deepEqual(
          [...bytes.subarray(0, 8)],
          [137, 80, 78, 71, 13, 10, 26, 10],
          `screenshot ${name} must be a PNG`,
        );
      }
      const pngCount = fs
        .readdirSync(SCREEN_DIR)
        .filter((name) => name.endsWith('.png')).length;
      assert.ok(pngCount >= expectedShots.length, `expected ${expectedShots.length} PNGs, found ${pngCount}`);

      console.log('P6B_VIEWPORT 1280x800 ok');
      console.log('P6B_VIEWPORT 900x700 ok');
    } finally {
      fs.rmSync(userDataDir, { recursive: true, force: true });
      fs.rmSync(resultDir, { recursive: true, force: true });
    }
  },
);
