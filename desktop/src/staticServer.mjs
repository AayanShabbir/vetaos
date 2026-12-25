import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

export const DESKTOP_CSP =
  "default-src 'self'; script-src 'self' 'sha256-IUBzTY0PuPvQCOiSdljw8gd9ruFul8SftDLp6uuY2VI='; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
const EXPECTED_SCRIPT_HASH = 'sha256-IUBzTY0PuPvQCOiSdljw8gd9ruFul8SftDLp6uuY2VI=';

const BASE_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': DESKTOP_CSP,
});

const MIME_TYPES = Object.freeze({
  '.bin': 'application/octet-stream',
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
});

function hasControlChar(str) {
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return true;
  }
  return false;
}

function validateImportMapHash(indexBytes) {
  const html = indexBytes.toString('utf8');
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  let count = 0;
  let body = '';
  while ((match = scriptRe.exec(html)) !== null) {
    const attrs = match[1] ?? '';
    if (/\bsrc\s*=/i.test(attrs)) continue;
    if (!/\btype\s*=\s*(?:"importmap"|'importmap'|importmap\b)/i.test(attrs)) {
      throw new Error('Unexpected inline script without src in built index.html');
    }
    count += 1;
    body = match[2] ?? '';
  }
  if (count !== 1) throw new Error(`Expected exactly 1 importmap in built index.html, found ${count}`);
  JSON.parse(body);
  const hash = crypto.createHash('sha256').update(body, 'utf8').digest('base64');
  if (`sha256-${hash}` !== EXPECTED_SCRIPT_HASH) {
    throw new Error('Built index.html importmap hash does not match the frozen D1a CSP');
  }
}

function validateBuildRoot(distDir) {
  const resolved = path.resolve(distDir);
  const stat = fs.statSync(resolved);
  if (!stat.isDirectory()) throw new Error(`Build directory is not a directory: ${resolved}`);
  const realDistDir = fs.realpathSync(resolved);
  const indexPath = path.join(realDistDir, 'index.html');
  const indexStat = fs.lstatSync(indexPath);
  if (indexStat.isSymbolicLink() || !indexStat.isFile()) {
    throw new Error('Built index.html must be a regular non-symlink file');
  }
  validateImportMapHash(fs.readFileSync(indexPath));
  return { realDistDir, indexPath };
}

function validateRequestTarget(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.startsWith('/') || rawUrl.startsWith('//')) {
    return { ok: false, status: 400, message: 'Invalid request target' };
  }
  if (rawUrl.includes('#') || rawUrl.includes('\\') || hasControlChar(rawUrl)) {
    return { ok: false, status: 400, message: 'Malformed request target' };
  }
  const qIdx = rawUrl.indexOf('?');
  const rawPath = qIdx >= 0 ? rawUrl.slice(0, qIdx) : rawUrl;
  if (/%00/i.test(rawPath)) return { ok: false, status: 400, message: 'Malformed encoding' };
  if (/%2f|%5c/i.test(rawPath)) return { ok: false, status: 403, message: 'Forbidden encoded separator' };

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    return { ok: false, status: 400, message: 'Malformed percent-encoding' };
  }
  if (/%[0-9a-f]{2}/i.test(decodedPath)) {
    return { ok: false, status: 403, message: 'Double-encoded target forbidden' };
  }
  if (hasControlChar(decodedPath)) return { ok: false, status: 400, message: 'Control characters forbidden' };
  if (decodedPath.includes('\\')) return { ok: false, status: 403, message: 'Backslash forbidden' };

  if (decodedPath !== '/') {
    const trimmed = decodedPath.endsWith('/') ? decodedPath.slice(1, -1) : decodedPath.slice(1);
    const segments = trimmed.length === 0 ? [] : trimmed.split('/');
    for (const segment of segments) {
      if (segment === '' || segment === '.' || segment === '..' || segment.startsWith('.')) {
        return { ok: false, status: 403, message: 'Forbidden path segment' };
      }
    }
  }
  return { ok: true, rawPath, decodedPath };
}

function parseAcceptedHost(rawHeaders, actualPort) {
  let hostValue = null;
  let hostCount = 0;
  for (let i = 0; i < rawHeaders.length; i += 2) {
    if (String(rawHeaders[i]).toLowerCase() === 'host') {
      hostCount += 1;
      hostValue = String(rawHeaders[i + 1]);
    }
  }
  if (hostCount !== 1 || typeof hostValue !== 'string') return null;
  const match = hostValue.match(/^(127\.0\.0\.1|localhost)(?::([0-9]+))?$/i);
  if (!match) return null;
  if (match[2] === undefined) {
    if (actualPort !== 80) return null;
  } else if (Number.parseInt(match[2], 10) !== actualPort) {
    return null;
  }
  return hostValue.toLowerCase();
}

function resolveSafeRegularFile(realDistDir, relSegments) {
  let current = realDistDir;
  for (let i = 0; i < relSegments.length; i++) {
    current = path.join(current, relSegments[i]);
    let stat;
    try {
      stat = fs.lstatSync(current);
    } catch {
      return { status: 404 };
    }
    if (stat.isSymbolicLink()) return { status: 403 };
    const isLast = i === relSegments.length - 1;
    if (isLast) {
      if (!stat.isFile()) return { status: 404 };
    } else if (!stat.isDirectory()) {
      return { status: 404 };
    }
  }
  const realFile = fs.realpathSync(current);
  if (!realFile.startsWith(realDistDir + path.sep)) return { status: 403 };
  return { status: 200, filePath: realFile };
}

function sendJson(res, method, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    ...BASE_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(Buffer.byteLength(body)),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(method === 'HEAD' ? undefined : body);
}

export function createStaticServer({ distDir }) {
  const { realDistDir, indexPath } = validateBuildRoot(distDir);

  const server = http.createServer((req, res) => {
    const method = req.method ?? 'GET';
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : 0;

    if (!parseAcceptedHost(req.rawHeaders, actualPort)) {
      sendJson(res, method, 421, { status: 'error', error: 'Misdirected request' });
      return;
    }
    if (method !== 'GET' && method !== 'HEAD') {
      sendJson(res, method, 405, { status: 'error', error: 'Method not allowed' }, { Allow: 'GET, HEAD' });
      return;
    }

    const target = validateRequestTarget(req.url);
    if (!target.ok) {
      sendJson(res, method, target.status, { status: 'error', error: target.message });
      return;
    }
    const { rawPath, decodedPath } = target;

    if (rawPath === '/api' || rawPath.startsWith('/api/') || decodedPath === '/api' || decodedPath.startsWith('/api/')) {
      sendJson(res, method, 403, { error: 'DENIED:privileged-namespace', path: rawPath });
      return;
    }

    if (decodedPath === '/' || decodedPath === '/index.html') {
      const indexBytes = fs.readFileSync(indexPath);
      res.writeHead(200, {
        ...BASE_HEADERS,
        'Content-Type': MIME_TYPES['.html'],
        'Content-Length': String(indexBytes.length),
        'Cache-Control': 'no-cache',
      });
      res.end(method === 'HEAD' ? undefined : indexBytes);
      return;
    }

    if (decodedPath.endsWith('/')) {
      sendJson(res, method, 404, { status: 'error', error: 'Not found' });
      return;
    }
    const ext = path.extname(decodedPath).toLowerCase();
    if (!ext || !Object.prototype.hasOwnProperty.call(MIME_TYPES, ext)) {
      sendJson(res, method, 404, { status: 'error', error: 'Not found' });
      return;
    }
    const resolved = resolveSafeRegularFile(realDistDir, decodedPath.slice(1).split('/'));
    if (resolved.status !== 200) {
      sendJson(res, method, resolved.status, {
        status: 'error',
        error: resolved.status === 403 ? 'Forbidden' : 'Not found',
      });
      return;
    }
    const fileBytes = fs.readFileSync(resolved.filePath);
    res.writeHead(200, {
      ...BASE_HEADERS,
      'Content-Type': MIME_TYPES[ext],
      'Content-Length': String(fileBytes.length),
      'Cache-Control': 'no-cache',
    });
    res.end(method === 'HEAD' ? undefined : fileBytes);
  });

  return server;
}

export async function startStaticServer({ distDir }) {
  const server = createStaticServer({ distDir });
  await new Promise((resolve, reject) => {
    const onError = (err) => {
      server.off('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      server.off('error', onError);
      resolve();
    };
    server.once('error', onError);
    server.once('listening', onListening);
    server.listen(0, '127.0.0.1');
  });
  const address = server.address();
  const port = address.port;
  let closed = false;
  return {
    server,
    port,
    origin: `http://127.0.0.1:${port}`,
    close: async () => {
      if (closed) return;
      closed = true;
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
