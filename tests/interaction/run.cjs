#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const {
  DEFAULT_PLAYWRIGHT,
  getChromiumLaunchOptions,
  runJourney
} = require('./harness.cjs');

const { chromium } = require(DEFAULT_PLAYWRIGHT);

function parseArgs(argv) {
  const positional = [];
  let viewports = ['1440x900', '1920x1080'];
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--viewports' && argv[i + 1]) {
      viewports = argv[i + 1].split(',').map((s) => s.trim()).filter(Boolean);
      i += 1;
    } else if (argv[i].startsWith('--viewports=')) {
      viewports = argv[i].slice('--viewports='.length).split(',').map((s) => s.trim()).filter(Boolean);
    } else {
      positional.push(argv[i]);
    }
  }
  return { positional, viewports };
}

(async () => {
  const { positional, viewports } = parseArgs(process.argv.slice(2));
  const [baseUrl, journeyFile, outDir] = positional;
  if (!baseUrl || !journeyFile || !outDir) {
    console.error('Usage: node tests/interaction/run.cjs <url> <journeyFile> <outDir> [--viewports 1440x900,1920x1080]');
    process.exit(2);
  }

  const journey = JSON.parse(fs.readFileSync(journeyFile, 'utf8'));
  const slug = path.basename(journeyFile, '.json');
  fs.mkdirSync(outDir, { recursive: true });

  const browser = await chromium.launch(getChromiumLaunchOptions());
  let anyFailure = false;

  try {
    for (const vp of viewports) {
      const [w, h] = vp.split('x').map(Number);
      const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
      const page = await context.newPage();
      const result = await runJourney(page, journey, {
        baseUrl,
        browser,
        outDir,
        viewport: [w, h],
        stripPrefix: `${slug}-${w}x${h}`
      });
      await context.close();

      const outJson = path.join(outDir, `${slug}-${w}x${h}.json`);
      fs.writeFileSync(outJson, JSON.stringify(result, null, 2));

      const total = result.steps.length;
      const okCount = result.steps.filter((s) => s.ok).length;
      const interactionFps = result.steps
        .filter((s) => !['wait', 'goto'].includes(s.action) && s.fps > 0)
        .map((s) => s.fps);
      const minFps = interactionFps.length ? Math.min(...interactionFps) : 0;
      const maxWorstFrameMs = result.steps.reduce((m, s) => Math.max(m, s.worstFrameMs || 0), 0);
      const errCount = result.errors.length + result.failedRequests.length;

      console.log(
        `${slug} ${w}x${h}: steps ${okCount}/${total}, minFps ${minFps} (worst ${maxWorstFrameMs}ms), cls ${result.cls}, errors ${errCount}`
      );

      for (const s of result.steps) {
        if (!s.ok) {
          anyFailure = true;
          const bad = (s.expectResults || []).filter((r) => !r.ok).map((r) => `${r.check}:${r.detail}`).join('; ');
          console.log(`FLAG step ${s.i} (${s.action} ${s.target || ''}): FAIL [${bad}]`);
        }
        if (!['wait', 'goto', 'resize'].includes(s.action) && s.fps > 0 && (s.fps < 50 || s.worstFrameMs > 50)) {
          console.log(`FLAG step ${s.i} (${s.action} ${s.target || ''}): PERF fps=${s.fps} worstFrameMs=${s.worstFrameMs}`);
        }
      }
      if (result.cls > 0.05) {
        console.log(`FLAG ${slug} ${w}x${h}: CLS ${result.cls} > 0.05`);
      }
      if (errCount > 0) {
        anyFailure = true;
        result.errors.forEach((e) => console.log(`FLAG console-error: ${e}`));
        result.failedRequests.forEach((r) => console.log(`FLAG failed-request: ${r}`));
      }
    }
  } finally {
    await browser.close();
  }

  process.exit(anyFailure ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
