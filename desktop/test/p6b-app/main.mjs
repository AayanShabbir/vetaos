import { app, BrowserWindow } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

// P6b test entry: runs the production Electron main module unchanged, then drives its
// real window with keyboard input events, DOM reads and webContents.capturePage() PNGs.
import '../../src/main.mjs';

const scenario = process.env.VETAOS_P6B_SCENARIO || '';

if (scenario) {
  const RESULT_FILE = process.env.VETAOS_P6B_RESULT_FILE;
  const OUT_DIR = process.env.VETAOS_P6B_OUT_DIR;
  const THEME = process.env.VETAOS_P6B_THEME || 'dark';
  const WIDTH = Number.parseInt(process.env.VETAOS_P6B_WIDTH || '1280', 10);
  const HEIGHT = Number.parseInt(process.env.VETAOS_P6B_HEIGHT || '800', 10);

  const STATIONS = [
    {
      id: 'school',
      region: 'board',
      title: 'School',
      source: 'Brightspace via MCPHub · Unavailable · not connected · as of —',
      fixture: /CQ9 Reactions|Overdue|Partial Lab Report|PHYS-131|CHEM-107/,
    },
    {
      id: 'fitness',
      region: 'summary',
      title: 'Fitness',
      source: 'Hevy / MyFitnessPal / Fitdays · Unavailable · not connected · as of —',
      fixture: /Move 420|Exercise 24|Stand 9|420\/600|Protein/,
    },
    {
      id: 'money',
      region: 'stocks',
      title: 'Money',
      source: 'Alpaca paper (unverified) · Unavailable · not connected · as of —',
      fixture: /NVDA|AAPL|MSFT|QQQ|Long Bias|Paper trade/,
    },
    {
      id: 'knowledge',
      region: 'graph',
      title: 'Knowledge',
      source: 'Savant Olympus · Unavailable · Olympus read port not built · as of —',
      fixture: /VetaOS Design System|Kahn Topological|Liquid Glass|14 notes/,
    },
    {
      id: 'settings',
      region: 'harnesses',
      title: 'Settings',
      source: 'VetaOS built-in roster · Static list · not live status',
      fixture: null,
    },
  ];

  const record = {
    scenario,
    themeExpected: THEME,
    electron: process.versions.electron,
    themeActual: null,
    stations: {},
    nav: {},
    viewports: [],
    empty: {},
    denied: {},
    screenshots: [],
  };

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function assert(condition, message) {
    if (!condition) throw new Error(message);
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
    return (
      document.readyState === 'complete' &&
      !!document.getElementById('panel-life') &&
      !!document.querySelector('[data-testid="dock-life"]')
    );
  }

  function activeTestIdFn() {
    const el = document.activeElement;
    return el && el.getAttribute ? el.getAttribute('data-testid') || null : null;
  }

  function activeDescriptorFn() {
    const el = document.activeElement;
    if (!el || !el.getAttribute) return 'none';
    const testId = el.getAttribute('data-testid');
    if (testId) return `testid:${testId}`;
    if (el.id) return `id:${el.id}`;
    const label = el.getAttribute('aria-label');
    if (label) return `${el.tagName}:${label}`;
    return `${el.tagName}:${(el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 30)}`;
  }

  function stateSnapshot() {
    const active = document.activeElement;
    const shell = document.getElementById('v4-viewport-shell');
    return {
      path: location.pathname + location.search,
      activeTestId: active && active.getAttribute ? active.getAttribute('data-testid') || null : null,
      activeId: active && active.id ? active.id : null,
      activeTag: active ? active.tagName : null,
      theme: document.documentElement.getAttribute('data-theme'),
      domain: shell ? shell.getAttribute('data-domain') : null,
      stations: Array.from(document.querySelectorAll('[data-p6b-station]')).map((el) => ({
        id: el.getAttribute('data-p6b-station'),
        state: el.getAttribute('data-station-state'),
      })),
    };
  }

  function stationReadyFn(stationId, expectedState) {
    const root = document.querySelector(`[data-testid="${stationId}-station"]`);
    return (
      !!root &&
      root.getAttribute('data-p6b-station') === stationId &&
      root.getAttribute('data-station-state') === expectedState &&
      !!document.getElementById(`panel-${stationId}`) &&
      document.readyState === 'complete'
    );
  }

  function stationSnapshotFn(stationId) {
    const root = document.querySelector(`[data-testid="${stationId}-station"]`);
    if (!root) return null;
    const panel = document.getElementById(`panel-${stationId}`);
    const text = (selector) => {
      const el = document.querySelector(selector);
      return el ? (el.textContent || '').replace(/\s+/g, ' ').trim() : null;
    };
    const attr = (selector, name) => {
      const el = document.querySelector(selector);
      return el ? el.getAttribute(name) : null;
    };
    const states = Array.from(
      root.querySelectorAll(`[data-testid^="${stationId}-"][data-testid$="-state"]`),
    ).map((el) => ({
      testId: el.getAttribute('data-testid'),
      dataState: el.getAttribute('data-state'),
      role: el.getAttribute('role'),
      text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
    }));
    const sources = Array.from(
      root.querySelectorAll(`[data-testid^="${stationId}-"][data-testid$="-source"]`),
    ).map((el) => ({
      testId: el.getAttribute('data-testid'),
      region: el.getAttribute('data-region'),
      source: el.getAttribute('data-source'),
      dataState: el.getAttribute('data-state'),
      text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
    }));
    const tabs = Array.from(root.querySelectorAll('[role="tab"]')).map((el) => ({
      testId: el.getAttribute('data-testid'),
      selected: el.getAttribute('aria-selected'),
      text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
    }));
    const rectOf = (selector) => {
      const el = document.querySelector(selector);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const back = document.querySelector(`[data-testid="${stationId}-back"]`);
    const h1 = root.querySelector('h1');
    return {
      path: location.pathname + location.search,
      rootState: root.getAttribute('data-station-state'),
      rootStation: root.getAttribute('data-p6b-station'),
      panelPresent: !!panel && panel.getAttribute('role') === 'tabpanel',
      title: text(`[data-testid="${stationId}-title"]`),
      titleTag: h1 ? h1.tagName : null,
      backTag: back ? back.tagName : null,
      backLabel: back ? back.getAttribute('aria-label') : null,
      backRect: rectOf(`[data-testid="${stationId}-back"]`),
      titleRect: rectOf(`[data-testid="${stationId}-title"]`),
      tabsRole: attr(`[data-testid="${stationId}-tabs"]`, 'role'),
      tabsRect: rectOf(`[data-testid="${stationId}-tabs"]`),
      bodyRect: rectOf(`[data-testid="${stationId}-body"]`),
      rootRect: rectOf(`[data-testid="${stationId}-station"]`),
      stateCardRect: rectOf(`[data-testid^="${stationId}-"][data-testid$="-state"]`),
      sourceLabelRect: rectOf(`[data-testid^="${stationId}-"][data-testid$="-source"]`),
      states,
      sources,
      tabs,
      text: (root.textContent || '').replace(/\s+/g, ' ').trim(),
      viewport: { width: window.innerWidth, height: window.innerHeight },
      obsidianNote: text('[data-testid="knowledge-obsidian-note"]'),
      olympusWindow: !!document.querySelector('#knowledge-olympus-window, .kn-file'),
      settingsHarnessRows: !!document.querySelector('[data-testid="settings-harness-rows"]'),
      settingsConnectionRows: document.querySelectorAll('[data-testid^="settings-connection-"]').length,
      settingsAppearance: !!document.querySelector('[data-testid="settings-appearance-controls"]'),
      theme: document.documentElement.getAttribute('data-theme'),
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

  async function activeDescriptor(win) {
    return evalIn(win, activeDescriptorFn);
  }

  async function tabTo(win, testId, options = {}) {
    const backward = Boolean(options.backward);
    const maxTabs = options.maxTabs || 120;
    const seen = [];
    for (let i = 0; i < maxTabs; i += 1) {
      if ((await activeTestId(win)) === testId) return seen.length;
      const prev = await activeDescriptor(win);
      await pressKey(win, 'Tab', backward ? ['shift'] : undefined);
      let next = await activeDescriptor(win);
      if (next === prev) {
        await sleep(140);
        next = await activeDescriptor(win);
      }
      seen.push(next);
      if ((await activeTestId(win)) === testId) return seen.length;
      if (next === prev) {
        throw new Error(`Tab did not move focus while seeking ${testId}; stuck on ${next}`);
      }
      if (seen.length > 2 && next === seen[0]) {
        throw new Error(`Tab cycle did not reach ${testId}; visited ${seen.slice(0, 30).join(' > ')}`);
      }
    }
    throw new Error(`Could not focus ${testId} by keyboard; visited ${seen.slice(0, 40).join(' > ')}`);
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
    const current = await evalIn(win, () => localStorage.getItem('vetaos.v4.theme'));
    if (current !== THEME) {
      try {
        await evalIn(
          win,
          (theme) => {
            localStorage.setItem('vetaos.v4.theme', theme);
            localStorage.removeItem('vetaos.v3.reducedMotion');
            location.reload();
            return true;
          },
          THEME,
        );
      } catch {
        // Reload may destroy the execution context before the reply is delivered.
      }
      await sleep(250);
      await waitFor(win, 'Life station after prefs reload', lifeReady, [], 20000);
    }
    await waitFor(
      win,
      `data-theme=${THEME}`,
      (expected) => document.documentElement.getAttribute('data-theme') === expected,
      [THEME],
      5000,
    );
  }

  function overlap(a, b) {
    if (!a || !b) return false;
    const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
    const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return w > 1 && h > 1;
  }

  function within(inner, outer, tolerance = 0.5) {
    return (
      !!inner &&
      !!outer &&
      inner.left >= outer.left - tolerance &&
      inner.top >= outer.top - tolerance &&
      inner.right <= outer.right + tolerance &&
      inner.bottom <= outer.bottom + tolerance
    );
  }

  async function waitStation(win, station, expectedState = 'unavailable') {
    await waitFor(
      win,
      `station ${station.id} state=${expectedState}`,
      stationReadyFn,
      [station.id, expectedState],
      12000,
    );
    await sleep(240);
  }

  async function assertStation(win, station, expectedState) {
    const snap = await evalIn(win, stationSnapshotFn, station.id);
    assert(snap, `${station.id}: station snapshot missing`);
    assert(snap.rootStation === station.id, `${station.id}: data-p6b-station mismatch ${snap.rootStation}`);
    assert(snap.rootState === expectedState, `${station.id}: root state ${snap.rootState} !== ${expectedState}`);
    assert(snap.panelPresent, `${station.id}: #panel-${station.id} tabpanel missing`);
    assert(snap.title === station.title, `${station.id}: title ${snap.title} !== ${station.title}`);
    assert(snap.titleTag === 'H1', `${station.id}: title must be H1, got ${snap.titleTag}`);
    assert(snap.backTag === 'BUTTON', `${station.id}: back must be a button, got ${snap.backTag}`);
    assert(snap.backLabel === 'Back', `${station.id}: back aria-label ${snap.backLabel}`);
    assert(snap.tabsRole === 'tablist', `${station.id}: tabs role ${snap.tabsRole}`);
    assert(snap.tabs.length >= 3, `${station.id}: expected at least 3 tabs, got ${snap.tabs.length}`);
    assert(
      snap.tabs.some((tab) => tab.selected === 'true'),
      `${station.id}: one tab must be aria-selected=true`,
    );
    assert(
      snap.sources.some((item) => item.text === station.source),
      `${station.id}: source label mismatch; got ${JSON.stringify(snap.sources)} expected ${station.source}`,
    );
    if (station.id === 'settings' && expectedState === 'local') {
      assert(snap.states.length === 0, 'settings: local state must not render a state card');
    } else {
      assert(
        snap.states.length === 1,
        `${station.id}: expected one state card, got ${JSON.stringify(snap.states)}`,
      );
      assert(
        snap.states[0].dataState === expectedState,
        `${station.id}: state card data-state ${snap.states[0].dataState} !== ${expectedState}`,
      );
      assert(
        snap.states[0].role === (expectedState === 'denied' ? 'alert' : 'status'),
        `${station.id}: state card role ${snap.states[0].role} for ${expectedState}`,
      );
    }
    if (station.fixture) {
      assert(!station.fixture.test(snap.text), `${station.id}: fixture text rendered: ${station.fixture}`);
    }
    if (station.id === 'knowledge') {
      assert(!snap.olympusWindow, 'knowledge: mock Olympus window/rail must not render');
      assert(
        snap.obsidianNote === 'Notes live in Obsidian. VetaOS stores no notes.',
        `knowledge: obsidian note mismatch: ${snap.obsidianNote}`,
      );
    }
    if (station.id === 'settings') {
      assert(snap.settingsHarnessRows, 'settings: harness rows must render in local default');
      assert(snap.tabs.length === 9, `settings: expected 9 tabs, got ${snap.tabs.length}`);
    }
    assert(snap.theme === THEME, `${station.id}: data-theme ${snap.theme} !== ${THEME}`);
    record.themeActual = snap.theme;
    record.stations[station.id] = {
      ok: true,
      state: snap.rootState,
      title: snap.title,
      sourceLabel: snap.sources.find((item) => item.text === station.source).text,
      tabs: snap.tabs.map((tab) => tab.text),
    };
    return snap;
  }

  function diagFn(id) {
    const root = document.querySelector(`[data-testid="${id}-station"]`);
    const chain = [];
    for (let el = root; el && el !== document.documentElement; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.transform !== 'none' || cs.opacity !== '1') {
        chain.push({ tag: el.tagName, testid: el.getAttribute('data-testid'), cls: String(el.className).slice(0, 50), transform: cs.transform, opacity: cs.opacity });
      }
    }
    const anims = document.getAnimations().map((a) => {
      const t = a.effect && a.effect.target;
      const timing = a.effect && a.effect.getComputedTiming ? a.effect.getComputedTiming() : {};
      return {
        type: a.constructor.name,
        state: a.playState,
        time: a.currentTime,
        duration: timing.duration,
        iterations: String(timing.iterations),
        target: t ? `${t.tagName}#${t.id || ''}.${String(t.className).slice(0, 40)}[${t.getAttribute('data-testid') || ''}]` : null,
        rel: t ? (t.contains(root) ? 'ancestor-or-self' : root.contains(t) ? 'descendant' : 'other') : null,
      };
    });
    const r = root.getBoundingClientRect();
    return { t: Math.round(performance.now()), rootWidth: r.width, rootLeft: r.left, rootRight: r.right, rootTransform: getComputedStyle(root).transform, transformedChain: chain, animations: anims };
  }

  async function assertGeometry(win, station, name) {
    const measure = await evalIn(win, diagFn, station.id);
    let err = null;
    try {
      await assertGeometryOrig(win, station, name);
    } catch (e) {
      err = e;
    }
    await sleep(1500);
    const rest = await evalIn(win, diagFn, station.id);
    fs.appendFileSync(
      path.join(OUT_DIR, 'geometry-diag.jsonl'),
      `${JSON.stringify({ station: station.id, size: name, failed: !!err, msg: err ? String(err.message).slice(0, 160) : null, measure, rest })}\n`,
    );
    if (err) throw err;
  }

  async function assertGeometryOrig(win, station, name) {
    const snap = await evalIn(win, stationSnapshotFn, station.id);
    const [w, h] = name.split('x').map(Number);
    assert(
      snap.viewport.width === w && snap.viewport.height === h,
      `${station.id}@${name}: viewport ${snap.viewport.width}x${snap.viewport.height}`,
    );
    const viewport = { left: 0, top: 0, right: w, bottom: h, width: w, height: h };
    const required = {
      root: snap.rootRect,
      back: snap.backRect,
      title: snap.titleRect,
      tabs: snap.tabsRect,
      body: snap.bodyRect,
      sourceLabel: snap.sourceLabelRect,
    };
    if (snap.stateCardRect) required.stateCard = snap.stateCardRect;
    else assert(snap.rootState === 'local', `${station.id}@${name}: state card missing for ${snap.rootState}`);
    for (const [key, rect] of Object.entries(required)) {
      assert(rect && rect.width > 0 && rect.height > 0, `${station.id}@${name}: ${key} is not visible (${JSON.stringify(rect)})`);
      assert(within(rect, viewport), `${station.id}@${name}: ${key} clipped: ${JSON.stringify(rect)}`);
    }
    const pairs = [
      ['back', 'title'],
      ['back', 'tabs'],
      ['title', 'tabs'],
      ['back', 'body'],
      ['title', 'body'],
      ['tabs', 'body'],
    ];
    for (const [a, b] of pairs) {
      assert(
        !overlap(required[a], required[b]),
        `${station.id}@${name}: ${a} overlaps ${b}: ${JSON.stringify(required[a])} vs ${JSON.stringify(required[b])}`,
      );
    }
    if (snap.stateCardRect) {
      const sourceInsideCard = within(snap.sourceLabelRect, snap.stateCardRect);
      assert(
        sourceInsideCard,
        `${station.id}@${name}: source label outside state card: ${JSON.stringify(snap.sourceLabelRect)} vs ${JSON.stringify(snap.stateCardRect)}`,
      );
    } else {
      assert(
        within(snap.sourceLabelRect, snap.bodyRect),
        `${station.id}@${name}: source label outside body: ${JSON.stringify(snap.sourceLabelRect)} vs ${JSON.stringify(snap.bodyRect)}`,
      );
    }
    record.viewports.push({ station: station.id, name, ok: true });
  }

  async function gotoRoute(win, route) {
    const origin = new URL(win.webContents.getURL()).origin;
    await win.loadURL(`${origin}${route}`);
    await sleep(120);
  }

  // Money renders simulated empty/denied states with its own incoming source label contract.
  const MONEY_SOURCE_LABELS = {
    empty: 'Example fixture · no source connected · Simulated empty · no read transport · as of —',
    denied: 'Example fixture · no source connected · Simulated denied · no read transport · as of —',
  };

  async function verifyVisibleState(win, station, expectedState, expectedSourceLabel) {
    const snap = await evalIn(win, stationSnapshotFn, station.id);
    assert(snap, `${station.id}: station snapshot missing in ${expectedState}`);
    const state = snap.states[0];
    assert(state, `${station.id}: state card missing in ${expectedState}`);
    assert(
      state.dataState === expectedState,
      `${station.id}: state card data-state ${state.dataState} !== ${expectedState}`,
    );
    const moneySourceLabel = station.id === 'money' ? MONEY_SOURCE_LABELS[expectedState] : null;
    const source = snap.sources.find((item) =>
      moneySourceLabel
        ? item.text === moneySourceLabel &&
          item.source === 'Example fixture · no source connected' &&
          item.region === station.region
        : item.text.includes(expectedSourceLabel),
    );
    assert(
      source,
      `${station.id}: source label missing "${moneySourceLabel ?? expectedSourceLabel}"; got ${JSON.stringify(snap.sources)}`,
    );
    if (station.fixture) {
      assert(!station.fixture.test(snap.text), `${station.id}: fixture text rendered in ${expectedState}: ${station.fixture}`);
    }
    return { snap, state };
  }

  async function runKeyboardJourney(win) {
    await applyPrefs(win);
    await setContentSize(win, WIDTH, HEIGHT);
    const sizeName = `${WIDTH}x${HEIGHT}`;
    const shot = (id) => `${THEME}-${id}-${sizeName}.png`;

    const waitLifeRestored = async (stationId, action) => {
      await waitFor(win, `Life station after ${stationId} ${action}`, lifeReady, [], 12000);
      await waitFor(
        win,
        `focus [data-testid="dock-life"] after ${stationId} ${action}`,
        () => {
          const el = document.activeElement;
          return !!el && el.getAttribute('data-testid') === 'dock-life';
        },
        [],
        5000,
      );
      const path = await evalIn(win, () => location.pathname);
      assert(path === '/life', `${stationId} ${action} must restore /life, got ${path}`);
    };

    for (const station of STATIONS) {
      const expectedState = station.id === 'settings' ? 'local' : 'unavailable';

      await tabTo(win, `dock-${station.id}`);
      await pressKey(win, 'Enter');
      await waitStation(win, station, expectedState);
      await assertStation(win, station, expectedState);
      await assertGeometry(win, station, sizeName);
      await captureScreenshot(win, shot(station.id));

      // Back control restores Life and its dock focus.
      await tabTo(win, `${station.id}-back`);
      await pressKey(win, 'Enter');
      await waitLifeRestored(station.id, 'Back');
      record.nav[station.id] = {
        back: { restored: true, focus: '[data-testid="dock-life"]' },
      };

      // Escape leaves the same station and restores Life focus.
      await tabTo(win, `dock-${station.id}`);
      await pressKey(win, 'Enter');
      await waitStation(win, station, expectedState);
      await pressKey(win, 'Escape');
      await waitLifeRestored(station.id, 'Escape');
      record.nav[station.id].escape = { restored: true, focus: '[data-testid="dock-life"]' };
    }
  }

  async function runViewportScenario(win) {
    await applyPrefs(win);
    await setContentSize(win, WIDTH, HEIGHT);
    const sizeName = `${WIDTH}x${HEIGHT}`;
    for (const station of STATIONS) {
      await gotoRoute(win, `/?tab=${station.id}`);
      const expectedState = station.id === 'settings' ? 'local' : 'unavailable';
      await waitStation(win, station, expectedState);
      await assertStation(win, station, expectedState);
      await assertGeometry(win, station, sizeName);
      await captureScreenshot(win, `${THEME}-${station.id}-${sizeName}.png`);
    }
  }

  async function runEmptyScenario(win) {
    await applyPrefs(win);
    await setContentSize(win, WIDTH, HEIGHT);
    for (const station of STATIONS) {
      await gotoRoute(win, `/?tab=${station.id}&readState=empty`);
      await waitStation(win, station, 'empty');
      const { snap, state } = await verifyVisibleState(win, station, 'empty', '· Empty · as of —');
      assert(state.text.includes('Empty'), `${station.id}: empty state heading missing: ${state.text}`);
      assert(state.role === 'status', `${station.id}: empty state role ${state.role}`);
      if (station.id === 'settings') {
        assert(!snap.settingsHarnessRows, 'settings: harness rows must not render in empty state');
        assert(!snap.settingsAppearance, 'settings: appearance controls must not render in empty state');
      }
      record.empty[station.id] = { ok: true, state: state.dataState, sourceLabel: snap.sources[0].text };
    }
  }

  async function runDeniedScenario(win) {
    await applyPrefs(win);
    await setContentSize(win, WIDTH, HEIGHT);
    for (const station of STATIONS) {
      await gotoRoute(win, `/?tab=${station.id}&readState=denied`);
      await waitStation(win, station, 'denied');
      const { snap, state } = await verifyVisibleState(win, station, 'denied', '· Access denied · as of —');
      assert(state.role === 'alert', `${station.id}: denied state card must have role=alert, got ${state.role}`);
      assert(state.text.includes('Access denied'), `${station.id}: denial text missing: ${state.text}`);
      assert(
        /no cached/i.test(state.text),
        `${station.id}: denial must state no cached fallback: ${state.text}`,
      );
      if (station.id === 'settings') {
        assert(!snap.settingsHarnessRows, 'settings: harness rows must not render when denied');
        assert(snap.settingsConnectionRows === 0, 'settings: connection rows must not render when denied');
        assert(!snap.settingsAppearance, 'settings: appearance controls must not render when denied');
      }
      await assertGeometry(win, station, `${WIDTH}x${HEIGHT}`);
      await captureScreenshot(win, `denied-${station.id}.png`);
      record.denied[station.id] = { data: 'none' };
    }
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

      if (scenario === 'journey-dark' || scenario === 'journey-light') {
        await runKeyboardJourney(win);
      } else if (scenario === 'viewport-dark' || scenario === 'viewport-light') {
        await runViewportScenario(win);
      } else if (scenario === 'empty') {
        await runEmptyScenario(win);
      } else if (scenario === 'denied') {
        await runDeniedScenario(win);
      } else {
        throw new Error(`unknown P6b scenario ${scenario}`);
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
        fs.writeSync(1, `P6B_RESULT_WRITE_FAILED ${String(error)}\n`);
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
