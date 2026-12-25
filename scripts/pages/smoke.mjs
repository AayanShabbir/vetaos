// Opens the built site in a headless browser the way GitHub Pages serves it: below its base, with 404.html
// (and status 404) for every path that is not a file. Fails on any failed request, any request that leaves
// the base, any link that leads out of the base or to a missing file, any page error, and any page that does
// not show the right screen. Every folder in web/src/lab is opened too, so a new lab page needs no change here.
//   node scripts/pages/smoke.mjs [base] [picture folder]     after scripts/pages/build.sh with the same base
// Needs a browser once: cd web && npx playwright-core install chromium
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const { chromium } = createRequire(path.join(root, 'web/package.json'))('playwright-core');
const base = process.argv[2] ?? '/vetaos/';
const shots = process.argv[3];
const site = path.join(root, 'web/.artifacts/pages');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.md': 'text/markdown',
};

const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://localhost');
  const send = (status, file) => {
    res.writeHead(status, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  };
  if (!pathname.startsWith(base)) return res.writeHead(404).end();
  let file = path.join(site, decodeURIComponent(pathname.slice(base.length)));
  if (file.startsWith(site) && fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (file.startsWith(site) && fs.existsSync(file)) return send(200, file);
  return send(404, path.join(site, '404.html'));
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;

const domain = (name) => `html[data-domain="${name}"]`;
const lab = path.join(root, 'web/src/lab');
const labPages = fs.readdirSync(lab).filter((name) => fs.existsSync(path.join(lab, name, 'index.tsx')));
const LAB_LIST = 'main > h1:text-is("Lab") + ul';
const PAGES = [
  { name: 'home', path: '', shows: domain('life'), status: 200 },
  { name: 'life', path: 'life', shows: '#panel-life' },
  { name: 'school', path: 'school', shows: '#panel-school' },
  { name: 'money', path: 'money', shows: '#panel-money' },
  { name: 'engine-map', path: 'engine/map', shows: '#panel-orbital' },
  { name: 'engine-overview', path: 'engine/overview', shows: '#panel-overview' },
  { name: 'engine-fleet', path: 'engine/fleet', shows: '#panel-fleet' },
  { name: 'settings-about', path: 'settings?settings=about', shows: '#panel-settings a[href$="THIRD_PARTY.md"]' },
  { name: 'gallery', path: 'gallery', shows: '[data-testid="route-gallery"]' },
  {
    name: 'live-refused', path: 'engine/workspace', shows: '[data-testid="workspace-mode-live"]',
    // Asking for live data must stay in the page, and a click in the app must keep the base.
    async act(page, bad) {
      await page.getByTestId('workspace-mode-live').click();
      await page.getByText('Workspaces unavailable').waitFor({ timeout: 10_000 }).catch(() => bad('live read was not refused'));
    },
  },
  {
    name: 'click-and-back', path: 'life', shows: '#panel-life',
    async act(page, bad) {
      await page.getByRole('button', { name: 'Open School board' }).click();
      await page.locator('#panel-school').waitFor({ timeout: 10_000 }).catch(() => bad('School did not open'));
      if (new URL(page.url()).pathname !== `${base}school`) bad(`wrong address after a click: ${page.url()}`);
      await page.goBack();
      await page.locator('#panel-life').waitFor({ timeout: 10_000 }).catch(() => bad('Back did not work'));
    },
  },
  {
    name: 'lab', path: 'lab', shows: LAB_LIST,
    async act(page, bad) {
      const count = await page.locator(`${LAB_LIST} a`).count();
      if (count !== labPages.length) bad(`the lab lists ${count} pages, web/src/lab has ${labPages.length}`);
    },
  },
  ...labPages.map((name) => ({
    name: `lab-${name}`, path: `lab/${name}`, shows: '#root > :not([aria-busy])',
    async act(page, bad) {
      if (await page.locator(LAB_LIST).count()) bad('the lab list is shown and not the page');
    },
  })),
];

/** A link is only tried when somebody clicks it, so a page without failed requests can still hold a dead one. */
async function checkLinks(page, bad) {
  const links = await page.locator('a[href]').evaluateAll((all) => [...new Set(all.map((a) => a.href))]);
  for (const link of links.filter((url) => new URL(url).origin === origin)) {
    const { pathname } = new URL(link);
    if (!pathname.startsWith(base)) bad(`link out of the base: ${link}`);
    // A path without a file ending is a screen of the app. The router answers it, not the server.
    else if (path.extname(pathname) && !(await fetch(link)).ok) bad(`link to a missing file: ${link}`);
  }
  return links.length;
}
const SIZES = [{ width: 1440, height: 900 }, { width: 3440, height: 1440 }];

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const problems = [];
let total = 0;
for (const viewport of shots ? SIZES : SIZES.slice(0, 1)) {
  for (const target of PAGES) {
    const page = await browser.newPage({ viewport });
    const here = [];
    let requests = 0;
    const address = `${origin}${base}${target.path}`;
    const bad = (text) => here.push(text.replaceAll(origin, ''));
    page.on('request', (request) => {
      if (/^(?:data|blob):/.test(request.url())) return;
      requests += 1;
      if (!request.url().startsWith(origin + base)) bad(`left the base: ${request.url()}`);
    });
    page.on('requestfailed', (request) => bad(`failed: ${request.url()} ${request.failure()?.errorText}`));
    page.on('response', (response) => {
      // The page itself comes as 404.html with status 404: that is how a deep link works on GitHub Pages.
      if (response.status() >= 400 && response.url() !== address) bad(`${response.status()}: ${response.url()}`);
    });
    page.on('pageerror', (error) => bad(`page error: ${error.message}`));
    const answer = await page.goto(address, { waitUntil: 'networkidle' });
    if (answer.status() !== (target.status ?? 404)) bad(`page status ${answer.status()}`);
    await page.locator(target.shows).first().waitFor({ state: 'attached', timeout: 10_000 }).catch(() => bad(`not shown: ${target.shows}`));
    await target.act?.(page, bad).catch((error) => bad(error.message));
    const links = await checkLinks(page, bad);
    await page.waitForTimeout(shots ? 15_000 : 500);
    if (shots) {
      fs.mkdirSync(shots, { recursive: true });
      await page.screenshot({ path: path.join(shots, `p-pages-${target.name}-${viewport.width}.png`) });
    }
    total += requests;
    problems.push(...here.map((text) => `${target.name}: ${text}`));
    console.log(`${here.length ? 'FAIL' : 'ok  '} ${viewport.width} ${base}${target.path} page=${answer.status()} requests=${requests} links=${links} problems=${here.length}`);
    await page.close();
  }
}
await browser.close();
server.close();
for (const text of problems) console.error(text);
console.log(`smoke: ${problems.length ? 'FAILED' : 'ok'}, ${total} requests, ${problems.length} problems`);
process.exit(problems.length ? 1 : 0);
