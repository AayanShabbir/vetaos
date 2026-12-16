import http from 'node:http';
import zlib from 'node:zlib';

export const MAX_READ_BYTES = 4_194_304;
export const UPSTREAM_TIMEOUT_MS = 5000;
export const WORKSPACE_READ_CHANNEL = 'vetaos:workspace-read';

const UPSTREAM_PATH = '/api/savant/snapshot';
const MAX_AGE_MS = 60_000;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const UTC_INSTANT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?Z$/;

function upstreamError(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

function isPlainObject(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Object.getOwnPropertySymbols(value).length === 0
  );
}

function hasExactOwnKey(obj, key) {
  const names = Object.getOwnPropertyNames(obj);
  if (names.length !== 1 || names[0] !== key) return false;
  const desc = Object.getOwnPropertyDescriptor(obj, key);
  return Boolean(desc && desc.enumerable && 'value' in desc);
}

function ownValue(obj, key) {
  if (!Object.prototype.hasOwnProperty.call(obj, key)) throw upstreamError('malformed');
  return obj[key];
}

function isValidUtcInstant(value) {
  if (typeof value !== 'string') return false;
  const match = UTC_INSTANT_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) {
    return false;
  }
  const dt = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day &&
    dt.getUTCHours() === hour &&
    dt.getUTCMinutes() === minute &&
    dt.getUTCSeconds() === second
  );
}

function isBridgeDenied(body) {
  try {
    const parsed = JSON.parse(body);
    return Boolean(
      parsed &&
        typeof parsed === 'object' &&
        typeof parsed.error === 'string' &&
        /^Savant upstream returned HTTP (401|403)$/.test(parsed.error),
    );
  } catch {
    return false;
  }
}

function sameOrigin(urlString, expectedOrigin) {
  if (typeof urlString !== 'string') return false;
  try {
    return new URL(urlString).origin === expectedOrigin;
  } catch {
    return false;
  }
}

function projectWorkspace(raw) {
  if (!isPlainObject(raw)) throw upstreamError('malformed');
  const workspace_id = ownValue(raw, 'workspace_id');
  const name = ownValue(raw, 'name');
  const status = ownValue(raw, 'status');
  if (typeof workspace_id !== 'string' || workspace_id.trim().length === 0) throw upstreamError('malformed');
  if (typeof name !== 'string' || name.trim().length === 0) throw upstreamError('malformed');
  if (typeof status !== 'string' || status.trim().length === 0) throw upstreamError('malformed');
  return { workspace_id, name, status };
}

function parseSnapshot(body, nowMs) {
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw upstreamError('malformed');
  }
  if (!isPlainObject(parsed)) throw upstreamError('malformed');

  const status = ownValue(parsed, 'status');
  if (status === 'denied' || status === 'forbidden') return { state: 'denied' };
  if (status !== 'ok') throw upstreamError('malformed');
  if (ownValue(parsed, 'source') !== 'savant_live_snapshot') throw upstreamError('malformed');
  if (ownValue(parsed, 'metadata_only') !== true || ownValue(parsed, 'read_only') !== true) {
    throw upstreamError('malformed');
  }
  const fetchedAt = ownValue(parsed, 'fetched_at');
  if (!isValidUtcInstant(fetchedAt)) throw upstreamError('malformed');
  const rawWorkspaces = ownValue(parsed, 'workspaces');
  if (!Array.isArray(rawWorkspaces)) throw upstreamError('malformed');

  const seen = new Set();
  const workspaces = rawWorkspaces.map((item) => {
    const ws = projectWorkspace(item);
    if (seen.has(ws.workspace_id)) throw upstreamError('malformed');
    seen.add(ws.workspace_id);
    return ws;
  });

  const fetchedAtMs = Date.parse(fetchedAt);
  if (!Number.isFinite(fetchedAtMs) || fetchedAtMs > nowMs) throw upstreamError('future');
  return {
    state: nowMs - fetchedAtMs <= MAX_AGE_MS ? 'live' : 'cached',
    source: 'savant_live_snapshot',
    fetched_at: fetchedAt,
    workspaces,
  };
}

function fetchSnapshot({ upstreamHost, upstreamPort, now }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let response = null;
    let decoder = null;

    const finish = (settle, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        request.destroy();
      } catch {
        // Request already closed.
      }
      if (response && !response.destroyed) response.destroy();
      if (decoder && !decoder.destroyed) decoder.destroy();
      settle(value);
    };
    const fail = (code) => finish(reject, upstreamError(code));
    const succeed = (value) => finish(resolve, value);

    const timer = setTimeout(() => fail('timeout'), UPSTREAM_TIMEOUT_MS);
    const request = http.request({
      host: upstreamHost,
      port: upstreamPort,
      method: 'GET',
      path: UPSTREAM_PATH,
      agent: false,
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip',
      },
    });

    request.on('error', () => fail('network'));
    request.on('response', (res) => {
      response = res;
      if (settled) {
        res.destroy();
        return;
      }
      const status = res.statusCode ?? 0;
      if (status === 401 || status === 403) {
        succeed({ state: 'denied' });
        return;
      }
      if (status >= 300 && status < 400) {
        fail('redirect');
        return;
      }
      if (status !== 200 && status !== 503) {
        fail('http_status');
        return;
      }

      const rawEncoding = res.headers['content-encoding'];
      const encoding = rawEncoding === undefined ? 'identity' : String(rawEncoding).trim().toLowerCase();
      if (encoding !== '' && encoding !== 'identity' && encoding !== 'gzip') {
        fail('encoding');
        return;
      }

      res.on('aborted', () => fail('malformed'));
      res.on('error', () => fail('network'));

      let stream = res;
      if (encoding === 'gzip') {
        decoder = zlib.createGunzip();
        decoder.on('error', () => fail('malformed'));
        res.pipe(decoder);
        stream = decoder;
      }

      const chunks = [];
      let total = 0;
      stream.on('data', (chunk) => {
        if (settled) return;
        total += chunk.length;
        if (total > MAX_READ_BYTES) {
          fail('too_large');
          return;
        }
        chunks.push(chunk);
      });
      stream.on('error', () => fail(encoding === 'gzip' ? 'malformed' : 'network'));
      stream.on('end', () => {
        if (settled) return;
        try {
          const body = Buffer.concat(chunks).toString('utf8');
          if (status === 503) {
            if (isBridgeDenied(body)) succeed({ state: 'denied' });
            else fail('http_status');
            return;
          }
          succeed(parseSnapshot(body, now()));
        } catch (err) {
          fail(err && err.code ? String(err.code) : 'malformed');
        }
      });
    });

    request.end();
  });
}

export function createWorkspaceReadService({
  upstreamPort,
  upstreamHost = '127.0.0.1',
  trustedOrigin,
  getTrustedFrame,
  now = Date.now,
} = {}) {
  if (!Number.isInteger(upstreamPort) || upstreamPort < 1 || upstreamPort > 65535) {
    throw new RangeError('upstreamPort must be an integer loopback port in 1..65535');
  }
  if (typeof upstreamHost !== 'string' || !LOOPBACK_HOSTS.has(upstreamHost.toLowerCase())) {
    throw new Error('upstreamHost must be a loopback host');
  }
  if (typeof trustedOrigin !== 'string') throw new TypeError('trustedOrigin is required');
  let parsedOrigin;
  try {
    parsedOrigin = new URL(trustedOrigin);
  } catch {
    throw new TypeError('trustedOrigin must be a valid URL');
  }
  if (
    parsedOrigin.protocol !== 'http:' ||
    !LOOPBACK_HOSTS.has(parsedOrigin.hostname.toLowerCase())
  ) {
    throw new Error('trustedOrigin must be a loopback http origin');
  }
  if (typeof getTrustedFrame !== 'function') throw new TypeError('getTrustedFrame is required');
  if (typeof now !== 'function') throw new TypeError('now must be a function');

  const expectedOrigin = parsedOrigin.origin;
  const stats = {
    denials: 0,
    deniedSenders: 0,
    deniedOps: 0,
    deniedMalformed: 0,
    upstreamCalls: 0,
    lastDenial: null,
    lastFailure: null,
  };

  const deny = (code, kind) => {
    stats.denials += 1;
    stats.lastDenial = code;
    if (kind === 'sender') stats.deniedSenders += 1;
    else if (kind === 'op') stats.deniedOps += 1;
    else stats.deniedMalformed += 1;
    throw new Error(code);
  };

  const handleInvoke = async (event, request) => {
    const frame = event && typeof event === 'object' ? event.senderFrame : null;
    const trustedFrame = getTrustedFrame();
    if (!frame || !trustedFrame || frame !== trustedFrame || !sameOrigin(frame.url, expectedOrigin)) {
      deny('DENIED:untrusted-sender', 'sender');
    }

    if (!isPlainObject(request) || !hasExactOwnKey(request, 'operation')) {
      deny('DENIED:malformed-request', 'malformed');
    }
    const operation = Object.getOwnPropertyDescriptor(request, 'operation').value;
    if (operation !== 'listWorkspaces') {
      deny('DENIED:unknown-op', 'op');
    }

    stats.upstreamCalls += 1;
    stats.lastFailure = null;
    try {
      return await fetchSnapshot({ upstreamHost: upstreamHost.toLowerCase(), upstreamPort, now });
    } catch (err) {
      stats.lastFailure = err && err.code ? String(err.code) : 'unavailable';
      return { state: 'unavailable' };
    }
  };

  return {
    handleInvoke,
    getStats: () => ({ ...stats }),
  };
}
