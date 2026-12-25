'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_PLAYWRIGHT =
  process.env.PLAYWRIGHT_CORE ||
  require('os').homedir() + '/.hermes/work/figma-cua/node_modules/playwright-core';

function getChromiumLaunchOptions() {
  const executablePath = process.env.CHROMIUM_PATH || '/usr/bin/chromium';
  const useSwift = process.env.USE_SWIFTSHADER === '1';
  const args = useSwift
    ? [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        '--ignore-gpu-blocklist'
      ]
    : [
        '--ignore-gpu-blocklist',
        '--enable-gpu',
        '--use-angle=vulkan',
        '--enable-features=Vulkan',
        '--enable-gpu-rasterization'
      ];
  return { executablePath, args };
}

async function measureFps(page, ms = 600) {
  return page.evaluate(
    (duration) =>
      new Promise((resolve) => {
        const times = [];
        let start = null;
        function tick(ts) {
          if (start === null) start = ts;
          times.push(ts);
          if (ts - start < duration) {
            requestAnimationFrame(tick);
          } else {
            if (times.length < 2) {
              resolve({ fps: 0, worstFrameMs: duration });
              return;
            }
            let worst = 0;
            for (let i = 1; i < times.length; i += 1) {
              const dt = times[i] - times[i - 1];
              if (dt > worst) worst = dt;
            }
            const elapsed = times[times.length - 1] - times[0];
            const fps = elapsed > 0 ? Math.round(((times.length - 1) * 1000) / elapsed) : 0;
            resolve({ fps, worstFrameMs: Math.round(worst * 10) / 10 });
          }
        }
        requestAnimationFrame(tick);
      }),
    ms
  );
}

async function startFpsProbe(page) {
  await page.evaluate(() => {
    if (window.__vetaFpsProbe && window.__vetaFpsProbe.rafId) {
      cancelAnimationFrame(window.__vetaFpsProbe.rafId);
    }
    const probe = { times: [], active: true, rafId: 0 };
    function tick(ts) {
      if (!probe.active) return;
      probe.times.push(ts);
      probe.rafId = requestAnimationFrame(tick);
    }
    probe.rafId = requestAnimationFrame(tick);
    window.__vetaFpsProbe = probe;
  });
}

async function stopFpsProbe(page) {
  return page.evaluate(() => {
    const probe = window.__vetaFpsProbe;
    if (!probe) return { fps: 0, worstFrameMs: 0 };
    probe.active = false;
    if (probe.rafId) cancelAnimationFrame(probe.rafId);
    const times = probe.times || [];
    if (times.length < 2) return { fps: 0, worstFrameMs: 0 };
    let worst = 0;
    for (let i = 1; i < times.length; i += 1) {
      const dt = times[i] - times[i - 1];
      if (dt > worst) worst = dt;
    }
    const elapsed = times[times.length - 1] - times[0];
    const fps = elapsed > 0 ? Math.round(((times.length - 1) * 1000) / elapsed) : 0;
    return { fps, worstFrameMs: Math.round(worst * 10) / 10 };
  });
}

async function getCdp(page) {
  if (!page._vetaCdp) {
    page._vetaCdp = await page.context().newCDPSession(page);
  }
  return page._vetaCdp;
}

async function beginStripRecorder(page, everyMs = 40) {
  const cdp = await getCdp(page);
  const frames = [];
  const t0 = Date.now();
  let lastSaved = -everyMs;
  const onFrame = (ev) => {
    const elapsed = Date.now() - t0;
    cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {});
    if (elapsed - lastSaved >= Math.max(16, everyMs - 10)) {
      lastSaved = elapsed;
      const buf = Buffer.from(ev.data, 'base64');
      buf.elapsedMs = elapsed;
      frames.push(buf);
    }
  };
  cdp.on('Page.screencastFrame', onFrame);
  await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 1 });
  return {
    async finish(durationMs = 600) {
      const deadline = t0 + durationMs;
      while (Date.now() < deadline) {
        const rem = deadline - Date.now();
        await new Promise((r) => setTimeout(r, Math.min(everyMs, Math.max(5, rem))));
        if (Date.now() - t0 - lastSaved >= everyMs * 2 && Date.now() < deadline) {
          const shot = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true }).catch(() => null);
          if (shot && shot.data) {
            const elapsed = Date.now() - t0;
            lastSaved = elapsed;
            const buf = Buffer.from(shot.data, 'base64');
            buf.elapsedMs = elapsed;
            frames.push(buf);
          }
        }
      }
      await cdp.send('Page.stopScreencast').catch(() => {});
      cdp.off('Page.screencastFrame', onFrame);
      if (frames.length === 0) {
        const buf = await page.screenshot({ type: 'png', animations: 'allow' });
        buf.elapsedMs = 0;
        frames.push(buf);
      }
      return frames;
    }
  };
}

async function captureStrip(page, durationMs = 600, everyMs = 40) {
  const rec = await beginStripRecorder(page, everyMs);
  return rec.finish(durationMs);
}

async function makeContactSheet(browser, pngs, outPath) {
  if (!pngs || !pngs.length) return null;
  fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  const dataUrls = pngs.map((buf, idx) => ({
    src: 'data:image/png;base64,' + Buffer.from(buf).toString('base64'),
    ms: typeof buf.elapsedMs === 'number' ? buf.elapsedMs : idx * 40
  }));
  const cols = Math.min(5, dataUrls.length);
  const rows = Math.ceil(dataUrls.length / cols);
  const cellW = 288;
  const pad = 8;
  const headerH = 18;

  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
  try {
    await page.setContent(
      '<!doctype html><html><body style="margin:0;background:#0b0d12;"><canvas id="sheet"></canvas></body></html>',
      { waitUntil: 'load' }
    );
    const dims = await page.evaluate(
      async ({ frames, cols, rows, cellW, pad, headerH }) => {
        const imgs = await Promise.all(
          frames.map(
            (item) =>
              new Promise((resolve, reject) => {
                const img = new Image();
                img.onload = () => resolve({ img, ms: item.ms });
                img.onerror = () => reject(new Error('Failed to decode strip frame'));
                img.src = item.src;
              })
          )
        );
        const first = imgs[0] && imgs[0].img;
        const ratio = first && first.naturalWidth ? first.naturalHeight / first.naturalWidth : 9 / 16;
        const cellH = Math.round(cellW * ratio);
        const width = cols * cellW + (cols + 1) * pad;
        const height = rows * (cellH + headerH) + (rows + 1) * pad;
        const canvas = document.getElementById('sheet');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#0b0d12';
        ctx.fillRect(0, 0, width, height);
        ctx.font = '11px monospace';
        imgs.forEach(({ img, ms }, idx) => {
          const c = idx % cols;
          const r = Math.floor(idx / cols);
          const x = pad + c * (cellW + pad);
          const y = pad + r * (cellH + headerH + pad);
          ctx.fillStyle = '#141a24';
          ctx.fillRect(x, y, cellW, headerH + cellH);
          ctx.fillStyle = '#6fe3ff';
          ctx.fillText(`#${idx + 1} (${ms}ms)`, x + 6, y + 13);
          ctx.drawImage(img, x, y + headerH, cellW, cellH);
        });
        return { width, height };
      },
      { frames: dataUrls, cols, rows, cellW, pad, headerH }
    );
    await page.setViewportSize({
      width: Math.max(800, dims.width),
      height: Math.max(600, dims.height)
    });
    await page.locator('#sheet').screenshot({ path: outPath });
    return outPath;
  } finally {
    await page.close().catch(() => {});
  }
}

async function installClsObserver(page, beforeLoad) {
  const fn = () => {
    if (window.__vetaClsInstalled) return;
    window.__vetaClsInstalled = true;
    window.__vetaCls = 0;
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (!entry.hadRecentInput) window.__vetaCls += entry.value;
        }
      }).observe({ type: 'layout-shift', buffered: true });
    } catch {
      // layout-shift unsupported
    }
  };
  if (beforeLoad) {
    await page.addInitScript(fn);
  } else {
    await page.evaluate(fn);
  }
}

async function checkVisibleSingle(page, sel) {
  const loc = page.locator(sel).first();
  const count = await loc.count();
  if (count === 0) return { ok: false, detail: `not found: ${sel}` };
  const handle = await loc.elementHandle({ timeout: 2000 }).catch(() => null);
  if (!handle) return { ok: false, detail: `no handle: ${sel}` };
  try {
    return await page.evaluate((el) => {
      if (!el || !el.isConnected) return { ok: false, detail: 'detached' };
      if (el.closest('[hidden], [inert], [aria-hidden="true"]')) {
        return { ok: false, detail: 'hidden or inert ancestor' };
      }
      for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
        const s = getComputedStyle(n);
        if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) {
          return { ok: false, detail: `CSS hidden on ${n.tagName.toLowerCase()}` };
        }
      }
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return { ok: false, detail: 'zero bounding box' };

      const selfStyle = getComputedStyle(el);
      const selfClipX = /^(hidden|clip)$/.test(selfStyle.overflowX);
      const selfClipY = /^(hidden|clip)$/.test(selfStyle.overflowY);
      if (selfClipX && el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 2) {
        return { ok: false, detail: `clipped horizontally (${el.scrollWidth} > ${el.clientWidth})` };
      }
      if (selfClipY && el.clientHeight > 0 && el.scrollHeight > el.clientHeight + 2) {
        return { ok: false, detail: `clipped vertically (${el.scrollHeight} > ${el.clientHeight})` };
      }

      let vis = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
      for (let node = el.parentElement; node && node !== document.documentElement; node = node.parentElement) {
        const s = getComputedStyle(node);
        const clipX = /^(hidden|clip)$/.test(s.overflowX);
        const clipY = /^(hidden|clip)$/.test(s.overflowY);
        const scrollAny = /(auto|scroll|hidden|clip)/.test(s.overflowX + ' ' + s.overflowY);
        if (!scrollAny) continue;
        const ar = node.getBoundingClientRect();
        if (clipX && (rect.left < ar.left - 2 || rect.right > ar.right + 2)) {
          return {
            ok: false,
            detail: `clipped horizontally by ${node.id || node.className || node.tagName}`
          };
        }
        if (clipY && (rect.top < ar.top - 2 || rect.bottom > ar.bottom + 2)) {
          return {
            ok: false,
            detail: `clipped vertically by ${node.id || node.className || node.tagName}`
          };
        }
        vis = {
          left: Math.max(vis.left, ar.left),
          top: Math.max(vis.top, ar.top),
          right: Math.min(vis.right, ar.right),
          bottom: Math.min(vis.bottom, ar.bottom)
        };
        if (vis.right - vis.left < 2 || vis.bottom - vis.top < 2) {
          return {
            ok: false,
            detail: `clipped out of view by ${node.id || node.className || node.tagName}`
          };
        }
      }
      if (vis.right <= 0 || vis.bottom <= 0 || vis.left >= window.innerWidth || vis.top >= window.innerHeight) {
        return { ok: false, detail: 'outside viewport' };
      }
      return { ok: true, detail: 'visible' };
    }, handle);
  } finally {
    await handle.dispose().catch(() => {});
  }
}

async function checkHiddenSingle(page, sel) {
  const count = await page.locator(sel).count();
  if (count === 0) return { ok: true, detail: 'absent' };
  const isVis = await page
    .locator(sel)
    .first()
    .evaluate((el) => {
      if (!el || !el.isConnected) return false;
      if (el.closest('[hidden], [inert]')) return false;
      for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
        const s = getComputedStyle(n);
        if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
      }
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    })
    .catch(() => false);
  return { ok: !isVis, detail: isVis ? `still visible: ${sel}` : 'hidden' };
}

async function checkNoOverlapPair(page, pair) {
  const [selA, selB] = pair;
  const boxesA = await page.locator(selA).evaluateAll((els) =>
    els
      .filter((el) => {
        if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
        const s = getComputedStyle(el);
        if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1;
      })
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, tag: el.tagName, id: el.id };
      })
  );
  const boxesB = await page.locator(selB).evaluateAll((els) =>
    els
      .filter((el) => {
        if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
        const s = getComputedStyle(el);
        if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1;
      })
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, tag: el.tagName, id: el.id };
      })
  );
  if (!boxesA.length || !boxesB.length) {
    return { ok: false, detail: `noOverlap missing visible elements (${selA}: ${boxesA.length}, ${selB}: ${boxesB.length})` };
  }
  const sameSelector = selA === selB;
  for (let i = 0; i < boxesA.length; i += 1) {
    for (let j = 0; j < boxesB.length; j += 1) {
      if (sameSelector && i >= j) continue;
      const a = boxesA[i];
      const b = boxesB[j];
      const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      if (ix > 1 && iy > 1) {
        return {
          ok: false,
          detail: `overlap ${Math.round(ix)}x${Math.round(iy)}px between ${selA} and ${selB}`
        };
      }
    }
  }
  return { ok: true, detail: 'no overlap' };
}

async function checkExpectations(page, expectObj) {
  const results = [];
  if (!expectObj) return results;

  if (expectObj.visible !== undefined) {
    const list = Array.isArray(expectObj.visible) ? expectObj.visible : [expectObj.visible];
    for (const sel of list) {
      const res = await checkVisibleSingle(page, sel);
      results.push({ check: 'visible', target: sel, ...res });
    }
  }

  if (expectObj.hidden !== undefined) {
    const list = Array.isArray(expectObj.hidden) ? expectObj.hidden : [expectObj.hidden];
    for (const sel of list) {
      const res = await checkHiddenSingle(page, sel);
      results.push({ check: 'hidden', target: sel, ...res });
    }
  }

  if (expectObj.textIncludes !== undefined) {
    const list = Array.isArray(expectObj.textIncludes) ? expectObj.textIncludes : [expectObj.textIncludes];
    for (const item of list) {
      if (typeof item === 'string') {
        const bodyText = await page.evaluate(() => document.body.innerText || '');
        const ok = bodyText.includes(item);
        results.push({ check: 'textIncludes', target: 'body', ok, detail: ok ? `found "${item}"` : `missing "${item}"` });
      } else if (item && item.sel) {
        const text = await page.locator(item.sel).first().innerText().catch(() => '');
        const ok = text.includes(item.text);
        results.push({
          check: 'textIncludes',
          target: item.sel,
          ok,
          detail: ok ? `found "${item.text}"` : `missing "${item.text}" in "${text.slice(0, 60)}"`
        });
      }
    }
  }

  if (expectObj.urlIncludes !== undefined) {
    const url = page.url();
    const ok = url.includes(expectObj.urlIncludes);
    results.push({ check: 'urlIncludes', target: expectObj.urlIncludes, ok, detail: ok ? url : `url was ${url}` });
  }

  if (expectObj.focusOn !== undefined) {
    const sel = expectObj.focusOn;
    const ok = await page.locator(sel).first().evaluate((el) => {
      const active = document.activeElement;
      return Boolean(active && (active === el || el.contains(active)));
    }).catch(() => false);
    results.push({ check: 'focusOn', target: sel, ok, detail: ok ? 'focused' : `activeElement did not match ${sel}` });
  }

  if (expectObj.noOverlap !== undefined) {
    const pairs = Array.isArray(expectObj.noOverlap[0]) ? expectObj.noOverlap : [expectObj.noOverlap];
    for (const pair of pairs) {
      const res = await checkNoOverlapPair(page, pair);
      results.push({ check: 'noOverlap', target: pair.join(' vs '), ...res });
    }
  }

  if (expectObj.countAtLeast !== undefined) {
    const list = Array.isArray(expectObj.countAtLeast) ? expectObj.countAtLeast : [expectObj.countAtLeast];
    for (const { sel, n } of list) {
      const visibleCount = await page.locator(sel).evaluateAll((els) =>
        els.filter((el) => {
          if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
          const s = getComputedStyle(el);
          if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        }).length
      );
      const ok = visibleCount >= n;
      results.push({
        check: 'countAtLeast',
        target: sel,
        ok,
        detail: `${visibleCount} >= ${n}`
      });
    }
  }

  if (expectObj.countExactly !== undefined) {
    const list = Array.isArray(expectObj.countExactly) ? expectObj.countExactly : [expectObj.countExactly];
    for (const { sel, n } of list) {
      const visibleCount = await page.locator(sel).evaluateAll((els) =>
        els.filter((el) => {
          if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
          const s = getComputedStyle(el);
          if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0) return false;
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        }).length
      );
      const ok = visibleCount === n;
      results.push({
        check: 'countExactly',
        target: sel,
        ok,
        detail: `${visibleCount} === ${n}`
      });
    }
  }

  if (expectObj.js !== undefined) {
    const list = Array.isArray(expectObj.js) ? expectObj.js : [expectObj.js];
    for (const expr of list) {
      let ok = false;
      let detail = '';
      try {
        ok = await page.evaluate((code) => Boolean(new Function('return (' + code + ')')()), expr);
        detail = ok ? 'true' : `evaluated false: ${expr.slice(0, 80)}`;
      } catch (err) {
        detail = `error: ${err && err.message ? err.message : String(err)}`;
      }
      results.push({
        check: 'js',
        target: expr.slice(0, 60),
        ok,
        detail
      });
    }
  }

  return results;
}

async function performAction(page, step, opts) {
  const { action, target, value } = step;
  const timeout = step.timeoutMs || 5000;

  if (action === 'click') {
    const loc = page.locator(target).first();
    await loc.scrollIntoViewIfNeeded({ timeout }).catch(() => {});
    await loc.click({ timeout });
    return;
  }

  if (action === 'rapidClicks') {
    const targets = Array.isArray(step.targets) ? step.targets : [];
    const interval = typeof step.intervalMs === 'number' ? step.intervalMs : 120;
    for (let idx = 0; idx < targets.length; idx += 1) {
      const loc = page.locator(targets[idx]).first();
      await loc.click({ timeout });
      if (idx < targets.length - 1 && interval > 0) {
        await page.waitForTimeout(interval);
      }
    }
    await page.waitForTimeout(step.settleMs || 400);
    return;
  }

  if (action === 'hover') {
    const loc = page.locator(target).first();
    await loc.scrollIntoViewIfNeeded({ timeout }).catch(() => {});
    const box = await loc.boundingBox({ timeout });
    if (box) {
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: step.mouseSteps || 6 });
    } else {
      await loc.hover({ timeout });
    }
    return;
  }

  if (action === 'key') {
    if (target) {
      await page.locator(target).first().focus({ timeout }).catch(() => {});
    }
    await page.keyboard.press(String(value));
    return;
  }

  if (action === 'type') {
    const loc = page.locator(target).first();
    await loc.click({ timeout });
    await loc.fill('');
    await loc.pressSequentially(String(value || ''), { delay: 12 });
    return;
  }

  if (action === 'scroll') {
    if (target) {
      const loc = page.locator(target).first();
      await loc.scrollIntoViewIfNeeded({ timeout }).catch(() => {});
      const box = await loc.boundingBox({ timeout });
      if (box) {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      }
      if (value && typeof value === 'object' && typeof value.top === 'number') {
        await loc.evaluate((el, top) => { el.scrollTop = top; }, value.top);
      } else {
        const dy = typeof value === 'number' ? value : (value && value.deltaY) || 240;
        const dx = (value && value.deltaX) || 0;
        await page.mouse.wheel(dx, dy);
      }
    } else {
      const dy = typeof value === 'number' ? value : (value && value.deltaY) || 240;
      await page.mouse.wheel(0, dy);
    }
    return;
  }

  if (action === 'resize') {
    const [w, h] = Array.isArray(value) ? value : String(value).split('x').map(Number);
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(120);
    return;
  }

  if (action === 'wait') {
    if (target) {
      await page.locator(target).first().waitFor({ state: 'visible', timeout: Number(value) || 5000 });
    } else {
      await page.waitForTimeout(Number(value) || 200);
    }
    return;
  }

  if (action === 'goto') {
    const url = new URL(target || value, opts.baseUrl || page.url()).href;
    await page.goto(url, { waitUntil: 'networkidle', timeout: 30000 }).catch(() =>
      page.goto(url, { waitUntil: 'load', timeout: 30000 })
    );
    // The cold start covers the app and takes the first clicks and keys.
    await page.waitForSelector('[data-testid="cold-start"]', { state: 'detached' });
    await page.evaluate(() => (document.fonts && document.fonts.ready) || null).catch(() => {});
    return;
  }

  throw new Error(`Unknown action: ${action}`);
}

async function runJourney(page, journey, opts = {}) {
  const errors = [];
  const failedRequests = [];
  const onConsole = (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  };
  const onPageError = (err) => errors.push(String(err));
  const onReqFailed = (req) => failedRequests.push(`${req.failure()?.errorText || 'failed'} ${req.url()}`);
  const onResponse = (res) => {
    if (res.status() >= 400) failedRequests.push(`${res.status()} ${res.url()}`);
  };

  page.on('console', onConsole);
  page.on('pageerror', onPageError);
  page.on('requestfailed', onReqFailed);
  page.on('response', onResponse);

  const stepsOut = [];
  let cls = 0;

  try {
    const viewport = opts.viewport || journey.viewport;
    if (Array.isArray(viewport) && viewport.length === 2) {
      await page.setViewportSize({ width: viewport[0], height: viewport[1] });
    }
    const reduced = opts.reducedMotion !== undefined ? opts.reducedMotion : journey.reducedMotion;
    if (reduced !== undefined) {
      await page.emulateMedia({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
    }

    if (journey.route) {
      await installClsObserver(page, true);
      const startUrl = new URL(journey.route, opts.baseUrl || page.url()).href;
      await page.goto(startUrl, { waitUntil: 'networkidle', timeout: 30000 }).catch(() =>
        page.goto(startUrl, { waitUntil: 'load', timeout: 30000 })
      );
      await page.waitForSelector('[data-testid="cold-start"]', { state: 'detached' });
      await page.evaluate(() => (document.fonts && document.fonts.ready) || null).catch(() => {});
      await page.waitForTimeout(opts.settleMs ?? 250);
    } else {
      await installClsObserver(page, false);
    }

    const steps = Array.isArray(journey.steps) ? journey.steps : [];
    const stripDurationMs = opts.stripDurationMs || 600;
    const stripEveryMs = opts.stripEveryMs || 40;
    const fpsWindowMs = opts.fpsWindowMs || 450;

    for (let i = 0; i < steps.length; i += 1) {
      const step = steps[i];
      const t0 = Date.now();
      let actionErr = null;
      let fpsResult = { fps: 0, worstFrameMs: 0 };
      let stripPath = null;
      let expectResults = [];

      try {
        if (step.strip && opts.outDir && opts.browser) {
          const rec = await beginStripRecorder(page, stripEveryMs);
          await startFpsProbe(page);
          await performAction(page, step, opts);
          const pngs = await rec.finish(stripDurationMs);
          fpsResult = await stopFpsProbe(page);
          const prefix = opts.stripPrefix || journey.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
          const outFile = path.join(opts.outDir, `${prefix}-step-${String(i + 1).padStart(2, '0')}.png`);
          stripPath = await makeContactSheet(opts.browser, pngs, outFile);
        } else {
          await startFpsProbe(page);
          await performAction(page, step, opts);
          const remaining = Math.max(80, (step.fpsMs || fpsWindowMs) - (Date.now() - t0));
          await page.waitForTimeout(remaining);
          fpsResult = await stopFpsProbe(page);
        }
      } catch (err) {
        actionErr = err && err.message ? err.message : String(err);
        await stopFpsProbe(page).catch(() => {});
      }

      if (!actionErr && step.expect) {
        expectResults = await checkExpectations(page, step.expect);
      } else if (actionErr) {
        expectResults = [{ check: 'action', target: step.target || step.action, ok: false, detail: actionErr }];
      }

      const ok = !actionErr && expectResults.every((r) => r.ok);
      stepsOut.push({
        i: i + 1,
        action: step.action,
        target: step.target || step.value || null,
        ok,
        expectResults,
        fps: fpsResult.fps,
        worstFrameMs: fpsResult.worstFrameMs,
        stripPath,
        ms: Date.now() - t0
      });
    }

    cls = await page.evaluate(() => Math.round((window.__vetaCls || 0) * 10000) / 10000).catch(() => 0);
  } finally {
    page.off('console', onConsole);
    page.off('pageerror', onPageError);
    page.off('requestfailed', onReqFailed);
    page.off('response', onResponse);
  }

  return {
    name: journey.name,
    steps: stepsOut,
    errors,
    failedRequests,
    cls
  };
}

module.exports = {
  DEFAULT_PLAYWRIGHT,
  getChromiumLaunchOptions,
  runJourney,
  captureStrip,
  measureFps,
  makeContactSheet
};
