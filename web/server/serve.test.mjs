// @vitest-environment node
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createVetaServer } from './serve.mjs';

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));
const SERVE_MJS_PATH = path.join(SERVER_DIR, 'serve.mjs');

const IMPORT_MAP_BODY = '\n      {"imports":{"three":"/vendor/three.module.min.js"}}\n    ';
const EXPECTED_CSP_HASH = `sha256-${crypto
  .createHash('sha256')
  .update(IMPORT_MAP_BODY, 'utf8')
  .digest('base64')}`;

const FIXTURE_INDEX_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>VetaOS Fixture Sentinel</title>
    <script type="importmap">${IMPORT_MAP_BODY}</script>
  </head>
  <body>
    <div id="root" data-sentinel="vetaos-r6-fixture"></div>
    <script type="module" src="/assets/index-fixture.js"></script>
  </body>
</html>
`;

function rawHttpRequest(port, rawRequest, host = '127.0.0.1') {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port }, () => {
      socket.write(rawRequest);
    });
    const chunks = [];
    socket.on('data', (chunk) => chunks.push(chunk));
    socket.on('end', () => {
      const raw = Buffer.concat(chunks);
      const sep = raw.indexOf('\r\n\r\n');
      if (sep === -1) {
        resolve({ status: 0, headersRaw: raw.toString('utf8'), headers: {}, body: Buffer.alloc(0) });
        return;
      }
      const headStr = raw.subarray(0, sep).toString('utf8');
      const body = raw.subarray(sep + 4);
      const lines = headStr.split('\r\n');
      const statusLine = lines[0] ?? '';
      const statusMatch = statusLine.match(/^HTTP\/\d\.\d\s+(\d{3})/);
      const status = statusMatch ? Number(statusMatch[1]) : 0;
      const headers = {};
      for (const line of lines.slice(1)) {
        const colon = line.indexOf(':');
        if (colon > 0) {
          const k = line.slice(0, colon).trim().toLowerCase();
          const v = line.slice(colon + 1).trim();
          headers[k] = v;
        }
      }
      resolve({ status, headersRaw: headStr, headers, body });
    });
    socket.on('error', reject);
  });
}

function httpGet(port, reqPath, { method = 'GET', headers = {}, host = '127.0.0.1' } = {}) {
  const merged = { Host: `127.0.0.1:${port}`, Connection: 'close', ...headers };
  let req = `${method} ${reqPath} HTTP/1.1\r\n`;
  for (const [k, v] of Object.entries(merged)) {
    if (v !== undefined) req += `${k}: ${v}\r\n`;
  }
  req += '\r\n';
  return rawHttpRequest(port, req, host);
}

describe('web/server/serve.mjs production host', () => {
  let tmpRoot;
  let distDir;
  let outsideDir;
  let upstreamServer;
  let upstreamPort;
  let upstreamRequests = [];
  let vetaServer;
  let vetaPort;

  beforeAll(async () => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'veta-serve-test-'));
    distDir = path.join(tmpRoot, 'dist');
    outsideDir = path.join(tmpRoot, 'outside');
    fs.mkdirSync(distDir, { recursive: true });
    fs.mkdirSync(outsideDir, { recursive: true });

    // Private sibling file outside distDir
    fs.writeFileSync(path.join(tmpRoot, 'secret.txt'), 'TOP_SECRET_SIBLING', 'utf8');
    fs.writeFileSync(path.join(outsideDir, 'leak.js'), 'console.log("LEAK");', 'utf8');

    // Built index.html
    fs.writeFileSync(path.join(distDir, 'index.html'), FIXTURE_INDEX_HTML, 'utf8');

    // Representative MIME files
    fs.mkdirSync(path.join(distDir, 'assets', 'pictures'), { recursive: true });
    fs.mkdirSync(path.join(distDir, 'assets', 'wallpapers'), { recursive: true });
    fs.mkdirSync(path.join(distDir, 'js'), { recursive: true });
    fs.mkdirSync(path.join(distDir, 'vendor'), { recursive: true });
    fs.mkdirSync(path.join(distDir, 'LICENSES'), { recursive: true });

    fs.writeFileSync(path.join(distDir, 'assets', 'index-fixture.js'), 'console.log("app");', 'utf8');
    fs.writeFileSync(path.join(distDir, 'assets', 'mod.mjs'), 'export const x = 1;', 'utf8');
    fs.writeFileSync(path.join(distDir, 'assets', 'app.css'), 'body{color:#fff}', 'utf8');
    fs.writeFileSync(path.join(distDir, 'assets', 'icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>', 'utf8');
    fs.writeFileSync(path.join(distDir, 'assets', 'img.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]));
    fs.writeFileSync(path.join(distDir, 'assets', 'pictures', 'a.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x01]));
    fs.writeFileSync(path.join(distDir, 'assets', 'pictures', 'b.jpeg'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x02]));
    fs.writeFileSync(path.join(distDir, 'assets', 'wallpapers', 'tahoe.webp'), Buffer.from('RIFF\x00\x00\x00\x00WEBP'));
    fs.writeFileSync(path.join(distDir, 'assets', 'font.woff'), Buffer.from('wOFF'));
    fs.writeFileSync(path.join(distDir, 'assets', 'font.woff2'), Buffer.from('wOF2'));
    fs.writeFileSync(path.join(distDir, 'assets', 'data.json'), '{"ok":true}', 'utf8');
    fs.writeFileSync(path.join(distDir, 'LICENSES', 'NOTICE.txt'), 'MIT License', 'utf8');
    fs.writeFileSync(path.join(distDir, 'LICENSES', 'README.md'), '# Licenses', 'utf8');
    fs.writeFileSync(path.join(distDir, 'js', 'earth.js'), 'export function initEarth(){}', 'utf8');
    fs.writeFileSync(path.join(distDir, 'vendor', 'three.module.min.js'), 'export const THREE = 1;', 'utf8');
    fs.writeFileSync(path.join(distDir, 'assets', '.hidden.js'), 'secret()', 'utf8');
    fs.writeFileSync(path.join(distDir, 'assets', 'bad.map'), '{"mappings":""}', 'utf8');

    // Symlink file & symlink directory pointing outside distDir
    fs.symlinkSync(path.join(tmpRoot, 'secret.txt'), path.join(distDir, 'assets', 'symfile.txt'));
    fs.symlinkSync(outsideDir, path.join(distDir, 'assets', 'symdir'));

    // Mock upstream API server
    upstreamServer = http.createServer((req, res) => {
      upstreamRequests.push({
        method: req.method,
        url: req.url,
        headers: { ...req.headers },
      });
      if (req.url?.startsWith('/api/health')) {
        const body = JSON.stringify({ status: 'ok', read_only: true, query: req.url });
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': Buffer.byteLength(body),
          Vary: 'Origin',
        });
        if (req.method === 'HEAD') return res.end();
        return res.end(body);
      }
      if (req.url === '/api/slow') {
        setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end('{"slow":true}');
          }
        }, 400);
        return;
      }
      if (req.url === '/api/savant/snapshot') {
        const body = JSON.stringify({ status: 'error', error: 'Savant unavailable' });
        res.writeHead(503, {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        });
        return res.end(body);
      }
      const body = JSON.stringify({ status: 'error', error: 'Not found' });
      res.writeHead(404, {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body),
      });
      return res.end(body);
    });
    await new Promise((resolve) => upstreamServer.listen(0, '127.0.0.1', resolve));
    upstreamPort = upstreamServer.address().port;

    vetaServer = await createVetaServer({ distDir, upstreamPort, upstreamTimeoutMs: 150 });
    await new Promise((resolve) => vetaServer.listen(0, '127.0.0.1', resolve));
    vetaPort = vetaServer.address().port;
  });

  afterAll(async () => {
    await new Promise((resolve) => (vetaServer ? vetaServer.close(resolve) : resolve()));
    await new Promise((resolve) => (upstreamServer ? upstreamServer.close(resolve) : resolve()));
    if (tmpRoot) fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  beforeEach(() => {
    upstreamRequests = [];
  });

  it('serves_built_index_and_clean_routes', async () => {
    const routes = [
      '/',
      '/index.html',
      '/life',
      '/school',
      '/fitness',
      '/money',
      '/knowledge',
      '/settings',
      '/engine',
      '/engine/map',
      '/engine/map/',
      '/engine/pipelines',
      '/engine/fleet',
      '/engine/overview',
      '/engine/system',
      '/engine/workspaces',
      '/gallery',
      '/?tab=vault',
      '/not-a-real-route',
    ];
    for (const r of routes) {
      const res = await httpGet(vetaPort, r);
      expect(res.status, `GET ${r}`).toBe(200);
      expect(res.headers['content-type']).toBe('text/html; charset=utf-8');
      expect(res.headers['cache-control']).toBe('no-cache');
      expect(res.headers.location).toBeUndefined();
      expect(res.body.toString('utf8')).toBe(FIXTURE_INDEX_HTML);
    }

    const headRes = await httpGet(vetaPort, '/engine/workspaces', { method: 'HEAD' });
    expect(headRes.status).toBe(200);
    expect(headRes.headers['content-type']).toBe('text/html; charset=utf-8');
    expect(Number(headRes.headers['content-length'])).toBe(Buffer.byteLength(FIXTURE_INDEX_HTML));
    expect(headRes.body.length).toBe(0);
  });

  it('serves_real_mime_not_html_for_assets', async () => {
    const cases = [
      ['/assets/index-fixture.js', 'application/javascript; charset=utf-8', 'console.log("app");'],
      ['/assets/mod.mjs', 'application/javascript; charset=utf-8', 'export const x = 1;'],
      ['/assets/app.css', 'text/css; charset=utf-8', 'body{color:#fff}'],
      ['/assets/icon.svg', 'image/svg+xml', '<svg'],
      ['/assets/img.png', 'image/png', null],
      ['/assets/pictures/a.jpg', 'image/jpeg', null],
      ['/assets/pictures/b.jpeg', 'image/jpeg', null],
      ['/assets/wallpapers/tahoe.webp', 'image/webp', 'RIFF'],
      ['/assets/font.woff', 'font/woff', 'wOFF'],
      ['/assets/font.woff2', 'font/woff2', 'wOF2'],
      ['/assets/data.json', 'application/json; charset=utf-8', '{"ok":true}'],
      ['/LICENSES/NOTICE.txt', 'text/plain; charset=utf-8', 'MIT License'],
      ['/LICENSES/README.md', 'text/plain; charset=utf-8', '# Licenses'],
      ['/vendor/three.module.min.js', 'application/javascript; charset=utf-8', 'export const THREE = 1;'],
    ];
    for (const [p, mime, textPrefix] of cases) {
      const res = await httpGet(vetaPort, p);
      expect(res.status, p).toBe(200);
      expect(res.headers['content-type'], p).toBe(mime);
      expect(res.headers['cache-control']).toBe('no-cache');
      if (textPrefix) {
        expect(res.body.toString('utf8').startsWith(textPrefix)).toBe(true);
      }
    }

    const notFoundPaths = [
      '/assets/missing.js',
      '/assets/bad.map',
      '/gallery.html',
      '/styles/engine.css',
      '/server.py',
      '/tests/test_gallery.py',
      '/web/index.html',
      '/evidence/foo',
      '/assets/',
      '/assets',
    ];
    for (const p of notFoundPaths) {
      const res = await httpGet(vetaPort, p);
      expect(res.status, `404 ${p}`).toBe(404);
      expect(res.headers['content-type']).toContain('application/json');
      expect(res.body.toString('utf8')).not.toContain('<!doctype html>');
    }
  });

  it('rewrites_only_the_protected_script_and_no_picture', async () => {
    const directJs = await httpGet(vetaPort, '/js/earth.js');
    const engineJs = await httpGet(vetaPort, '/engine/map/js/earth.js');
    expect(engineJs.status).toBe(200);
    expect(engineJs.headers['content-type']).toBe('application/javascript; charset=utf-8');
    expect(engineJs.body.equals(directJs.body)).toBe(true);

    fs.mkdirSync(path.join(distDir, 'assets', 'earth'), { recursive: true });
    fs.writeFileSync(path.join(distDir, 'assets', 'earth', 'old.jpg'), Buffer.from([0xff, 0xd8]));
    expect((await httpGet(vetaPort, '/assets/earth/old.jpg')).status).toBe(200);
    expect((await httpGet(vetaPort, '/engine/map/assets/earth/old.jpg')).status).toBe(404);
  });

  it('denies_unsafe_static_targets_before_routing', async () => {
    const cases = [
      ['/../secret.txt', [403]],
      ['/assets/../secret.txt', [403]],
      ['/assets/./index-fixture.js', [403]],
      ['/assets/.hidden.js', [403]],
      ['/assets/%2e%2e/secret.txt', [403]],
      ['/assets/pictures%2f..%2fsecret.txt', [403]],
      ['/assets/%252e%252e/secret.txt', [403]],
      ['/assets/%zz', [400]],
      ['/assets/a%00b.js', [400, 403]],
      ['/assets\\index-fixture.js', [400, 403]],
      ['http://127.0.0.1/assets/index-fixture.js', [400]],
      ['/assets/index-fixture.js#frag', [400]],
      ['/assets/symfile.txt', [403, 404]],
      ['/assets/symdir/leak.js', [403, 404]],
      ['/engine/map/assets/pictures/../../secret.txt', [403]],
      ['/engine/map/assets/pictures/%2e%2e/secret.txt', [403]],
    ];
    for (const [target, allowed] of cases) {
      const res = await httpGet(vetaPort, target);
      expect(allowed, `target=${target} got ${res.status}`).toContain(res.status);
      const bodyStr = res.body.toString('utf8');
      expect(bodyStr).not.toContain('TOP_SECRET_SIBLING');
      expect(bodyStr).not.toContain('LEAK');
      expect(bodyStr).not.toContain('vetaos-r6-fixture');
    }
  });

  it('denies_wrong_host_origin_and_methods', async () => {
    // Missing Host
    const noHost = await rawHttpRequest(vetaPort, 'GET / HTTP/1.1\r\nConnection: close\r\n\r\n');
    expect([400, 403]).toContain(noHost.status);

    // Duplicate Host
    const dupHost = await rawHttpRequest(
      vetaPort,
      `GET / HTTP/1.1\r\nHost: 127.0.0.1:${vetaPort}\r\nHost: localhost:${vetaPort}\r\nConnection: close\r\n\r\n`,
    );
    expect([400, 403]).toContain(dupHost.status);

    // Wrong port / non-loopback Host
    expect((await httpGet(vetaPort, '/', { headers: { Host: '127.0.0.1:9999' } })).status).toBe(403);
    expect((await httpGet(vetaPort, '/', { headers: { Host: `evil.com:${vetaPort}` } })).status).toBe(403);
    expect((await httpGet(vetaPort, '/', { headers: { Host: `LOCALHOST:${vetaPort}` } })).status).toBe(200);

    // Foreign / opaque / duplicate Origin on API denied before upstream
    const foreign = await httpGet(vetaPort, '/api/health', {
      headers: { Origin: `http://evil.com:${vetaPort}` },
    });
    expect(foreign.status).toBe(403);
    const opaque = await httpGet(vetaPort, '/api/health', { headers: { Origin: 'null' } });
    expect(opaque.status).toBe(403);
    const dupOrigin = await rawHttpRequest(
      vetaPort,
      `GET /api/health HTTP/1.1\r\nHost: 127.0.0.1:${vetaPort}\r\nOrigin: http://127.0.0.1:${vetaPort}\r\nOrigin: http://127.0.0.1:${vetaPort}\r\nConnection: close\r\n\r\n`,
    );
    expect(dupOrigin.status).toBe(403);
    expect(upstreamRequests.length).toBe(0);

    // Unsupported methods -> 405 Allow: GET, HEAD
    for (const m of ['POST', 'PUT', 'DELETE']) {
      const sRes = await httpGet(vetaPort, '/', { method: m });
      expect(sRes.status).toBe(405);
      expect(sRes.headers.allow).toBe('GET, HEAD');
      const aRes = await httpGet(vetaPort, '/api/health', { method: m });
      expect(aRes.status).toBe(405);
      expect(aRes.headers.allow).toBe('GET, HEAD');
    }
    expect(upstreamRequests.length).toBe(0);
  });

  it('proxies_api_with_normalized_authority', async () => {
    const res = await httpGet(vetaPort, '/api/health?q=abc', {
      headers: {
        Origin: `http://127.0.0.1:${vetaPort}`,
        Cookie: 'session=secret',
        Authorization: 'Bearer secret',
        'X-Forwarded-For': '1.2.3.4',
      },
    });
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
    const parsed = JSON.parse(res.body.toString('utf8'));
    expect(parsed.status).toBe('ok');
    expect(parsed.query).toBe('/api/health?q=abc');
    expect(upstreamRequests.length).toBe(1);
    expect(upstreamRequests[0].headers.host).toBe(`127.0.0.1:${upstreamPort}`);
    expect(upstreamRequests[0].headers.origin).toBe(`http://127.0.0.1:${upstreamPort}`);
    expect(upstreamRequests[0].headers.cookie).toBeUndefined();
    expect(upstreamRequests[0].headers.authorization).toBeUndefined();
    expect(upstreamRequests[0].headers['x-forwarded-for']).toBeUndefined();

    // Absent Origin stays absent
    await httpGet(vetaPort, '/api/health');
    expect(upstreamRequests[1].headers.origin).toBeUndefined();

    // HEAD keeps content-length, empty body
    const headRes = await httpGet(vetaPort, '/api/health', { method: 'HEAD' });
    expect(headRes.status).toBe(200);
    expect(Number(headRes.headers['content-length'])).toBeGreaterThan(0);
    expect(headRes.body.length).toBe(0);

    // /api 404 and /api/savant/snapshot 503 preserved; /apix not proxied
    expect((await httpGet(vetaPort, '/api')).status).toBe(404);
    expect((await httpGet(vetaPort, '/api/savant/snapshot')).status).toBe(503);
    const apix = await httpGet(vetaPort, '/apix');
    expect(apix.status).toBe(200);
    expect(apix.body.toString('utf8')).toBe(FIXTURE_INDEX_HTML);

    // Upstream timeout -> 504
    const slowRes = await httpGet(vetaPort, '/api/slow');
    expect(slowRes.status).toBe(504);

    // Upstream connection refused -> 502
    const closedPortServer = await createVetaServer({ distDir, upstreamPort: 1 });
    await new Promise((r) => closedPortServer.listen(0, '127.0.0.1', r));
    const badRes = await httpGet(closedPortServer.address().port, '/api/health');
    expect(badRes.status).toBe(502);
    await new Promise((r) => closedPortServer.close(r));
  });

  it('validates_startup_headers_and_shuts_down', async () => {
    const res = await httpGet(vetaPort, '/');
    expect(res.status).toBe(200);
    const csp = res.headers['content-security-policy'];
    expect(csp).toContain(`'${EXPECTED_CSP_HASH}'`);
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');

    // Missing build fails
    await expect(createVetaServer({ distDir: path.join(tmpRoot, 'nope'), upstreamPort })).rejects.toThrow();

    // CLI subprocess with sibling dist fixture tests: invalid host/port + SIGTERM clean exit
    const subRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'veta-cli-sub-'));
    try {
      const subServerDir = path.join(subRoot, 'server');
      const subDistDir = path.join(subRoot, 'dist');
      fs.mkdirSync(subServerDir, { recursive: true });
      fs.mkdirSync(subDistDir, { recursive: true });
      fs.copyFileSync(SERVE_MJS_PATH, path.join(subServerDir, 'serve.mjs'));
      fs.writeFileSync(path.join(subDistDir, 'index.html'), FIXTURE_INDEX_HTML, 'utf8');

      const badPortExit = await new Promise((resolve) => {
        const child = spawn(process.execPath, [path.join(subServerDir, 'serve.mjs')], {
          env: { ...process.env, VETA_WEB_PORT: '8474' },
        });
        child.on('exit', (code) => resolve(code));
      });
      expect(badPortExit).not.toBe(0);

      // Start CLI on ephemeral-like free port and verify SIGTERM exits 0
      const probe = net.createServer();
      await new Promise((r) => probe.listen(0, '127.0.0.1', r));
      const freePort = probe.address().port;
      await new Promise((r) => probe.close(r));

      const sigExit = await new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [path.join(subServerDir, 'serve.mjs')], {
          env: { ...process.env, VETA_WEB_HOST: '127.0.0.1', VETA_WEB_PORT: String(freePort) },
        });
        let out = '';
        child.stdout.on('data', (d) => {
          out += d.toString('utf8');
          if (out.includes('listening')) {
            child.kill('SIGTERM');
          }
        });
        child.on('error', reject);
        child.on('exit', (code) => resolve(code));
      });
      expect(sigExit).toBe(0);
    } finally {
      fs.rmSync(subRoot, { recursive: true, force: true });
    }
  });
});
