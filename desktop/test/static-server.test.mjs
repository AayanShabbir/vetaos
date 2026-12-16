import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  DESKTOP_CSP,
  startStaticServer,
} from '../src/staticServer.mjs';

const DESKTOP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = path.resolve(DESKTOP_ROOT, '..', 'web', 'dist');

function rawRequest(port, { path: requestPath = '/', method = 'GET', host, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method,
        path: requestPath,
        headers: { Host: host ?? `127.0.0.1:${port}`, ...headers },
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') });
        });
      },
    );
    req.on('error', reject);
    req.end();
  });
}

test('static server applies the D1a C3 policy and exact CSP', async () => {
  assert.ok(fs.existsSync(path.join(DIST_DIR, 'index.html')), 'run npm --prefix web run build before native tests');
  const server = await startStaticServer({ distDir: DIST_DIR });
  try {
    const port = server.port;

    const index = await rawRequest(port, { path: '/' });
    assert.equal(index.status, 200);
    assert.equal(index.headers['content-security-policy'], DESKTOP_CSP);
    assert.ok(index.body.includes('VetaOS'));
    assert.ok(!index.headers['content-security-policy'].includes('connect-src *'));
    assert.ok(index.headers['content-security-policy'].includes("connect-src 'self'"));

    const indexAlias = await rawRequest(port, { path: '/index.html' });
    assert.equal(indexAlias.status, 200);
    assert.equal(indexAlias.headers['content-security-policy'], DESKTOP_CSP);

    const api = await rawRequest(port, { path: '/api/savant/snapshot' });
    assert.equal(api.status, 403);
    assert.equal(api.body, '{"error":"DENIED:privileged-namespace","path":"/api/savant/snapshot"}');
    assert.equal(api.headers['content-security-policy'], DESKTOP_CSP);

    const apiRoot = await rawRequest(port, { path: '/api' });
    assert.equal(apiRoot.status, 403);
    assert.equal(apiRoot.body, '{"error":"DENIED:privileged-namespace","path":"/api"}');

    const missing = await rawRequest(port, { path: '/not-found' });
    assert.equal(missing.status, 404);

    const missingAsset = await rawRequest(port, { path: '/assets/missing.png' });
    assert.equal(missingAsset.status, 404);

    const traversal = await rawRequest(port, { path: '/../etc/passwd' });
    assert.equal(traversal.status, 403);

    const encodedTraversal = await rawRequest(port, { path: '/%2e%2e/etc/passwd' });
    assert.equal(encodedTraversal.status, 403);

    const encodedSlash = await rawRequest(port, { path: '/assets%2f..%2f..%2fetc/passwd' });
    assert.equal(encodedSlash.status, 403);

    const foreignHost = await rawRequest(port, { path: '/', host: 'evil.example' });
    assert.equal(foreignHost.status, 421);

    const wrongPortHost = await rawRequest(port, { path: '/', host: '127.0.0.1:1' });
    assert.equal(wrongPortHost.status, 421);

    const post = await rawRequest(port, { path: '/', method: 'POST' });
    assert.equal(post.status, 405);
    assert.equal(post.headers.allow, 'GET, HEAD');

    const head = await rawRequest(port, { path: '/', method: 'HEAD' });
    assert.equal(head.status, 200);
    assert.equal(head.body, '');
  } finally {
    await server.close();
  }
});

test('closed static server releases its owned loopback listener', async () => {
  const server = await startStaticServer({ distDir: DIST_DIR });
  const origin = new URL(server.origin);
  await server.close();
  await assert.rejects(rawRequest(Number(origin.port), { path: '/' }), /ECONNREFUSED/);
});
