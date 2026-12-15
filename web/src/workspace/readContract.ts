import type { SavantWorkspace } from '../data/savant';

export type Workspace = Pick<SavantWorkspace, 'workspace_id' | 'name' | 'status'>;

export type WorkspaceReadRequest = {
  operation: 'listWorkspaces';
};

export type WorkspaceReadResult =
  | { state: 'denied' }
  | { state: 'unavailable' }
  | {
      state: 'live' | 'cached';
      source: 'savant_live_snapshot';
      fetched_at: string;
      workspaces: Workspace[];
    };

const MAX_READ_BYTES = 4_194_304;
const UTF8_ENCODER = new TextEncoder();
const UTC_INSTANT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?Z$/;

function invalidRead(): never {
  throw new TypeError('Invalid workspace read');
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

function parseWorkspace(raw: unknown): Workspace {
  if (!isPlainObject(raw) || !hasExactKeys(raw, ['workspace_id', 'name', 'status'])) {
    invalidRead();
  }
  const workspace_id = requireNonBlankString(readOwnDataProperty(raw, 'workspace_id'));
  const name = requireNonBlankString(readOwnDataProperty(raw, 'name'));
  const status = requireNonBlankString(readOwnDataProperty(raw, 'status'));
  return { workspace_id, name, status };
}

export function parseWorkspaceReadRequest(value: unknown): WorkspaceReadRequest {
  if (!isPlainObject(value) || !hasExactKeys(value, ['operation'])) {
    invalidRead();
  }
  const operation = readOwnDataProperty(value, 'operation');
  if (operation !== 'listWorkspaces') {
    invalidRead();
  }
  return { operation: 'listWorkspaces' };
}

export function parseWorkspaceReadResult(json: string): WorkspaceReadResult {
  if (typeof json !== 'string') {
    invalidRead();
  }
  if (json.length > MAX_READ_BYTES || UTF8_ENCODER.encode(json).byteLength > MAX_READ_BYTES) {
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
  if (!hasExactKeys(parsed, ['state', 'source', 'fetched_at', 'workspaces'])) {
    invalidRead();
  }
  const source = readOwnDataProperty(parsed, 'source');
  if (source !== 'savant_live_snapshot') {
    invalidRead();
  }
  const fetched_at = readOwnDataProperty(parsed, 'fetched_at');
  if (!isValidUtcInstant(fetched_at)) {
    invalidRead();
  }
  const rawWorkspaces = readOwnDataProperty(parsed, 'workspaces');
  if (!Array.isArray(rawWorkspaces)) {
    invalidRead();
  }
  const seenIds = new Set<string>();
  const workspaces: Workspace[] = [];
  for (const item of rawWorkspaces) {
    const ws = parseWorkspace(item);
    if (seenIds.has(ws.workspace_id)) {
      invalidRead();
    }
    seenIds.add(ws.workspace_id);
    workspaces.push(ws);
  }
  return {
    state,
    source: 'savant_live_snapshot',
    fetched_at,
    workspaces,
  };
}
