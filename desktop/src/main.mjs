import { app, BrowserWindow, dialog, ipcMain, Menu, powerMonitor, session } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createLogger } from './redact.mjs';
import { startStaticServer } from './staticServer.mjs';
import { createWorkspaceReadService, WORKSPACE_READ_CHANNEL } from './workspaceReadService.mjs';
import { createLocalStoreService, LOCAL_STORE_CHANNEL } from './localStoreService.mjs';
import { createLedgerReadService, LEDGER_READ_CHANNEL } from './ledgerReadService.mjs';
import { createMachineReadService, MACHINE_READ_CHANNEL } from './machineReadService.mjs';
import {
  createEngineCommandService,
  createDialogConfirm,
  ENGINE_COMMAND_CHANNEL,
} from './engineCommandService.mjs';
import { createEngineRequestService, ENGINE_REQUEST_CHANNEL } from './engineRequestService.mjs';
import {
  createWorkshopCaptureService,
  WORKSHOP_CAPTURE_CHANNEL,
} from './workshopCaptureService.mjs';
import {
  WORKSHOP_PROBE_INSTALL,
  WORKSHOP_PHASE_BOOT,
  WORKSHOP_PHASE_GO_LIVE,
  WORKSHOP_PHASE_STOP,
  WORKSHOP_PHASE_CHECK,
  WORKSHOP_PHASE_CLOSE_AND_PAGEHIDE,
  WORKSHOP_PHASE_PTT,
} from './workshopSmoke.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(DESKTOP_ROOT, '..');
const DIST_DIR = path.join(REPO_ROOT, 'web', 'dist');
const DEFAULT_UPSTREAM_PORT = 8474;
const HARDENED_WEB_PREFERENCES = Object.freeze({
  sandbox: true,
  contextIsolation: true,
  webSecurity: true,
  nodeIntegration: false,
  nodeIntegrationInSubFrames: false,
  webviewTag: false,
  devTools: false,
  backgroundThrottling: true,
});

const userDataDirOverride = process.env.VETAOS_USER_DATA_DIR;
if (userDataDirOverride !== undefined && userDataDirOverride !== '') {
  if (!path.isAbsolute(userDataDirOverride)) {
    throw new RangeError('VETAOS_USER_DATA_DIR must be an absolute path');
  }
  app.setPath('userData', userDataDirOverride);
}

const logger = createLogger({ version: app.getVersion() });

let mainWindow = null;
let staticServer = null;
let service = null;
let storeService = null;
let ledgerService = null;
let machineService = null;
let engineCommandService = null;
let engineRequestService = null;
let workshopCapture = null;
let cleanupPromise = null;

function readUpstreamPort() {
  const raw = process.env.VETAOS_READ_PORT;
  if (raw === undefined || raw === '') return DEFAULT_UPSTREAM_PORT;
  if (!/^[0-9]+$/.test(raw)) throw new RangeError('Invalid VETAOS_READ_PORT');
  const port = Number.parseInt(raw, 10);
  if (port < 1 || port > 65535) throw new RangeError('Invalid VETAOS_READ_PORT');
  return port;
}

function isTrustedOriginUrl(rawUrl, origin) {
  try {
    return new URL(rawUrl).origin === origin;
  } catch {
    return false;
  }
}

function cleanupOwned() {
  if (cleanupPromise) return cleanupPromise;
  cleanupPromise = (async () => {
    const report = {
      ipcHandlerRemoved: false,
      storeHandlerRemoved: false,
      ledgerHandlerRemoved: false,
      machineHandlerRemoved: false,
      engineCommandHandlerRemoved: false,
      engineRequestHandlerRemoved: false,
      workshopHandlerRemoved: false,
      windowDestroyed: false,
      staticServerClosed: false,
    };
    try {
      ipcMain.removeHandler(WORKSPACE_READ_CHANNEL);
      report.ipcHandlerRemoved = true;
    } catch {
      // Handler was never registered.
    }
    try {
      ipcMain.removeHandler(LOCAL_STORE_CHANNEL);
      report.storeHandlerRemoved = true;
    } catch {
      // Handler was never registered.
    }
    try {
      ipcMain.removeHandler(LEDGER_READ_CHANNEL);
      report.ledgerHandlerRemoved = true;
    } catch {
      // Handler was never registered.
    }
    try {
      ipcMain.removeHandler(MACHINE_READ_CHANNEL);
      report.machineHandlerRemoved = true;
    } catch {
      // Handler was never registered.
    }
    try {
      ipcMain.removeHandler(ENGINE_COMMAND_CHANNEL);
      report.engineCommandHandlerRemoved = true;
    } catch {
      // Handler was never registered.
    }
    try {
      ipcMain.removeHandler(ENGINE_REQUEST_CHANNEL);
      report.engineRequestHandlerRemoved = true;
    } catch {
      // Handler was never registered.
    }
    try {
      ipcMain.removeHandler(WORKSHOP_CAPTURE_CHANNEL);
      report.workshopHandlerRemoved = true;
    } catch {
      // Handler was never registered.
    }
    if (workshopCapture) workshopCapture.release();
    if (mainWindow && !mainWindow.isDestroyed()) {
      report.rendererPid = mainWindow.webContents.getOSProcessId?.() ?? null;
      mainWindow.destroy();
      report.windowDestroyed = true;
    }
    if (staticServer) {
      await staticServer.close();
      report.staticServerClosed = true;
    }
    return report;
  })();
  return cleanupPromise;
}

async function waitForRendererExit(pid, timeoutMs = 3000) {
  if (!pid) return;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
    } catch {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

function writeLine(text) {
  return new Promise((resolve) => {
    process.stdout.write(text, resolve);
  });
}

async function runSmoke({ smokeMode }) {
  const upstreamPort = readUpstreamPort();
  const result = {
    mode: smokeMode,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    upstreamPort,
  };

  await mainWindow.loadURL(`${staticServer.origin}/`);
  await new Promise((resolve) => setTimeout(resolve, 300));

  const windowState = {
    visible: mainWindow.isVisible(),
    minimized: mainWindow.isMinimized(),
    focused: mainWindow.isFocused(),
    frameVisibilityState: mainWindow.webContents.mainFrame.visibilityState,
  };
  const probeScript = `(async () => {
    const out = {
      hidden: document.hidden,
      visibilityState: document.visibilityState,
      readyState: document.readyState,
      title: document.title,
      hasBridge: Boolean(window.vetaosDesktop && typeof window.vetaosDesktop.listWorkspaces === 'function'),
      bridgeKeys: window.vetaosDesktop ? Object.keys(window.vetaosDesktop) : [],
      hasRequire: typeof window.require !== 'undefined',
      hasIpcRenderer: typeof window.ipcRenderer !== 'undefined',
      hasProcess: typeof window.process !== 'undefined',
    };
    try {
      out.bridgeResult = await window.vetaosDesktop.listWorkspaces({ operation: 'listWorkspaces' });
    } catch (error) {
      out.bridgeError = String(error && error.message ? error.message : error);
    }
    try {
      out.badOpError = await window.vetaosDesktop
        .listWorkspaces({ operation: 'command_submit' })
        .then(() => null, (error) => String(error && error.message ? error.message : error));
    } catch (error) {
      out.badOpError = String(error);
    }
    try {
      const response = await fetch('/api/savant/snapshot');
      out.sameOriginApi = { status: response.status, body: await response.text() };
    } catch (error) {
      out.sameOriginApi = { error: String(error && error.message ? error.message : error) };
    }
    try {
      const response = await fetch('http://127.0.0.1:${upstreamPort}/api/health');
      out.loopbackFetch = { ok: true, status: response.status };
    } catch (error) {
      out.loopbackFetch = { ok: false, error: String(error && error.message ? error.message : error) };
    }
    return out;
  })()`;
  const renderer = await mainWindow.webContents.executeJavaScript(probeScript, true);
  const occluded =
    !windowState.visible || windowState.minimized || windowState.frameVisibilityState !== 'visible';
  const pausedBoot =
    Boolean(renderer.hidden) || renderer.visibilityState !== 'visible' || occluded;

  const cleanup = await cleanupOwned();
  // Electron children can outlive app.quit(); settle the renderer before the process exits.
  await waitForRendererExit(cleanup.rendererPid);
  const ownedPids = app.getAppMetrics().map((metric) => metric.pid);
  await writeLine(
    `VETAOS_SMOKE_JSON ${JSON.stringify({
      ...result,
      staticOrigin: staticServer.origin,
      windowState,
      occluded,
      pausedBoot,
      renderer,
      stats: service.getStats(),
      cleanup,
      ownedPids,
    })}\n`,
  );
  app.quit();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function measureRendererScript() {
  return `(() => {
    // Any CSS animation without an end, wherever it is: those are what could run in a hidden window.
    const endless = document.getAnimations().filter((item) => item.effect?.getComputedTiming().iterations === Infinity);
    const solar = window.__vetaSolar ? window.__vetaSolar.getState() : null;
    return {
      now: performance.now(),
      hidden: document.hidden,
      visibilityState: document.visibilityState,
      motion: document.documentElement.getAttribute('data-motion'),
      solar,
      rafTicks: window.__vetaRafTicks ?? null,
      rafRequests: window.__vetaRafRequests ?? null,
      stageMode: document.getElementById('solar-stage')?.getAttribute('data-mode') ?? null,
      fallbackHidden: document.getElementById('solar-fallback-still')?.hidden ?? null,
      cssAnimationCount: endless.length,
      cssAnimation: endless.length
        ? {
            currentTime: endless[0].currentTime,
            playState: endless[0].playState,
            transform: getComputedStyle(endless[0].effect.target).transform,
          }
        : null,
      errors: window.__vetaErrors ?? [],
    };
  })()`;
}

async function waitForRenderer(script, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await mainWindow.webContents.executeJavaScript(script, true);
    if (value) return value;
    await sleep(50);
  }
  throw new Error(`Smoke wait timed out: ${label}`);
}

/** The start of the app covers it for a moment and takes every key and click, also scripted ones. */
async function waitForColdStart() {
  await waitForRenderer(
    `Boolean(document.querySelector('#v4-viewport-shell') && !document.querySelector('[data-testid="cold-start"]'))`,
    15000,
    'end of the cold start',
  );
}

async function readLifecycleSnapshot() {
  const renderer = await mainWindow.webContents.executeJavaScript(measureRendererScript(), true);
  return {
    renderer,
    window: {
      visible: mainWindow.isVisible(),
      minimized: mainWindow.isMinimized(),
      frameVisibilityState: mainWindow.webContents.mainFrame.visibilityState,
    },
  };
}

const INSTALL_PROBE_SCRIPT = `(() => {
  if (window.__vetaLifecycleInstalled) return true;
  window.__vetaLifecycleInstalled = true;
  window.__vetaErrors = [];
  window.addEventListener('error', (event) => {
    window.__vetaErrors.push(String(event.message || event.error || 'error'));
  });
  window.addEventListener('unhandledrejection', (event) => {
    window.__vetaErrors.push('unhandledrejection:' + String(event.reason));
  });
  window.__vetaRafTicks = 0;
  const tick = () => {
    window.__vetaRafTicks += 1;
    window.requestAnimationFrame(tick);
  };
  window.requestAnimationFrame(tick);
  return true;
})()`;

async function runLifecycleSmoke({ smokeMode }) {
  const result = {
    mode: smokeMode,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    upstreamPort: readUpstreamPort(),
  };

  await mainWindow.loadURL(`${staticServer.origin}/`);
  await waitForRenderer(
    `(() => { const s = window.__vetaSolar && window.__vetaSolar.getState(); return s && s.mode === 'webgl' && s.frameCount > 5; })()`,
    15000,
    'solar first frames',
  );
  await waitForColdStart();
  await mainWindow.webContents.executeJavaScript(INSTALL_PROBE_SCRIPT, true);
  await sleep(250);
  const initial = await readLifecycleSnapshot();
  await sleep(500);
  const initialAfter = await readLifecycleSnapshot();

  const cycles = [];
  for (let cycle = 0; cycle < 2; cycle += 1) {
    if (cycle === 0) {
      mainWindow.hide();
    } else {
      mainWindow.minimize();
    }
    await sleep(250);
    const hiddenStart = await readLifecycleSnapshot();
    await sleep(800);
    const hiddenEnd = await readLifecycleSnapshot();
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    const framesBeforeRestore =
      hiddenEnd.renderer.solar && typeof hiddenEnd.renderer.solar.frameCount === 'number'
        ? hiddenEnd.renderer.solar.frameCount
        : 0;
    await waitForRenderer(
      `(() => { const s = window.__vetaSolar && window.__vetaSolar.getState(); return s && s.mode === 'webgl' && s.frameCount > ${framesBeforeRestore}; })()`,
      10000,
      `restore frames cycle ${cycle + 1}`,
    );
    await sleep(300);
    const visibleStart = await readLifecycleSnapshot();
    await sleep(600);
    const visibleEnd = await readLifecycleSnapshot();
    cycles.push({ hiddenStart, hiddenEnd, visibleStart, visibleEnd });
  }

  const beforeLoss = await readLifecycleSnapshot();
  const contextLoss = await mainWindow.webContents.executeJavaScript(
    `(() => {
      const canvas = document.getElementById('solar-webgl-canvas');
      if (!canvas) return { supported: false, reason: 'no-canvas' };
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (!gl) return { supported: false, reason: 'no-context' };
      const ext = gl.getExtension('WEBGL_lose_context');
      if (!ext) return { supported: false, reason: 'no-extension' };
      window.__vetaLoseContext = ext;
      ext.loseContext();
      return { supported: true, exhausted: Boolean(gl.isContextLost()) };
    })()`,
    true,
  );
  let contextFallback = null;
  let recoveredStart = null;
  let recoveredEnd = null;
  if (contextLoss.supported) {
    await waitForRenderer(
      `(() => { const s = window.__vetaSolar && window.__vetaSolar.getState(); return s && s.fallbackReason === 'context-lost'; })()`,
      5000,
      'context-lost fallback',
    );
    contextFallback = await readLifecycleSnapshot();
    await mainWindow.webContents.executeJavaScript(`window.__vetaLoseContext.restoreContext(); true`, true);
    await waitForRenderer(
      `(() => { const s = window.__vetaSolar && window.__vetaSolar.getState(); return s && !s.fallbackReason && s.mode === 'webgl' && s.frameCount > 3; })()`,
      15000,
      'context recovery',
    );
    await sleep(250);
    recoveredStart = await readLifecycleSnapshot();
    await sleep(500);
    recoveredEnd = await readLifecycleSnapshot();
  }

  const cleanup = await cleanupOwned();
  // Electron children can outlive app.quit(); settle the renderer before the process exits.
  await waitForRendererExit(cleanup.rendererPid);
  const ownedPids = app.getAppMetrics().map((metric) => metric.pid);
  await writeLine(
    `VETAOS_SMOKE_JSON ${JSON.stringify({
      ...result,
      staticOrigin: staticServer.origin,
      initial,
      initialAfter,
      cycles,
      beforeLoss,
      contextLoss,
      contextFallback,
      recoveredStart,
      recoveredEnd,
      stats: service.getStats(),
      cleanup,
      ownedPids,
    })}
`,
  );
  app.quit();
}

async function runStoreSmoke(mode) {
  await mainWindow.loadURL(`${staticServer.origin}/`);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const bridgeShape = `
    bridgeKeys: window.vetaosDesktop ? Object.keys(window.vetaosDesktop) : [],
    storeKeys: window.vetaosDesktop && window.vetaosDesktop.store ? Object.keys(window.vetaosDesktop.store) : [],
    cacheKeys: window.vetaosDesktop && window.vetaosDesktop.store && window.vetaosDesktop.store.cache ? Object.keys(window.vetaosDesktop.store.cache) : [],
    draftKeys: window.vetaosDesktop && window.vetaosDesktop.store && window.vetaosDesktop.store.draft ? Object.keys(window.vetaosDesktop.store.draft) : [],
    hasRequire: typeof window.require !== 'undefined',
    hasIpcRenderer: typeof window.ipcRenderer !== 'undefined',
    hasProcess: typeof window.process !== 'undefined',`;
  const probeScript =
    mode === 'store-write'
      ? `(async () => {
    const store = window.vetaosDesktop && window.vetaosDesktop.store;
    const out = {${bridgeShape}
    };
    out.cacheWrite = await store.cache.write('acct-alpha', {
      source: 'savant_live_snapshot',
      fetched_at: '2026-12-15T12:00:00Z',
      workspaces: [{ workspace_id: 'ws-persist', name: 'Persisted', status: 'open' }],
    });
    out.draftWrite = await store.draft.write('acct-alpha', {
      workspace_id: 'ws-persist',
      title: 'Offline draft',
      body: 'persists across two Electron launches',
    });
    out.cacheRead = await store.cache.read('acct-alpha');
    out.draftRead = await store.draft.read('acct-alpha');
    return out;
  })()`
      : `(async () => {
    const store = window.vetaosDesktop && window.vetaosDesktop.store;
    const out = {${bridgeShape}
    };
    out.cacheRead = await store.cache.read('acct-alpha');
    out.draftRead = await store.draft.read('acct-alpha');
    out.wrongCache = await store.cache.read('acct-beta');
    out.wrongDraft = await store.draft.read('acct-beta');
    out.badAccount = await store.draft.read('../escape').then(
      () => null,
      (error) => String(error && error.message ? error.message : error),
    );
    return out;
  })()`;
  const renderer = await mainWindow.webContents.executeJavaScript(probeScript, true);
  const workspaceStats = service.getStats();
  const storeStats = storeService.getStats();
  const cleanup = await cleanupOwned();
  await writeLine(
    `VETAOS_STORE_SMOKE_JSON ${JSON.stringify({
      mode,
      electron: process.versions.electron,
      platform: process.platform,
      renderer,
      workspaceStats,
      storeStats,
      cleanup,
    })}\n`,
  );
  app.quit();
}

async function runWorkspaceReadSmoke(mode) {
  const readCount = Number.parseInt(process.env.VETAOS_SMOKE_READS || '1', 10) || 1;
  await mainWindow.loadURL(`${staticServer.origin}/`);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const probeScript = `(async () => {
    const bridge = window.vetaosDesktop;
    const out = {
      bridgeKeys: bridge ? Object.keys(bridge) : [],
      storeKeys: bridge && bridge.store ? Object.keys(bridge.store) : [],
      hasRequire: typeof window.require !== 'undefined',
      hasIpcRenderer: typeof window.ipcRenderer !== 'undefined',
      hasProcess: typeof window.process !== 'undefined',
      reads: [],
    };
    const reads = ${readCount};
    for (let i = 0; i < reads; i += 1) {
      const entry = {};
      entry.result = await bridge.listWorkspaces({ operation: 'listWorkspaces' });
      if (entry.result.state === 'live') {
        entry.cacheWrite = await bridge.store.cache.write('owner', {
          source: entry.result.source,
          fetched_at: entry.result.fetched_at,
          workspaces: entry.result.workspaces,
        });
        entry.cacheRead = await bridge.store.cache.read('owner');
      } else if (entry.result.state === 'unavailable') {
        entry.cacheRead = await bridge.store.cache.read('owner');
      }
      out.reads.push(entry);
    }
    return out;
  })()`;
  const renderer = await mainWindow.webContents.executeJavaScript(probeScript, true);
  const workspaceStats = service.getStats();
  const storeStats = storeService.getStats();
  const cleanup = await cleanupOwned();
  await waitForRendererExit(cleanup.rendererPid);
  await writeLine(
    `VETAOS_WORKSPACE_SMOKE_JSON ${JSON.stringify({
      mode,
      electron: process.versions.electron,
      platform: process.platform,
      renderer,
      workspaceStats,
      storeStats,
      cleanup,
    })}\n`,
  );
  app.quit();
}

async function runIdleSmoke({ smokeMode }) {
  const result = {
    mode: smokeMode,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    upstreamPort: readUpstreamPort(),
  };

  await mainWindow.loadURL(`${staticServer.origin}/`);
  await waitForRenderer(
    `(() => { const s = window.__vetaSolar && window.__vetaSolar.getState(); return s && s.mode === 'webgl' && s.frameCount > 5; })()`,
    15000,
    'solar initial frames',
  );

  const reducedLoaded = new Promise((resolve) => mainWindow.webContents.once('did-finish-load', resolve));
  await mainWindow.webContents.executeJavaScript(
    `localStorage.setItem('vetaos.v3.reducedMotion', 'true'); location.reload(); true`,
    true,
  );
  await reducedLoaded;
  await waitForRenderer(
    `(() => { const s = window.__vetaSolar && window.__vetaSolar.getState(); return s && s.mode === 'webgl' && s.frameCount >= 1; })()`,
    15000,
    'reduced-motion solar ready',
  );
  await waitForColdStart();
  await sleep(500);
  await mainWindow.webContents.executeJavaScript(
    `(() => {
      window.__vetaErrors = [];
      window.addEventListener('error', (event) => {
        window.__vetaErrors.push(String(event.message || event.error || 'error'));
      });
      window.addEventListener('unhandledrejection', (event) => {
        window.__vetaErrors.push('unhandledrejection:' + String(event.reason));
      });
      window.__vetaRafRequests = 0;
      const original = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (cb) => {
        window.__vetaRafRequests += 1;
        return original(cb);
      };
      return true;
    })()`,
    true,
  );
  await sleep(150);
  const quiescent = await waitForReducedQuiescence();
  const idleStart = await readLifecycleSnapshot();
  await sleep(700);
  const idleEnd = await readLifecycleSnapshot();

  const resumedLoaded = new Promise((resolve) => mainWindow.webContents.once('did-finish-load', resolve));
  await mainWindow.webContents.executeJavaScript(
    `localStorage.removeItem('vetaos.v3.reducedMotion'); location.reload(); true`,
    true,
  );
  await resumedLoaded;
  await waitForRenderer(
    `(() => { const s = window.__vetaSolar && window.__vetaSolar.getState(); return s && s.mode === 'webgl' && s.frameCount > 5; })()`,
    15000,
    'resumed solar frames',
  );
  await waitForColdStart();
  await mainWindow.webContents.executeJavaScript(INSTALL_PROBE_SCRIPT, true);
  await sleep(250);
  const resumedStart = await readLifecycleSnapshot();
  await sleep(500);
  const resumedEnd = await readLifecycleSnapshot();

  const cleanup = await cleanupOwned();
  // Electron children can outlive app.quit(); settle the renderer before the process exits.
  await waitForRendererExit(cleanup.rendererPid);
  const ownedPids = app.getAppMetrics().map((metric) => metric.pid);
  await writeLine(
    `VETAOS_SMOKE_JSON ${JSON.stringify({
      ...result,
      staticOrigin: staticServer.origin,
      quiescent,
      idleStart,
      idleEnd,
      resumedStart,
      resumedEnd,
      stats: service.getStats(),
      cleanup,
      ownedPids,
    })}\n`,
  );
  app.quit();
}

async function runHiddenBootSmoke({ smokeMode }) {
  const result = {
    mode: smokeMode,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    upstreamPort: readUpstreamPort(),
  };
  await mainWindow.loadURL(`${staticServer.origin}/`);
  await sleep(1500);
  await mainWindow.webContents.executeJavaScript(INSTALL_PROBE_SCRIPT, true);
  await sleep(250);
  const hiddenStart = await readLifecycleSnapshot();
  await sleep(800);
  const hiddenEnd = await readLifecycleSnapshot();
  mainWindow.show();
  await waitForRenderer(
    `(() => { const s = window.__vetaSolar && window.__vetaSolar.getState(); return s && s.mode === 'webgl' && s.frameCount > 5; })()`,
    15000,
    'hidden-boot show frames',
  );
  await waitForColdStart();
  await sleep(250);
  const visibleStart = await readLifecycleSnapshot();
  await sleep(500);
  const visibleEnd = await readLifecycleSnapshot();
  const cleanup = await cleanupOwned();
  // Electron children can outlive app.quit(); settle the renderer before the process exits.
  await waitForRendererExit(cleanup.rendererPid);
  const ownedPids = app.getAppMetrics().map((metric) => metric.pid);
  await writeLine(
    `VETAOS_SMOKE_JSON ${JSON.stringify({
      ...result,
      staticOrigin: staticServer.origin,
      hiddenStart,
      hiddenEnd,
      visibleStart,
      visibleEnd,
      stats: service.getStats(),
      cleanup,
      ownedPids,
    })}\n`,
  );
  app.quit();
}

async function waitForReducedQuiescence(timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  let lastFrameCount = -1;
  let stableSince = 0;
  while (Date.now() < deadline) {
    const snapshot = await readLifecycleSnapshot();
    const solar = snapshot.renderer.solar;
    if (solar && solar.texturedFrames > 0) {
      if (solar.frameCount === lastFrameCount) {
        if (stableSince > 0 && Date.now() - stableSince >= 600) return true;
      } else {
        lastFrameCount = solar.frameCount;
        stableSince = Date.now();
      }
    }
    await sleep(100);
  }
  return false;
}

async function runLedgerSmoke(mode) {
  await mainWindow.loadURL(`${staticServer.origin}/`);
  await waitForColdStart();
  const probeScript = `(async () => {
    const out = {
      bridgeKeys: window.vetaosDesktop ? Object.keys(window.vetaosDesktop) : [],
      hasRequire: typeof window.require !== 'undefined',
      hasIpcRenderer: typeof window.ipcRenderer !== 'undefined',
      hasProcess: typeof window.process !== 'undefined',
      refreshClicks: 0,
      snaps: [],
    };
    window.history.pushState({}, '', '/engine/overview');
    window.dispatchEvent(new PopStateEvent('popstate'));
    const panel = () => document.querySelector('[data-testid="engine-ledger-panel"]');
    const snap = () => {
      const el = panel();
      return {
        state: el ? el.getAttribute('data-ledger-state') : null,
        runs: el
          ? Array.from(el.querySelectorAll('[data-testid^="ledger-run-"]')).map((n) => n.getAttribute('data-testid'))
          : [],
      };
    };
    for (let i = 0; i < 60 && !(panel() && panel().getAttribute('data-ledger-state') === 'live'); i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    out.snaps.push(snap());
    for (let i = 0; i < 2; i += 1) {
      const button = document.querySelector('[data-testid="ledger-refresh"]');
      if (button) {
        button.click();
        out.refreshClicks += 1;
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
    out.snaps.push(snap());
    return out;
  })()`;
  const renderer = await mainWindow.webContents.executeJavaScript(probeScript, true);
  const ledgerStats = ledgerService.getStats();
  const cleanup = await cleanupOwned();
  await waitForRendererExit(cleanup.rendererPid);
  await writeLine(
    `VETAOS_LEDGER_SMOKE_JSON ${JSON.stringify({
      mode,
      electron: process.versions.electron,
      platform: process.platform,
      renderer,
      ledgerStats,
      cleanup,
    })}
`,
  );
  app.quit();
}

function stopWorkshopCaptureForLifecycle() {
  if (workshopCapture) workshopCapture.release();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(WORKSHOP_CAPTURE_CHANNEL, {
      namespace: 'workshop.capture',
      event: 'stop',
    });
  }
}

async function runWorkshopCaptureSmoke({ smokeMode }) {
  const result = {
    mode: smokeMode,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    upstreamPort: readUpstreamPort(),
    fakeMediaDevice: app.commandLine.hasSwitch('use-fake-device-for-media-stream'),
  };
  await mainWindow.loadURL(`${staticServer.origin}/`);
  await waitForColdStart();
  await mainWindow.webContents.executeJavaScript(WORKSHOP_PROBE_INSTALL, true);
  const boot = await mainWindow.webContents.executeJavaScript(WORKSHOP_PHASE_BOOT, true);
  const goLive = await mainWindow.webContents.executeJavaScript(WORKSHOP_PHASE_GO_LIVE, true);
  const stopCheck = await mainWindow.webContents.executeJavaScript(WORKSHOP_PHASE_STOP, true);
  const liveBeforeHide = await mainWindow.webContents.executeJavaScript(
    WORKSHOP_PHASE_GO_LIVE,
    true,
  );
  mainWindow.hide();
  await sleep(800);
  const hiddenCheck = await mainWindow.webContents.executeJavaScript(WORKSHOP_PHASE_CHECK, true);
  mainWindow.show();
  await sleep(400);
  const hideResumeCheck = await mainWindow.webContents.executeJavaScript(
    WORKSHOP_PHASE_CHECK,
    true,
  );
  const liveBeforeSuspend = await mainWindow.webContents.executeJavaScript(
    WORKSHOP_PHASE_GO_LIVE,
    true,
  );
  let suspendEmitted = false;
  try {
    suspendEmitted = Boolean(powerMonitor.emit && powerMonitor.emit('suspend'));
  } catch {
    suspendEmitted = false;
  }
  if (!suspendEmitted) stopWorkshopCaptureForLifecycle();
  await sleep(800);
  const suspendCheck = await mainWindow.webContents.executeJavaScript(WORKSHOP_PHASE_CHECK, true);
  let resumeEmitted = false;
  try {
    resumeEmitted = Boolean(powerMonitor.emit && powerMonitor.emit('resume'));
  } catch {
    resumeEmitted = false;
  }
  await sleep(400);
  const suspendResumeCheck = await mainWindow.webContents.executeJavaScript(
    WORKSHOP_PHASE_CHECK,
    true,
  );
  const closeAndWindowClose = await mainWindow.webContents.executeJavaScript(
    WORKSHOP_PHASE_CLOSE_AND_PAGEHIDE,
    true,
  );
  const ptt = await mainWindow.webContents.executeJavaScript(WORKSHOP_PHASE_PTT, true);
  const workshopStats = workshopCapture.getStats();
  const cleanup = await cleanupOwned();
  await waitForRendererExit(cleanup.rendererPid);
  const ownedPids = app.getAppMetrics().map((metric) => metric.pid);
  await writeLine(
    `VETAOS_WORKSHOP_SMOKE_JSON ${JSON.stringify({
      ...result,
      boot,
      goLive,
      stopCheck,
      liveBeforeHide,
      hiddenCheck,
      hideResumeCheck,
      liveBeforeSuspend,
      suspendEmitted,
      resumeEmitted,
      suspendCheck,
      suspendResumeCheck,
      closeAndWindowClose,
      ptt,
      workshopStats,
      cleanup,
      ownedPids,
    })}\n`,
  );
  app.quit();
}

async function runBundleSmoke() {
  // WebRequest sees every renderer resource URL so the smoke can prove the
  // packaged app loads only files under the extracted bundle.
  const loadedUrls = new Set();
  session.defaultSession.webRequest.onCompleted({ urls: ['*://*/*'] }, (details) => {
    loadedUrls.add(details.url);
  });
  await mainWindow.loadURL(`${staticServer.origin}/`);
  await waitForColdStart();
  const probeScript = `(async () => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    window.history.pushState({}, '', '/engine/workspace');
    window.dispatchEvent(new PopStateEvent('popstate'));
    let liveButton = null;
    for (let i = 0; i < 100 && !liveButton; i += 1) {
      liveButton = document.querySelector('[data-testid="workspace-mode-live"]');
      if (!liveButton) await wait(100);
    }
    if (liveButton) liveButton.click();
    let badge = null;
    for (let i = 0; i < 150; i += 1) {
      badge = document.querySelector('[data-testid="workspace-status-badge"]');
      const text = badge ? badge.textContent.trim() : '';
      if (/Unavailable|Cached|Access denied|Live/i.test(text)) break;
      await wait(100);
    }
    const shell = document.querySelector('#v4-viewport-shell.veta-shell-active');
    return {
      shellPresent: Boolean(shell),
      stateLabel: badge ? badge.textContent.trim() : null,
      stateLabelVisible: Boolean(badge && badge.getClientRects().length > 0),
    };
  })()`;
  const renderer = await mainWindow.webContents.executeJavaScript(probeScript, true);
  const cleanup = await cleanupOwned();
  await waitForRendererExit(cleanup.rendererPid);
  await writeLine(
    `VETAOS_BUNDLE_SMOKE_JSON ${JSON.stringify({
      electron: process.versions.electron,
      platform: process.platform,
      cwd: process.cwd(),
      appPath: app.getAppPath(),
      distDir: DIST_DIR,
      preloadPath: path.join(__dirname, 'preload.cjs'),
      staticOrigin: staticServer.origin,
      loadedUrls: [...loadedUrls].sort(),
      renderer,
      cleanup,
    })}\n`,
  );
  app.quit();
}

function startApp() {
  return app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    const smokeMode = process.env.VETAOS_SMOKE_MODE;
    const upstreamPort = readUpstreamPort();
    if (smokeMode && process.platform === 'darwin') app.dock?.hide();

    staticServer = await startStaticServer({ distDir: DIST_DIR });
    const initiallyVisible = smokeMode !== 'hidden' && smokeMode !== 'hidden-boot';
    mainWindow = new BrowserWindow({
      width: 1440,
      height: 900,
      show: initiallyVisible,
      // Without this, a show:false window loads as visible and keeps CSS/rAF running while hidden.
      paintWhenInitiallyHidden: initiallyVisible,
      backgroundColor: '#0b0f14',
      webPreferences: {
        ...HARDENED_WEB_PREFERENCES,
        preload: path.join(__dirname, 'preload.cjs'),
      },
    });
    mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mainWindow.webContents.on('will-navigate', (event, url) => {
      if (!isTrustedOriginUrl(url, staticServer.origin)) event.preventDefault();
    });
    mainWindow.webContents.on('will-attach-webview', (event) => event.preventDefault());
    mainWindow.on('hide', stopWorkshopCaptureForLifecycle);
    mainWindow.on('minimize', stopWorkshopCaptureForLifecycle);
    mainWindow.on('close', stopWorkshopCaptureForLifecycle);
    powerMonitor.on('suspend', stopWorkshopCaptureForLifecycle);
    workshopCapture = createWorkshopCaptureService({
      trustedOrigin: staticServer.origin,
      getTrustedFrame: () =>
        mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.mainFrame : null,
      now: Date.now,
    });
    session.defaultSession.setPermissionRequestHandler(
      (webContents, permission, callback, details) => {
        callback(
          workshopCapture.allowMediaPermissionRequest({ webContents, permission, details }),
        );
      },
    );
    session.defaultSession.setPermissionCheckHandler(
      (webContents, permission, requestingOrigin, details) => {
        // A check is only a question, and the sound of the app asks it too. It gets a no and leaves the
        // one-shot grant for the capture itself, which always comes through the request handler above.
        if (permission === 'media') return false;
        return workshopCapture.allowMediaPermissionCheck({
          webContents,
          permission,
          requestingOrigin,
          details,
        });
      },
    );

    service = createWorkspaceReadService({
      upstreamHost: '127.0.0.1',
      upstreamPort,
      trustedOrigin: staticServer.origin,
      getTrustedFrame: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.mainFrame : null),
      now: Date.now,
    });
    ipcMain.handle(WORKSPACE_READ_CHANNEL, (event, request) => service.handleInvoke(event, request));

    storeService = createLocalStoreService({
      userDataDir: app.getPath('userData'),
      trustedOrigin: staticServer.origin,
      getTrustedFrame: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.mainFrame : null),
      now: Date.now,
    });
    ipcMain.handle(LOCAL_STORE_CHANNEL, (event, request) => storeService.handleInvoke(event, request));

    // Secrets stay in main: the token and workspace id never reach preload or the renderer.
    ledgerService = createLedgerReadService({
      engineUrl: process.env.VETAOS_ENGINE_URL,
      sessionToken: process.env.VETAOS_ENGINE_SESSION_TOKEN,
      workspaceId: process.env.VETAOS_ENGINE_WORKSPACE_ID,
      trustedOrigin: staticServer.origin,
      getTrustedFrame: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.mainFrame : null),
      now: Date.now,
    });
    ipcMain.handle(LEDGER_READ_CHANNEL, (event, request) => ledgerService.handleInvoke(event, request));

    machineService = createMachineReadService({
      trustedOrigin: staticServer.origin,
      getTrustedFrame: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.mainFrame : null),
      now: Date.now,
    });
    ipcMain.handle(MACHINE_READ_CHANNEL, (event, ...args) => machineService.handleInvoke(event, ...args));

    const engineConfirm = createDialogConfirm({
      dialog,
      getWindow: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : null),
    });
    engineCommandService = createEngineCommandService({
      engineUrl: process.env.VETAOS_ENGINE_URL,
      sessionToken: process.env.VETAOS_ENGINE_SESSION_TOKEN,
      workspaceId: process.env.VETAOS_ENGINE_WORKSPACE_ID,
      trustedOrigin: staticServer.origin,
      getTrustedFrame: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.mainFrame : null),
      confirm: engineConfirm,
    });
    ipcMain.handle(ENGINE_COMMAND_CHANNEL, (event, request) => engineCommandService.handleInvoke(event, request));

    engineRequestService = createEngineRequestService({
      engineUrl: process.env.VETAOS_ENGINE_URL,
      sessionToken: process.env.VETAOS_ENGINE_SESSION_TOKEN,
      workspaceId: process.env.VETAOS_ENGINE_WORKSPACE_ID,
      trustedOrigin: staticServer.origin,
      getTrustedFrame: () => (mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.mainFrame : null),
      confirm: engineConfirm,
      now: Date.now,
    });
    ipcMain.handle(ENGINE_REQUEST_CHANNEL, (event, request) => engineRequestService.handleInvoke(event, request));

    ipcMain.handle(WORKSHOP_CAPTURE_CHANNEL, (event, request) =>
      workshopCapture.handleInvoke(event, request),
    );

    if (smokeMode === 'visible' || smokeMode === 'hidden') {
      await runSmoke({ smokeMode });
    } else if (smokeMode === 'lifecycle') {
      await runLifecycleSmoke({ smokeMode });
    } else if (smokeMode === 'idle') {
      await runIdleSmoke({ smokeMode });
    } else if (smokeMode === 'hidden-boot') {
      await runHiddenBootSmoke({ smokeMode });
    } else if (smokeMode === 'store-write' || smokeMode === 'store-read') {
      await runStoreSmoke(smokeMode);
    } else if (smokeMode === 'workshop') {
      await runWorkshopCaptureSmoke({ smokeMode });
    } else if (smokeMode === 'workspace-read') {
      await runWorkspaceReadSmoke(smokeMode);
    } else if (smokeMode === 'ledger-read') {
      await runLedgerSmoke(smokeMode);
    } else if (smokeMode === 'bundle') {
      await runBundleSmoke();
    } else {
      await mainWindow.loadURL(`${staticServer.origin}/`);
    }
  });
}

startApp().catch(async (error) => {
  logger.error({
    phase: 'startup',
    error_class: error && (error.code || error.name) ? String(error.code || error.name) : 'Error',
    command_id: null,
  });
  try {
    await cleanupOwned();
  } catch {
    // Best effort cleanup before exit.
  }
  app.exit(1);
});

app.on('window-all-closed', () => {
  // Smoke modes write their JSON and quit explicitly after renderer teardown.
  if (process.env.VETAOS_SMOKE_MODE) return;
  app.quit();
});

app.on('before-quit', (event) => {
  if (cleanupPromise) return;
  event.preventDefault();
  cleanupOwned().finally(() => app.quit());
});
