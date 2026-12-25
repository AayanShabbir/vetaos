import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_PORT = 4173;
const DEFAULT_UPSTREAM_PORT = 8474;
const DEFAULT_UPSTREAM_TIMEOUT_MS = 12_000;
const SHUTDOWN_DRAIN_MS = 5_000;

const MIME_TYPES = Object.freeze({
  '.bin': 'application/octet-stream',
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
});

const STATIC_NAMESPACES = ['/assets/', '/js/', '/vendor/', '/LICENSES/'];
const BARE_NAMESPACES = new Set(['/assets', '/js', '/vendor', '/LICENSES']);
const RESERVED_PREFIXES = ['/tests', '/web', '/evidence', '/styles'];

const BASE_SECURITY_HEADERS = Object.freeze({
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
});

function parseImportMapCsp(htmlBuffer) {
  const html = htmlBuffer.toString('utf8');
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let importMapCount = 0;
  let importMapBody = '';

  let match;
  while ((match = scriptRe.exec(html)) !== null) {
    const attrs = match[1] ?? '';
    const body = match[2] ?? '';
    const hasSrc = /\bsrc\s*=/i.test(attrs);
    if (hasSrc) continue;

    const isImportMap = /\btype\s*=\s*(?:"importmap"|'importmap'|importmap\b)/i.test(attrs);
    if (!isImportMap) {
      throw new Error('Unexpected inline <script> without src in built index.html');
    }
    importMapCount += 1;
    importMapBody = body;
  }

  if (importMapCount !== 1) {
    throw new Error(`Expected exactly 1 inline importmap in built index.html, found ${importMapCount}`);
  }

  JSON.parse(importMapBody);
  const hash = crypto.createHash('sha256').update(importMapBody, 'utf8').digest('base64');
  return [
    "default-src 'self'",
    `script-src 'self' 'sha256-${hash}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
  ].join('; ');
}

function validateBuildRoot(distDir) {
  const resolved = path.resolve(distDir);
  const st = fs.statSync(resolved);
  if (!st.isDirectory()) {
    throw new Error(`Build directory is not a directory: ${resolved}`);
  }
  const realDistDir = fs.realpathSync(resolved);
  const indexPath = path.join(realDistDir, 'index.html');
  const idxStat = fs.lstatSync(indexPath);
  if (idxStat.isSymbolicLink() || !idxStat.isFile()) {
    throw new Error(`Built index.html must be a regular non-symlink file: ${indexPath}`);
  }
  const indexBytes = fs.readFileSync(indexPath);
  const cspHeader = parseImportMapCsp(indexBytes);
  return { realDistDir, indexPath, cspHeader };
}

function validateBindHost(rawHost) {
  const host = rawHost ?? DEFAULT_HOST;
  if (host === '127.0.0.1' || host === '::1') return host;
  if (host === 'localhost') return '127.0.0.1';
  throw new Error(`Invalid VETA_WEB_HOST "${host}": must be 127.0.0.1, ::1, or localhost`);
}

function validateBindPort(rawPort) {
  if (rawPort === undefined || rawPort === '') return DEFAULT_PORT;
  if (!/^[0-9]+$/.test(rawPort)) {
    throw new Error(`Invalid VETA_WEB_PORT "${rawPort}": must contain ASCII digits only`);
  }
  const port = Number.parseInt(rawPort, 10);
  if (port < 1 || port > 65535) {
    throw new Error(`Invalid VETA_WEB_PORT "${rawPort}": must be in 1..65535`);
  }
  if (port === DEFAULT_UPSTREAM_PORT) {
    throw new Error(`Invalid VETA_WEB_PORT "${rawPort}": port 8474 is reserved for Python bridge`);
  }
  return port;
}

function getRawHeaders(rawHeaders, lowerName) {
  const out = [];
  for (let i = 0; i < rawHeaders.length; i += 2) {
    if (String(rawHeaders[i]).toLowerCase() === lowerName) {
      out.push(String(rawHeaders[i + 1]));
    }
  }
  return out;
}

function parseAcceptedHost(rawHeaders, actualPort) {
  const hosts = getRawHeaders(rawHeaders, 'host');
  if (hosts.length !== 1) return null;
  const val = hosts[0];
  const m = val.match(/^(127\.0\.0\.1|localhost|\[::1\])(?::([0-9]+))?$/i);
  if (!m) return null;
  const hostname = m[1].toLowerCase();
  const portPart = m[2];
  if (portPart !== undefined) {
    if (Number.parseInt(portPart, 10) !== actualPort) return null;
  } else if (actualPort !== 80) {
    return null;
  }
  return { rawLower: val.toLowerCase(), hostname };
}

function isOriginAllowed(rawHeaders, acceptedHost, actualPort) {
  const origins = getRawHeaders(rawHeaders, 'origin');
  if (origins.length === 0) return true;
  if (origins.length > 1) return false;
  const val = origins[0].toLowerCase();
  if (val === `http://${acceptedHost.rawLower}`) return true;
  if (actualPort === 80) {
    if (val === `http://${acceptedHost.hostname}` || val === `http://${acceptedHost.hostname}:80`) {
      return true;
    }
  }
  return false;
}

function sendJsonError(res, method, status, message, extraHeaders = {}) {
  const body = JSON.stringify({ status: 'error', error: message });
  const headers = {
    ...BASE_SECURITY_HEADERS,
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': String(Buffer.byteLength(body)),
    'Cache-Control': 'no-store',
    ...extraHeaders,
  };
  res.writeHead(status, headers);
  if (method === 'HEAD') {
    res.end();
  } else {
    res.end(body);
  }
}

function hasControlChar(str) {
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return true;
  }
  return false;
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
  const rawQuery = qIdx >= 0 ? rawUrl.slice(qIdx) : '';

  if (/%00/i.test(rawPath)) {
    return { ok: false, status: 400, message: 'Malformed encoding' };
  }
  if (/%2f|%5c/i.test(rawPath)) {
    return { ok: false, status: 403, message: 'Forbidden encoded separator' };
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(rawPath);
  } catch {
    return { ok: false, status: 400, message: 'Malformed percent-encoding' };
  }

  if (/%[0-9a-f]{2}/i.test(decodedPath)) {
    return { ok: false, status: 403, message: 'Double-encoded target forbidden' };
  }
  if (hasControlChar(decodedPath)) {
    return { ok: false, status: 400, message: 'Control characters forbidden' };
  }
  if (decodedPath.includes('\\')) {
    return { ok: false, status: 403, message: 'Backslash forbidden' };
  }

  if (decodedPath !== '/') {
    const trimmed = decodedPath.endsWith('/') ? decodedPath.slice(1, -1) : decodedPath.slice(1);
    const segments = trimmed.length === 0 ? [] : trimmed.split('/');
    for (const seg of segments) {
      if (seg === '' || seg === '.' || seg === '..' || seg.startsWith('.')) {
        return { ok: false, status: 403, message: 'Forbidden path segment' };
      }
    }
  }

  return { ok: true, rawPath, rawQuery, decodedPath };
}

function resolveSafeRegularFile(realDistDir, relSegments) {
  let current = realDistDir;
  for (let i = 0; i < relSegments.length; i++) {
    current = path.join(current, relSegments[i]);
    let st;
    try {
      st = fs.lstatSync(current);
    } catch {
      return { status: 404 };
    }
    if (st.isSymbolicLink()) {
      return { status: 403 };
    }
    const isLast = i === relSegments.length - 1;
    if (isLast) {
      if (!st.isFile()) return { status: 404 };
    } else if (!st.isDirectory()) {
      return { status: 404 };
    }
  }
  const realFile = fs.realpathSync(current);
  if (!realFile.startsWith(realDistDir + path.sep)) {
    return { status: 403 };
  }
  return { status: 200, filePath: realFile };
}

export async function createVetaServer({
  distDir = fileURLToPath(new URL('../dist', import.meta.url)),
  upstreamPort = DEFAULT_UPSTREAM_PORT,
  upstreamTimeoutMs = DEFAULT_UPSTREAM_TIMEOUT_MS,
} = {}) {
  const { realDistDir, indexPath, cspHeader } = validateBuildRoot(distDir);

  const server = http.createServer((req, res) => {
    const method = req.method ?? 'GET';
    const address = server.address();
    const actualPort = typeof address === 'object' && address ? address.port : DEFAULT_PORT;

    const acceptedHost = parseAcceptedHost(req.rawHeaders, actualPort);
    if (!acceptedHost) {
      sendJsonError(res, method, 403, 'Forbidden host');
      return;
    }

    const target = validateRequestTarget(req.url);
    if (!target.ok) {
      sendJsonError(res, method, target.status, target.message);
      return;
    }

    const { rawPath, rawQuery, decodedPath } = target;
    const isRawApi = rawPath === '/api' || rawPath.startsWith('/api/');
    const isDecodedApi = decodedPath === '/api' || decodedPath.startsWith('/api/');

    if (isDecodedApi && !isRawApi) {
      sendJsonError(res, method, 403, 'Encoded API path forbidden');
      return;
    }

    if (isRawApi) {
      if (!isOriginAllowed(req.rawHeaders, acceptedHost, actualPort)) {
        sendJsonError(res, method, 403, 'Forbidden origin');
        return;
      }
      if (method !== 'GET' && method !== 'HEAD') {
        sendJsonError(res, method, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
        return;
      }

      const upstreamHeaders = {
        Host: `127.0.0.1:${upstreamPort}`,
      };
      if (getRawHeaders(req.rawHeaders, 'origin').length === 1) {
        upstreamHeaders.Origin = `http://127.0.0.1:${upstreamPort}`;
      }

      let finished = false;
      const upstreamReq = http.request(
        {
          host: '127.0.0.1',
          port: upstreamPort,
          method,
          path: `${rawPath}${rawQuery}`,
          headers: upstreamHeaders,
        },
        (upstreamRes) => {
          if (finished) return;
          const outHeaders = {
            ...BASE_SECURITY_HEADERS,
            'Cache-Control': 'no-store',
          };
          for (const key of ['content-type', 'content-length', 'allow', 'vary']) {
            const val = upstreamRes.headers[key];
            if (val !== undefined) {
              outHeaders[key] = val;
            }
          }
          res.writeHead(upstreamRes.statusCode ?? 502, outHeaders);
          if (method === 'HEAD') {
            finished = true;
            clearTimeout(timer);
            upstreamRes.resume();
            res.end();
            return;
          }
          upstreamRes.on('error', () => {
            finished = true;
            clearTimeout(timer);
            if (!res.destroyed) res.destroy();
          });
          upstreamRes.on('end', () => {
            finished = true;
            clearTimeout(timer);
          });
          upstreamRes.pipe(res);
        },
      );

      const timer = setTimeout(() => {
        if (finished) return;
        finished = true;
        upstreamReq.destroy();
        if (!res.headersSent) {
          sendJsonError(res, method, 504, 'Upstream timeout');
        } else if (!res.destroyed) {
          res.destroy();
        }
      }, upstreamTimeoutMs);

      upstreamReq.on('error', () => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (!res.headersSent) {
          sendJsonError(res, method, 502, 'Upstream unavailable');
        } else if (!res.destroyed) {
          res.destroy();
        }
      });

      res.on('close', () => {
        if (!finished) {
          finished = true;
          clearTimeout(timer);
          upstreamReq.destroy();
        }
      });

      upstreamReq.end();
      return;
    }

    if (method !== 'GET' && method !== 'HEAD') {
      sendJsonError(res, method, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
      return;
    }

    let effectivePath = decodedPath;
    const earthAssetMatch = effectivePath.match(
      /^\/engine\/(?:.+\/)?assets\/earth\/([^/]+\.(?:jpe?g|png))$/i,
    );
    if (earthAssetMatch) {
      effectivePath = `/assets/earth/${earthAssetMatch[1]}`;
    } else if (/^\/engine\/(?:.+\/)?js\/earth\.js$/.test(effectivePath)) {
      effectivePath = '/js/earth.js';
    }

    if (
      effectivePath === '/gallery.html' ||
      RESERVED_PREFIXES.some((p) => effectivePath === p || effectivePath.startsWith(`${p}/`))
    ) {
      sendJsonError(res, method, 404, 'Not found');
      return;
    }

    const serveIndex = () => {
      let st;
      let bytes;
      try {
        st = fs.lstatSync(indexPath);
        if (st.isSymbolicLink() || !st.isFile()) {
          sendJsonError(res, method, 500, 'Built entry unavailable');
          return;
        }
        bytes = fs.readFileSync(indexPath);
      } catch {
        sendJsonError(res, method, 500, 'Built entry unavailable');
        return;
      }
      res.writeHead(200, {
        ...BASE_SECURITY_HEADERS,
        'Content-Type': MIME_TYPES['.html'],
        'Content-Length': String(bytes.length),
        'Cache-Control': 'no-cache',
        'Content-Security-Policy': cspHeader,
      });
      if (method === 'HEAD') {
        res.end();
      } else {
        res.end(bytes);
      }
    };

    if (effectivePath === '/' || effectivePath === '/index.html') {
      serveIndex();
      return;
    }

    const trimmedNoTrail = effectivePath.endsWith('/')
      ? effectivePath.slice(0, -1)
      : effectivePath;
    if (BARE_NAMESPACES.has(trimmedNoTrail)) {
      sendJsonError(res, method, 404, 'Not found');
      return;
    }

    const inStaticNamespace = STATIC_NAMESPACES.some((ns) => effectivePath.startsWith(ns));
    const lastSeg = effectivePath.split('/').pop() ?? '';
    const looksLikeFile = lastSeg.includes('.');

    if (inStaticNamespace) {
      if (effectivePath.endsWith('/')) {
        sendJsonError(res, method, 404, 'Not found');
        return;
      }
      const ext = path.extname(effectivePath).toLowerCase();
      if (!ext || ext === '.html' || !Object.prototype.hasOwnProperty.call(MIME_TYPES, ext)) {
        sendJsonError(res, method, 404, 'Not found');
        return;
      }
      const relSegments = effectivePath.slice(1).split('/');
      const resolved = resolveSafeRegularFile(realDistDir, relSegments);
      if (resolved.status !== 200) {
        sendJsonError(res, method, resolved.status, resolved.status === 403 ? 'Forbidden' : 'Not found');
        return;
      }
      const fileBytes = fs.readFileSync(resolved.filePath);
      res.writeHead(200, {
        ...BASE_SECURITY_HEADERS,
        'Content-Type': MIME_TYPES[ext],
        'Content-Length': String(fileBytes.length),
        'Cache-Control': 'no-cache',
      });
      if (method === 'HEAD') {
        res.end();
      } else {
        res.end(fileBytes);
      }
      return;
    }

    if (looksLikeFile) {
      sendJsonError(res, method, 404, 'Not found');
      return;
    }

    serveIndex();
  });

  return server;
}

export async function startVetaServer({ host, port } = {}) {
  const bindHost = validateBindHost(host ?? process.env.VETA_WEB_HOST);
  const bindPort =
    port !== undefined ? validateBindPort(String(port)) : validateBindPort(process.env.VETA_WEB_PORT);

  const server = await createVetaServer();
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
    server.listen(bindPort, bindHost);
  });

  const addr = server.address();
  const displayHost = addr.address.includes(':') ? `[${addr.address}]` : addr.address;
  console.log(`VetaOS server listening on http://${displayHost}:${addr.port}`);
  return server;
}

function isDirectRun() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return import.meta.url === pathToFileURL(process.argv[1]).href;
  }
}

if (isDirectRun()) {
  let server;
  let shuttingDown = false;

  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    if (!server) {
      process.exit(0);
    }
    const timer = setTimeout(() => {
      server.closeAllConnections();
      process.exit(0);
    }, SHUTDOWN_DRAIN_MS);
    timer.unref();

    server.close(() => {
      clearTimeout(timer);
      process.off('SIGINT', shutdown);
      process.off('SIGTERM', shutdown);
      process.exit(0);
    });
    server.closeIdleConnections();
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  startVetaServer().then(
    (s) => {
      server = s;
    },
    (err) => {
      console.error(err instanceof Error ? err.message : String(err));
      process.exit(1);
    },
  );
}
