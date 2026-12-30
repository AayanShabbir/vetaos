import http from 'node:http';

export const LEDGER_READ_CHANNEL = 'vetaos:ledger-read';
export const MAX_LIST_LIMIT = 200;
export const MAX_READ_BYTES = 4_194_304;
export const LEDGER_TIMEOUT_MS = 5000;

const LEDGER_PATH = '/api/ledger/runs';
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost']);
const RUN_STATES = new Set(['queued', 'running', 'stopping', 'succeeded', 'failed', 'cancelled', 'unknown']);
const UTC_INSTANT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?Z$/;
const UNAVAILABLE = Object.freeze({ state: 'unavailable' });
const DENIED = Object.freeze({ state: 'denied' });

export function isPlainObject(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Object.getOwnPropertySymbols(value).length === 0
  );
}

export function hasExactKeys(obj, allowed) {
  const names = Object.getOwnPropertyNames(obj);
  if (names.length !== allowed.length) return false;
  return allowed.every((key) => names.includes(key));
}

export function ownValue(obj, key) {
  const desc = Object.getOwnPropertyDescriptor(obj, key);
  if (!desc || !desc.enumerable || !('value' in desc)) throw new Error('malformed');
  return desc.value;
}

export function isNonBlankString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isValidUtcInstant(value) {
  if (typeof value !== 'string') return false;
  const match = UTC_INSTANT_RE.exec(value);
  if (!match) return false;
  const [year, month, day, hour, minute, second] = match.slice(1).map(Number);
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

// Tailscale's 100.64.0.0/10. An IP literal, so no DNS answer can move the target.
function isTailscaleIpv4(host) {
  const match = /^100\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/.exec(host);
  return match !== null && Number(match[1]) >= 64 && Number(match[1]) <= 127;
}

// Accept http loopback, or the one private Tailscale origin named in main's own config, written
// exactly as an origin. Anything else is refused before a request leaves main.
export function parseEngineUrl(raw) {
  if (typeof raw !== 'string' || raw.trim().length === 0) return null;
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:') return null;
  // No credentials in the upstream config: a URL carrying userinfo is refused.
  if (url.username !== '' || url.password !== '') return null;
  const host = url.hostname.toLowerCase();
  if (!LOOPBACK_HOSTS.has(host) && !(isTailscaleIpv4(host) && raw === url.origin)) return null;
  return { host, port: url.port === '' ? 80 : Number(url.port) };
}

function projectRun(raw) {
  if (
    !isPlainObject(raw) ||
    !hasExactKeys(raw, ['run_id', 'command_id', 'state', 'started_at', 'ended_at', 'receipt_ref'])
  ) {
    throw new Error('malformed');
  }
  const run_id = ownValue(raw, 'run_id');
  const command_id = ownValue(raw, 'command_id');
  const state = ownValue(raw, 'state');
  const started_at = ownValue(raw, 'started_at');
  const ended_at = ownValue(raw, 'ended_at');
  const receipt_ref = ownValue(raw, 'receipt_ref');
  if (!isNonBlankString(run_id) || !isNonBlankString(command_id)) throw new Error('malformed');
  if (typeof state !== 'string' || !RUN_STATES.has(state)) throw new Error('malformed');
  if (!isValidUtcInstant(started_at)) throw new Error('malformed');
  if (ended_at !== null && !isValidUtcInstant(ended_at)) throw new Error('malformed');
  if (receipt_ref !== null && !isNonBlankString(receipt_ref)) throw new Error('malformed');
  return { run_id, command_id, state, started_at, ended_at, receipt_ref };
}

// Mirrors the P5a parser: any deviation rejects the whole response as unavailable.
export function parseEngineLedger(body, nowMs) {
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new Error('malformed');
  }
  if (!isPlainObject(parsed) || !hasExactKeys(parsed, ['state', 'source', 'fetched_at', 'runs'])) {
    throw new Error('malformed');
  }
  if (ownValue(parsed, 'state') !== 'live' || ownValue(parsed, 'source') !== 'engine_ledger') {
    throw new Error('malformed');
  }
  const rawRuns = ownValue(parsed, 'runs');
  if (!Array.isArray(rawRuns)) throw new Error('malformed');
  const seen = new Set();
  const runs = rawRuns.map((item) => {
    const run = projectRun(item);
    if (seen.has(run.run_id)) throw new Error('malformed');
    seen.add(run.run_id);
    return run;
  });
  // R8: freshness is main's receipt time, never the Engine's last-write timestamp.
  return {
    state: 'live',
    source: 'engine_ledger',
    fetched_at: new Date(nowMs).toISOString(),
    runs,
  };
}

function getLedger({ host, port, limit, sessionToken, workspaceId, timeoutMs }) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let response = null;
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
      settle(value);
    };
    const timer = setTimeout(() => finish(reject, new Error('timeout')), timeoutMs);
    const request = http.request({
      host,
      port,
      method: 'GET',
      path: `${LEDGER_PATH}?limit=${limit}`,
      agent: false,
      headers: {
        Accept: 'application/json',
        'X-Session-Token': sessionToken,
        'X-Workspace-Id': workspaceId,
      },
    });

    request.on('error', () => finish(reject, new Error('network')));
    request.on('response', (res) => {
      response = res;
      if (settled) {
        res.destroy();
        return;
      }
      const status = res.statusCode ?? 0;
      if (status === 401 || status === 403) {
        finish(resolve, DENIED);
        return;
      }
      if (status !== 200) {
        finish(reject, new Error('http_status'));
        return;
      }
      res.on('aborted', () => finish(reject, new Error('malformed')));
      res.on('error', () => finish(reject, new Error('network')));
      const chunks = [];
      let total = 0;
      res.on('data', (chunk) => {
        if (settled) return;
        total += chunk.length;
        if (total > MAX_READ_BYTES) {
          finish(reject, new Error('too_large'));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        if (settled) return;
        finish(resolve, { body: Buffer.concat(chunks).toString('utf8') });
      });
    });

    request.end();
  });
}

/**
 * One read-only ledger read against the loopback Engine. Never throws, never
 * echoes the session token or workspace id: only fixed failure codes leave here.
 */
export async function readEngineLedger({
  engineUrl,
  sessionToken,
  workspaceId,
  limit = MAX_LIST_LIMIT,
  now = Date.now,
  timeoutMs = LEDGER_TIMEOUT_MS,
} = {}) {
  const target = parseEngineUrl(engineUrl);
  if (!target) return UNAVAILABLE;
  if (!isNonBlankString(sessionToken) || !isNonBlankString(workspaceId)) return UNAVAILABLE;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIST_LIMIT) return UNAVAILABLE;
  try {
    const response = await getLedger({
      host: target.host,
      port: target.port,
      limit,
      sessionToken,
      workspaceId,
      timeoutMs,
    });
    if (response.state) return response;
    return parseEngineLedger(response.body, now());
  } catch {
    return UNAVAILABLE;
  }
}

export function createLedgerReadService({
  engineUrl,
  sessionToken,
  workspaceId,
  trustedOrigin,
  getTrustedFrame,
  now = Date.now,
} = {}) {
  if (typeof trustedOrigin !== 'string') throw new TypeError('trustedOrigin is required');
  let parsedOrigin;
  try {
    parsedOrigin = new URL(trustedOrigin);
  } catch {
    throw new TypeError('trustedOrigin must be a valid URL');
  }
  if (parsedOrigin.protocol !== 'http:' || !LOOPBACK_HOSTS.has(parsedOrigin.hostname.toLowerCase())) {
    throw new Error('trustedOrigin must be a loopback http origin');
  }
  if (typeof getTrustedFrame !== 'function') throw new TypeError('getTrustedFrame is required');
  if (typeof now !== 'function') throw new TypeError('now must be a function');

  const expectedOrigin = parsedOrigin.origin;
  const stats = {
    denied: 0,
    deniedSenders: 0,
    deniedOps: 0,
    calls: 0,
    refusedConfig: parseEngineUrl(engineUrl) === null,
  };

  const deny = (code, kind) => {
    stats.denied += 1;
    if (kind === 'sender') stats.deniedSenders += 1;
    else stats.deniedOps += 1;
    throw new Error(code);
  };

  const handleInvoke = async (event, request) => {
    const frame = event && typeof event === 'object' ? event.senderFrame : null;
    const trustedFrame = getTrustedFrame();
    if (!frame || !trustedFrame || frame !== trustedFrame) {
      deny('DENIED:untrusted-sender', 'sender');
    }
    let sameOrigin = false;
    try {
      sameOrigin = new URL(frame.url).origin === expectedOrigin;
    } catch {
      sameOrigin = false;
    }
    if (!sameOrigin) deny('DENIED:untrusted-sender', 'sender');

    if (!isPlainObject(request) || !hasExactKeys(request, ['operation', 'limit'])) {
      deny('DENIED:malformed-request', 'op');
    }
    if (ownValue(request, 'operation') !== 'listRuns') deny('DENIED:unknown-op', 'op');

    stats.calls += 1;
    return readEngineLedger({
      engineUrl,
      sessionToken,
      workspaceId,
      limit: ownValue(request, 'limit'),
      now,
    });
  };

  return { handleInvoke, getStats: () => ({ ...stats }) };
}
