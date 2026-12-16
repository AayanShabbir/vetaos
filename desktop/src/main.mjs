import { app, BrowserWindow, ipcMain, Menu, session } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createLogger } from './redact.mjs';
import { startStaticServer } from './staticServer.mjs';
import { createWorkspaceReadService, WORKSPACE_READ_CHANNEL } from './workspaceReadService.mjs';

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

const logger = createLogger({ version: app.getVersion() });

if (process.platform === 'linux' && process.env.WAYLAND_DISPLAY) {
  app.commandLine.appendSwitch('ozone-platform', 'wayland');
}

let mainWindow = null;
let staticServer = null;
let service = null;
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
    const report = { ipcHandlerRemoved: false, windowDestroyed: false, staticServerClosed: false };
    try {
      ipcMain.removeHandler(WORKSPACE_READ_CHANNEL);
      report.ipcHandlerRemoved = true;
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

    if (smokeMode === 'visible' || smokeMode === 'hidden') {
      await runSmoke({ smokeMode });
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
