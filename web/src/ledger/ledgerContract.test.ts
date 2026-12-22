import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  LEDGER_MAX_LIMIT,
  LEDGER_MAX_READ_BYTES,
  parseLedgerReadRequest,
  parseLedgerReadResult,
  type LedgerReadRequest,
} from './ledgerContract';

const FETCHED_AT = '2026-12-13T00:00:00Z';
const VALID_RUN = {
  run_id: 'run-1',
  command_id: 'cmd-1',
  state: 'succeeded',
  started_at: '2026-12-13T00:00:00Z',
  ended_at: '2026-12-13T00:00:02Z',
  receipt_ref: 'receipt-1',
};

function expectSanitizedReadError(fn: () => unknown): void {
  let caught: unknown;
  expect(() => {
    try {
      fn();
    } catch (error) {
      caught = error;
      throw error;
    }
  }).toThrow(TypeError);
  expect(caught).toBeInstanceOf(TypeError);
  expect((caught as TypeError).message).toBe('Invalid ledger read');
}

function liveJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    state: 'live',
    source: 'engine_ledger',
    fetched_at: FETCHED_AT,
    runs: [VALID_RUN],
    ...overrides,
  });
}

function paddedMultibyteResultJson(targetBytes: number, glyph: string): string {
  const prefix =
    `{"state":"live","source":"engine_ledger","fetched_at":"${FETCHED_AT}","runs":[{"run_id":"`;
  const suffix =
    '","command_id":"cmd-1","state":"succeeded","started_at":"' +
    FETCHED_AT +
    '","ended_at":null,"receipt_ref":null}]}';
  const encoder = new TextEncoder();
  const remaining = targetBytes - encoder.encode(prefix + suffix).byteLength;
  const glyphBytes = encoder.encode(glyph).byteLength;
  const count = Math.floor(remaining / glyphBytes);
  const remainder = remaining - count * glyphBytes;
  return `${prefix}${glyph.repeat(count)}${'a'.repeat(remainder)}${suffix}`;
}

describe('ledgerContract request', () => {
  it('accepts listRuns with integer limit 1..200', () => {
    for (const limit of [1, 100, LEDGER_MAX_LIMIT]) {
      const parsed: LedgerReadRequest = parseLedgerReadRequest({ operation: 'listRuns', limit });
      expect(parsed).toEqual({ operation: 'listRuns', limit });
      expect(Object.keys(parsed)).toEqual(['operation', 'limit']);
    }
  });

  it('rejects invalid limits, wrong operations, extra keys, and non-plain inputs', () => {
    const invalidInputs: unknown[] = [
      null,
      undefined,
      true,
      'listRuns',
      [],
      new Map([['operation', 'listRuns']]),
      {},
      { operation: 'listWorkspaces', limit: 10 },
      { operation: 'listRuns' },
      { operation: 'listRuns', limit: 0 },
      { operation: 'listRuns', limit: -1 },
      { operation: 'listRuns', limit: 201 },
      { operation: 'listRuns', limit: 1.5 },
      { operation: 'listRuns', limit: '10' },
      { operation: 'listRuns', limit: null },
      { operation: 'listRuns', limit: Number.NaN },
      { operation: 'listRuns', limit: 10, url: 'http://127.0.0.1:9999/ledger' },
      { operation: 'listRuns', limit: 10, method: 'POST' },
      Object.create({ operation: 'listRuns', limit: 10 }),
    ];
    for (const value of invalidInputs) {
      expectSanitizedReadError(() => parseLedgerReadRequest(value));
    }

    let getterCalls = 0;
    const getterRequest = {};
    Object.defineProperty(getterRequest, 'operation', {
      enumerable: true,
      get() {
        getterCalls += 1;
        return 'listRuns';
      },
    });
    Object.defineProperty(getterRequest, 'limit', { enumerable: true, value: 10 });
    expectSanitizedReadError(() => parseLedgerReadRequest(getterRequest));
    expect(getterCalls).toBe(0);
  });
});

describe('ledgerContract result', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('accepts denied and unavailable states with exact keys only', () => {
    expect(parseLedgerReadResult('{"state":"denied"}')).toEqual({ state: 'denied' });
    expect(parseLedgerReadResult('{"state":"unavailable"}')).toEqual({ state: 'unavailable' });

    for (const payload of [
      '{"state":"denied","runs":[]}',
      JSON.stringify({ state: 'denied', runs: [VALID_RUN] }),
      '{"state":"unavailable","runs":[]}',
      '{"state":"unavailable","error":"upstream secret"}',
    ]) {
      expectSanitizedReadError(() => parseLedgerReadResult(payload));
    }
  });

  it('accepts live and cached runs across every state and nullable field', () => {
    const runs = [
      { ...VALID_RUN, run_id: 'run-queued', state: 'queued', ended_at: null, receipt_ref: null },
      { ...VALID_RUN, run_id: 'run-running', state: 'running', ended_at: null, receipt_ref: null },
      { ...VALID_RUN, run_id: 'run-stopping', state: 'stopping', ended_at: null, receipt_ref: null },
      { ...VALID_RUN, run_id: 'run-ok', state: 'succeeded' },
      { ...VALID_RUN, run_id: 'run-failed', state: 'failed' },
      { ...VALID_RUN, run_id: 'run-cancelled', state: 'cancelled' },
      { ...VALID_RUN, run_id: 'run-unknown', state: 'unknown' },
    ];
    for (const state of ['live', 'cached'] as const) {
      const parsed = parseLedgerReadResult(liveJson({ state, runs }));
      expect(parsed).toEqual({ state, source: 'engine_ledger', fetched_at: FETCHED_AT, runs });
    }
    expect(parseLedgerReadResult(liveJson({ runs: [] }))).toEqual({
      state: 'live',
      source: 'engine_ledger',
      fetched_at: FETCHED_AT,
      runs: [],
    });
  });

  it('rejects malformed roots, unknown sources and states, missing/extra keys, and bad fields', () => {
    const invalidPayloads: string[] = [
      '{not json',
      '',
      'null',
      '[]',
      '123',
      '{}',
      liveJson({ state: 'demo' }),
      liveJson({ source: 'design_sample' }),
      liveJson({ source: 'demo' }),
      liveJson({ runs: 'nope' }),
      liveJson({ fetched_at: '2026-12-13' }),
      liveJson({ fetched_at: '2026-12-13T24:00:00Z' }),
      liveJson({ extra: true }),
      JSON.stringify({ state: 'live', source: 'engine_ledger', fetched_at: FETCHED_AT }),
      JSON.stringify({ state: 'live', source: 'engine_ledger', runs: [] }),
      `{"state":"live","source":"engine_ledger","fetched_at":"${FETCHED_AT}","runs":[],"__proto__":{}}`,
    ];
    for (const payload of invalidPayloads) {
      expectSanitizedReadError(() => parseLedgerReadResult(payload));
    }

    const invalidRuns: unknown[] = [
      null,
      [],
      {},
      { ...VALID_RUN, state: 'done' },
      { ...VALID_RUN, run_id: '   ' },
      { ...VALID_RUN, run_id: 42 },
      { ...VALID_RUN, command_id: '' },
      { ...VALID_RUN, started_at: '2026-12-13T00:00:00+00:00' },
      { ...VALID_RUN, ended_at: 'not-a-time' },
      { ...VALID_RUN, receipt_ref: '   ' },
      { ...VALID_RUN, receipt_ref: 7 },
      { ...VALID_RUN, extra: 'leaked' },
      { run_id: 'run-1', command_id: 'cmd-1', state: 'succeeded', started_at: FETCHED_AT, ended_at: null },
    ];
    for (const run of invalidRuns) {
      expectSanitizedReadError(() => parseLedgerReadResult(liveJson({ runs: [run] })));
    }

    expectSanitizedReadError(() =>
      parseLedgerReadResult(liveJson({ runs: [VALID_RUN, { ...VALID_RUN }] })),
    );
  });

  it('enforces the 4 MiB decoded UTF-8 size cap at the exact limit and one byte above', () => {
    const encoder = new TextEncoder();
    const base = liveJson({ runs: [] });

    const atLimit = base + ' '.repeat(LEDGER_MAX_READ_BYTES - encoder.encode(base).byteLength);
    expect(encoder.encode(atLimit).byteLength).toBe(LEDGER_MAX_READ_BYTES);
    expect(parseLedgerReadResult(atLimit)).toEqual({
      state: 'live',
      source: 'engine_ledger',
      fetched_at: FETCHED_AT,
      runs: [],
    });

    const overLimit = `${atLimit} `;
    expect(encoder.encode(overLimit).byteLength).toBe(LEDGER_MAX_READ_BYTES + 1);
    const parseSpy = vi.spyOn(JSON, 'parse');
    expectSanitizedReadError(() => parseLedgerReadResult(overLimit));
    expect(parseSpy).not.toHaveBeenCalled();
    parseSpy.mockRestore();

    for (const glyph of ['é', '🚀']) {
      const atLimitMultibyte = paddedMultibyteResultJson(LEDGER_MAX_READ_BYTES, glyph);
      expect(atLimitMultibyte.length).toBeLessThan(LEDGER_MAX_READ_BYTES);
      expect(encoder.encode(atLimitMultibyte).byteLength).toBe(LEDGER_MAX_READ_BYTES);
      expect(parseLedgerReadResult(atLimitMultibyte).state).toBe('live');

      const overLimitMultibyte = paddedMultibyteResultJson(LEDGER_MAX_READ_BYTES + 1, glyph);
      expect(encoder.encode(overLimitMultibyte).byteLength).toBe(LEDGER_MAX_READ_BYTES + 1);
      const overSpy = vi.spyOn(JSON, 'parse');
      expectSanitizedReadError(() => parseLedgerReadResult(overLimitMultibyte));
      expect(overSpy).not.toHaveBeenCalled();
      overSpy.mockRestore();
    }
  });
});
