#!/usr/bin/env node
'use strict';

const fs = require('fs');
const http = require('http');
const path = require('path');
const { DEFAULT_PLAYWRIGHT, getChromiumLaunchOptions } = require('./harness.cjs');
const { chromium } = require(DEFAULT_PLAYWRIGHT);

const STATIONS = ['life', 'school', 'fitness', 'money', 'knowledge', 'settings'];

function startStaticServer(rootDir) {
  const mime = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.jpg': 'image/jpeg',
    '.woff2': 'font/woff2'
  };
  const server = http.createServer((req, res) => {
    const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
    const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
    const filePath = path.resolve(rootDir, rel);
    if (!filePath.startsWith(path.resolve(rootDir)) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.statusCode = 404;
      res.end('Not found');
      return;
    }
    res.setHeader('Content-Type', mime[path.extname(filePath)] || 'application/octet-stream');
    fs.createReadStream(filePath).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

(async () => {
  const baseUrlArg = process.argv[2] || process.env.BASE_URL || '';
  const outDir = process.argv[3] || '';
  if (outDir) fs.mkdirSync(outDir, { recursive: true });

  let server = null;
  let baseUrl = baseUrlArg;
  if (!baseUrl) {
    server = await startStaticServer(path.resolve(__dirname, '../..'));
    baseUrl = `http://127.0.0.1:${server.address().port}/`;
  }

  const browser = await chromium.launch(getChromiumLaunchOptions());
  const results = [];
  let failed = false;

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.goto(new URL('?tab=life', baseUrl).href, { waitUntil: 'networkidle', timeout: 30000 }).catch(() =>
      page.goto(new URL('?tab=life', baseUrl).href, { waitUntil: 'load', timeout: 30000 })
    );
    await page.waitForTimeout(900);

    for (const station of STATIONS) {
      if (station !== 'life') {
        await page.click(`[data-testid="dock-${station}"]`);
        await page.waitForTimeout(900);
      }

      // Bounding rects of intentionally live-animated elements to mask when measuring static ghosting
      const maskRects = await page.evaluate(() => {
        const rects = [];
        const add = (el, pad = 4) => {
          if (!el) return;
          const r = el.getBoundingClientRect();
          if (r.width > 0 && r.height > 0) {
            rects.push({
              left: Math.floor(r.left - pad),
              top: Math.floor(r.top - pad),
              right: Math.ceil(r.right + pad),
              bottom: Math.ceil(r.bottom + pad)
            });
          }
        };
        add(document.getElementById('engine-status-clock'));
        document.querySelectorAll('.v4-tab-panel.is-active .life-clock-time').forEach((el) => add(el));
        document.querySelectorAll('.v4-tab-panel.is-active .harness-orb.is-thinking').forEach((el) => add(el));
        document.querySelectorAll('.v4-tab-panel.is-active .fitness-scan-stage').forEach((el) => add(el));
        return rects;
      });

      const normalPng = await page.screenshot({ type: 'png' });
      const styleTag = await page.addStyleTag({
        content: `
          #v4-stage-viewport > .v4-tab-panel:not(.is-active),
          #v4-stage-viewport > .v4-tab-panel:not(.is-active) *,
          #prism-dock-wrap, #engine-statusbar, #engine-back,
          #tether-svg, .v4-ambient-field {
            display: none !important;
          }
        `
      });
      await page.waitForTimeout(80);
      const cleanPng = await page.screenshot({ type: 'png' });
      await styleTag.evaluate((el) => el.remove());

      const diff = await page.evaluate(
        async ({ b64A, b64B, masks }) => {
          const loadImg = (b64) =>
            new Promise((resolve, reject) => {
              const img = new Image();
              img.onload = () => resolve(img);
              img.onerror = reject;
              img.src = 'data:image/png;base64,' + b64;
            });
          const [imgA, imgB] = await Promise.all([loadImg(b64A), loadImg(b64B)]);
          const c = document.createElement('canvas');
          c.width = imgA.width;
          c.height = imgA.height;
          const ctx = c.getContext('2d');
          ctx.drawImage(imgA, 0, 0);
          const dA = ctx.getImageData(0, 0, c.width, c.height).data;
          ctx.clearRect(0, 0, c.width, c.height);
          ctx.drawImage(imgB, 0, 0);
          const dB = ctx.getImageData(0, 0, c.width, c.height).data;

          const inMask = (x, y) => {
            for (let m = 0; m < masks.length; m += 1) {
              const r = masks[m];
              if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
            }
            return false;
          };

          let rawMax = 0;
          let maskedMax = 0;
          let maskedGt6 = 0;
          let sumMasked = 0;
          let countMasked = 0;
          let topRightMax = 0;
          let leftCardsMax = 0;
          let maxAt = null;

          for (let i = 0; i < dA.length; i += 4) {
            const px = i / 4;
            const x = px % c.width;
            const y = Math.floor(px / c.width);
            const d = Math.max(
              Math.abs(dA[i] - dB[i]),
              Math.abs(dA[i + 1] - dB[i + 1]),
              Math.abs(dA[i + 2] - dB[i + 2])
            );
            if (d > rawMax) rawMax = d;
            if (!inMask(x, y)) {
              countMasked += 1;
              sumMasked += d;
              if (d > maskedMax) {
                maskedMax = d;
                maxAt = { x, y, d };
              }
              if (d > 6) maskedGt6 += 1;
              if (x >= 900 && x <= 1420 && y >= 28 && y <= 190 && d > topRightMax) topRightMax = d;
              if (x >= 20 && x <= 520 && y >= 140 && y <= 760 && d > leftCardsMax) leftCardsMax = d;
            }
          }
          return {
            rawMax,
            maskedMax,
            maskedGt6,
            maskedMean: countMasked ? Number((sumMasked / countMasked).toFixed(4)) : 0,
            topRightMax,
            leftCardsMax,
            maxAt
          };
        },
        { b64A: normalPng.toString('base64'), b64B: cleanPng.toString('base64'), masks: maskRects }
      );

      if (outDir) {
        fs.writeFileSync(path.join(outDir, `d1-${station}-normal.png`), normalPng);
        fs.writeFileSync(path.join(outDir, `d1-${station}-forced-none.png`), cleanPng);
      }

      const pass = diff.maskedMax <= 6;
      if (!pass) failed = true;
      results.push({ station, pass, ...diff });
    }

    await context.close();
  } finally {
    await browser.close();
    if (server) server.close();
  }

  console.log('D1 Zero-Ghosting Pixel Diff (1440x900, normal vs display:none on all inactive stations):');
  for (const r of results) {
    console.log(
      `${r.station.padEnd(10)} | maxDelta(masked)=${String(r.maskedMax).padStart(3)} | rawMax=${String(r.rawMax).padStart(3)} | gt6=${String(r.maskedGt6).padStart(4)} | mean=${r.maskedMean} | ${r.pass ? 'PASS' : 'FAIL'}`
    );
  }
  if (outDir) {
    fs.writeFileSync(path.join(outDir, 'd1-report.json'), JSON.stringify(results, null, 2));
  }
  process.exit(failed ? 1 : 0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
