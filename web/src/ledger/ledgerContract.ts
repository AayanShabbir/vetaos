export type LedgerRunState =
  | 'queued'
  | 'running'
  | 'stopping'
  | 'succeeded'
  | 'failed'
  | 'cancelled'
  | 'unknown';

export type LedgerRun = {
  run_id: string;
  command_id: string;
  state: LedgerRunState;
  started_at: string;
  ended_at: string | null;
  receipt_ref: string | null;
};

export type LedgerReadRequest = {
  operation: 'listRuns';
  limit: number;
};

export type LedgerReadResult =
  | { state: 'denied' }
  | { state: 'unavailable' }
  | {
      state: 'live' | 'cached';
      source: 'engine_ledger';
      fetched_at: string;
      runs: LedgerRun[];
    };

export const LEDGER_MAX_LIMIT = 200;
export const LEDGER_MAX_READ_BYTES = 4_194_304;
export const LEDGER_UNAVAILABLE_LABEL = 'Unavailable · Engine ledger could not be read';

const LEDGER_RUN_STATES: ReadonlySet<string> = new Set([
  'queued',
  'running',
  'stopping',
  'succeeded',
  'failed',
  'cancelled',
  'unknown',
]);

const UTF8_ENCODER = new TextEncoder();
const UTC_INSTANT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?Z$/;

function invalidRead(): never {
  throw new TypeError('Invalid ledger read');
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Object.getOwnPropertySymbols(value).length === 0
  );
}

function hasExactKeys(obj: Record<string, unknown>, allowed: readonly string[]): boolean {
  const names = Object.getOwnPropertyNames(obj);
  if (names.length !== allowed.length) {
    return false;
  }
  for (const key of allowed) {
    if (!names.includes(key)) {
      return false;
    }
  }
  return true;
}

function readOwnDataProperty(obj: Record<string, unknown>, key: string): unknown {
  const desc = Object.getOwnPropertyDescriptor(obj, key);
  if (!desc || !desc.enumerable || !('value' in desc)) {
    invalidRead();
  }
  return desc.value;
}

function requireNonBlankString(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    invalidRead();
  }
  return value;
}

function isValidUtcInstant(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const match = UTC_INSTANT_RE.exec(value);
  if (!match) {
    return false;
  }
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

function parseLedgerRun(raw: unknown): LedgerRun {
  if (
    !isPlainObject(raw) ||
    !hasExactKeys(raw, ['run_id', 'command_id', 'state', 'started_at', 'ended_at', 'receipt_ref'])
  ) {
    invalidRead();
  }
  const run_id = requireNonBlankString(readOwnDataProperty(raw, 'run_id'));
  const command_id = requireNonBlankString(readOwnDataProperty(raw, 'command_id'));
  const state = readOwnDataProperty(raw, 'state');
  if (typeof state !== 'string' || !LEDGER_RUN_STATES.has(state)) {
    invalidRead();
  }
  const started_at = readOwnDataProperty(raw, 'started_at');
  if (!isValidUtcInstant(started_at)) {
    invalidRead();
  }
  const ended_at = readOwnDataProperty(raw, 'ended_at');
  if (ended_at !== null && !isValidUtcInstant(ended_at)) {
    invalidRead();
  }
  const receipt_ref = readOwnDataProperty(raw, 'receipt_ref');
  if (receipt_ref !== null) {
    requireNonBlankString(receipt_ref);
  }
  return {
    run_id,
    command_id,
    state: state as LedgerRunState,
    started_at,
    ended_at: ended_at as string | null,
    receipt_ref: receipt_ref as string | null,
  };
}

export function parseLedgerReadRequest(value: unknown): LedgerReadRequest {
  if (!isPlainObject(value) || !hasExactKeys(value, ['operation', 'limit'])) {
    invalidRead();
  }
  const operation = readOwnDataProperty(value, 'operation');
  if (operation !== 'listRuns') {
    invalidRead();
  }
  const limit = readOwnDataProperty(value, 'limit');
  if (
    typeof limit !== 'number' ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > LEDGER_MAX_LIMIT
  ) {
    invalidRead();
  }
  return { operation: 'listRuns', limit };
}

export function parseLedgerReadResult(json: string): LedgerReadResult {
  if (typeof json !== 'string') {
    invalidRead();
  }
  if (json.length > LEDGER_MAX_READ_BYTES || UTF8_ENCODER.encode(json).byteLength > LEDGER_MAX_READ_BYTES) {
    invalidRead();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    invalidRead();
  }
  if (!isPlainObject(parsed)) {
    invalidRead();
  }
  const state = readOwnDataProperty(parsed, 'state');
  if (state === 'denied') {
    if (!hasExactKeys(parsed, ['state'])) {
      invalidRead();
    }
    return { state: 'denied' };
  }
  if (state === 'unavailable') {
    if (!hasExactKeys(parsed, ['state'])) {
      invalidRead();
    }
    return { state: 'unavailable' };
  }
  if (state !== 'live' && state !== 'cached') {
    invalidRead();
  }
  if (!hasExactKeys(parsed, ['state', 'source', 'fetched_at', 'runs'])) {
    invalidRead();
  }
  const source = readOwnDataProperty(parsed, 'source');
  if (source !== 'engine_ledger') {
    invalidRead();
  }
  const fetched_at = readOwnDataProperty(parsed, 'fetched_at');
  if (!isValidUtcInstant(fetched_at)) {
    invalidRead();
  }
  const rawRuns = readOwnDataProperty(parsed, 'runs');
  if (!Array.isArray(rawRuns)) {
    invalidRead();
  }
  const seenIds = new Set<string>();
  const runs: LedgerRun[] = [];
  for (const item of rawRuns) {
    const run = parseLedgerRun(item);
    if (seenIds.has(run.run_id)) {
      invalidRead();
    }
    seenIds.add(run.run_id);
    runs.push(run);
  }
  return {
    state,
    source: 'engine_ledger',
    fetched_at,
    runs,
  };
}
