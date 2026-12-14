import {
  parseWorkspaceReadRequest,
  parseWorkspaceReadResult,
  type WorkspaceReadRequest,
  type WorkspaceReadResult,
} from './readContract';

export type WorkspaceTransport = (
  request: WorkspaceReadRequest,
  signal: AbortSignal,
) => Promise<{ status: number; body: string }>;

export type WorkspaceReadPolicy = { now: () => number; maxAgeMs: number };

type SnapshotResult = Extract<WorkspaceReadResult, { state: 'live' | 'cached' }>;

const TIMEOUT_MS = 5000;
const MAX_READ_BYTES = 4_194_304;
const SNAPSHOT_SOURCE = 'savant_live_snapshot';
const UTF8_ENCODER = new TextEncoder();

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function isSnapshot(result: WorkspaceReadResult): result is SnapshotResult {
  return result.state === 'live' || result.state === 'cached';
}

function ownValue(obj: Record<string, unknown>, key: string): unknown {
  if (!Object.prototype.hasOwnProperty.call(obj, key)) {
    throw new TypeError('Invalid workspace read');
  }
  return obj[key];
}

function projectWorkspace(raw: unknown): { workspace_id: string; name: string; status: string } {
  if (!isPlainObject(raw)) {
    throw new TypeError('Invalid workspace read');
  }
  const workspace_id = ownValue(raw, 'workspace_id');
  const name = ownValue(raw, 'name');
  const status = ownValue(raw, 'status');
  if (typeof workspace_id !== 'string' || typeof name !== 'string' || typeof status !== 'string') {
    throw new TypeError('Invalid workspace read');
  }
  return { workspace_id, name, status };
}

function readPolicy(policy: WorkspaceReadPolicy): number | null {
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
  transport: WorkspaceTransport,
  request: WorkspaceReadRequest,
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
    const response = await Promise.race([call, expiry]);
    return response;
  } finally {
    clearTimeout(timer);
  }
}

function parseSnapshot(body: string): WorkspaceReadResult | null {
  if (body.length > MAX_READ_BYTES || UTF8_ENCODER.encode(body).byteLength > MAX_READ_BYTES) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return null;
  }
  if (!isPlainObject(parsed)) {
    return null;
  }

  const status = ownValue(parsed, 'status');
  if (status === 'denied' || status === 'forbidden') {
    return { state: 'denied' };
  }
  if (status !== 'ok') {
    return null;
  }
  if (ownValue(parsed, 'source') !== SNAPSHOT_SOURCE) {
    return null;
  }
  if (ownValue(parsed, 'metadata_only') !== true || ownValue(parsed, 'read_only') !== true) {
    return null;
  }
  const fetchedAt = ownValue(parsed, 'fetched_at');
  if (typeof fetchedAt !== 'string') {
    return null;
  }
  const rawWorkspaces = ownValue(parsed, 'workspaces');
  if (!Array.isArray(rawWorkspaces)) {
    return null;
  }

  const workspaces = rawWorkspaces.map((item) => projectWorkspace(item));
  return parseWorkspaceReadResult(
    JSON.stringify({
      state: 'live',
      source: SNAPSHOT_SOURCE,
      fetched_at: fetchedAt,
      workspaces,
    }),
  );
}

export async function readWorkspaces(
  transport: WorkspaceTransport,
  policy: WorkspaceReadPolicy,
): Promise<WorkspaceReadResult> {
  try {
    const maxAgeMs = readPolicy(policy);
    if (maxAgeMs === null || typeof transport !== 'function') {
      return { state: 'unavailable' };
    }

    const request = parseWorkspaceReadRequest({ operation: 'listWorkspaces' });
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

    const liveResult = parseSnapshot(body);
    if (liveResult === null) {
      return { state: 'unavailable' };
    }
    if (!isSnapshot(liveResult)) {
      return liveResult;
    }

    const nowMs: unknown = policy.now();
    if (typeof nowMs !== 'number' || !Number.isFinite(nowMs)) {
      return { state: 'unavailable' };
    }
    const fetchedAtMs = Date.parse(liveResult.fetched_at);
    if (!Number.isFinite(fetchedAtMs) || fetchedAtMs > nowMs) {
      return { state: 'unavailable' };
    }
    if (nowMs - fetchedAtMs <= maxAgeMs) {
      return liveResult;
    }
    return parseWorkspaceReadResult(
      JSON.stringify({
        state: 'cached',
        source: SNAPSHOT_SOURCE,
        fetched_at: liveResult.fetched_at,
        workspaces: liveResult.workspaces,
      }),
    );
  } catch {
    return { state: 'unavailable' };
  }
}
