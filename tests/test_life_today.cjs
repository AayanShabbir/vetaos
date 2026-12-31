'use strict';
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_CORE || require('os').homedir() + '/.hermes/work/figma-cua/node_modules/playwright-core');
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(process.env.BASE_URL || 'http://127.0.0.1:18491/', { waitUntil: 'networkidle' });
    await page.waitForSelector('.life-grid');
    assert.equal(await page.locator('.life-grid').isVisible(), true);
    await page.getByRole('tab', { name: 'Week', exact: true }).click();
    assert.equal(await page.locator('.life-week').isVisible(), true);
    assert.equal(await page.locator('.life-grid').isVisible(), false);
    await page.getByRole('tab', { name: 'Goals', exact: true }).click();
    assert.equal(await page.locator('.life-goals').isVisible(), true);
    await page.getByRole('tab', { name: 'Today', exact: true }).click();
    assert.equal(await page.locator('.life-grid').isVisible(), true);
  } finally { await browser.close(); }
})().catch(err => { console.error(err); process.exitCode = 1; });
