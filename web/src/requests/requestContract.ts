export type RequestKind = 'change' | 'report';
export type RequestState = 'draft' | 'active' | 'checking' | 'done' | 'needs_owner' | 'stopped';

/** Null means unknown, never zero. */
export type RunUsage = {
  tokens_in: number | null;
  tokens_out: number | null;
  tokens_cached: number | null;
  cost_usd: number | null;
  cost_source: string | null;
};

/** The sum of the runs that said what they used, and how many did not. */
export type UsageTotal = { known: number | null; unknown_runs: number };

export type RequestUsage = {
  tokens_in: UsageTotal;
  tokens_out: UsageTotal;
  tokens_cached: UsageTotal;
  cost_usd: UsageTotal;
  cost_sources: string[];
};

export type RequestRun = {
  run_id: string;
  parent_run_id: string | null;
  harness: string;
  kind: string;
  state: string;
  retry_of: string | null;
  usage: RunUsage;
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

/** `run_states` are the states of the runs that may still be alive. */
export type RequestRow = RequestSummary & { created_at: string; deadline_at: string | null; run_states: string[] };

export type RequestDetail = RequestSummary & {
  base_sha: string;
  paths: string[];
  max_minutes: number;
  repair_rounds: number;
  patch_sha256: string | null;
  digest: string;
  runs: RequestRun[];
  usage: RequestUsage;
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
  usage: RequestUsage;
};

export type RequestEvent = {
  run_id: string;
  seq: number;
  type: string;
  state: string | null;
  at: string;
  payload: Record<string, unknown> | null;
};

export type EngineTool = {
  harness: string;
  enabled: boolean;
  version: string | null;
  queued: number;
  last_run_at: string | null;
  last_run_ok: boolean | null;
  last_error: string | null;
};

export type EngineTools = { tools: EngineTool[] };

export type UsageDayTotal = {
  day: string;
  harness: string;
  model: string | null;
  runs: number;
  tokens_in: UsageTotal;
  tokens_out: UsageTotal;
  tokens_cached: UsageTotal;
  cost_usd: UsageTotal;
  cost_sources: string[];
};

export type UsageDaily = {
  days: number;
  from: string;
  to: string;
  longest_run_seconds: number | null;
  totals: UsageDayTotal[];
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
const isShortText: Check = (value) => typeof value === 'string' && isText(value) && value.length <= 256;
const isDay: Check = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
};
const isString: Check = (value) => typeof value === 'string';
const isBoolean: Check = (value) => typeof value === 'boolean';
const isCount: Check = (value) => Number.isSafeInteger(value) && (value as number) >= 0;
const isAmount: Check = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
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

const isRunUsage: Check = (value) =>
  Boolean(
    parse<RunUsage>(value, {
      tokens_in: orNull(isCount),
      tokens_out: orNull(isCount),
      tokens_cached: orNull(isCount),
      cost_usd: orNull(isAmount),
      cost_source: orNull(isText),
    }),
  );
const totalOf =
  (check: Check): Check =>
  (value) =>
    Boolean(parse<UsageTotal>(value, { known: orNull(check), unknown_runs: isCount }));
const isUsage: Check = (value) =>
  Boolean(
    parse<RequestUsage>(value, {
      tokens_in: totalOf(isCount),
      tokens_out: totalOf(isCount),
      tokens_cached: totalOf(isCount),
      cost_usd: totalOf(isAmount),
      cost_sources: (sources) => Array.isArray(sources) && sources.every(isText),
    }),
  );

const isRun: Check = (value) =>
  Boolean(
    parse<RequestRun>(value, {
      run_id: isText,
      parent_run_id: orNull(isText),
      harness: isText,
      kind: isText,
      state: oneOf(RUN_STATES),
      retry_of: orNull(isText),
      usage: isRunUsage,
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
  const done = item.state === 'done';
  // Nothing unfinished is checked, and a finished change always is. A finished report can be either.
  if (item.checked ? !done : done && item.kind === 'change') invalid();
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
      parseChecked<RequestRow>(row, {
        ...SUMMARY,
        created_at: isUtcInstant,
        deadline_at: orNull(isUtcInstant),
        run_states: (states) => Array.isArray(states) && states.every(oneOf(RUN_STATES)),
      }),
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
      usage: isUsage,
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
      usage: isUsage,
    });
    return result.request_id === requestId ? result : invalid();
  });
}

const TOOL_CHECKS: Checks = {
  harness: isText,
  enabled: isBoolean,
  version: orNull(isShortText),
  queued: isCount,
  last_run_at: orNull(isUtcInstant),
  last_run_ok: orNull(isBoolean),
  last_error: orNull(isShortText),
};

const DAILY_TOTAL_CHECKS: Checks = {
  day: isDay,
  harness: isText,
  model: orNull(isShortText),
  runs: isCount,
  tokens_in: totalOf(isCount),
  tokens_out: totalOf(isCount),
  tokens_cached: totalOf(isCount),
  cost_usd: totalOf(isAmount),
  cost_sources: (sources) => Array.isArray(sources) && sources.every(isText),
};

export function parseToolsReply(raw: unknown): Reply<EngineTools> {
  return parseReply(raw, { tools: Array.isArray }, (body) => ({
    tools: (body.tools as unknown[]).map((tool) => parse<EngineTool>(tool, TOOL_CHECKS)),
  }));
}

export function parseUsageReply(raw: unknown): Reply<UsageDaily> {
  return parseReply(
    raw,
    {
      days: (days) => isCount(days) && (days as number) >= 1 && (days as number) <= 400,
      from: isDay,
      to: isDay,
      longest_run_seconds: orNull(isAmount),
      totals: Array.isArray,
    },
    (body) => ({
      days: body.days as number,
      from: body.from as string,
      to: body.to as string,
      longest_run_seconds: body.longest_run_seconds as number | null,
      totals: (body.totals as unknown[]).map((item) => parse<UsageDayTotal>(item, DAILY_TOTAL_CHECKS)),
    }),
  );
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
