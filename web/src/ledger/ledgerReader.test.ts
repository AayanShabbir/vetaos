import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LEDGER_MAX_READ_BYTES,
  parseLedgerReadRequest,
  parseLedgerReadResult,
  type LedgerReadRequest,
} from './ledgerContract';
import {
  readLedgerRuns,
  unavailableLedgerTransport,
  type LedgerReadPolicy,
  type LedgerTransport,
} from './ledgerReader';

const FETCHED_AT = '2026-12-13T00:00:00Z';
const FETCHED_AT_MS = Date.parse(FETCHED_AT);
const RUN = {
  run_id: 'run-1',
  command_id: 'cmd-1',
  state: 'running' as const,
  started_at: FETCHED_AT,
  ended_at: null,
  receipt_ref: null,
};
const LIVE_RESULT = {
  state: 'live' as const,
  source: 'engine_ledger' as const,
  fetched_at: FETCHED_AT,
  runs: [RUN],
};

function policy(overrides: Partial<LedgerReadPolicy> = {}): LedgerReadPolicy {
  return { now: () => FETCHED_AT_MS, maxAgeMs: 60_000, ...overrides };
}

function resultJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    state: 'live',
    source: 'engine_ledger',
    fetched_at: FETCHED_AT,
    runs: [RUN],
    ...overrides,
  });
}

function respond(status: number, body: string): LedgerTransport {
  return async () => ({ status, body });
}

describe('readLedgerRuns transport contract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('sends one typed listRuns request with limit 200 and a fresh AbortSignal per call', async () => {
    const fetchMock = vi.fn(() => Promise.reject(new Error('fetch must not be used')));
    vi.stubGlobal('fetch', fetchMock);
    const requests: LedgerReadRequest[] = [];
    const signals: AbortSignal[] = [];
    const transport: LedgerTransport = async (request, signal) => {
      requests.push(request);
      signals.push(signal);
      return { status: 200, body: resultJson() };
    };

    await readLedgerRuns(transport, policy());
    await readLedgerRuns(transport, policy());

    expect(requests).toEqual([
      { operation: 'listRuns', limit: 200 },
      { operation: 'listRuns', limit: 200 },
    ]);
    expect(requests).toEqual(requests.map((request) => parseLedgerReadRequest(request)));
    expect(signals.map((signal) => signal instanceof AbortSignal)).toEqual([true, true]);
    expect(signals[0]).not.toBe(signals[1]);
    expect(signals.map((signal) => signal.aborted)).toEqual([false, false]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('resolves denied for 401/403 without reading the body or leaking ledger rows', async () => {
    const sentinel = JSON.stringify({ state: 'live', source: 'engine_ledger', fetched_at: FETCHED_AT, runs: [{ ...RUN, run_id: 'secret-run' }] });
    for (const status of [401, 403]) {
      const reads = { count: 0 };
      const response = { status } as { status: number; body: string };
      Object.defineProperty(response, 'body', {
        enumerable: true,
        get() {
          reads.count += 1;
          return sentinel;
        },
      });
      const transport: LedgerTransport = async () => response;
      const result = await readLedgerRuns(transport, policy());
      expect(result).toEqual({ state: 'denied' });
      expect(JSON.stringify(result)).not.toContain('secret-run');
      expect(reads.count).toBe(0);
    }
  });

  it('uses the default P5a transport as unavailable without any fetch or bridge call', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(readLedgerRuns(unavailableLedgerTransport, policy())).resolves.toEqual({
      state: 'unavailable',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('aborts after 5000 ms when the transport ignores the signal', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let signal: AbortSignal | undefined;
    const transport: LedgerTransport = (_request, requestSignal) => {
      signal = requestSignal;
      return new Promise<{ status: number; body: string }>(() => {});
    };
    const pending = readLedgerRuns(transport, policy());
    await vi.advanceTimersByTimeAsync(4_999);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual({ state: 'unavailable' });
    expect(signal?.aborted).toBe(true);
    vi.useRealTimers();
  });
});

describe('readLedgerRuns states and freshness', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns the validated live result with only contract fields', async () => {
    const body = resultJson();
    const result = await readLedgerRuns(respond(200, body), policy());
    expect(result).toEqual(LIVE_RESULT);
    expect(Object.keys(result).sort()).toEqual(['fetched_at', 'runs', 'source', 'state']);
    expect(parseLedgerReadResult(JSON.stringify(result))).toEqual(result);
  });

  it('keeps a server-declared cached result cached even when fetched_at is fresh', async () => {
    await expect(
      readLedgerRuns(respond(200, resultJson({ state: 'cached' })), policy()),
    ).resolves.toEqual({ ...LIVE_RESULT, state: 'cached' });
  });

  it('labels a stale snapshot cached at the max-age boundary and keeps the entries', async () => {
    const transport = respond(200, resultJson());
    await expect(
      readLedgerRuns(transport, policy({ now: () => FETCHED_AT_MS + 1_000, maxAgeMs: 1_000 })),
    ).resolves.toEqual(LIVE_RESULT);
    await expect(
      readLedgerRuns(transport, policy({ now: () => FETCHED_AT_MS + 1_001, maxAgeMs: 1_000 })),
    ).resolves.toEqual({ ...LIVE_RESULT, state: 'cached' });
  });

  it('returns unavailable for a future fetched_at, invalid policy, or throwing clock', async () => {
    await expect(
      readLedgerRuns(respond(200, resultJson()), policy({ now: () => FETCHED_AT_MS - 1 })),
    ).resolves.toEqual({ state: 'unavailable' });
    for (const fetched_at of ['2026-12-13T00:00:00+02:00', '2026-02-30T00:00:00Z']) {
      await expect(
        readLedgerRuns(respond(200, resultJson({ fetched_at })), policy()),
      ).resolves.toEqual({ state: 'unavailable' });
    }

    const invalidPolicies: LedgerReadPolicy[] = [
      { now: () => FETCHED_AT_MS, maxAgeMs: Number.NaN },
      { now: () => FETCHED_AT_MS, maxAgeMs: -1 },
      { now: () => Number.NaN, maxAgeMs: 60_000 },
      {
        now: () => {
          throw new Error('clock exploded');
        },
        maxAgeMs: 60_000,
      },
    ];
    for (const readPolicy of invalidPolicies) {
      await expect(readLedgerRuns(respond(200, resultJson()), readPolicy)).resolves.toEqual({
        state: 'unavailable',
      });
    }
  });

  it('maps 200 denied/unavailable bodies and rejects denied bodies that carry rows', async () => {
    await expect(readLedgerRuns(respond(200, '{"state":"denied"}'), policy())).resolves.toEqual({
      state: 'denied',
    });
    await expect(readLedgerRuns(respond(200, '{"state":"unavailable"}'), policy())).resolves.toEqual(
      { state: 'unavailable' },
    );
    const deniedWithRows = JSON.stringify({ state: 'denied', runs: [RUN] });
    await expect(readLedgerRuns(respond(200, deniedWithRows), policy())).resolves.toEqual({
      state: 'unavailable',
    });
  });

  it('returns unavailable for non-200 statuses, malformed bodies, and transport failures', async () => {
    for (const status of [400, 404, 500, 502, 503, 204]) {
      await expect(readLedgerRuns(respond(status, resultJson()), policy())).resolves.toEqual({
        state: 'unavailable',
      });
    }
    for (const body of ['{not json', '', 'null', '[]', 'true', '123', '"live"', '{}', resultJson({ source: 'demo' }), resultJson({ runs: {} }), resultJson({ runs: [{ ...RUN, state: 'done' }] }), resultJson({ runs: [{ ...RUN, leaked: 'secret-column' }] })]) {
      await expect(readLedgerRuns(respond(200, body), policy())).resolves.toEqual({
        state: 'unavailable',
      });
    }
    const throwing: LedgerTransport = () => {
      throw new Error('sync failure');
    };
    const rejecting: LedgerTransport = () => Promise.reject(new Error('async failure'));
    await expect(readLedgerRuns(throwing, policy())).resolves.toEqual({ state: 'unavailable' });
    await expect(readLedgerRuns(rejecting, policy())).resolves.toEqual({ state: 'unavailable' });
    await expect(
      readLedgerRuns((async () => ({ status: 200, body: 123 as unknown as string })) satisfies LedgerTransport, policy()),
    ).resolves.toEqual({ state: 'unavailable' });
  });

  it('accepts exactly 4 MiB and rejects one byte over before JSON.parse', async () => {
    const encoder = new TextEncoder();
    const base = resultJson();
    const atLimit = base + ' '.repeat(LEDGER_MAX_READ_BYTES - encoder.encode(base).byteLength);
    expect(encoder.encode(atLimit).byteLength).toBe(LEDGER_MAX_READ_BYTES);
    await expect(readLedgerRuns(respond(200, atLimit), policy())).resolves.toEqual(LIVE_RESULT);

    const overLimit = `${atLimit} `;
    expect(encoder.encode(overLimit).byteLength).toBe(LEDGER_MAX_READ_BYTES + 1);
    const parseSpy = vi.spyOn(JSON, 'parse');
    await expect(readLedgerRuns(respond(200, overLimit), policy())).resolves.toEqual({
      state: 'unavailable',
    });
    expect(parseSpy).not.toHaveBeenCalled();
  });

  it('does not write to the console on denial or transport failure', async () => {
    const spies = [
      vi.spyOn(console, 'log'),
      vi.spyOn(console, 'info'),
      vi.spyOn(console, 'warn'),
      vi.spyOn(console, 'error'),
      vi.spyOn(console, 'debug'),
    ];
    await readLedgerRuns(respond(403, '{"state":"denied"}'), policy());
    await readLedgerRuns(() => Promise.reject(new Error('upstream secret')), policy());
    expect(spies.map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0, 0, 0]);
  });
});
