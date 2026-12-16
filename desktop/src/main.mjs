import { app, BrowserWindow, ipcMain, Menu, session } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createLogger } from './redact.mjs';
import { startStaticServer } from './staticServer.mjs';
import { createWorkspaceReadService, WORKSPACE_READ_CHANNEL } from './workspaceReadService.mjs';
import { createLocalStoreService, LOCAL_STORE_CHANNEL } from './localStoreService.mjs';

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

function startApp() {
  return app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    const smokeMode = process.env.VETAOS_SMOKE_MODE;
    const upstreamPort = readUpstreamPort();
    if (smokeMode && process.platform === 'darwin') app.dock?.hide();

    staticServer = await startStaticServer({ distDir: DIST_DIR });
    mainWindow = new BrowserWindow({
      width: 1440,
      height: 900,
      show: smokeMode !== 'hidden',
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
    session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
      callback(false);
    });
    session.defaultSession.setPermissionCheckHandler(() => false);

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

    if (smokeMode === 'visible' || smokeMode === 'hidden') {
      await runSmoke({ smokeMode });
    } else if (smokeMode === 'store-write' || smokeMode === 'store-read') {
      await runStoreSmoke(smokeMode);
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
  app.quit();
});

app.on('before-quit', (event) => {
  if (cleanupPromise) return;
  event.preventDefault();
  cleanupOwned().finally(() => app.quit());
});
