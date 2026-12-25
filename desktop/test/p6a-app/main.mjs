import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

// P6a test entry: runs the production Electron main module unchanged, then drives its
// real window with keyboard input events, DOM reads and webContents.capturePage() PNGs.
import '../../src/main.mjs';

const scenario = process.env.VETAOS_P6A_SCENARIO || '';

if (scenario) {
  const RESULT_FILE = process.env.VETAOS_P6A_RESULT_FILE;
  const OUT_DIR = process.env.VETAOS_P6A_OUT_DIR;
  const THEME = process.env.VETAOS_P6A_THEME || 'dark';
  const REDUCED = process.env.VETAOS_P6A_REDUCED === '1';
  const WIDTH = Number.parseInt(process.env.VETAOS_P6A_WIDTH || '1280', 10);
  const HEIGHT = Number.parseInt(process.env.VETAOS_P6A_HEIGHT || '800', 10);

  const record = {
    scenario,
    themeExpected: THEME,
    reduced: REDUCED,
    electron: process.versions.electron,
    steps: [],
    backs: [],
    screenshots: [],
    viewports: [],
    ledger: null,
    offline: null,
    denied: null,
    selection: null,
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  function parseAgeSeconds(text) {
    const match = /(\d+)([smhd]) ago/.exec(text || '');
    if (!match) return null;
    const n = Number(match[1]);
    const unit = match[2];
    if (unit === 's') return n;
    if (unit === 'm') return n * 60;
    if (unit === 'h') return n * 3600;
    return n * 86400;
  }

  function evalIn(win, fn, ...args) {
    const argList = args.map((value) => JSON.stringify(value)).join(', ');
    const expression = `(${fn.toString()})(${argList})`;
    return win.webContents.executeJavaScript(expression, true);
  }

  async function waitFor(win, label, fn, args = [], timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    let lastError = '';
    while (Date.now() < deadline) {
      try {
        const value = await evalIn(win, fn, ...args);
        if (value) return value;
      } catch (error) {
        lastError = String(error && error.message ? error.message : error);
      }
      await sleep(50);
    }
    let state = '';
    try {
      state = JSON.stringify(await evalIn(win, stateSnapshot));
    } catch {
      // Page may be navigating.
    }
    throw new Error(
      `timeout waiting for ${label}; state=${state}${lastError ? `; lastError=${lastError}` : ''}`,
    );
  }

  // ---- renderer-side self-contained helpers (serialized into executeJavaScript) ----

  function lifeReady() {
    const shell = document.getElementById('v4-viewport-shell');
    return (
      document.readyState === 'complete' &&
      // The cold start takes every key while it covers the app.
      !document.querySelector('[data-testid="cold-start"]') &&
      !!document.getElementById('panel-life') &&
      !!document.querySelector('[data-testid="life-open-earth"]') &&
      !!shell &&
      shell.getAttribute('data-domain') === 'life'
    );
  }

  function mapReady() {
    const shell = document.getElementById('v4-viewport-shell');
    return (
      !!document.getElementById('panel-orbital') &&
      !!shell &&
      shell.getAttribute('data-domain') === 'engine'
    );
  }

  function activeTestIdFn() {
    const el = document.activeElement;
    return el && el.getAttribute ? el.getAttribute('data-testid') || null : null;
  }

  /** Many elements have no test id, so "did the focus move" needs the element itself: its place in the page. */
  function activePlaceFn() {
    return [...document.querySelectorAll('*')].indexOf(document.activeElement);
  }

  function stateSnapshot() {
    const el = (selector) => document.querySelector(selector);
    const active = document.activeElement;
    const ledger = el('[data-testid="status-ledger"]');
    const badge = el('[data-testid="workspace-status-badge"]');
    const age = el('[data-testid="workspace-age-stamp"]');
    const shell = el('#v4-viewport-shell');
    return {
      path: location.pathname,
      activeTestId: active && active.getAttribute ? active.getAttribute('data-testid') || null : null,
      activeId: active && active.id ? active.id : null,
      activeTag: active ? active.tagName : null,
      lifePanels: document.querySelectorAll('#panel-life').length,
      orbital: !!document.getElementById('panel-orbital'),
      workspacePanel: !!el('[data-testid="engine-workspace-panel"]'),
      domain: shell ? shell.getAttribute('data-domain') : null,
      canvases: [...document.querySelectorAll('canvas')].filter((canvas) => !canvas.closest('[data-v4-panel]')).length,
      theme: document.documentElement.getAttribute('data-theme'),
      motion: document.documentElement.getAttribute('data-motion'),
      ledgerState: ledger ? ledger.getAttribute('data-ledger-state') : null,
      ledgerText: ledger ? (ledger.textContent || '').replace(/\s+/g, ' ').trim() : '',
      badge: badge ? (badge.textContent || '').replace(/\s+/g, ' ').trim() : '',
      age: age ? (age.textContent || '').replace(/\s+/g, ' ').trim() : '',
    };
  }

  function ledgerLive() {
    const el = document.querySelector('[data-testid="status-ledger"]');
    return !!el && el.getAttribute('data-ledger-state') === 'live';
  }

  function ledgerValue() {
    const el = document.querySelector('[data-testid="status-ledger"]');
    if (!el) return null;
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return {
      state: el.getAttribute('data-ledger-state'),
      text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
      visible:
        rect.width > 0 &&
        rect.height > 0 &&
        style.visibility !== 'hidden' &&
        style.display !== 'none',
    };
  }

  // ---- main-process drivers ----

  async function pressKey(win, keyCode, modifiers) {
    const mods = modifiers && modifiers.length ? modifiers : undefined;
    const base = { keyCode, code: keyCode };
    win.webContents.sendInputEvent({
      type: 'keyDown',
      ...base,
      ...(mods ? { modifiers: mods } : {}),
    });
    if (keyCode === 'Enter' || keyCode === 'Space') {
      await sleep(10);
      // Chromium button activation listens on the char/keypress event.
      win.webContents.sendInputEvent({
        type: 'char',
        keyCode,
        ...(mods ? { modifiers: mods } : {}),
      });
    }
    await sleep(30);
    win.webContents.sendInputEvent({
      type: 'keyUp',
      ...base,
      ...(mods ? { modifiers: mods } : {}),
    });
    await sleep(90);
  }

  async function activeTestId(win) {
    return evalIn(win, activeTestIdFn);
  }

  async function tabTo(win, testId, options = {}) {
    const backward = Boolean(options.backward);
    const maxTabs = options.maxTabs || 90;
    const seen = [];
    for (let i = 0; i < maxTabs; i += 1) {
      const current = await activeTestId(win);
      if (current === testId) return seen.length;
      const from = await evalIn(win, activePlaceFn);
      await pressKey(win, 'Tab', backward ? ['shift'] : undefined);
      let place = await evalIn(win, activePlaceFn);
      if (place === from) {
        await sleep(140);
        place = await evalIn(win, activePlaceFn);
      }
      const next = await activeTestId(win);
      seen.push(next || '(none)');
      if (next === testId) return seen.length;
      if (place === from) {
        throw new Error(
          `Tab did not move focus while seeking ${testId}; stuck on ${current || '(none)'}`,
        );
      }
      if (next && seen.length > 2 && next === seen[0]) {
        throw new Error(
          `Tab cycle did not reach ${testId}; visited ${seen.slice(0, 30).join(' > ')}`,
        );
      }
    }
    throw new Error(
      `Could not focus ${testId} by keyboard; visited ${seen.slice(0, 40).join(' > ')}`,
    );
  }

  async function setContentSize(win, width, height) {
    win.setContentSize(width, height);
    await waitFor(
      win,
      `content size ${width}x${height}`,
      (w, h) => window.innerWidth === w && window.innerHeight === h,
      [width, height],
      8000,
    );
    await sleep(180);
  }

  async function captureScreenshot(win, name) {
    await sleep(260);
    const image = await win.webContents.capturePage();
    const size = image.getSize();
    assert(size.width > 0 && size.height > 0, `capturePage returned empty image for ${name}`);
    const png = image.toPNG();
    assert(png.length > 1000, `capturePage PNG too small for ${name}: ${png.length} bytes`);
    fs.writeFileSync(path.join(OUT_DIR, name), png);
    record.screenshots.push({ name, width: size.width, height: size.height, bytes: png.length });
  }

  async function applyPrefs(win) {
    await waitFor(win, 'initial Life station load', lifeReady, [], 25000);
    try {
      await evalIn(
        win,
        (theme, reduced) => {
          localStorage.setItem('vetaos.v4.theme', theme);
          if (reduced) localStorage.setItem('vetaos.v3.reducedMotion', 'true');
          else localStorage.removeItem('vetaos.v3.reducedMotion');
          location.reload();
          return true;
        },
        THEME,
        REDUCED,
      );
    } catch {
      // Reload may destroy the execution context before the reply is delivered.
    }
    await sleep(250);
    await waitFor(win, 'Life station after prefs reload', lifeReady, [], 20000);
    await waitFor(
      win,
      `data-theme=${THEME}`,
      (expected) => document.documentElement.getAttribute('data-theme') === expected,
      [THEME],
      5000,
    );
    if (REDUCED) {
      await waitFor(
        win,
        'data-motion=reduced',
        () => document.documentElement.getAttribute('data-motion') === 'reduced',
        [],
        5000,
      );
    }
  }

  async function assertMapSurface(win) {
    const surface = await evalIn(win, function () {
      const shell = document.getElementById('v4-viewport-shell');
      const openBtn = document.querySelector('[data-testid="earth-open-workspace"]');
      const backBtn = document.querySelector('[data-testid="engine-back"]');
      const visible = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return (
          r.width > 0 &&
          r.height > 0 &&
          cs.visibility !== 'hidden' &&
          cs.display !== 'none' &&
          cs.opacity !== '0'
        );
      };
      return {
        shellDomain: shell ? shell.getAttribute('data-domain') : null,
        canvases: [...document.querySelectorAll('canvas')].filter((canvas) => !canvas.closest('[data-v4-panel]')).length,
        openWorkspaceVisible: visible(openBtn),
        engineBackVisible: visible(backBtn),
        engineBackLabel: backBtn ? backBtn.getAttribute('aria-label') : null,
        harnessDock: !!document.getElementById('harness-dock'),
        harnessInspector: !!document.getElementById('harness-inspector'),
        // The topology places its parts one by one, so a machine is there when its heading is.
        places: [...document.querySelectorAll('#harness-dock-list > [data-place]')].filter((place) =>
          visible(place.firstElementChild),
        ).length,
        activity: visible(document.querySelector('[aria-label="Activity across machines"]')),
        wide: matchMedia('(width >= 2400px)').matches,
      };
    });
    assert(surface.shellDomain === 'engine', `the Map's domain must be engine, got ${surface.shellDomain}`);
    assert(surface.canvases === 0, `nothing may be drawn behind the Map, got ${surface.canvases} canvases`);
    assert(surface.openWorkspaceVisible, 'earth-open-workspace must be visible on the Map');
    assert(surface.engineBackVisible, 'engine-back must be visible on the Map');
    assert(
      surface.engineBackLabel === 'Back to Life',
      `engine-back label must be "Back to Life", got ${surface.engineBackLabel}`,
    );
    assert(
      surface.harnessDock && surface.harnessInspector && surface.places === 3,
      `Map must show its tool list, details and three machines, got ${surface.places} machines`,
    );
    // The activity timeline has room only on an ultrawide window.
    assert(
      surface.activity === surface.wide,
      `Map activity timeline must be ${surface.wide ? 'shown' : 'left out'} at this width`,
    );

    await waitFor(win, 'live ledger on the Map', ledgerLive, [], 12000);
    // The ledger line is in the Diagnostics drawer. A scripted click leaves focus where it is.
    const toggleDiagnostics = () => document.querySelector('[data-testid="diagnostics-button"]').click();
    await evalIn(win, toggleDiagnostics);
    await waitFor(
      win,
      'Diagnostics drawer open',
      () => !!document.querySelector('[data-testid="status-ledger"]')?.getClientRects().length,
      [],
      3000,
    );
    const ledger = await evalIn(win, ledgerValue);
    await evalIn(win, toggleDiagnostics);
    assert(ledger && ledger.visible, 'status-ledger must be visible on the Map');
    assert(ledger.state === 'live', `ledger state must be live, got ${ledger.state}`);
    assert(/\bLive\b/.test(ledger.text), `ledger label must read Live, got "${ledger.text}"`);
    assert(
      /as of \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/.test(ledger.text),
      `ledger text must include the as-of stamp, got "${ledger.text}"`,
    );
    assert(
      /\d+[smhd] ago/.test(ledger.text),
      `ledger text must include the age, got "${ledger.text}"`,
    );
    record.ledger = {
      state: ledger.state,
      label: 'live',
      ageSeconds: parseAgeSeconds(ledger.text),
      text: ledger.text,
    };
  }

  async function goLifeToMap(win) {
    await waitFor(win, 'Life station', lifeReady, [], 15000);
    if (REDUCED) {
      await evalIn(win, function () {
        window.__p6aAnimateCalls = 0;
        const original = Element.prototype.animate;
        Element.prototype.animate = function (...args) {
          window.__p6aAnimateCalls += 1;
          return original.apply(this, args);
        };
        return true;
      });
    }
    // The start leaves the focus on the page heading, and the rail stands just before it.
    await tabTo(win, 'life-open-earth', { backward: true });
    await pressKey(win, 'Enter');
    await waitFor(win, 'the Map panel after Life -> Map', mapReady, [], 10000);
    if (REDUCED) {
      const immediate = await evalIn(win, function () {
        const running = document.getAnimations().filter((a) => a.playState === 'running');
        const transitions = running.filter(
          (a) => a.constructor && a.constructor.name === 'CSSTransition',
        ).length;
        return {
          lifePanels: document.querySelectorAll('#panel-life').length,
          animateCalls: window.__p6aAnimateCalls || 0,
          runningTransitions: transitions,
          runningAnimations: running.length,
        };
      });
      assert(
        immediate.lifePanels === 0,
        `reduced motion must cut Life without an exit clone, got ${immediate.lifePanels} #panel-life`,
      );
      assert(
        immediate.animateCalls === 0,
        `reduced motion must make zero Element.animate calls, got ${immediate.animateCalls}`,
      );
      assert(
        immediate.runningTransitions === 0,
        `reduced motion must run zero CSS transitions, got ${immediate.runningTransitions}`,
      );
      record.reducedImmediate = immediate;
    }
    await waitFor(
      win,
      'Life exit clone removed',
      () => document.querySelectorAll('#panel-life').length === 0,
      [],
      4000,
    );
    await waitFor(
      win,
      'focus [data-testid="earth-open-workspace"] after Life -> Map',
      () => {
        const el = document.activeElement;
        return !!el && el.getAttribute('data-testid') === 'earth-open-workspace';
      },
      [],
      4000,
    );
    if (!record.steps.includes('life')) record.steps.push('life');
    await assertMapSurface(win);
    if (!record.steps.includes('map')) record.steps.push('map');
  }

  async function enterWorkspace(win) {
    const active = await activeTestId(win);
    assert(
      active === 'earth-open-workspace',
      `expected earth-open-workspace focused before opening the workspace, got ${active}`,
    );
    await pressKey(win, 'Enter');
    await waitFor(
      win,
      'engine workspace panel open',
      () =>
        !!document.querySelector('[data-testid="engine-workspace-panel"]') &&
        location.pathname === '/engine/workspace',
      [],
      8000,
    );
    await waitFor(
      win,
      'engine-workspace-panel focused',
      () => {
        const el = document.activeElement;
        return !!el && el.getAttribute('data-testid') === 'engine-workspace-panel';
      },
      [],
      3000,
    );
    const wsState = await evalIn(win, function () {
      const panel = document.querySelector('[data-testid="engine-workspace-panel"]');
      const back = document.querySelector('[data-testid="workspace-back-to-earth"]');
      const previewTab = document.querySelector('[data-testid="workspace-mode-preview"]');
      const liveTab = document.querySelector('[data-testid="workspace-mode-live"]');
      const visible = (el) => {
        if (!el) return false;
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none';
      };
      const shell = document.getElementById('v4-viewport-shell');
      return {
        path: location.pathname,
        orbital: !!document.getElementById('panel-orbital'),
        canvases: [...document.querySelectorAll('canvas')].filter((canvas) => !canvas.closest('[data-v4-panel]')).length,
        panelPresent: !!panel,
        backVisible: visible(back),
        backLabel: back ? back.getAttribute('aria-label') : null,
        previewSelected: previewTab ? previewTab.getAttribute('aria-selected') : null,
        liveSelected: liveTab ? liveTab.getAttribute('aria-selected') : null,
      };
    });
    assert(wsState.path === '/engine/workspace', `route must be /engine/workspace, got ${wsState.path}`);
    assert(wsState.orbital, 'the Map panel must remain mounted under the workspace');
    assert(wsState.canvases === 0, `nothing may be drawn behind the workspace, got ${wsState.canvases} canvases`);
    assert(wsState.panelPresent, 'engine-workspace-panel must be present');
    assert(wsState.backVisible, 'workspace-back-to-earth must be visible');
    assert(
      wsState.backLabel === 'Back to Topology',
      `workspace back label must be "Back to Topology", got ${wsState.backLabel}`,
    );
    assert(
      wsState.previewSelected === 'true' && wsState.liveSelected === 'false',
      `workspace must default to simulated preview (preview=${wsState.previewSelected}, live=${wsState.liveSelected})`,
    );
    if (!record.steps.includes('workspace')) record.steps.push('workspace');
  }

  async function switchWorkspaceToLive(win) {
    await tabTo(win, 'workspace-mode-live');
    await pressKey(win, 'Enter');
    await waitFor(
      win,
      'workspace-mode-live selected',
      () => {
        const el = document.querySelector('[data-testid="workspace-mode-live"]');
        return !!el && el.getAttribute('aria-selected') === 'true';
      },
      [],
      3000,
    );
  }

  async function assertLiveWorkspaceLoaded(win) {
    await waitFor(
      win,
      'live workspace badge',
      () => {
        const badge = document.querySelector('[data-testid="workspace-status-badge"]');
        const region = document.querySelector('[data-testid="workspace-status-region"]');
        return (
          !!badge &&
          (badge.textContent || '').includes('Live · Savant snapshot') &&
          !!region &&
          region.getAttribute('aria-busy') === 'false'
        );
      },
      [],
      12000,
    );
    const data = await evalIn(win, function () {
      const text = (selector) => {
        const el = document.querySelector(selector);
        return el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : null;
      };
      const item = (id) => document.querySelector(`[data-testid="workspace-item-${id}"]`);
      return {
        badge: text('[data-testid="workspace-status-badge"]'),
        age: text('[data-testid="workspace-age-stamp"]'),
        rigExists: !!item('ws-rig-1'),
        shaderExists: !!item('ws-elbow-sensor'),
        rigSelected: item('ws-rig-1') ? item('ws-rig-1').getAttribute('aria-selected') : null,
        shaderSelected: item('ws-elbow-sensor')
          ? item('ws-elbow-sensor').getAttribute('aria-selected')
          : null,
      };
    });
    assert(/Live · Savant snapshot/.test(data.badge || ''), `live badge mismatch: ${data.badge}`);
    assert(
      /Confirmed \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC · \d+[smhd] ago/.test(data.age || ''),
      `live age stamp mismatch: ${data.age}`,
    );
    assert(data.rigExists && data.shaderExists, 'both stub live workspaces must render');
    assert(
      data.rigSelected === 'true' && data.shaderSelected === 'false',
      `default live selection must be the first workspace (rig=${data.rigSelected}, shader=${data.shaderSelected})`,
    );
    record.workspaceLive = data;
  }

  async function selectNonDefaultWorkspace(win) {
    await tabTo(win, 'workspace-item-ws-elbow-sensor');
    await pressKey(win, 'Enter');
    await waitFor(
      win,
      'non-default workspace selected',
      () => {
        const shader = document.querySelector('[data-testid="workspace-item-ws-elbow-sensor"]');
        const rig = document.querySelector('[data-testid="workspace-item-ws-rig-1"]');
        const detail = document.querySelector('[data-testid="workspace-detail"]');
        return (
          !!shader &&
          shader.getAttribute('aria-selected') === 'true' &&
          !!rig &&
          rig.getAttribute('aria-selected') === 'false' &&
          !!detail &&
          (detail.textContent || '').includes('Elbow Sensor Calibration')
        );
      },
      [],
      5000,
    );
    record.selection = 'ws-elbow-sensor';
  }

  async function assertViewportGeometry(win, name) {
    const geo = await evalIn(win, function () {
      const rectOf = (selector) => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
      };
      const back = rectOf('[data-testid="workspace-back-to-earth"]');
      const panel = rectOf('[data-testid="engine-workspace-panel"]');
      const ledgerEl = document.querySelector('[data-testid="status-ledger"]');
      return {
        width: window.innerWidth,
        height: window.innerHeight,
        back,
        panel,
        ledgerText: ledgerEl ? (ledgerEl.textContent || '').replace(/\s+/g, ' ').trim() : null,
      };
    });
    const [w, h] = name.split('x').map(Number);
    assert(geo.width === w && geo.height === h, `viewport must be ${name}, got ${geo.width}x${geo.height}`);
    assert(geo.back && geo.back.width > 0 && geo.back.height > 0, `Back control missing at ${name}`);
    assert(
      geo.back.left >= 0 &&
        geo.back.top >= 0 &&
        geo.back.right <= geo.width + 0.5 &&
        geo.back.bottom <= geo.height + 0.5,
      `Back control clipped at ${name}: ${JSON.stringify(geo.back)}`,
    );
    assert(
      geo.panel &&
        geo.back.left >= geo.panel.left - 0.5 &&
        geo.back.right <= geo.panel.right + 0.5 &&
        geo.back.top >= geo.panel.top - 0.5 &&
        geo.back.bottom <= geo.panel.bottom + 0.5,
      `Back control outside workspace panel at ${name}: back=${JSON.stringify(geo.back)} panel=${JSON.stringify(geo.panel)}`,
    );
    assert(
      geo.panel &&
        geo.panel.left >= 0 &&
        geo.panel.top >= 0 &&
        geo.panel.right <= geo.width + 0.5 &&
        geo.panel.bottom <= geo.height + 0.5,
      `workspace panel clipped at ${name}: ${JSON.stringify(geo.panel)}`,
    );
    assert(/\bLive\b/.test(geo.ledgerText || ''), `ledger label missing at ${name}: ${geo.ledgerText}`);
    return geo;
  }

  async function backToMapByVisibleControl(win) {
    await tabTo(win, 'workspace-back-to-earth', { backward: true });
    const focused = await activeTestId(win);
    assert(
      focused === 'workspace-back-to-earth',
      `Back control must be keyboard focused, got ${focused}`,
    );
    await pressKey(win, 'Enter');
    await waitFor(
      win,
      'the Map restored after visible Back',
      () => {
        const shell = document.getElementById('v4-viewport-shell');
        return (
          !document.querySelector('[data-testid="engine-workspace-panel"]') &&
          !!document.getElementById('panel-orbital') &&
          !!document.getElementById('harness-dock') &&
          !!shell
        );
      },
      [],
      8000,
    );
    await waitFor(
      win,
      'focus [data-testid="earth-open-workspace"] after visible Back',
      () => {
        const el = document.activeElement;
        return !!el && el.getAttribute('data-testid') === 'earth-open-workspace';
      },
      [],
      4000,
    );
    record.backs.push({
      via: 'control',
      selection: record.selection,
      restored: true,
      focus: '[data-testid="earth-open-workspace"]',
    });
  }

  async function backToMapByEscape(win) {
    await waitFor(
      win,
      'workspace panel focused before Escape',
      () => {
        const el = document.activeElement;
        return !!el && el.getAttribute('data-testid') === 'engine-workspace-panel';
      },
      [],
      3000,
    );
    await pressKey(win, 'Escape');
    await waitFor(
      win,
      'the Map restored after Escape',
      () => {
        const shell = document.getElementById('v4-viewport-shell');
        return (
          !document.querySelector('[data-testid="engine-workspace-panel"]') &&
          !!document.getElementById('panel-orbital') &&
          !!document.getElementById('harness-dock') &&
          !!shell
        );
      },
      [],
      8000,
    );
    await waitFor(
      win,
      'focus [data-testid="earth-open-workspace"] after Escape',
      () => {
        const el = document.activeElement;
        return !!el && el.getAttribute('data-testid') === 'earth-open-workspace';
      },
      [],
      4000,
    );
    record.backs.push({
      via: 'escape',
      selection: record.selection,
      restored: true,
      focus: '[data-testid="earth-open-workspace"]',
    });
  }

  async function runJourneyScenario(win) {
    await applyPrefs(win);
    await setContentSize(win, WIDTH, HEIGHT);
    await goLifeToMap(win);

    if (scenario === 'reduced-motion') {
      await sleep(350);
      const metrics = await evalIn(win, function () {
        const running = document.getAnimations().filter((a) => a.playState === 'running');
        const transitions = running.filter(
          (a) => a.constructor && a.constructor.name === 'CSSTransition',
        ).length;
        return {
          motion: document.documentElement.getAttribute('data-motion'),
          lifePanels: document.querySelectorAll('#panel-life').length,
          animateCalls: window.__p6aAnimateCalls || 0,
          runningTransitions: transitions,
          runningAnimations: running.length,
          theme: document.documentElement.getAttribute('data-theme'),
        };
      });
      assert(metrics.motion === 'reduced', `data-motion must be reduced, got ${metrics.motion}`);
      assert(
        metrics.lifePanels === 0,
        `reduced motion must cut Life without an exit clone, got ${metrics.lifePanels} #panel-life`,
      );
      assert(
        metrics.animateCalls === 0,
        `reduced motion must make zero Element.animate calls, got ${metrics.animateCalls}`,
      );
      assert(
        metrics.runningTransitions === 0,
        `reduced motion must run zero CSS transitions, got ${metrics.runningTransitions}`,
      );
      assert(metrics.theme === THEME, `data-theme must be ${THEME}, got ${metrics.theme}`);
      record.themeActual = metrics.theme;
      record.reducedMotion = {
        transitions: metrics.runningTransitions + metrics.animateCalls,
        animateCalls: metrics.animateCalls,
        runningTransitions: metrics.runningTransitions,
      };
      await captureScreenshot(win, 'reduced-motion-map.png');
      return;
    }

    await enterWorkspace(win);
    await switchWorkspaceToLive(win);
    await assertLiveWorkspaceLoaded(win);

    let cacheState = null;
    for (let attempt = 0; attempt < 40 && cacheState !== 'cached'; attempt += 1) {
      cacheState = await evalIn(win, async function () {
        const raw = await window.vetaosDesktop.store.cache.read('owner');
        return raw && raw.state ? raw.state : null;
      });
      if (cacheState === 'cached') break;
      await sleep(100);
    }
    record.cacheState = cacheState;
    assert(
      cacheState === 'cached',
      `P2 local cache must be written after a live workspace read, got ${cacheState}`,
    );

    await selectNonDefaultWorkspace(win);

    const themeActual = await evalIn(win, () => document.documentElement.getAttribute('data-theme'));
    assert(themeActual === THEME, `data-theme must be ${THEME}, got ${themeActual}`);
    record.themeActual = themeActual;

    const baseSize = `${WIDTH}x${HEIGHT}`;
    await assertViewportGeometry(win, baseSize);
    record.viewports.push({ name: baseSize, ok: true });
    await captureScreenshot(win, `${THEME}-${baseSize}.png`);

    await setContentSize(win, 900, 700);
    await assertViewportGeometry(win, '900x700');
    record.viewports.push({ name: '900x700', ok: true });
    await captureScreenshot(win, `${THEME}-900x700.png`);

    await setContentSize(win, WIDTH, HEIGHT);
    await assertViewportGeometry(win, baseSize);

    // Back via the visible control, then reopen to prove the selection survived.
    await backToMapByVisibleControl(win);
    await pressKey(win, 'Enter');
    await waitFor(
      win,
      'workspace panel reopened after visible Back',
      () => !!document.querySelector('[data-testid="engine-workspace-panel"]'),
      [],
      5000,
    );
    await waitFor(
      win,
      'selection preserved after visible Back',
      () => {
        const shader = document.querySelector('[data-testid="workspace-item-ws-elbow-sensor"]');
        const detail = document.querySelector('[data-testid="workspace-detail"]');
        return (
          !!shader &&
          shader.getAttribute('aria-selected') === 'true' &&
          !!detail &&
          (detail.textContent || '').includes('Elbow Sensor Calibration')
        );
      },
      [],
      5000,
    );

    // Back via Escape, then reopen once more to prove the selection survived.
    await backToMapByEscape(win);
    await pressKey(win, 'Enter');
    await waitFor(
      win,
      'workspace panel reopened after Escape',
      () => !!document.querySelector('[data-testid="engine-workspace-panel"]'),
      [],
      5000,
    );
    await waitFor(
      win,
      'selection preserved after Escape',
      () => {
        const shader = document.querySelector('[data-testid="workspace-item-ws-elbow-sensor"]');
        const detail = document.querySelector('[data-testid="workspace-detail"]');
        return (
          !!shader &&
          shader.getAttribute('aria-selected') === 'true' &&
          !!detail &&
          (detail.textContent || '').includes('Elbow Sensor Calibration')
        );
      },
      [],
      5000,
    );
    await pressKey(win, 'Escape');
    await waitFor(win, 'back at the Map after final Escape', mapReady, [], 8000);
    if (!record.steps.includes('back')) record.steps.push('back');
  }

  async function runOfflineScenario(win) {
    await applyPrefs(win);
    await setContentSize(win, WIDTH, HEIGHT);
    await goLifeToMap(win);
    await enterWorkspace(win);
    await switchWorkspaceToLive(win);
    await waitFor(
      win,
      'cached workspace badge',
      () => {
        const badge = document.querySelector('[data-testid="workspace-status-badge"]');
        const region = document.querySelector('[data-testid="workspace-status-region"]');
        return (
          !!badge &&
          (badge.textContent || '').includes('Cached snapshot') &&
          !!region &&
          region.getAttribute('aria-busy') === 'false'
        );
      },
      [],
      12000,
    );
    const data = await evalIn(win, function () {
      const text = (selector) => {
        const el = document.querySelector(selector);
        return el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : null;
      };
      return {
        badge: text('[data-testid="workspace-status-badge"]'),
        age: text('[data-testid="workspace-age-stamp"]'),
        detail: text('[data-testid="workspace-detail"]'),
        rows: Array.from(document.querySelectorAll('[data-testid^="workspace-item-"]')).map((el) =>
          el.getAttribute('data-testid'),
        ),
      };
    });
    assert(
      /\bCached snapshot\b/.test(data.badge || ''),
      `offline badge must read Cached snapshot, got ${data.badge}`,
    );
    assert(
      !/\bLive\b/.test(data.badge || ''),
      `offline badge must never read Live, got ${data.badge}`,
    );
    assert(
      /As of \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC · \d+[smhd] ago/.test(data.age || ''),
      `offline age stamp mismatch: ${data.age}`,
    );
    assert(
      data.rows.includes('workspace-item-ws-rig-1') &&
        data.rows.includes('workspace-item-ws-elbow-sensor'),
      `cached snapshot rows missing: ${data.rows.join(',')}`,
    );
    const ageSeconds = parseAgeSeconds(data.age);
    assert(ageSeconds !== null && ageSeconds >= 0, `offline age must be numeric: ${data.age}`);
    record.offline = {
      label: 'cached',
      ageSeconds,
      badge: data.badge,
      ageText: data.age,
      rows: data.rows,
    };
  }

  async function runDeniedScenario(win) {
    await applyPrefs(win);
    await setContentSize(win, WIDTH, HEIGHT);
    await goLifeToMap(win);
    await enterWorkspace(win);
    await switchWorkspaceToLive(win);
    await waitFor(
      win,
      'denied workspace badge',
      () => {
        const badge = document.querySelector('[data-testid="workspace-status-badge"]');
        const region = document.querySelector('[data-testid="workspace-status-region"]');
        return (
          !!badge &&
          (badge.textContent || '').includes('Access denied') &&
          !!region &&
          region.getAttribute('aria-busy') === 'false'
        );
      },
      [],
      12000,
    );
    const data = await evalIn(win, function () {
      const text = (selector) => {
        const el = document.querySelector(selector);
        return el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : null;
      };
      const alert = document.querySelector(
        '[data-testid="engine-workspace-panel"] [role="alert"]',
      );
      return {
        badge: text('[data-testid="workspace-status-badge"]'),
        rows: document.querySelectorAll('[data-testid^="workspace-item-"]').length,
        detail: !!document.querySelector('[data-testid="workspace-detail"]'),
        alertText: alert ? (alert.textContent || '').replace(/\s+/g, ' ').trim() : null,
        retry: !!document.querySelector('[data-testid="workspace-retry"]'),
      };
    });
    assert(/Access denied/.test(data.badge || ''), `denied badge mismatch: ${data.badge}`);
    assert(
      !/\bLive\b|\bCached\b/.test(data.badge || ''),
      `denied badge must not read Live/Cached, got ${data.badge}`,
    );
    assert(data.rows === 0, `denied must render zero workspace items, got ${data.rows}`);
    assert(data.detail === false, 'denied must not render workspace-detail');
    assert(
      /Workspace access denied/.test(data.alertText || ''),
      `denied alert text mismatch: ${data.alertText}`,
    );
    assert(data.retry, 'denied should expose workspace-retry');
    record.denied = {
      data: 'none',
      rows: 0,
      badge: data.badge,
      alertText: data.alertText,
    };
  }

  app.whenReady().then(async () => {
    let win = null;
    try {
      const deadline = Date.now() + 20000;
      while (Date.now() < deadline) {
        const windows = BrowserWindow.getAllWindows().filter((item) => !item.isDestroyed());
        if (windows.length > 0) {
          win = windows[0];
          break;
        }
        await sleep(50);
      }
      if (!win) throw new Error('Electron app window did not appear');
      try {
        win.show();
        win.focus();
        win.webContents.focus();
      } catch {
        // Best effort focus; sendInputEvent still targets the webContents.
      }

      if (scenario === 'journey-dark' || scenario === 'journey-light' || scenario === 'reduced-motion') {
        await runJourneyScenario(win);
      } else if (scenario === 'offline') {
        await runOfflineScenario(win);
      } else if (scenario === 'denied') {
        await runDeniedScenario(win);
      } else {
        throw new Error(`unknown P6A scenario ${scenario}`);
      }
      record.ok = true;
    } catch (error) {
      record.ok = false;
      record.error = String(error && error.stack ? error.stack : error);
    }
    try {
      fs.writeFileSync(RESULT_FILE, JSON.stringify(record, null, 2));
    } catch (error) {
      try {
        fs.writeSync(1, `P6A_RESULT_WRITE_FAILED ${String(error)}\n`);
      } catch {
        // Ignore.
      }
    }
    try {
      app.quit();
    } catch {
      process.exit(0);
    }
    const timer = setTimeout(() => process.exit(0), 4000);
    if (timer.unref) timer.unref();
  });
}
