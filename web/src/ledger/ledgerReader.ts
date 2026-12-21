import {
  LEDGER_MAX_LIMIT,
  LEDGER_MAX_READ_BYTES,
  parseLedgerReadRequest,
  parseLedgerReadResult,
  type LedgerReadRequest,
  type LedgerReadResult,
} from './ledgerContract';

export type LedgerTransport = (
  request: LedgerReadRequest,
  signal: AbortSignal,
) => Promise<{ status: number; body: string }>;

export type LedgerReadPolicy = { now: () => number; maxAgeMs: number };

type RunListResult = Extract<LedgerReadResult, { state: 'live' | 'cached' }>;

const TIMEOUT_MS = 5000;
const REQUEST: LedgerReadRequest = { operation: 'listRuns', limit: LEDGER_MAX_LIMIT };
const UTF8_ENCODER = new TextEncoder();

// P5a has no reachable Engine ledger source: this transport answers unavailable without
// touching fetch or the desktop bridge. P5b adds a live transport alongside it.
export const unavailableLedgerTransport: LedgerTransport = async () => ({ status: 503, body: '' });

function isRunList(result: LedgerReadResult): result is RunListResult {
  return result.state === 'live' || result.state === 'cached';
}

function readPolicy(policy: LedgerReadPolicy): number | null {
  if (typeof policy !== 'object' || policy === null) {
    return null;
  }
  if (typeof policy.now !== 'function') {
    return null;
  }
  const maxAgeMs: unknown = policy.maxAgeMs;
  if (typeof maxAgeMs !== 'number' || !Number.isFinite(maxAgeMs) || maxAgeMs < 0) {
    return null;
  }
  return maxAgeMs;
}

async function send(
  transport: LedgerTransport,
  request: LedgerReadRequest,
): Promise<{ status: number; body: string } | null> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expiry = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(null);
    }, TIMEOUT_MS);
  });

  let call: Promise<{ status: number; body: string } | null>;
  try {
    call = Promise.resolve(transport(request, controller.signal)).catch(() => null);
  } catch {
    call = Promise.resolve(null);
  }

  try {
    return await Promise.race([call, expiry]);
  } finally {
    clearTimeout(timer);
  }
}

export async function readLedgerRuns(
  transport: LedgerTransport,
  policy: LedgerReadPolicy,
): Promise<LedgerReadResult> {
  try {
    const maxAgeMs = readPolicy(policy);
    if (maxAgeMs === null || typeof transport !== 'function') {
      return { state: 'unavailable' };
    }

    const request = parseLedgerReadRequest(REQUEST);
    const response = await send(transport, request);
    if (response === null || typeof response !== 'object') {
      return { state: 'unavailable' };
    }

    const status = response.status;
    if (status === 401 || status === 403) {
      return { state: 'denied' };
    }
    if (status !== 200) {
      return { state: 'unavailable' };
    }

    const body: unknown = response.body;
    if (typeof body !== 'string') {
      return { state: 'unavailable' };
    }
    if (body.length > LEDGER_MAX_READ_BYTES || UTF8_ENCODER.encode(body).byteLength > LEDGER_MAX_READ_BYTES) {
      return { state: 'unavailable' };
    }

    const parsed = parseLedgerReadResult(body);
    if (!isRunList(parsed)) {
      return parsed;
    }

    const nowMs: unknown = policy.now();
    if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) {
      return { state: 'unavailable' };
    }
    const fetchedAtMs = Date.parse(parsed.fetched_at);
    if (!Number.isFinite(fetchedAtMs) || fetchedAtMs > nowMs) {
      return { state: 'unavailable' };
    }
    // Server-declared cached is authoritative; never promote it to live.
    const state =
      parsed.state === 'cached' || nowMs - fetchedAtMs > maxAgeMs ? 'cached' : 'live';
    return parseLedgerReadResult(
      JSON.stringify({
        state,
        source: parsed.source,
        fetched_at: parsed.fetched_at,
        runs: parsed.runs,
      }),
    );
  } catch {
    return { state: 'unavailable' };
  }
}
