#!/usr/bin/env node
/**
 * Alignment audit. Run on the rig with the same playwright-core path as rig_render.sh.
 *
 *   PLAYWRIGHT_CORE=/home/zapitking/.hermes/work/figma-cua/node_modules/playwright-core \
 *   node tests/alignment_audit.cjs http://127.0.0.1:8491/ out/alignment.json
 *
 * Heuristics: compare text edges/baselines within 1–4px in common flex/grid rows,
 * or explicitly tagged alignment groups. Ignore aria-hidden, decorative backgrounds,
 * absolute/fixed decorative layers, and invisible nodes. Content under shell chrome
 * is reported only for leaf content. Sample visible leaf boxes on a 20px grid within
 * the station content; report contiguous empty rectangles over 240px wide and 160px
 * tall. Report leaf content clipped by hidden/clip ancestors, except intentional
 * scroll containers (auto/scroll) and decorative nodes. Document scroll is forbidden.
 * Grid sampling and box bounds are approximations, not pixel-perfect visual review.
 */
'use strict';

const fs = require('fs');
const path = require('path');

const corePath = process.env.PLAYWRIGHT_CORE
  || '/home/zapitking/.hermes/work/figma-cua/node_modules/playwright-core';
const { chromium } = require(corePath);

const url = process.argv[2];
const outPath = process.argv[3] || 'alignment-audit.json';
const args = process.argv.slice(4);
let station = '/', viewport = '1440x900';
for (let i = 0; i < args.length; i += 2) {
  if (args[i] === '--station' && args[i + 1]) station = args[i + 1];
  else if (args[i] === '--viewport' && args[i + 1]) viewport = args[i + 1];
  else { console.error('invalid option:', args[i]); process.exit(2); }
}
if (!url || !station.startsWith('/') || !['1440x900', '1920x1080'].includes(viewport)) {
  console.error('usage: node tests/alignment_audit.cjs <url> [out.json] [--station <route>] [--viewport 1440x900|1920x1080]');
  process.exit(2);
}

function auditInPage() {
  const chromeSel = '[data-shell-chrome]';
  const viewH = window.innerHeight;
  const viewW = window.innerWidth;
  const scroll = document.documentElement.scrollHeight > viewH;

  function textOf(el) {
    return (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 48);
  }

  function baseline(el) {
    const range = document.createRange();
    const textNode = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
    if (textNode) {
      range.selectNodeContents(textNode);
      const rect = range.getBoundingClientRect();
      if (rect.height) return rect.bottom;
    }
    return el.getBoundingClientRect().bottom;
  }

  function shown(el) {
    if (!el || !el.getClientRects().length || el.closest('[aria-hidden="true"], [hidden]')) return false;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
    return true;
  }

  function intersect(a, b) {
    const left = Math.max(a.left, b.left);
    const top = Math.max(a.top, b.top);
    const right = Math.min(a.right, b.right);
    const bottom = Math.min(a.bottom, b.bottom);
    if (right - left <= 1 || bottom - top <= 1) return null;
    return { left: left, top: top, right: right, bottom: bottom, width: right - left, height: bottom - top };
  }

  function visibleRect(el) {
    let rect = el.getBoundingClientRect();
    let node = el.parentElement;
    while (node && node !== document.documentElement) {
      const style = getComputedStyle(node);
      const clip = style.overflow + style.overflowX + style.overflowY;
      if (/(auto|scroll|hidden|clip)/.test(clip)) {
        const next = intersect(rect, node.getBoundingClientRect());
        if (!next) return null;
        rect = next;
      }
      node = node.parentElement;
    }
    return intersect(rect, { left: 0, top: 0, right: viewW, bottom: viewH });
  }

  const nearMisses = [];
  document.querySelectorAll('[data-align-group]').forEach((el) => {
    if (!shown(el)) return;
    const group = el.dataset.alignGroup;
    const peers = [...document.querySelectorAll('[data-align-group="' + group + '"]')]
      .filter((peer) => peer !== el && shown(peer));
    const box = el.getBoundingClientRect();
    peers.forEach((peer) => {
      const other = peer.getBoundingClientRect();
      const sameRow = Math.abs(box.top - other.top) < 8;
      const sameCol = Math.abs(box.left - other.left) < 8;
      const leftDelta = Math.abs(box.left - other.left);
      const baseDelta = Math.abs(baseline(el) - baseline(peer));
      if (sameRow && leftDelta >= 1 && leftDelta <= 4) {
        nearMisses.push({
          kind: 'left',
          group: group,
          delta: Math.round(leftDelta * 10) / 10,
          text: textOf(el),
          chrome: el.closest(chromeSel) != null
        });
      }
      if (sameCol && baseDelta >= 1 && baseDelta <= 4) {
        nearMisses.push({
          kind: 'baseline',
          group: group,
          delta: Math.round(baseDelta * 10) / 10,
          text: textOf(el),
          chrome: el.closest(chromeSel) != null
        });
      }
    });
  });

  const contentNear = [];
  const seen = new Set();
  document.querySelectorAll('body *').forEach((parent) => {
    if (!shown(parent) || parent.closest(chromeSel)) return;
    const display = getComputedStyle(parent).display;
    if (display !== 'flex' && display !== 'inline-flex' && display !== 'grid' && display !== 'inline-grid') return;
    const kids = [...parent.children].filter((el) => {
      if (!shown(el) || el.closest(chromeSel)) return false;
      return [...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
    });
    for (let i = 0; i < kids.length; i += 1) {
      for (let j = i + 1; j < kids.length; j += 1) {
        const a = kids[i].getBoundingClientRect();
        const b = kids[j].getBoundingClientRect();
        const row = a.top < b.bottom && b.top < a.bottom;
        const col = a.left < b.right && b.left < a.right;
        const leftDelta = Math.abs(a.left - b.left);
        const baseDelta = Math.abs(baseline(kids[i]) - baseline(kids[j]));
        const key = textOf(kids[i]) + '|' + textOf(kids[j]);
        if (row && baseDelta >= 1 && baseDelta <= 4 && !seen.has('b' + key)) {
          seen.add('b' + key);
          contentNear.push({
            kind: 'baseline',
            delta: Math.round(baseDelta * 10) / 10,
            text: textOf(kids[i]),
            peer: textOf(kids[j])
          });
        }
        if (col && leftDelta >= 1 && leftDelta <= 4 && !seen.has('l' + key)) {
          seen.add('l' + key);
          contentNear.push({
            kind: 'left',
            delta: Math.round(leftDelta * 10) / 10,
            text: textOf(kids[i]),
            peer: textOf(kids[j])
          });
        }
      }
    }
  });

  const chromeBoxes = [...document.querySelectorAll(chromeSel)].filter((el) => {
    if (!shown(el)) return false;
    const box = el.getBoundingClientRect();
    return box.width > 8 && box.height > 8;
  }).map((el) => ({
    id: el.id || el.getAttribute('aria-label') || 'chrome',
    rect: el.getBoundingClientRect()
  }));

  function contentLeaf(el) {
    if (!shown(el) || el.closest(chromeSel) || el.closest('[aria-hidden="true"], #apple-wallpaper, .wallpaper, .apple-wallpaper')) return false;
    const style = getComputedStyle(el);
    if ((style.position === 'absolute' || style.position === 'fixed') && !el.matches('input, button, canvas, svg')) return false;
    return el.matches('input, button, textarea, select, canvas, svg, img') || [...el.childNodes].some(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
  }
  const leaves = [...document.querySelectorAll('body *')].filter(contentLeaf);
  const under = [];
  leaves.forEach((el) => {
    const vis = visibleRect(el);
    if (!vis) return;
    chromeBoxes.forEach((chrome) => {
      const hit = intersect(vis, chrome.rect);
      if (hit) under.push({ chrome: chrome.id, text: textOf(el), width: Math.round(hit.width), height: Math.round(hit.height) });
    });
  });
  const clipped = [];
  leaves.forEach((el) => {
    const box = el.getBoundingClientRect();
    for (let node = el.parentElement; node && node !== document.documentElement; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (/(auto|scroll)/.test(style.overflowX + ' ' + style.overflowY)) break;
      const clipX = /^(hidden|clip)$/.test(style.overflowX);
      const clipY = /^(hidden|clip)$/.test(style.overflowY);
      if (!clipX && !clipY) continue;
      const rect = node.getBoundingClientRect();
      if ((clipX && (box.left < rect.left - 1 || box.right > rect.right + 1)) || (clipY && (box.top < rect.top - 1 || box.bottom > rect.bottom + 1))) {
        clipped.push({ text: textOf(el), element: el.tagName, ancestor: node.id || node.className.toString().slice(0, 80) });
        break;
      }
    }
  });
  const root = document.querySelector('[data-audit-area], .v4-tab-panel.is-active .veta-pillar-shell, .v4-tab-panel.is-active, main') || document.body;
  const bounds = intersect(root.getBoundingClientRect(), {left: 0, top: 0, right: viewW, bottom: viewH});
  const empty = [];
  if (bounds) {
    const step = 20, cols = Math.floor(bounds.width / step), rows = Math.floor(bounds.height / step);
    const boxes = leaves.map(visibleRect).filter(Boolean);
    const heights = Array(cols).fill(0);
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const px = bounds.left + (x + 0.5) * step, py = bounds.top + (y + 0.5) * step;
        heights[x] = boxes.some(b => px >= b.left && px <= b.right && py >= b.top && py <= b.bottom) ? 0 : heights[x] + 1;
      }
      for (let x = 0; x < cols;) {
        if (heights[x] * step <= 160) { x++; continue; }
        const begin = x; let minHeight = heights[x];
        while (x < cols && heights[x] * step > 160) { minHeight = Math.min(minHeight, heights[x]); x++; }
        if ((x - begin) * step > 240 && (y === rows - 1 || heights.slice(begin, x).some(h => h > minHeight))) {
          const region = { x: Math.round(bounds.left + begin * step), y: Math.round(bounds.top + (y + 1 - minHeight) * step), width: (x - begin) * step, height: minHeight * step };
          if (!empty.some(r => r.x === region.x && r.y === region.y && r.width >= region.width && r.height >= region.height)) empty.push(region);
        }
      }
    }
  }
  const chromeNear = nearMisses.filter(item => item.chrome);
  const contentNearMisses = contentNear.concat(nearMisses.filter(item => !item.chrome));
  return {
    viewport: viewW + 'x' + viewH,
    chrome: { nearMisses: chromeNear },
    content: { nearMisses: contentNearMisses, underChrome: under },
    emptyRegions: empty,
    clipped,
    pageScroll: scroll,
    scrollHeight: document.documentElement.scrollHeight,
    pass: !scroll && !chromeNear.length && !contentNearMisses.length && !under.length && !empty.length && !clipped.length
  };
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium',
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
  });
  const [width, height] = viewport.split('x').map(Number);
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (err) => errors.push(String(err)));
  await page.goto(new URL(station, url).href, { waitUntil: 'networkidle', timeout: 30000 }).catch((err) => errors.push(String(err)));
  await page.waitForTimeout(2500);
  await page.evaluate(() => document.fonts.ready);
  const report = await page.evaluate(auditInPage);
  report.pageErrors = errors;
  report.url = new URL(station, url).href;
  if (errors.length) report.pass = false;
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ pass: report.pass, chrome: report.chrome.nearMisses.length, content: report.content.nearMisses.length, underChrome: report.content.underChrome.length, emptyRegions: report.emptyRegions.length, clipped: report.clipped.length, pageScroll: report.pageScroll, out: outPath }));
  await browser.close();
  process.exit(report.pass ? 0 : 1);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
