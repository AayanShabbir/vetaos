export type RequestKind = 'change' | 'report';
export type RequestState = 'draft' | 'active' | 'checking' | 'done' | 'needs_owner' | 'stopped';

export type RequestRun = {
  run_id: string;
  parent_run_id: string | null;
  harness: string;
  kind: string;
  state: string;
  retry_of: string | null;
};

type RequestSummary = {
  request_id: string;
  state: RequestState;
  reason: string | null;
  checked: boolean;
  kind: RequestKind;
  goal: string;
  repo: string;
  lead_harness: string;
  harnesses: string[];
  runs_used: number;
  max_runs: number;
};

export type RequestRow = RequestSummary & { created_at: string; deadline_at: string | null };

export type RequestDetail = RequestSummary & {
  base_sha: string;
  paths: string[];
  max_minutes: number;
  repair_rounds: number;
  patch_sha256: string | null;
  digest: string;
  runs: RequestRun[];
};

export type RequestResult = {
  request_id: string;
  kind: RequestKind;
  state: RequestState;
  reason: string | null;
  checked: boolean;
  run_id: string | null;
  harness: string | null;
  run_kind: string | null;
  code: string | null;
  report: string | null;
  patch: string | null;
  patch_sha256: string | null;
  runs: RequestRun[];
};

export type RequestEvent = {
  run_id: string;
  seq: number;
  type: string;
  state: string | null;
  at: string;
  payload: Record<string, unknown> | null;
};

export type RequestPage = { requests: RequestRow[]; next: string | null };
export type RequestBatch = { events: RequestEvent[]; after: string | null; ended: boolean };

export type Reply<T> =
  | { state: 'live'; fetched_at: string; data: T }
  | { state: 'denied' | 'unavailable' | 'unreachable' | 'declined' }
  | { state: 'rejected'; code: string };

export type ActionReply = {
  state: 'accepted' | 'denied' | 'unavailable' | 'unreachable' | 'declined' | 'indeterminate';
} | { state: 'rejected'; code: string };
export type CreateReply = ActionReply | { state: 'accepted'; request_id: string };

type Check = (value: unknown) => boolean;
type Checks = Record<string, Check>;

const UTC_INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?Z$/;
const DIGEST_RE = /^[0-9a-f]{64}$/;
const REQUEST_STATES = ['draft', 'active', 'checking', 'done', 'needs_owner', 'stopped'];
const RUN_STATES = ['queued', 'running', 'stopping', 'succeeded', 'failed', 'cancelled', 'unknown'];

function invalid(): never {
  throw new TypeError('Invalid request reply');
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const isText: Check = (value) => typeof value === 'string' && value.trim().length > 0;
const isString: Check = (value) => typeof value === 'string';
const isBoolean: Check = (value) => typeof value === 'boolean';
const isCount: Check = (value) => Number.isSafeInteger(value) && (value as number) >= 0;
const isDigest: Check = (value) => typeof value === 'string' && DIGEST_RE.test(value);
const isTextList: Check = (value) => Array.isArray(value) && value.length > 0 && value.every(isText);
const orNull =
  (check: Check): Check =>
  (value) =>
    value === null || check(value);
const oneOf =
  (values: readonly string[]): Check =>
  (value) =>
    typeof value === 'string' && values.includes(value);

export function isUtcInstant(value: unknown): value is string {
  if (typeof value !== 'string' || !UTC_INSTANT_RE.test(value)) return false;
  const ms = Date.parse(value);
  // The round trip refuses dates such as 30 February.
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 19) === value.slice(0, 19);
}

/** Every key must be present and valid, and no other key may appear. */
function parse<T>(raw: unknown, checks: Checks): T {
  if (!isPlainObject(raw)) invalid();
  const keys = Object.keys(checks);
  if (Object.keys(raw).length !== keys.length) invalid();
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(raw, key) || !checks[key]?.(raw[key])) invalid();
  }
  return raw as T;
}

const isRun: Check = (value) =>
  Boolean(
    parse<RequestRun>(value, {
      run_id: isText,
      parent_run_id: orNull(isText),
      harness: isText,
      kind: isText,
      state: oneOf(RUN_STATES),
      retry_of: orNull(isText),
    }),
  );
const isRuns: Check = (value) => Array.isArray(value) && value.every(isRun);

const SUMMARY: Checks = {
  request_id: isText,
  state: oneOf(REQUEST_STATES),
  reason: orNull(isString),
  checked: isBoolean,
  kind: oneOf(['change', 'report']),
  goal: isText,
  repo: isText,
  lead_harness: isText,
  harnesses: isTextList,
  runs_used: isCount,
  max_runs: isCount,
};

function parseChecked<T extends { checked: boolean; kind: string; state: string }>(raw: unknown, checks: Checks): T {
  const item = parse<T>(raw, checks);
  if (item.checked !== (item.kind === 'change' && item.state === 'done')) invalid();
  return item;
}

function parseReply<T>(raw: unknown, keys: Checks, build: (body: Record<string, unknown>) => T): Reply<T> {
  if (!isPlainObject(raw)) invalid();
  if (raw.state !== 'live') {
    const action = parseAction(raw);
    if (action.state === 'accepted' || action.state === 'indeterminate') invalid();
    return action as Reply<T>;
  }
  const body = parse<Record<string, unknown>>(raw, {
    state: oneOf(['live']),
    fetched_at: isUtcInstant,
    ...keys,
  });
  return { state: 'live', fetched_at: body.fetched_at as string, data: build(body) };
}

function parseAction(raw: unknown): ActionReply {
  if (isPlainObject(raw) && raw.state === 'rejected') {
    return parse<ActionReply>(raw, { state: isText, code: isText });
  }
  return parse<ActionReply>(raw, {
    state: oneOf(['accepted', 'denied', 'unavailable', 'unreachable', 'declined', 'indeterminate']),
  });
}

export const parseActionReply = parseAction;

export function parseCreateReply(raw: unknown): CreateReply {
  if (isPlainObject(raw) && raw.state === 'accepted') {
    return parse<CreateReply>(raw, { state: isText, request_id: isText });
  }
  return parseAction(raw);
}

export function parseListReply(raw: unknown): Reply<RequestPage> {
  return parseReply(raw, { requests: Array.isArray, next: orNull(isText) }, (body) => {
    const requests = (body.requests as unknown[]).map((row) =>
      parseChecked<RequestRow>(row, { ...SUMMARY, created_at: isUtcInstant, deadline_at: orNull(isUtcInstant) }),
    );
    if (new Set(requests.map((row) => row.request_id)).size !== requests.length) invalid();
    return { requests, next: body.next as string | null };
  });
}

export function parseRequestReply(raw: unknown, requestId: string): Reply<RequestDetail> {
  return parseReply(raw, { request: isPlainObject }, (body) => {
    const request = parseChecked<RequestDetail>(body.request, {
      ...SUMMARY,
      base_sha: isText,
      paths: isTextList,
      max_minutes: isCount,
      repair_rounds: isCount,
      patch_sha256: orNull(isDigest),
      digest: isDigest,
      runs: isRuns,
    });
    return request.request_id === requestId ? request : invalid();
  });
}

export function parseResultReply(raw: unknown, requestId: string): Reply<RequestResult> {
  return parseReply(raw, { result: isPlainObject }, (body) => {
    const result = parseChecked<RequestResult>(body.result, {
      request_id: isText,
      kind: oneOf(['change', 'report']),
      state: oneOf(['done', 'needs_owner', 'stopped']),
      reason: orNull(isString),
      checked: isBoolean,
      run_id: orNull(isText),
      harness: orNull(isText),
      run_kind: orNull(isText),
      code: orNull(isString),
      report: orNull(isString),
      patch: orNull(isString),
      patch_sha256: orNull(isDigest),
      runs: isRuns,
    });
    return result.request_id === requestId ? result : invalid();
  });
}

export function parseWatchReply(raw: unknown): Reply<RequestBatch> {
  return parseReply(raw, { events: Array.isArray, after: orNull(isText), ended: isBoolean }, (body) => ({
    events: (body.events as unknown[]).map((event) =>
      parse<RequestEvent>(event, {
        run_id: isText,
        seq: isCount,
        type: isText,
        state: orNull(isString),
        at: isUtcInstant,
        payload: orNull(isPlainObject),
      }),
    ),
    after: body.after as string | null,
    ended: body.ended as boolean,
  }));
}
