import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseWorkspaceReadRequest,
  parseWorkspaceReadResult,
  type WorkspaceReadRequest,
  type WorkspaceReadResult,
} from './readContract';

const MAX_READ_BYTES = 4_194_304;
const VALID_FETCHED_AT = '2026-12-13T00:00:00Z';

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
  expect((caught as TypeError).message).toBe('Invalid workspace read');
}

function buildMultibyteSnapshotJson(targetBytes: number, glyph: string): string {
  const prefix =
    '{"state":"live","source":"savant_live_snapshot","fetched_at":"2026-12-13T00:00:00Z","workspaces":[{"workspace_id":"ws-mb","name":"';
  const suffix = '","status":"open"}]}';
  const encoder = new TextEncoder();
  const overhead = encoder.encode(prefix + suffix).byteLength;
  const glyphBytes = encoder.encode(glyph).byteLength;
  const remaining = targetBytes - overhead;
  const count = Math.floor(remaining / glyphBytes);
  const padCount = remaining - count * glyphBytes;
  return `${prefix}${glyph.repeat(count)}${'a'.repeat(padCount)}${suffix}`;
}

describe('readContract', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('rejects denied result carrying workspaces with sanitized TypeError', () => {
    const payload = JSON.stringify({
      state: 'denied',
      workspaces: [{ workspace_id: 'ws-1', name: 'Secret Workspace', status: 'open' }],
    });
    expectSanitizedReadError(() => parseWorkspaceReadResult(payload));
  });

  describe('parseWorkspaceReadRequest', () => {
    it('accepts exact plain { operation: "listWorkspaces" } request', () => {
      const parsed: WorkspaceReadRequest = parseWorkspaceReadRequest({
        operation: 'listWorkspaces',
      });
      expect(parsed).toEqual({ operation: 'listWorkspaces' });
      expect(Object.keys(parsed)).toEqual(['operation']);
    });

    it('rejects non-plain values, arrays, primitives, built-ins, and class instances', () => {
      class RequestBox {
        operation = 'listWorkspaces';
      }

      const invalidInputs: unknown[] = [
        null,
        undefined,
        true,
        false,
        0,
        42,
        'listWorkspaces',
        Symbol('listWorkspaces'),
        () => ({ operation: 'listWorkspaces' }),
        [],
        ['listWorkspaces'],
        Object.assign([], { operation: 'listWorkspaces' }),
        new Map([['operation', 'listWorkspaces']]),
        new Date(),
        new RequestBox(),
        Object.assign(Object.create({ customProto: true }), { operation: 'listWorkspaces' }),
        Object.create({ operation: 'listWorkspaces' }),
      ];

      for (const value of invalidInputs) {
        expectSanitizedReadError(() => parseWorkspaceReadRequest(value));
      }
    });

    it('rejects missing, invalid, or extra own keys', () => {
      const invalidRequests: unknown[] = [
        {},
        { operation: '' },
        { operation: 'listTasks' },
        { operation: 'listWorkspaces ' },
        { operation: 123 },
        { operation: null },
        { operation: 'listWorkspaces', url: 'http://127.0.0.1:9999/x' },
        { operation: 'listWorkspaces', headers: { Authorization: 'Bearer secret_header_token' } },
        { operation: 'listWorkspaces', path: '/etc/passwd' },
        { operation: 'listWorkspaces', filePath: '/etc/passwd' },
        { operation: 'listWorkspaces', params: {} },
        { operation: 'listWorkspaces', extra: undefined },
      ];

      for (const value of invalidRequests) {
        expectSanitizedReadError(() => parseWorkspaceReadRequest(value));
      }
    });

    it('rejects inherited, non-enumerable, and symbol-bearing properties', () => {
      const inherited = Object.assign(Object.create({ extra: 1 }), {
        operation: 'listWorkspaces',
      });

      const nonEnumerableExtra = { operation: 'listWorkspaces' };
      Object.defineProperty(nonEnumerableExtra, 'hidden', {
        value: '/etc/passwd',
        enumerable: false,
      });

      const nonEnumerableOp = {};
      Object.defineProperty(nonEnumerableOp, 'operation', {
        value: 'listWorkspaces',
        enumerable: false,
      });

      const enumSymbol = {
        operation: 'listWorkspaces',
        [Symbol('x')]: 1,
      };

      const nonEnumSymbol = { operation: 'listWorkspaces' };
      Object.defineProperty(nonEnumSymbol, Symbol('hidden'), {
        value: 1,
        enumerable: false,
      });

      for (const value of [
        inherited,
        nonEnumerableExtra,
        nonEnumerableOp,
        enumSymbol,
        nonEnumSymbol,
      ]) {
        expectSanitizedReadError(() => parseWorkspaceReadRequest(value));
      }
    });

    it('rejects getter properties without invoking getters', () => {
      let opGetterCalls = 0;
      const opGetterReq = {};
      Object.defineProperty(opGetterReq, 'operation', {
        enumerable: true,
        get() {
          opGetterCalls += 1;
          return 'listWorkspaces';
        },
      });
      expectSanitizedReadError(() => parseWorkspaceReadRequest(opGetterReq));
      expect(opGetterCalls).toBe(0);

      let enumExtraGetterCalls = 0;
      const enumExtraGetterReq: Record<string, unknown> = { operation: 'listWorkspaces' };
      Object.defineProperty(enumExtraGetterReq, 'url', {
        enumerable: true,
        get() {
          enumExtraGetterCalls += 1;
          return 'http://localhost:9999/x';
        },
      });
      expectSanitizedReadError(() => parseWorkspaceReadRequest(enumExtraGetterReq));
      expect(enumExtraGetterCalls).toBe(0);

      let hiddenExtraGetterCalls = 0;
      const hiddenExtraGetterReq: Record<string, unknown> = { operation: 'listWorkspaces' };
      Object.defineProperty(hiddenExtraGetterReq, 'secret', {
        enumerable: false,
        get() {
          hiddenExtraGetterCalls += 1;
          return 'secret_value';
        },
      });
      expectSanitizedReadError(() => parseWorkspaceReadRequest(hiddenExtraGetterReq));
      expect(hiddenExtraGetterCalls).toBe(0);
    });
  });

  describe('parseWorkspaceReadResult', () => {
    it('accepts denied and unavailable states with exact keys', () => {
      const denied: WorkspaceReadResult = parseWorkspaceReadResult('{"state":"denied"}');
      expect(denied).toEqual({ state: 'denied' });

      const unavailable: WorkspaceReadResult = parseWorkspaceReadResult('{"state":"unavailable"}');
      expect(unavailable).toEqual({ state: 'unavailable' });
    });

    it('accepts live and cached snapshots with exact Workspace projection and empty lists', () => {
      const livePayload = JSON.stringify({
        state: 'live',
        source: 'savant_live_snapshot',
        fetched_at: VALID_FETCHED_AT,
        workspaces: [
          { workspace_id: 'ws-1', name: 'Alpha', status: 'open' },
          { workspace_id: 'ws-2', name: 'Beta', status: 'closed' },
        ],
      });
      const live = parseWorkspaceReadResult(livePayload);
      expect(live).toEqual({
        state: 'live',
        source: 'savant_live_snapshot',
        fetched_at: VALID_FETCHED_AT,
        workspaces: [
          { workspace_id: 'ws-1', name: 'Alpha', status: 'open' },
          { workspace_id: 'ws-2', name: 'Beta', status: 'closed' },
        ],
      });

      const cachedFetchedAt = '2026-12-12T18:30:45.123Z';
      const cachedPayload = JSON.stringify({
        state: 'cached',
        source: 'savant_live_snapshot',
        fetched_at: cachedFetchedAt,
        workspaces: [{ workspace_id: 'ws-3', name: 'Cached', status: 'open' }],
      });
      const cached = parseWorkspaceReadResult(cachedPayload);
      expect(cached).toEqual({
        state: 'cached',
        source: 'savant_live_snapshot',
        fetched_at: cachedFetchedAt,
        workspaces: [{ workspace_id: 'ws-3', name: 'Cached', status: 'open' }],
      });

      const emptyLive = parseWorkspaceReadResult(
        JSON.stringify({
          state: 'live',
          source: 'savant_live_snapshot',
          fetched_at: VALID_FETCHED_AT,
          workspaces: [],
        }),
      );
      expect(emptyLive).toEqual({
        state: 'live',
        source: 'savant_live_snapshot',
        fetched_at: VALID_FETCHED_AT,
        workspaces: [],
      });

      const emptyCached = parseWorkspaceReadResult(
        JSON.stringify({
          state: 'cached',
          source: 'savant_live_snapshot',
          fetched_at: cachedFetchedAt,
          workspaces: [],
        }),
      );
      expect(emptyCached).toEqual({
        state: 'cached',
        source: 'savant_live_snapshot',
        fetched_at: cachedFetchedAt,
        workspaces: [],
      });
    });

    it('accepts valid UTC ISO-8601 Z instants including leap day and 1 to 6 fractional digits', () => {
      const validTimestamps = [
        '2026-12-13T00:00:00Z',
        '2026-01-01T12:34:56.1Z',
        '2026-06-15T08:09:10.123Z',
        '2024-02-29T23:59:59.123456Z',
      ];

      for (const fetchedAt of validTimestamps) {
        const parsed = parseWorkspaceReadResult(
          JSON.stringify({
            state: 'live',
            source: 'savant_live_snapshot',
            fetched_at: fetchedAt,
            workspaces: [],
          }),
        );
        expect(parsed).toEqual({
          state: 'live',
          source: 'savant_live_snapshot',
          fetched_at: fetchedAt,
          workspaces: [],
        });
      }
    });

    it('rejects non-string inputs with sanitized TypeError', () => {
      const nonStrings: unknown[] = [
        null,
        undefined,
        123,
        true,
        { state: 'denied' },
        ['denied'],
        new String('{"state":"denied"}'),
        new Uint8Array([123, 125]),
      ];

      for (const value of nonStrings) {
        expectSanitizedReadError(() => parseWorkspaceReadResult(value as unknown as string));
      }
    });

    it('rejects malformed JSON and non-object roots without exposing SyntaxError or secrets', () => {
      const invalidPayloads = [
        '{not valid json secret_token_987 /etc/passwd',
        '',
        '   ',
        'null',
        '[]',
        'true',
        '123',
        '"denied"',
      ];

      for (const payload of invalidPayloads) {
        expectSanitizedReadError(() => parseWorkspaceReadResult(payload));
      }
    });

    it('enforces exact 4194304 UTF-8 byte cap on ASCII whitespace before JSON.parse', () => {
      const base = '{"state":"denied"}';
      const encoder = new TextEncoder();

      const atLimit = base + ' '.repeat(MAX_READ_BYTES - base.length);
      expect(encoder.encode(atLimit).byteLength).toBe(MAX_READ_BYTES);
      expect(parseWorkspaceReadResult(atLimit)).toEqual({ state: 'denied' });

      const overLimit = base + ' '.repeat(MAX_READ_BYTES + 1 - base.length);
      expect(encoder.encode(overLimit).byteLength).toBe(MAX_READ_BYTES + 1);

      const parseSpy = vi.spyOn(JSON, 'parse');
      expectSanitizedReadError(() => parseWorkspaceReadResult(overLimit));
      expect(parseSpy).toHaveBeenCalledTimes(0);
    });

    it('enforces 4194304 UTF-8 byte cap on multibyte workspace names before JSON.parse', () => {
      const encoder = new TextEncoder();

      const atLimitAcute = buildMultibyteSnapshotJson(MAX_READ_BYTES, 'é');
      expect(atLimitAcute.length).toBeLessThan(MAX_READ_BYTES);
      expect(encoder.encode(atLimitAcute).byteLength).toBe(MAX_READ_BYTES);
      const parsedAtLimit = parseWorkspaceReadResult(atLimitAcute);
      expect(parsedAtLimit.state).toBe('live');

      const overLimitAcute = buildMultibyteSnapshotJson(MAX_READ_BYTES + 1, 'é');
      expect(overLimitAcute.length).toBeLessThan(MAX_READ_BYTES);
      expect(encoder.encode(overLimitAcute).byteLength).toBe(MAX_READ_BYTES + 1);

      const parseSpyAcute = vi.spyOn(JSON, 'parse');
      expectSanitizedReadError(() => parseWorkspaceReadResult(overLimitAcute));
      expect(parseSpyAcute).toHaveBeenCalledTimes(0);
      parseSpyAcute.mockRestore();

      const overLimitRocket = buildMultibyteSnapshotJson(MAX_READ_BYTES + 1, '🚀');
      expect(overLimitRocket.length).toBeLessThan(MAX_READ_BYTES);
      expect(encoder.encode(overLimitRocket).byteLength).toBe(MAX_READ_BYTES + 1);

      const parseSpyRocket = vi.spyOn(JSON, 'parse');
      expectSanitizedReadError(() => parseWorkspaceReadResult(overLimitRocket));
      expect(parseSpyRocket).toHaveBeenCalledTimes(0);
    });

    it('rejects denied and unavailable results with extra keys or __proto__', () => {
      const invalidTerminalStates = [
        '{"state":"denied","reason":"forbidden"}',
        '{"state":"denied","source":"savant_live_snapshot"}',
        '{"state":"denied","__proto__":{}}',
        '{"state":"unavailable","workspaces":[]}',
        JSON.stringify({ state: 'unavailable', error: 'http://localhost:9999/x' }),
        '{"state":"unavailable","__proto__":{}}',
      ];

      for (const payload of invalidTerminalStates) {
        expectSanitizedReadError(() => parseWorkspaceReadResult(payload));
      }
    });

    it('rejects live and cached results with missing keys, extra keys, __proto__, or invalid state', () => {
      const invalidSnapshots = [
        '{}',
        JSON.stringify({ state: 'live', source: 'savant_live_snapshot', fetched_at: VALID_FETCHED_AT }),
        JSON.stringify({ state: 'live', fetched_at: VALID_FETCHED_AT, workspaces: [] }),
        JSON.stringify({ state: 'live', source: 'savant_live_snapshot', workspaces: [] }),
        JSON.stringify({
          state: 'live',
          source: 'savant_live_snapshot',
          fetched_at: VALID_FETCHED_AT,
          workspaces: [],
          tasks: [],
        }),
        JSON.stringify({
          state: 'cached',
          source: 'savant_live_snapshot',
          fetched_at: VALID_FETCHED_AT,
          workspaces: [],
          summary: { workspaces_total: 0 },
        }),
        JSON.stringify({
          state: 'live',
          source: 'savant_live_snapshot',
          fetched_at: VALID_FETCHED_AT,
          workspaces: [],
          note: 'leaked',
        }),
        `{"state":"live","source":"savant_live_snapshot","fetched_at":"${VALID_FETCHED_AT}","workspaces":[],"__proto__":{}}`,
        JSON.stringify({
          state: 'demo',
          source: 'savant_live_snapshot',
          fetched_at: VALID_FETCHED_AT,
          workspaces: [],
        }),
        JSON.stringify({
          state: 'ok',
          source: 'savant_live_snapshot',
          fetched_at: VALID_FETCHED_AT,
          workspaces: [],
        }),
        JSON.stringify({
          state: 'live',
          source: 'savant_live_snapshot',
          fetched_at: VALID_FETCHED_AT,
          workspaces: {},
        }),
      ];

      for (const payload of invalidSnapshots) {
        expectSanitizedReadError(() => parseWorkspaceReadResult(payload));
      }
    });

    it('rejects unknown or demo sources without coercion', () => {
      for (const state of ['live', 'cached'] as const) {
        for (const source of ['design_sample', 'demo', 'savant', '', null, 123]) {
          const payload = JSON.stringify({
            state,
            source,
            fetched_at: VALID_FETCHED_AT,
            workspaces: [],
          });
          expectSanitizedReadError(() => parseWorkspaceReadResult(payload));
        }
      }
    });

    it('rejects workspaces with leaked fields, missing fields, __proto__, or blank/non-string values', () => {
      const invalidWorkspaces: string[] = [
        JSON.stringify({
          workspace_id: 'ws-1',
          name: 'Alpha',
          status: 'open',
          tasks: [],
        }),
        JSON.stringify({
          workspace_id: 'ws-1',
          name: 'Alpha',
          status: 'open',
          description: 'leaked',
        }),
        JSON.stringify({
          workspace_id: 'ws-1',
          name: 'Alpha',
          status: 'open',
          priority: 'high',
        }),
        JSON.stringify({
          workspace_id: 'ws-1',
          name: 'Alpha',
          status: 'open',
          secret: 'sk_secret_123',
        }),
        JSON.stringify({
          workspace_id: 'ws-1',
          name: 'Alpha',
          status: 'open',
          created_at: VALID_FETCHED_AT,
        }),
        JSON.stringify({
          workspace_id: 'ws-1',
          name: 'Alpha',
          status: 'open',
          updated_at: VALID_FETCHED_AT,
        }),
        '{"workspace_id":"ws-1","name":"Alpha","status":"open","__proto__":{}}',
        JSON.stringify({ workspace_id: 'ws-1', name: 'Alpha' }),
        JSON.stringify({ workspace_id: 'ws-1', status: 'open' }),
        JSON.stringify({ name: 'Alpha', status: 'open' }),
        'null',
        '[]',
        '"ws-1"',
        '123',
      ];

      for (const wsJson of invalidWorkspaces) {
        const payload = `{"state":"live","source":"savant_live_snapshot","fetched_at":"${VALID_FETCHED_AT}","workspaces":[${wsJson}]}`;
        expectSanitizedReadError(() => parseWorkspaceReadResult(payload));
      }

      const blankValues: unknown[] = ['', '   ', '\t\n', null, 123, true, {}];
      for (const badVal of blankValues) {
        for (const field of ['workspace_id', 'name', 'status'] as const) {
          const ws: Record<string, unknown> = {
            workspace_id: 'ws-1',
            name: 'Alpha',
            status: 'open',
          };
          ws[field] = badVal;
          const payload = JSON.stringify({
            state: 'live',
            source: 'savant_live_snapshot',
            fetched_at: VALID_FETCHED_AT,
            workspaces: [ws],
          });
          expectSanitizedReadError(() => parseWorkspaceReadResult(payload));
        }
      }
    });

    it('rejects duplicate workspace_id values in live and cached snapshots', () => {
      for (const state of ['live', 'cached'] as const) {
        const payload = JSON.stringify({
          state,
          source: 'savant_live_snapshot',
          fetched_at: VALID_FETCHED_AT,
          workspaces: [
            { workspace_id: 'ws-dup', name: 'First', status: 'open' },
            { workspace_id: 'ws-dup', name: 'Second', status: 'closed' },
          ],
        });
        expectSanitizedReadError(() => parseWorkspaceReadResult(payload));
      }
    });

    it('rejects invalid fetched_at dates, times, and non-UTC-Z formats', () => {
      const invalidTimestamps: unknown[] = [
        '2025-02-29T00:00:00Z',
        '1900-02-29T00:00:00Z',
        '2026-04-31T00:00:00Z',
        '2026-00-10T00:00:00Z',
        '2026-13-01T00:00:00Z',
        '2026-01-00T00:00:00Z',
        '2026-01-32T00:00:00Z',
        '2026-12-13T24:00:00Z',
        '2026-12-13T23:60:00Z',
        '2026-12-13T23:59:60Z',
        '2026-12-13T12:30Z',
        '2026-12-13T12:30:00.1234567Z',
        '2026-12-13T12:30:00.Z',
        '2026-12-13T12:30:00z',
        '2026-12-13t12:30:00Z',
        '2026-12-13 12:30:00Z',
        '2026-12-13T12:30:00+00:00',
        '2026-12-13T12:30:00-05:00',
        '2026-12-13',
        '',
        '   ',
        1765627200000,
        null,
      ];

      for (const badTs of invalidTimestamps) {
        const payload = JSON.stringify({
          state: 'live',
          source: 'savant_live_snapshot',
          fetched_at: badTs,
          workspaces: [],
        });
        expectSanitizedReadError(() => parseWorkspaceReadResult(payload));
      }
    });
  });
});
