#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || require('os').homedir() + '/.hermes/work/figma-cua/node_modules/playwright-core');
const url = process.argv[2], outPath = process.argv[3] || 'type-floor.json';
const args = process.argv.slice(4);
let station = '/', viewport = '1440x900';
for (let i = 0; i < args.length; i += 2) {
  if (args[i] === '--station' && args[i + 1]) station = args[i + 1];
  else if (args[i] === '--viewport' && args[i + 1]) viewport = args[i + 1];
  else { console.error('invalid option:', args[i]); process.exit(2); }
}
if (!url || !station.startsWith('/') || !['1440x900', '1920x1080'].includes(viewport)) {
  console.error('usage: node tests/type_floor.cjs <url> [out.json] [--station <route>] [--viewport 1440x900|1920x1080]');
  process.exit(2);
}
function audit() {
  const violations = [];
  const selector = (el) => {
    const parts = [];
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      let part = n.localName;
      if (n.id) { parts.unshift(part + '#' + CSS.escape(n.id)); break; }
      const siblings = n.parentElement ? [...n.parentElement.children].filter(x => x.localName === n.localName) : [];
      if (siblings.length > 1) part += ':nth-of-type(' + (siblings.indexOf(n) + 1) + ')';
      parts.unshift(part);
    }
    return parts.join(' > ');
  };
  for (const el of document.querySelectorAll('body *')) {
    const text = [...el.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).map(n => n.textContent).join(' ').replace(/\s+/g, ' ').trim();
    if (!text || el.closest('[aria-hidden="true"], [hidden]')) continue;
    const style = getComputedStyle(el), rect = el.getBoundingClientRect();
    const svgText = el.localName === 'text' && el.namespaceURI === 'http://www.w3.org/2000/svg';
    if ((!svgText && !el.offsetParent && style.position !== 'fixed') || !rect.width || !rect.height || rect.right <= 0 || rect.bottom <= 0 || rect.left >= innerWidth || rect.top >= innerHeight) continue;
    let hidden = false;
    for (let n = el; n; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) <= 0) { hidden = true; break; }
    }
    if (hidden) continue;
    let px = parseFloat(style.fontSize);
    if (svgText) {
      const m = el.getScreenCTM();
      if (m) px *= Math.hypot(m.c, m.d);
      px = Math.min(px, rect.height);
    }
    if (px < 11) violations.push({ selector: selector(el), text: text.slice(0, 40), px: Math.round(px * 100) / 100 });
  }
  return { violations, count: violations.length };
}
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  try {
    const [width, height] = viewport.split('x').map(Number);
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(new URL(station, url).href, { waitUntil: 'networkidle', timeout: 30000 });
    await page.waitForTimeout(2500);
    await page.evaluate(() => document.fonts.ready);
    const report = await page.evaluate(audit);
    if (errors.length) throw new Error(errors.join('\n'));
    fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ count: report.count, out: outPath }));
    process.exitCode = report.count ? 1 : 0;
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
