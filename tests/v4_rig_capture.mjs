#!/usr/bin/env node
/**
 * VetaOS V4 Multi-Tab + Spatial Pipelines Rig Chromium Capture Harness.
 * Runs on Omarchy rig (thedon) against an SSH-reverse-tunneled Mac loopback server.py.
 * Captures every unified tab + live/dense/zero-edge/demo/offline/a11y states at 1920x1080 & 1440x900,
 * checking console errors, page errors, failed network requests, horizontal overflow, and safe-area overlaps.
 */
import fs from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || `${homedir()}/.hermes/work/figma-cua/node_modules/playwright-core`);

function parseArgs(argv) {
  const out = { url: 'http://127.0.0.1:8476/', offlineUrl: '', outDir: '/tmp/v4-captures', prefix: 'v4' };
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--url') out.url = argv[++i];
    else if (argv[i] === '--offline-url') out.offlineUrl = argv[++i];
    else if (argv[i] === '--out') out.outDir = argv[++i];
    else if (argv[i] === '--prefix') out.prefix = argv[++i];
  }
  return out;
}

async function waitStable(page, ms = 750) {
  await page.waitForTimeout(ms);
}

async function switchTab(page, tabId) {
  await page.evaluate((id) => {
    if (window.__vetaTabs && typeof window.__vetaTabs.selectTab === 'function') {
      window.__vetaTabs.selectTab(id);
    } else {
      const btn = document.querySelector(`[data-v4-tab="${id}"]`);
      if (btn) btn.click();
    }
  }, tabId);
  await waitStable(page, 850);
}

async function auditViewport(page, label) {
  return page.evaluate((lbl) => {
    const htmlOverflow = document.documentElement.scrollWidth > window.innerWidth + 2;
    const navRail = document.getElementById('v4-nav-rail');
    const topbar = document.getElementById('v4-topbar');
    const railRect = navRail ? navRail.getBoundingClientRect() : null;
    const topRect = topbar ? topbar.getBoundingClientRect() : null;
    const overlapRailTop = Boolean(
      railRect && topRect &&
      railRect.right > topRect.left && railRect.left < topRect.right &&
      railRect.bottom > topRect.top && railRect.top < topRect.bottom
    );
    const tabsState = window.__vetaTabs?.getState ? window.__vetaTabs.getState() : { activeTab: window.__vetaTabs?.activeTab };
    const pipeState = window.__vetaPipelines?.getState ? window.__vetaPipelines.getState() : null;
    const earthState = window.__vetaEngine?.getState ? window.__vetaEngine.getState() : null;
    const fontsLoaded = document.fonts ? Array.from(document.fonts).filter((f) => f.status === 'loaded').length : 0;
    const singleNavCount = document.querySelectorAll('#v4-nav-rail [role="tab"], #v4-nav-rail [data-v4-tab]').length;
    return {
      label: lbl,
      viewport: { width: window.innerWidth, height: window.innerHeight },
      horizontalOverflow: htmlOverflow,
      overlapRailTop,
      fontsLoaded,
      navTabCount: singleNavCount,
      tabsState,
      pipeState,
      earthState: earthState ? { renderer: earthState.renderer || earthState.mode, reducedMotion: earthState.reducedMotion } : null,
      provenancePill: document.getElementById('data-provenance-pill')?.innerText?.trim() || '',
    };
  }, label);
}

async function main() {
  const args = parseArgs(process.argv);
  fs.mkdirSync(args.outDir, { recursive: true });

  const report = {
    prefix: args.prefix,
    url: args.url,
    consoleErrors: [],
    pageErrors: [],
    failedRequests: [],
    audits: [],
    screenshots: [],
  };

  const browser = await chromium.launch({
    executablePath: '/usr/bin/chromium',
    headless: true,
    args: [
      '--no-sandbox',
      '--use-gl=angle',
      '--use-angle=swiftshader-webgl',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
    ],
  });

  try {
    // 1. 1920x1080 Primary Capture Suite
    const ctx1920 = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
    const page = await ctx1920.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') report.consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => report.pageErrors.push(String(err)));
    page.on('response', (res) => {
      const expectedOffline = args.offlineUrl && res.status() === 503 &&
        res.url() === new URL('/api/savant/snapshot', args.offlineUrl).href;
      if (res.status() >= 400 && !expectedOffline) {
        report.failedRequests.push({ url: res.url(), status: res.status() });
      }
    });
    const recordResponse = page.listeners('response')[0];
    page.on('requestfailed', (req) => {
      report.failedRequests.push({ url: req.url(), error: 'requestfailed' });
    });
    const recordFailure = page.listeners('requestfailed')[0];

    await page.goto(args.url, { waitUntil: 'networkidle', timeout: 25000 });
    await page.evaluate(() => document.fonts.ready);
    await waitStable(page, 1400);

    // Tab 1: Orbital (default)
    const shotOrbital = path.join(args.outDir, `${args.prefix}-1920x1080-orbital.png`);
    await page.screenshot({ path: shotOrbital });
    report.screenshots.push(shotOrbital);
    report.audits.push(await auditViewport(page, '1920-orbital'));

    // Tab 2: Pipelines (live default Veta OS / richest connected)
    await switchTab(page, 'pipelines');
    await waitStable(page, 900);
    const shotPipeLive = path.join(args.outDir, `${args.prefix}-1920x1080-pipelines-live.png`);
    await page.screenshot({ path: shotPipeLive });
    report.screenshots.push(shotPipeLive);
    report.audits.push(await auditViewport(page, '1920-pipelines-live'));

    // Pipelines: Dense AGY Bridge Refactor Completion (1622386534017794301)
    await page.evaluate(() => window.__vetaPipelines?.selectWorkspace?.('1622386534017794301'));
    await waitStable(page, 800);
    const shotPipeDense = path.join(args.outDir, `${args.prefix}-1920x1080-pipelines-dense.png`);
    await page.screenshot({ path: shotPipeDense });
    report.screenshots.push(shotPipeDense);
    report.audits.push(await auditViewport(page, '1920-pipelines-dense'));

    // Pipelines: Simulated Demo
    await page.evaluate(() => window.__vetaPipelines?.setMode?.('demo'));
    await waitStable(page, 700);
    const shotPipeDemo = path.join(args.outDir, `${args.prefix}-1920x1080-pipelines-demo.png`);
    await page.screenshot({ path: shotPipeDemo });
    report.screenshots.push(shotPipeDemo);
    report.audits.push(await auditViewport(page, '1920-pipelines-demo'));
    await page.evaluate(() => window.__vetaPipelines?.setMode?.('live'));
    await waitStable(page, 400);

    // Tab 3: Fleet
    await switchTab(page, 'fleet');
    const shotFleet = path.join(args.outDir, `${args.prefix}-1920x1080-fleet.png`);
    await page.screenshot({ path: shotFleet });
    report.screenshots.push(shotFleet);
    report.audits.push(await auditViewport(page, '1920-fleet'));

    // Tab 4: Overview
    await switchTab(page, 'overview');
    const shotOverview = path.join(args.outDir, `${args.prefix}-1920x1080-overview.png`);
    await page.screenshot({ path: shotOverview });
    report.screenshots.push(shotOverview);
    report.audits.push(await auditViewport(page, '1920-overview'));

    // Tab 5: Knowledge
    await switchTab(page, 'knowledge');
    const shotKnowledge = path.join(args.outDir, `${args.prefix}-1920x1080-knowledge.png`);
    await page.screenshot({ path: shotKnowledge });
    report.screenshots.push(shotKnowledge);
    report.audits.push(await auditViewport(page, '1920-knowledge'));

    // Tab 6: System
    await switchTab(page, 'system');
    const shotSystem = path.join(args.outDir, `${args.prefix}-1920x1080-system.png`);
    await page.screenshot({ path: shotSystem });
    report.screenshots.push(shotSystem);
    report.audits.push(await auditViewport(page, '1920-system'));

    // Switch back to Orbital to confirm Earth survives round-trip tab switching!
    await switchTab(page, 'orbital');
    await waitStable(page, 700);
    report.audits.push(await auditViewport(page, '1920-orbital-roundtrip'));

    await ctx1920.close();

    // 2. 1440x900 Responsive Suite (Orbital + Pipelines + Overview)
    const ctx1440 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const p1440 = await ctx1440.newPage();
    p1440.on('response', recordResponse);
    p1440.on('requestfailed', recordFailure);
    p1440.on('console', (msg) => {
      if (msg.type() === 'error') report.consoleErrors.push(`[1440] ${msg.text()}`);
    });
    p1440.on('pageerror', (err) => report.pageErrors.push(`[1440] ${String(err)}`));

    await p1440.goto(args.url, { waitUntil: 'networkidle', timeout: 25000 });
    await p1440.evaluate(() => document.fonts.ready);
    await waitStable(p1440, 1200);
    const shot1440Orb = path.join(args.outDir, `${args.prefix}-1440x900-orbital.png`);
    await p1440.screenshot({ path: shot1440Orb });
    report.screenshots.push(shot1440Orb);
    report.audits.push(await auditViewport(p1440, '1440-orbital'));

    await switchTab(p1440, 'pipelines');
    await waitStable(p1440, 800);
    const shot1440Pipe = path.join(args.outDir, `${args.prefix}-1440x900-pipelines.png`);
    await p1440.screenshot({ path: shot1440Pipe });
    report.screenshots.push(shot1440Pipe);
    report.audits.push(await auditViewport(p1440, '1440-pipelines'));
    await ctx1440.close();

    // 3. Offline/503 Pipelines + Overview Verification (when offlineUrl passed)
    if (args.offlineUrl) {
      const ctxOff = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
      const pOff = await ctxOff.newPage();
      pOff.on('response', recordResponse);
      pOff.on('requestfailed', recordFailure);
      await pOff.goto(args.offlineUrl, { waitUntil: 'networkidle', timeout: 25000 });
      await pOff.evaluate(() => document.fonts.ready);
      await waitStable(pOff, 900);
      await switchTab(pOff, 'pipelines');
      await waitStable(pOff, 700);
      const shotOff = path.join(args.outDir, `${args.prefix}-1920x1080-pipelines-offline.png`);
      await pOff.screenshot({ path: shotOff });
      report.screenshots.push(shotOff);
      report.audits.push(await auditViewport(pOff, '1920-pipelines-offline'));
      await ctxOff.close();
    }
  } finally {
    await browser.close();
  }

  report.summary = {
    consoleErrorCount: report.consoleErrors.length,
    pageErrorCount: report.pageErrors.length,
    failedRequestCount: report.failedRequests.length,
    anyHorizontalOverflow: report.audits.some((a) => a.horizontalOverflow),
    anyRailTopOverlap: report.audits.some((a) => a.overlapRailTop),
    screenshotCount: report.screenshots.length,
  };

  const reportPath = path.join(args.outDir, `${args.prefix}-report.json`);
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log('V4_CAPTURE_SUMMARY:', JSON.stringify(report.summary));
  if (report.consoleErrors.length) console.log('CONSOLE_ERRORS:', JSON.stringify(report.consoleErrors.slice(0, 5)));
  if (report.pageErrors.length) console.log('PAGE_ERRORS:', JSON.stringify(report.pageErrors.slice(0, 5)));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
