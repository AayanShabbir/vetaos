import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  parseWorkspaceReadRequest,
  parseWorkspaceReadResult,
  type WorkspaceReadResult,
} from './readContract';
import {
  readWorkspaces,
  type WorkspaceReadPolicy,
  type WorkspaceTransport,
} from './readAdapter';

const MAX_READ_BYTES = 4_194_304;
const FETCHED_AT = '2026-12-13T00:00:00Z';
const FETCHED_AT_MS = Date.parse(FETCHED_AT);

type SnapshotResult = Extract<WorkspaceReadResult, { state: 'live' | 'cached' }>;

const RAW_WORKSPACE = {
  workspace_id: 'ws-alpha',
  name: 'Alpha',
  status: 'open',
  description: 'leaked description secret',
  priority: 'high',
  session_count: 12,
  created_at: FETCHED_AT,
  updated_at: FETCHED_AT,
};

const LIVE_RESULT: WorkspaceReadResult = {
  state: 'live',
  source: 'savant_live_snapshot',
  fetched_at: FETCHED_AT,
  workspaces: [{ workspace_id: 'ws-alpha', name: 'Alpha', status: 'open' }],
};

const SENTINEL_WORKSPACE = {
  workspace_id: 'ws-sentinel',
  name: 'Sentinel Confidential Workspace',
  status: 'open',
};

const SENTINEL_BODY = JSON.stringify({
  status: 'forbidden',
  source: 'savant_live_snapshot',
  metadata_only: true,
  read_only: true,
  fetched_at: FETCHED_AT,
  workspaces: [SENTINEL_WORKSPACE],
});

function policy(overrides: Partial<WorkspaceReadPolicy> = {}): WorkspaceReadPolicy {
  return { now: () => FETCHED_AT_MS, maxAgeMs: 60_000, ...overrides };
}

function snapshotJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    status: 'ok',
    source: 'savant_live_snapshot',
    metadata_only: true,
    read_only: true,
    note: 'metadata only',
    fetched_at: FETCHED_AT,
    summary: { workspaces_total: 1, workspaces_open: 1, tasks_total: 0, dependency_edges: 0 },
    workspaces: [RAW_WORKSPACE],
    tasks: [],
    ...overrides,
  });
}

function respond(status: number, body: string): WorkspaceTransport {
  return async () => ({ status, body });
}

function snapshotResult(result: WorkspaceReadResult): SnapshotResult {
  if (result.state !== 'live' && result.state !== 'cached') {
    throw new TypeError(`expected snapshot state, received ${result.state}`);
  }
  return result;
}

function trappingResponse(
  status: number,
  body: string,
  reads: { count: number },
): { status: number; body: string } {
  const response = { status } as { status: number; body: string };
  Object.defineProperty(response, 'body', {
    enumerable: true,
    get() {
      reads.count += 1;
      return body;
    },
  });
  return response;
}

function paddedSnapshotJson(targetBytes: number, glyph: string): string {
  const head =
    '{"status":"ok","source":"savant_live_snapshot","metadata_only":true,"read_only":true,"note":"metadata only","fetched_at":"' +
    FETCHED_AT +
    '","summary":{"workspaces_total":1,"workspaces_open":1,"tasks_total":0,"dependency_edges":0},"workspaces":[{"workspace_id":"ws-alpha","name":"Alpha","status":"open","description":"';
  const tail =
    '","priority":"high","session_count":12,"created_at":"' +
    FETCHED_AT +
    '","updated_at":"' +
    FETCHED_AT +
    '"}],"tasks":[]}';
  const encoder = new TextEncoder();
  const remaining = targetBytes - encoder.encode(head + tail).byteLength;
  const glyphBytes = encoder.encode(glyph).byteLength;
  const count = Math.floor(remaining / glyphBytes);
  const remainder = remaining - count * glyphBytes;
  return `${head}${glyph.repeat(count)}${'a'.repeat(remainder)}${tail}`;
}

async function expectUnavailable(bodies: string[]): Promise<void> {
  const results = await Promise.all(
    bodies.map((body) => readWorkspaces(respond(200, body), policy())),
  );
  expect(results).toEqual(bodies.map(() => ({ state: 'unavailable' })));
}

describe('readWorkspaces transport contract', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('resolves denied without exposing the sentinel workspace when the bridge answers HTTP 403', async () => {
    const transport = respond(403, SENTINEL_BODY);

    const result = await readWorkspaces(transport, policy());

    expect(result).toEqual({ state: 'denied' });
  });

  it('resolves denied before reading the body of an HTTP 401 carrying valid workspace JSON', async () => {
    const reads = { count: 0 };
    const transport: WorkspaceTransport = async () => trappingResponse(401, SENTINEL_BODY, reads);

    const result = await readWorkspaces(transport, policy());

    expect(result).toEqual({ state: 'denied' });
    expect(reads.count).toBe(0);
  });

  it('resolves denied without reading the body of an HTTP 403 carrying valid workspace JSON', async () => {
    const reads = { count: 0 };
    const transport: WorkspaceTransport = async () => trappingResponse(403, SENTINEL_BODY, reads);

    const result = await readWorkspaces(transport, policy());

    expect(result).toEqual({ state: 'denied' });
    expect(reads.count).toBe(0);
  });

  it('sends one typed listWorkspaces request and a fresh private AbortSignal per call', async () => {
    const fetchMock = vi.fn(() => Promise.reject(new Error('fetch must not be used')));
    vi.stubGlobal('fetch', fetchMock);
    const requests: unknown[] = [];
    const signals: AbortSignal[] = [];
    const transport: WorkspaceTransport = async (request, signal) => {
      requests.push(request);
      signals.push(signal);
      return { status: 200, body: snapshotJson() };
    };

    await readWorkspaces(transport, policy());
    await readWorkspaces(transport, policy());

    expect(requests).toEqual([
      { operation: 'listWorkspaces' },
      { operation: 'listWorkspaces' },
    ]);
    expect(requests).toEqual(requests.map((request) => parseWorkspaceReadRequest(request)));
    expect(signals.map((signal) => signal instanceof AbortSignal)).toEqual([true, true]);
    expect(signals[0]).not.toBe(signals[1]);
    expect(signals.map((signal) => signal.aborted)).toEqual([false, false]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not write to the console on denial or transport failure', async () => {
    const logSpy = vi.spyOn(console, 'log');
    const infoSpy = vi.spyOn(console, 'info');
    const warnSpy = vi.spyOn(console, 'warn');
    const errorSpy = vi.spyOn(console, 'error');
    const debugSpy = vi.spyOn(console, 'debug');
    const failing: WorkspaceTransport = async () => {
      throw new Error('bridge exploded with secret upstream detail');
    };

    await expect(readWorkspaces(respond(403, SENTINEL_BODY), policy())).resolves.toEqual({
      state: 'denied',
    });
    await expect(readWorkspaces(failing, policy())).resolves.toEqual({ state: 'unavailable' });

    expect(
      [logSpy, infoSpy, warnSpy, errorSpy, debugSpy].map((spy) => spy.mock.calls.length),
    ).toEqual([0, 0, 0, 0, 0]);
  });
});

describe('readWorkspaces timeout', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('aborts and resolves unavailable after 5000 ms when the transport ignores the signal', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let signal: AbortSignal | undefined;
    const transport: WorkspaceTransport = (_request, requestSignal) => {
      signal = requestSignal;
      return new Promise<{ status: number; body: string }>(() => {});
    };

    const pending = readWorkspaces(transport, policy());
    let settled: WorkspaceReadResult | undefined;
    void pending.then((value) => {
      settled = value;
    });

    await vi.advanceTimersByTimeAsync(4_999);
    expect(settled).toBeUndefined();

    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toEqual({ state: 'unavailable' });
    expect(signal?.aborted).toBe(true);
  });

  it('ignores a late resolution after the timeout and does not retry', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let calls = 0;
    const transport: WorkspaceTransport = () => {
      calls += 1;
      return new Promise<{ status: number; body: string }>((resolve) => {
        setTimeout(() => resolve({ status: 200, body: snapshotJson() }), 6_000);
      });
    };

    const pending = readWorkspaces(transport, policy());
    await vi.advanceTimersByTimeAsync(5_000);
    await expect(pending).resolves.toEqual({ state: 'unavailable' });

    await vi.advanceTimersByTimeAsync(1_000);
    await expect(pending).resolves.toEqual({ state: 'unavailable' });
    expect(calls).toBe(1);
  });

  it('ignores a late rejection after the timeout without an unhandled rejection', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    try {
      const transport: WorkspaceTransport = () =>
        new Promise<{ status: number; body: string }>((_resolve, reject) => {
          setTimeout(() => reject(new Error('late upstream failure')), 6_000);
        });

      const pending = readWorkspaces(transport, policy());
      await vi.advanceTimersByTimeAsync(5_000);
      await expect(pending).resolves.toEqual({ state: 'unavailable' });

      await vi.advanceTimersByTimeAsync(1_000);
      await new Promise<void>((resolve) => setImmediate(resolve));
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(unhandled).toEqual([]);
    } finally {
      process.off('unhandledRejection', onUnhandled);
    }
  });
});

describe('readWorkspaces unavailable outcomes', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolves unavailable for every non-200 HTTP status', async () => {
    const statuses = [500, 502, 503, 504, 400, 404, 301, 302, 204, 199];
    const results = await Promise.all(
      statuses.map((status) => readWorkspaces(respond(status, snapshotJson()), policy())),
    );

    expect(results).toEqual(statuses.map(() => ({ state: 'unavailable' })));
  });

  it('resolves unavailable when the transport throws synchronously or rejects', async () => {
    const throwing: WorkspaceTransport = () => {
      throw new Error('sync transport failure');
    };
    const rejecting: WorkspaceTransport = () => Promise.reject(new Error('async transport failure'));

    await expect(readWorkspaces(throwing, policy())).resolves.toEqual({ state: 'unavailable' });
    await expect(readWorkspaces(rejecting, policy())).resolves.toEqual({ state: 'unavailable' });
  });

  it('resolves unavailable for malformed JSON or non-object top-level data', async () => {
    await expectUnavailable(['{not json', '', '   ', 'null', '[]', 'true', '123', '"ok"', '{}']);
  });

  it('does not fall back to a cached snapshot after denial or error', async () => {
    let call = 0;
    const transport: WorkspaceTransport = async () => {
      call += 1;
      if (call === 1) {
        return { status: 200, body: snapshotJson() };
      }
      if (call === 2) {
        return { status: 403, body: SENTINEL_BODY };
      }
      return { status: 503, body: JSON.stringify({ status: 'unavailable' }) };
    };

    await expect(readWorkspaces(transport, policy())).resolves.toEqual(LIVE_RESULT);
    await expect(readWorkspaces(transport, policy())).resolves.toEqual({ state: 'denied' });
    await expect(readWorkspaces(transport, policy())).resolves.toEqual({ state: 'unavailable' });
  });
});

describe('readWorkspaces body byte cap', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolves unavailable for a non-string body without calling JSON.parse', async () => {
    const parseSpy = vi.spyOn(JSON, 'parse');
    const transport = (async () => ({
      status: 200,
      body: 123 as unknown as string,
    })) satisfies WorkspaceTransport;

    await expect(readWorkspaces(transport, policy())).resolves.toEqual({ state: 'unavailable' });
    expect(parseSpy).not.toHaveBeenCalled();
  });

  it('rejects an ASCII body one byte over the cap before JSON.parse', async () => {
    const encoder = new TextEncoder();
    const valid = snapshotJson();
    const body = valid + ' '.repeat(MAX_READ_BYTES + 1 - encoder.encode(valid).byteLength);
    expect(encoder.encode(body).byteLength).toBe(MAX_READ_BYTES + 1);
    const parseSpy = vi.spyOn(JSON, 'parse');

    await expect(readWorkspaces(respond(200, body), policy())).resolves.toEqual({
      state: 'unavailable',
    });
    expect(parseSpy).not.toHaveBeenCalled();
  });

  it('rejects a multibyte body one byte over the cap before JSON.parse', async () => {
    const encoder = new TextEncoder();
    for (const glyph of ['é', '🚀']) {
      const body = paddedSnapshotJson(MAX_READ_BYTES + 1, glyph);
      expect(body.length).toBeLessThan(MAX_READ_BYTES);
      expect(encoder.encode(body).byteLength).toBe(MAX_READ_BYTES + 1);
      const parseSpy = vi.spyOn(JSON, 'parse');

      await expect(readWorkspaces(respond(200, body), policy())).resolves.toEqual({
        state: 'unavailable',
      });
      expect(parseSpy).not.toHaveBeenCalled();
      parseSpy.mockRestore();
    }
  });

  it('accepts a multibyte body of exactly 4194304 UTF-8 bytes', async () => {
    const encoder = new TextEncoder();
    const body = paddedSnapshotJson(MAX_READ_BYTES, 'é');
    expect(encoder.encode(body).byteLength).toBe(MAX_READ_BYTES);

    const result = await readWorkspaces(respond(200, body), policy());

    expect(result).toEqual(LIVE_RESULT);
  });
});

describe('readWorkspaces snapshot parsing and projection', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolves denied for a 200 body reporting denied even with workspaces present', async () => {
    const body = snapshotJson({ status: 'denied', workspaces: [SENTINEL_WORKSPACE] });

    await expect(readWorkspaces(respond(200, body), policy())).resolves.toEqual({
      state: 'denied',
    });
  });

  it('resolves denied for a 200 body reporting forbidden even with workspaces present', async () => {
    const body = snapshotJson({ status: 'forbidden', workspaces: [SENTINEL_WORKSPACE] });

    await expect(readWorkspaces(respond(200, body), policy())).resolves.toEqual({
      state: 'denied',
    });
  });

  it('projects only workspace_id, name, and status and drops every other field', async () => {
    const result = await readWorkspaces(respond(200, snapshotJson()), policy());

    expect(result).toEqual(LIVE_RESULT);
    const snapshot = snapshotResult(result);
    expect(Object.keys(snapshot).sort()).toEqual([
      'fetched_at',
      'source',
      'state',
      'workspaces',
    ]);
    expect(snapshot.workspaces.map((workspace) => Object.keys(workspace).sort())).toEqual([
      ['name', 'status', 'workspace_id'],
    ]);
    expect(JSON.stringify(result)).not.toContain('leaked');
    expect(JSON.stringify(result)).not.toContain('session_count');
  });

  it('validates the projected snapshot with parseWorkspaceReadResult and keeps fetched_at verbatim', async () => {
    const fetchedAt = '2026-12-13T00:00:00.123456Z';
    const body = snapshotJson({ fetched_at: fetchedAt });

    const result = await readWorkspaces(
      respond(200, body),
      policy({ now: () => Date.parse(fetchedAt) }),
    );

    expect(result).toEqual({ ...LIVE_RESULT, fetched_at: fetchedAt });
    expect(parseWorkspaceReadResult(JSON.stringify(result))).toEqual(result);
  });

  it('rejects duplicate workspace_id values', async () => {
    await expectUnavailable([
      snapshotJson({
        workspaces: [
          { workspace_id: 'ws-dup', name: 'First', status: 'open' },
          { workspace_id: 'ws-dup', name: 'Second', status: 'closed' },
        ],
      }),
    ]);
  });

  it('rejects missing, invalid, or non-plain workspace items', async () => {
    const invalidItems: unknown[] = [
      null,
      [],
      'ws-alpha',
      42,
      true,
      { name: 'Alpha', status: 'open' },
      { workspace_id: 'ws-alpha', status: 'open' },
      { workspace_id: 'ws-alpha', name: 'Alpha' },
      { workspace_id: '   ', name: 'Alpha', status: 'open' },
      { workspace_id: 'ws-alpha', name: '', status: 'open' },
      { workspace_id: 'ws-alpha', name: 'Alpha', status: '  ' },
      { workspace_id: 123, name: 'Alpha', status: 'open' },
      { workspace_id: 'ws-alpha', name: 42, status: 'open' },
      { workspace_id: 'ws-alpha', name: 'Alpha', status: null },
    ];
    const bodies = invalidItems.map((item) => snapshotJson({ workspaces: [item] }));
    bodies.push(snapshotJson({ workspaces: 'nope' }));
    bodies.push(snapshotJson({ workspaces: {} }));
    bodies.push(snapshotJson({ workspaces: null }));
    bodies.push(snapshotJson({ workspaces: undefined }));

    await expectUnavailable(bodies);
  });

  it('rejects missing, false, or non-boolean trust flags', async () => {
    await expectUnavailable([
      snapshotJson({ metadata_only: false }),
      snapshotJson({ metadata_only: 'true' }),
      snapshotJson({ metadata_only: 1 }),
      snapshotJson({ metadata_only: undefined }),
      snapshotJson({ read_only: false }),
      snapshotJson({ read_only: 'true' }),
      snapshotJson({ read_only: 0 }),
      snapshotJson({ read_only: undefined }),
    ]);
  });

  it('rejects a snapshot status other than ok', async () => {
    await expectUnavailable([
      snapshotJson({ status: 'unavailable' }),
      snapshotJson({ status: 'live' }),
      snapshotJson({ status: 'OK' }),
      snapshotJson({ status: null }),
      snapshotJson({ status: true }),
      snapshotJson({ status: undefined }),
    ]);
  });

  it('rejects design_sample, demo, and unknown sources', async () => {
    await expectUnavailable([
      snapshotJson({ source: 'design_sample' }),
      snapshotJson({ source: 'demo' }),
      snapshotJson({ source: 'savant' }),
      snapshotJson({ source: '' }),
      snapshotJson({ source: null }),
      snapshotJson({ source: 123 }),
      snapshotJson({ source: undefined }),
    ]);
  });

  it('rejects malformed fetched_at values', async () => {
    await expectUnavailable([
      snapshotJson({ fetched_at: '2026-12-13' }),
      snapshotJson({ fetched_at: '2026-13-01T00:00:00Z' }),
      snapshotJson({ fetched_at: '2026-12-13T24:00:00Z' }),
      snapshotJson({ fetched_at: '2026-12-13T00:00:00+00:00' }),
      snapshotJson({ fetched_at: '2026-12-13T00:00:00z' }),
      snapshotJson({ fetched_at: '' }),
      snapshotJson({ fetched_at: 1765584000000 }),
      snapshotJson({ fetched_at: null }),
      snapshotJson({ fetched_at: undefined }),
    ]);
  });
});

describe('readWorkspaces policy', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('resolves unavailable for a non-finite or negative maxAgeMs', async () => {
    const invalidPolicy: WorkspaceReadPolicy[] = [
      { now: () => FETCHED_AT_MS, maxAgeMs: Number.NaN },
      { now: () => FETCHED_AT_MS, maxAgeMs: Number.POSITIVE_INFINITY },
      { now: () => FETCHED_AT_MS, maxAgeMs: Number.NEGATIVE_INFINITY },
      { now: () => FETCHED_AT_MS, maxAgeMs: -1 },
    ];

    const results = await Promise.all(
      invalidPolicy.map((readPolicy) =>
        readWorkspaces(respond(200, snapshotJson()), readPolicy),
      ),
    );

    expect(results).toEqual(invalidPolicy.map(() => ({ state: 'unavailable' })));
  });

  it('resolves unavailable when policy.now returns a non-finite value or throws', async () => {
    const invalidPolicy: WorkspaceReadPolicy[] = [
      { now: () => Number.NaN, maxAgeMs: 60_000 },
      { now: () => Number.POSITIVE_INFINITY, maxAgeMs: 60_000 },
      { now: () => Number.NEGATIVE_INFINITY, maxAgeMs: 60_000 },
      {
        now: () => {
          throw new Error('clock exploded');
        },
        maxAgeMs: 60_000,
      },
    ];

    const results = await Promise.all(
      invalidPolicy.map((readPolicy) =>
        readWorkspaces(respond(200, snapshotJson()), readPolicy),
      ),
    );

    expect(results).toEqual(invalidPolicy.map(() => ({ state: 'unavailable' })));
  });

  it('resolves unavailable when fetched_at is in the future', async () => {
    await expect(
      readWorkspaces(respond(200, snapshotJson()), policy({ now: () => FETCHED_AT_MS - 1 })),
    ).resolves.toEqual({ state: 'unavailable' });
  });

  it('labels a snapshot live at the max-age boundary and cached one millisecond older', async () => {
    const transport = respond(200, snapshotJson());

    await expect(readWorkspaces(transport, policy())).resolves.toEqual(LIVE_RESULT);
    await expect(
      readWorkspaces(transport, policy({ now: () => FETCHED_AT_MS + 1_000, maxAgeMs: 1_000 })),
    ).resolves.toEqual(LIVE_RESULT);
    await expect(
      readWorkspaces(transport, policy({ now: () => FETCHED_AT_MS + 1_001, maxAgeMs: 1_000 })),
    ).resolves.toEqual({ ...LIVE_RESULT, state: 'cached' });
    await expect(
      readWorkspaces(transport, policy({ now: () => FETCHED_AT_MS + 60_001 })),
    ).resolves.toEqual({ ...LIVE_RESULT, state: 'cached' });
  });
});

describe('readWorkspaces unavailable result isolation', () => {
  it('does not leak mutation of one unavailable result into the next read', async () => {
    const offline: WorkspaceTransport = async () => ({ status: 503, body: '' });
    const readPolicy: WorkspaceReadPolicy = { now: () => 0, maxAgeMs: 1000 };

    const first = await readWorkspaces(offline, readPolicy);
    expect(first).toEqual({ state: 'unavailable' });

    try {
      Reflect.set(first, 'workspaces', ['synthetic-marker']);
      const second = await readWorkspaces(offline, readPolicy);
      expect(second).toEqual({ state: 'unavailable' });
      expect(second).not.toBe(first);
    } finally {
      Reflect.deleteProperty(first, 'workspaces');
    }
  });
});
