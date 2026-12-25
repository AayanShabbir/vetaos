import type { CoreBridge } from '../core/contract';
import {
  parseWorkspaceReadRequest,
  parseWorkspaceReadResult,
  type Workspace,
  type WorkspaceReadRequest,
  type WorkspaceReadResult,
} from '../workspace/readContract';
import { parseLedgerReadRequest, parseLedgerReadResult } from '../ledger/ledgerContract';
import type { LedgerTransport } from '../ledger/ledgerReader';
import type { DesktopRequestBridge } from '../requests/requestAdapter';
import { parseMachineReadResult, type MachineReadResult } from '../data/machine';

export const OWNER_ACCOUNT_ID = 'owner';

export type LocalSnapshot = {
  source: 'savant_live_snapshot';
  fetched_at: string;
  workspaces: Workspace[];
};

export type LocalDraft = {
  workspace_id: string;
  title: string;
  body: string;
};

export type LocalCacheReadResult =
  | { state: 'absent' }
  | { state: 'cached'; savedAt: string; snapshot: LocalSnapshot };

export type LocalDraftReadResult =
  | { state: 'absent' }
  | { state: 'present'; updatedAt: string; draft: LocalDraft };

export type LocalCacheWriteResult = { ok: true; savedAt: string } | { ok: false; reason?: string };
export type LocalDraftWriteResult = { ok: true; updatedAt: string } | { ok: false; reason?: string };
export type LocalDraftDeleteResult = { ok: true; deleted: boolean } | { ok: false; reason?: string };
export type LocalDraftCancelResult = { ok: true; canceled: boolean } | { ok: false; reason?: string };
export type LocalDraftReserveResult = { ok: true; reservation: string } | { ok: false; reason?: string };
export type LocalDraftCompleteResult = { ok: true; completed: boolean } | { ok: false; reason?: string };

type DesktopLocalStoreBridge = {
  cache: {
    read: (accountId: string) => Promise<unknown>;
    write: (accountId: string, snapshot: LocalSnapshot) => Promise<unknown>;
  };
  draft: {
    read: (accountId: string) => Promise<unknown>;
    reserve?: (accountId: string) => Promise<unknown>;
    write: (accountId: string, draft: LocalDraft) => Promise<unknown>;
    delete: (accountId: string) => Promise<unknown>;
    writeOwned?: (accountId: string, draft: LocalDraft, owner: string) => Promise<unknown>;
    complete?: (accountId: string, owner: string) => Promise<unknown>;
    deleteOwned?: (accountId: string, owner: string) => Promise<unknown>;
    cancel?: (accountId: string, owner: string) => Promise<unknown>;
  };
};

type DesktopWorkspaceBridge = {
  listWorkspaces: (request: WorkspaceReadRequest) => Promise<unknown>;
  store?: DesktopLocalStoreBridge;
  listRuns?: (request: { operation: 'listRuns'; limit: number }) => Promise<unknown>;
  machine?: () => Promise<unknown>;
  dispatch?: DesktopRequestBridge;
  /** `veta-core`, see src/core/contract.ts. */
  core?: CoreBridge;
};

declare global {
  interface Window {
    vetaosDesktop?: DesktopWorkspaceBridge;
  }
}

export function hasDesktopWorkspaceBridge(): boolean {
  if (typeof window === 'undefined') return false;
  const bridge = window.vetaosDesktop;
  return Boolean(bridge && typeof bridge.listWorkspaces === 'function');
}

export async function readDesktopWorkspaces(): Promise<WorkspaceReadResult | null> {
  if (!hasDesktopWorkspaceBridge()) return null;
  const bridge = window.vetaosDesktop;
  if (!bridge) return null;
  try {
    const request = parseWorkspaceReadRequest({ operation: 'listWorkspaces' });
    const raw = await bridge.listWorkspaces(request);
    const serialized = JSON.stringify(raw);
    if (typeof serialized !== 'string') return { state: 'unavailable' };
    return parseWorkspaceReadResult(serialized);
  } catch {
    return { state: 'unavailable' };
  }
}

/**
 * P5b: desktop-only live ledger transport. Browser mode has no bridge, so callers
 * keep P5a's `unavailableLedgerTransport` and never reach the Engine.
 */
export function desktopLedgerTransport(): LedgerTransport | null {
  if (typeof window === 'undefined') return null;
  const listRuns = window.vetaosDesktop?.listRuns;
  if (typeof listRuns !== 'function') return null;
  return async (request) => {
    try {
      const body = JSON.stringify(await listRuns(parseLedgerReadRequest(request)));
      const parsed = parseLedgerReadResult(body);
      if (parsed.state === 'denied') return { status: 401, body: '' };
      if (parsed.state !== 'live' && parsed.state !== 'cached') return { status: 503, body: '' };
      return { status: 200, body };
    } catch {
      return { status: 503, body: '' };
    }
  };
}

/** Browser mode has no bridge, so the screen keeps "Not read yet" and shows no values. */
export async function readDesktopMachine(): Promise<MachineReadResult> {
  if (typeof window === 'undefined') return { state: 'not-available' };
  const machine = window.vetaosDesktop?.machine;
  if (typeof machine !== 'function') return { state: 'not-available' };
  try {
    return parseMachineReadResult(await machine());
  } catch {
    return { state: 'unavailable' };
  }
}

const ACCOUNT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  const names = Object.keys(value);
  return names.length === allowed.length && allowed.every((key) => names.includes(key));
}

function parseLocalSnapshot(value: unknown): LocalSnapshot | null {
  if (!isRecord(value)) return null;
  if (!hasExactKeys(value, ['source', 'fetched_at', 'workspaces'])) return null;
  if (value.source !== 'savant_live_snapshot') return null;
  if (typeof value.fetched_at !== 'string' || !Array.isArray(value.workspaces)) return null;
  const workspaces: Workspace[] = [];
  for (const item of value.workspaces) {
    if (!isRecord(item) || !hasExactKeys(item, ['workspace_id', 'name', 'status'])) return null;
    if (
      typeof item.workspace_id !== 'string' ||
      typeof item.name !== 'string' ||
      typeof item.status !== 'string'
    ) {
      return null;
    }
    workspaces.push({
      workspace_id: item.workspace_id,
      name: item.name,
      status: item.status,
    });
  }
  return { source: 'savant_live_snapshot', fetched_at: value.fetched_at, workspaces };
}

function parseLocalDraft(value: unknown): LocalDraft | null {
  if (!isRecord(value) || !hasExactKeys(value, ['workspace_id', 'title', 'body'])) return null;
  if (
    typeof value.workspace_id !== 'string' ||
    typeof value.title !== 'string' ||
    typeof value.body !== 'string'
  ) {
    return null;
  }
  return { workspace_id: value.workspace_id, title: value.title, body: value.body };
}

function getLocalStore(): DesktopLocalStoreBridge | null {
  if (typeof window === 'undefined') return null;
  const store = window.vetaosDesktop?.store;
  if (!store) return null;
  if (typeof store.cache?.read !== 'function' || typeof store.cache?.write !== 'function') return null;
  if (
    typeof store.draft?.read !== 'function' ||
    typeof store.draft?.write !== 'function' ||
    typeof store.draft?.delete !== 'function'
  ) {
    return null;
  }
  return store;
}

export function hasDesktopLocalStoreBridge(): boolean {
  return getLocalStore() !== null;
}

export async function readLocalCache(accountId: string): Promise<LocalCacheReadResult> {
  const store = getLocalStore();
  if (!store || !ACCOUNT_ID_RE.test(accountId)) return { state: 'absent' };
  try {
    const raw = await store.cache.read(accountId);
    if (!isRecord(raw) || raw.state !== 'cached' || typeof raw.savedAt !== 'string') {
      return { state: 'absent' };
    }
    const snapshot = parseLocalSnapshot(raw.snapshot);
    if (!snapshot) return { state: 'absent' };
    return { state: 'cached', savedAt: raw.savedAt, snapshot };
  } catch {
    return { state: 'absent' };
  }
}

export async function writeLocalCache(
  accountId: string,
  snapshot: LocalSnapshot,
): Promise<LocalCacheWriteResult> {
  const store = getLocalStore();
  if (!store || !ACCOUNT_ID_RE.test(accountId)) return { ok: false, reason: 'denied' };
  try {
    const raw = await store.cache.write(accountId, snapshot);
    if (isRecord(raw) && raw.ok === true && typeof raw.savedAt === 'string') {
      return { ok: true, savedAt: raw.savedAt };
    }
    return isRecord(raw) && typeof raw.reason === 'string'
      ? { ok: false, reason: raw.reason }
      : { ok: false };
  } catch {
    return { ok: false, reason: 'denied' };
  }
}

export async function readLocalDraft(accountId: string): Promise<LocalDraftReadResult> {
  const store = getLocalStore();
  if (!store || !ACCOUNT_ID_RE.test(accountId)) return { state: 'absent' };
  try {
    const raw = await store.draft.read(accountId);
    if (!isRecord(raw) || raw.state !== 'present' || typeof raw.updatedAt !== 'string') {
      return { state: 'absent' };
    }
    const draft = parseLocalDraft(raw.draft);
    if (!draft) return { state: 'absent' };
    return { state: 'present', updatedAt: raw.updatedAt, draft };
  } catch {
    return { state: 'absent' };
  }
}

export async function writeLocalDraft(
  accountId: string,
  draft: LocalDraft,
): Promise<LocalDraftWriteResult> {
  const store = getLocalStore();
  if (!store || !ACCOUNT_ID_RE.test(accountId)) return { ok: false, reason: 'denied' };
  try {
    const raw = await store.draft.write(accountId, draft);
    if (isRecord(raw) && raw.ok === true && typeof raw.updatedAt === 'string') {
      return { ok: true, updatedAt: raw.updatedAt };
    }
    return isRecord(raw) && typeof raw.reason === 'string'
      ? { ok: false, reason: raw.reason }
      : { ok: false };
  } catch {
    return { ok: false, reason: 'denied' };
  }
}

export async function deleteLocalDraft(accountId: string): Promise<LocalDraftDeleteResult> {
  const store = getLocalStore();
  if (!store || !ACCOUNT_ID_RE.test(accountId)) return { ok: false, reason: 'denied' };
  try {
    const raw = await store.draft.delete(accountId);
    if (isRecord(raw) && raw.ok === true && typeof raw.deleted === 'boolean') {
      return { ok: true, deleted: raw.deleted };
    }
    return isRecord(raw) && typeof raw.reason === 'string'
      ? { ok: false, reason: raw.reason }
      : { ok: false };
  } catch {
    return { ok: false, reason: 'denied' };
  }
}

export async function reserveLocalDraft(accountId: string): Promise<LocalDraftReserveResult> {
  const store = getLocalStore();
  const reserve = store?.draft.reserve;
  if (!store || typeof reserve !== 'function' || !ACCOUNT_ID_RE.test(accountId)) {
    return { ok: false, reason: 'denied' };
  }
  try {
    const raw = await reserve.call(store.draft, accountId);
    if (isRecord(raw) && raw.ok === true && typeof raw.reservation === 'string') {
      return { ok: true, reservation: raw.reservation };
    }
    return isRecord(raw) && typeof raw.reason === 'string'
      ? { ok: false, reason: raw.reason }
      : { ok: false };
  } catch {
    return { ok: false, reason: 'denied' };
  }
}

export async function writeOwnedLocalDraft(
  accountId: string,
  draft: LocalDraft,
  owner: string,
): Promise<LocalDraftWriteResult> {
  const store = getLocalStore();
  const writeOwned = store?.draft.writeOwned;
  if (!store || typeof writeOwned !== 'function' || !ACCOUNT_ID_RE.test(accountId) || !ACCOUNT_ID_RE.test(owner)) {
    return { ok: false, reason: 'denied' };
  }
  try {
    const raw = await writeOwned.call(store.draft, accountId, draft, owner);
    if (isRecord(raw) && raw.ok === true && typeof raw.updatedAt === 'string') {
      return { ok: true, updatedAt: raw.updatedAt };
    }
    return isRecord(raw) && typeof raw.reason === 'string'
      ? { ok: false, reason: raw.reason }
      : { ok: false };
  } catch {
    return { ok: false, reason: 'denied' };
  }
}

export async function completeOwnedLocalDraft(
  accountId: string,
  owner: string,
): Promise<LocalDraftCompleteResult> {
  const store = getLocalStore();
  const complete = store?.draft.complete;
  if (!store || typeof complete !== 'function' || !ACCOUNT_ID_RE.test(accountId) || !ACCOUNT_ID_RE.test(owner)) {
    return { ok: false, reason: 'denied' };
  }
  try {
    const raw = await complete.call(store.draft, accountId, owner);
    if (isRecord(raw) && raw.ok === true && typeof raw.completed === 'boolean') {
      return { ok: true, completed: raw.completed };
    }
    return isRecord(raw) && typeof raw.reason === 'string'
      ? { ok: false, reason: raw.reason }
      : { ok: false };
  } catch {
    return { ok: false, reason: 'denied' };
  }
}

export async function deleteOwnedLocalDraft(
  accountId: string,
  owner: string,
): Promise<LocalDraftDeleteResult> {
  const store = getLocalStore();
  const deleteOwned = store?.draft.deleteOwned;
  if (
    !store ||
    typeof deleteOwned !== 'function' ||
    !ACCOUNT_ID_RE.test(accountId) ||
    !ACCOUNT_ID_RE.test(owner)
  ) {
    return { ok: false, reason: 'denied' };
  }
  try {
    const raw = await deleteOwned.call(store.draft, accountId, owner);
    if (isRecord(raw) && raw.ok === true && typeof raw.deleted === 'boolean') {
      return { ok: true, deleted: raw.deleted };
    }
    return isRecord(raw) && typeof raw.reason === 'string'
      ? { ok: false, reason: raw.reason }
      : { ok: false };
  } catch {
    return { ok: false, reason: 'denied' };
  }
}

export async function cancelOwnedLocalDraft(
  accountId: string,
  owner: string,
): Promise<LocalDraftCancelResult> {
  const store = getLocalStore();
  const cancel = store?.draft.cancel;
  if (!store || typeof cancel !== 'function' || !ACCOUNT_ID_RE.test(accountId) || !ACCOUNT_ID_RE.test(owner)) {
    return { ok: false, reason: 'denied' };
  }
  try {
    const raw = await cancel.call(store.draft, accountId, owner);
    if (isRecord(raw) && raw.ok === true && typeof raw.canceled === 'boolean') {
      return { ok: true, canceled: raw.canceled };
    }
    return isRecord(raw) && typeof raw.reason === 'string'
      ? { ok: false, reason: raw.reason }
      : { ok: false };
  } catch {
    return { ok: false, reason: 'denied' };
  }
}
