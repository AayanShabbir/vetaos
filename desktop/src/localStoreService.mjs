import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const LOCAL_STORE_CHANNEL = 'vetaos:local-store';
export const STORE_DIR_NAME = 'vetaos-store';
export const CURRENT_SCHEMA_VERSION = 1;
export const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_SNAPSHOT_BYTES = 4_194_304;
export const MAX_DRAFT_BYTES = 262_144;
export const MAX_DRAFT_HISTORY = 8; // shortcut: restores up to 8 overlapping generations; raise if deeper stale chains matter.
export const ACCOUNT_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const OWNER_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

const ALLOWED_OPERATIONS = new Set([
  'cache.read',
  'cache.write',
  'draft.read',
  'draft.reserve',
  'draft.write',
  'draft.writeOwned',
  'draft.complete',
  'draft.delete',
  'draft.deleteOwned',
  'draft.cancel',
]);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1']);
const UTC_INSTANT_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?Z$/;

function denyError(code) {
  const err = new Error(code);
  err.code = code;
  return err;
}

function isPlainObject(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Object.getOwnPropertySymbols(value).length === 0
  );
}

function hasOwnDataKey(obj, key) {
  const desc = Object.getOwnPropertyDescriptor(obj, key);
  return Boolean(desc && desc.enumerable && 'value' in desc);
}

function hasExactKeys(obj, allowed) {
  const names = Object.getOwnPropertyNames(obj);
  if (names.length !== allowed.length) return false;
  for (const key of allowed) {
    if (!names.includes(key)) return false;
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    if (!desc || !desc.enumerable || !('value' in desc)) return false;
  }
  return true;
}

function ownValue(obj, key) {
  if (!Object.prototype.hasOwnProperty.call(obj, key)) throw new Error('malformed');
  return obj[key];
}

function isNonBlankString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidUtcInstant(value) {
  if (typeof value !== 'string') return false;
  const match = UTC_INSTANT_RE.exec(value);
  if (!match) return false;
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

function sameOrigin(urlString, expectedOrigin) {
  if (typeof urlString !== 'string') return false;
  try {
    return new URL(urlString).origin === expectedOrigin;
  } catch {
    return false;
  }
}

function normalizeSnapshot(raw) {
  if (!isPlainObject(raw) || !hasExactKeys(raw, ['source', 'fetched_at', 'workspaces'])) return null;
  const source = ownValue(raw, 'source');
  if (source !== 'savant_live_snapshot') return null;
  const fetchedAt = ownValue(raw, 'fetched_at');
  if (!isValidUtcInstant(fetchedAt)) return null;
  const rawWorkspaces = ownValue(raw, 'workspaces');
  if (!Array.isArray(rawWorkspaces)) return null;
  const seen = new Set();
  const workspaces = [];
  for (const item of rawWorkspaces) {
    if (!isPlainObject(item) || !hasExactKeys(item, ['workspace_id', 'name', 'status'])) return null;
    const workspace_id = ownValue(item, 'workspace_id');
    const name = ownValue(item, 'name');
    const status = ownValue(item, 'status');
    if (!isNonBlankString(workspace_id) || !isNonBlankString(name) || !isNonBlankString(status)) {
      return null;
    }
    if (seen.has(workspace_id)) return null;
    seen.add(workspace_id);
    workspaces.push({ workspace_id, name, status });
  }
  return { source: 'savant_live_snapshot', fetched_at: fetchedAt, workspaces };
}

function normalizeDraft(raw) {
  if (!isPlainObject(raw) || !hasExactKeys(raw, ['workspace_id', 'title', 'body'])) return null;
  const workspace_id = ownValue(raw, 'workspace_id');
  const title = ownValue(raw, 'title');
  const body = ownValue(raw, 'body');
  if (!isNonBlankString(workspace_id) || typeof title !== 'string' || typeof body !== 'string') {
    return null;
  }
  return { workspace_id, title, body };
}

function normalizeOrdinarySnapshot(raw) {
  if (!isPlainObject(raw) || !hasExactKeys(raw, ['updatedAt', 'draft'])) return null;
  const updatedAt = ownValue(raw, 'updatedAt');
  if (!isValidUtcInstant(updatedAt)) return null;
  const draft = normalizeDraft(ownValue(raw, 'draft'));
  if (!draft) return null;
  return { updatedAt, draft };
}

function normalizeOwnedSnapshot(raw) {
  if (!isPlainObject(raw) || !hasExactKeys(raw, ['updatedAt', 'draft', 'owner'])) return null;
  const updatedAt = ownValue(raw, 'updatedAt');
  if (!isValidUtcInstant(updatedAt)) return null;
  const draft = normalizeDraft(ownValue(raw, 'draft'));
  if (!draft) return null;
  const owner = ownValue(raw, 'owner');
  if (typeof owner !== 'string' || !OWNER_ID_RE.test(owner)) return null;
  return { updatedAt, draft, owner };
}

function normalizeStoredDraft(raw) {
  if (!isPlainObject(raw)) return null;
  if (hasExactKeys(raw, ['updatedAt', 'draft'])) return normalizeOrdinarySnapshot(raw);
  if (!hasExactKeys(raw, ['updatedAt', 'draft', 'owner', 'prior', 'history'])) return null;
  const updatedAt = ownValue(raw, 'updatedAt');
  if (!isValidUtcInstant(updatedAt)) return null;
  const draft = normalizeDraft(ownValue(raw, 'draft'));
  if (!draft) return null;
  const owner = ownValue(raw, 'owner');
  if (typeof owner !== 'string' || !OWNER_ID_RE.test(owner)) return null;
  const rawPrior = ownValue(raw, 'prior');
  let prior = null;
  if (rawPrior !== null) {
    prior = normalizeOrdinarySnapshot(rawPrior);
    if (!prior) return null;
  }
  const rawHistory = ownValue(raw, 'history');
  if (!Array.isArray(rawHistory) || rawHistory.length > MAX_DRAFT_HISTORY) return null;
  const history = [];
  for (const item of rawHistory) {
    const snapshot = normalizeOwnedSnapshot(item);
    if (!snapshot) return null;
    history.push(snapshot);
  }
  return { updatedAt, draft, owner, prior, history };
}

function normalizeV1(raw) {
  if (!isPlainObject(raw) || !hasExactKeys(raw, ['schemaVersion', 'cache', 'draft'])) {
    throw new Error('malformed');
  }
  if (ownValue(raw, 'schemaVersion') !== CURRENT_SCHEMA_VERSION) throw new Error('malformed');
  const rawCache = ownValue(raw, 'cache');
  const rawDraft = ownValue(raw, 'draft');
  let cache = null;
  if (rawCache !== null) {
    if (!isPlainObject(rawCache) || !hasExactKeys(rawCache, ['savedAt', 'snapshot'])) {
      throw new Error('malformed');
    }
    const savedAt = ownValue(rawCache, 'savedAt');
    if (!isValidUtcInstant(savedAt)) throw new Error('malformed');
    const snapshot = normalizeSnapshot(ownValue(rawCache, 'snapshot'));
    if (!snapshot) throw new Error('malformed');
    cache = { savedAt, snapshot };
  }
  let draft = null;
  if (rawDraft !== null) {
    draft = normalizeStoredDraft(rawDraft);
    if (!draft) throw new Error('malformed');
  }
  return { schemaVersion: CURRENT_SCHEMA_VERSION, cache, draft };
}

function migrateV0ToV1(raw, nowIso) {
  if (!isPlainObject(raw) || !hasExactKeys(raw, ['schemaVersion', 'cache', 'draft'])) {
    throw new Error('malformed');
  }
  if (ownValue(raw, 'schemaVersion') !== 0) throw new Error('malformed');
  const rawCache = ownValue(raw, 'cache');
  const rawDraft = ownValue(raw, 'draft');
  let cache = null;
  if (rawCache !== null) {
    const snapshot = normalizeSnapshot(rawCache);
    if (!snapshot) throw new Error('malformed');
    cache = { savedAt: snapshot.fetched_at, snapshot };
  }
  let draft = null;
  if (rawDraft !== null) {
    const normalizedDraft = normalizeDraft(rawDraft);
    if (!normalizedDraft) throw new Error('malformed');
    draft = { updatedAt: nowIso, draft: normalizedDraft };
  }
  return { schemaVersion: 1, cache, draft };
}

export function migrateRecord(raw, nowIso) {
  if (!isPlainObject(raw) || !isValidUtcInstant(nowIso)) throw new Error('malformed');
  const version = ownValue(raw, 'schemaVersion');
  if (!Number.isInteger(version) || version < 0) throw new Error('malformed');
  if (version > CURRENT_SCHEMA_VERSION) throw new Error('future-version');
  let record = raw;
  let current = version;
  while (current < CURRENT_SCHEMA_VERSION) {
    if (current !== 0) throw new Error('no-migration');
    record = migrateV0ToV1(record, nowIso);
    current = 1;
  }
  return normalizeV1(record);
}

function emptyRecord() {
  return { schemaVersion: CURRENT_SCHEMA_VERSION, cache: null, draft: null };
}

function classifyStored(raw, nowIso) {
  if (!isPlainObject(raw)) return { error: 'malformed' };
  const version = Object.prototype.hasOwnProperty.call(raw, 'schemaVersion') ? raw.schemaVersion : undefined;
  if (!Number.isInteger(version) || version < 0) return { error: 'malformed' };
  if (version > CURRENT_SCHEMA_VERSION) return { future: true };
  try {
    const record = migrateRecord(raw, nowIso);
    return { record, migrated: version < CURRENT_SCHEMA_VERSION };
  } catch {
    return { error: 'migration' };
  }
}

export function createLocalStoreService({
  userDataDir,
  trustedOrigin,
  getTrustedFrame,
  now = Date.now,
} = {}) {
  if (typeof userDataDir !== 'string' || !path.isAbsolute(userDataDir)) {
    throw new TypeError('userDataDir must be an absolute path');
  }
  if (typeof trustedOrigin !== 'string') throw new TypeError('trustedOrigin is required');
  let parsedOrigin;
  try {
    parsedOrigin = new URL(trustedOrigin);
  } catch {
    throw new TypeError('trustedOrigin must be a valid URL');
  }
  if (
    parsedOrigin.protocol !== 'http:' ||
    !LOOPBACK_HOSTS.has(parsedOrigin.hostname.toLowerCase())
  ) {
    throw new Error('trustedOrigin must be a loopback http origin');
  }
  if (typeof getTrustedFrame !== 'function') throw new TypeError('getTrustedFrame is required');
  if (typeof now !== 'function') throw new TypeError('now must be a function');

  const expectedOrigin = parsedOrigin.origin;
  const root = path.join(userDataDir, STORE_DIR_NAME);
  let tmpCounter = 0;
  const pendingReservations = new Map();
  const invalidatePending = (accountId) => pendingReservations.delete(accountId);
  const snapshotOwnedEntry = (entry) => ({
    updatedAt: entry.updatedAt,
    draft: entry.draft,
    owner: entry.owner,
  });
  const snapshotOrdinaryEntry = (entry) => ({
    updatedAt: entry.updatedAt,
    draft: entry.draft,
  });
  const stats = {
    denials: 0,
    deniedSenders: 0,
    deniedOps: 0,
    deniedMalformed: 0,
    deniedAccounts: 0,
    deniedTooLarge: 0,
    cacheReads: 0,
    cacheWrites: 0,
    draftReads: 0,
    draftWrites: 0,
    draftDeletes: 0,
    migrationFailures: 0,
    lastDenial: null,
    lastFailure: null,
  };

  const deny = (code, kind) => {
    stats.denials += 1;
    stats.lastDenial = code;
    if (kind === 'sender') stats.deniedSenders += 1;
    else if (kind === 'op') stats.deniedOps += 1;
    else if (kind === 'account') stats.deniedAccounts += 1;
    else if (kind === 'too-large') stats.deniedTooLarge += 1;
    else stats.deniedMalformed += 1;
    throw denyError(code);
  };

  // Hex of the exact UTF-8 bytes keeps case-only ids distinct on case-insensitive volumes.
  const fileFor = (accountId) =>
    path.join(root, `${Buffer.from(accountId, 'utf8').toString('hex')}.json`);

  const writeJsonAtomic = (target, value) => {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    const tmp = path.join(root, `.${path.basename(target)}.${process.pid}.${tmpCounter++}.tmp`);
    try {
      fs.writeFileSync(tmp, JSON.stringify(value), { encoding: 'utf8', mode: 0o600 });
      fs.renameSync(tmp, target);
    } catch (err) {
      try {
        fs.unlinkSync(tmp);
      } catch {
        // Temp file was never created or is already gone.
      }
      throw err;
    }
  };

  const loadRecord = (accountId, nowIso, { persistMigration = true } = {}) => {
    const file = fileFor(accountId);
    let text;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (err) {
      if (err && err.code === 'ENOENT') return { ok: true, record: emptyRecord(), exists: false };
      stats.lastFailure = 'io';
      return { ok: false, reason: 'io' };
    }
    let raw;
    try {
      raw = JSON.parse(text);
    } catch {
      stats.lastFailure = 'corrupt';
      return { ok: false, reason: 'corrupt' };
    }
    const classified = classifyStored(raw, nowIso);
    if (classified.future) {
      stats.lastFailure = 'future-version';
      return { ok: false, reason: 'future-version' };
    }
    if (classified.error) {
      if (classified.error === 'migration') stats.migrationFailures += 1;
      stats.lastFailure = classified.error;
      return { ok: false, reason: classified.error };
    }
    if (classified.migrated && persistMigration) {
      try {
        writeJsonAtomic(file, classified.record);
      } catch {
        stats.lastFailure = 'io';
      }
    }
    return { ok: true, record: classified.record, exists: true };
  };

  const readCache = (accountId, nowMs, nowIso) => {
    stats.cacheReads += 1;
    const loaded = loadRecord(accountId, nowIso);
    if (!loaded.ok || !loaded.record.cache) return { state: 'absent' };
    const savedAtMs = Date.parse(loaded.record.cache.savedAt);
    if (!Number.isFinite(savedAtMs) || savedAtMs > nowMs) return { state: 'absent' };
    if (nowMs - savedAtMs > CACHE_TTL_MS) return { state: 'absent' };
    return {
      state: 'cached',
      savedAt: loaded.record.cache.savedAt,
      snapshot: loaded.record.cache.snapshot,
    };
  };

  const writeSnapshot = (accountId, snapshot, nowIso) => {
    const loaded = loadRecord(accountId, nowIso, { persistMigration: false });
    if (!loaded.ok) return { ok: false, reason: loaded.reason };
    const record = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      cache: { savedAt: nowIso, snapshot },
      draft: loaded.record.draft,
    };
    try {
      writeJsonAtomic(fileFor(accountId), record);
    } catch {
      stats.lastFailure = 'io';
      return { ok: false, reason: 'io' };
    }
    stats.cacheWrites += 1;
    return { ok: true, savedAt: nowIso };
  };

  const readDraft = (accountId, nowIso) => {
    stats.draftReads += 1;
    const loaded = loadRecord(accountId, nowIso);
    if (!loaded.ok || !loaded.record.draft) return { state: 'absent' };
    return {
      state: 'present',
      updatedAt: loaded.record.draft.updatedAt,
      draft: loaded.record.draft.draft,
    };
  };

  const reserveDraft = (accountId) => {
    const reservation = randomUUID();
    pendingReservations.set(accountId, reservation);
    return { ok: true, reservation };
  };

  const writeDraft = (accountId, draft, nowIso) => {
    invalidatePending(accountId);
    const loaded = loadRecord(accountId, nowIso, { persistMigration: false });
    if (!loaded.ok) return { ok: false, reason: loaded.reason };
    const record = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      cache: loaded.record.cache,
      draft: { updatedAt: nowIso, draft },
    };
    try {
      writeJsonAtomic(fileFor(accountId), record);
    } catch {
      stats.lastFailure = 'io';
      return { ok: false, reason: 'io' };
    }
    stats.draftWrites += 1;
    return { ok: true, updatedAt: nowIso };
  };

  const deleteDraft = (accountId, nowIso) => {
    invalidatePending(accountId);
    const loaded = loadRecord(accountId, nowIso, { persistMigration: false });
    if (!loaded.ok) return { ok: false, reason: loaded.reason };
    stats.draftDeletes += 1;
    if (!loaded.record.draft) return { ok: true, deleted: false };
    const record = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      cache: loaded.record.cache,
      draft: null,
    };
    try {
      writeJsonAtomic(fileFor(accountId), record);
    } catch {
      stats.lastFailure = 'io';
      return { ok: false, reason: 'io' };
    }
    return { ok: true, deleted: true };
  };

  const writeOwnedDraft = (accountId, draft, owner, nowIso) => {
    if (pendingReservations.get(accountId) !== owner) return { ok: false, reason: 'canceled' };
    const loaded = loadRecord(accountId, nowIso, { persistMigration: false });
    if (!loaded.ok) return { ok: false, reason: loaded.reason };
    const current = loaded.record.draft;
    let prior = null;
    let history = [];
    if (current && current.owner) {
      if (current.history.length >= MAX_DRAFT_HISTORY) {
        invalidatePending(accountId);
        return { ok: false, reason: 'overloaded' };
      }
      prior = current.prior;
      history = [snapshotOwnedEntry(current), ...current.history.map(snapshotOwnedEntry)];
    } else if (current) {
      prior = snapshotOrdinaryEntry(current);
    }
    const record = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      cache: loaded.record.cache,
      draft: { updatedAt: nowIso, draft, owner, prior, history },
    };
    try {
      writeJsonAtomic(fileFor(accountId), record);
    } catch {
      stats.lastFailure = 'io';
      return { ok: false, reason: 'io' };
    }
    invalidatePending(accountId);
    stats.draftWrites += 1;
    return { ok: true, updatedAt: nowIso };
  };

  const completeOwnedDraft = (accountId, owner, nowIso) => {
    const loaded = loadRecord(accountId, nowIso, { persistMigration: false });
    if (!loaded.ok) return { ok: false, reason: loaded.reason };
    const current = loaded.record.draft;
    if (!current || current.owner !== owner) return { ok: true, completed: false };
    if (current.history.length === 0) return { ok: true, completed: true };
    const record = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      cache: loaded.record.cache,
      draft: {
        updatedAt: current.updatedAt,
        draft: current.draft,
        owner: current.owner,
        prior: current.prior,
        history: [],
      },
    };
    try {
      writeJsonAtomic(fileFor(accountId), record);
    } catch {
      stats.lastFailure = 'io';
      return { ok: false, reason: 'io' };
    }
    return { ok: true, completed: true };
  };

  const removeOwnedDraft = (accountId, owner, nowIso) => {
    if (pendingReservations.get(accountId) === owner) invalidatePending(accountId);
    const loaded = loadRecord(accountId, nowIso, { persistMigration: false });
    if (!loaded.ok) return { ok: false, reason: loaded.reason };
    const current = loaded.record.draft;
    if (!current) return { ok: true, removed: false };
    if (current.owner === owner) {
      let nextDraft = null;
      if (current.history.length > 0) {
        const restored = current.history[0];
        nextDraft = {
          updatedAt: restored.updatedAt,
          draft: restored.draft,
          owner: restored.owner,
          prior: current.prior,
          history: current.history.slice(1).map(snapshotOwnedEntry),
        };
      } else if (current.prior) {
        nextDraft = snapshotOrdinaryEntry(current.prior);
      }
      const record = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        cache: loaded.record.cache,
        draft: nextDraft,
      };
      try {
        writeJsonAtomic(fileFor(accountId), record);
      } catch {
        stats.lastFailure = 'io';
        return { ok: false, reason: 'io' };
      }
      stats.draftDeletes += 1;
      return { ok: true, removed: true };
    }
    if (current.owner && current.history.some((entry) => entry.owner === owner)) {
      const record = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        cache: loaded.record.cache,
        draft: {
          updatedAt: current.updatedAt,
          draft: current.draft,
          owner: current.owner,
          prior: current.prior,
          history: current.history
            .filter((entry) => entry.owner !== owner)
            .map(snapshotOwnedEntry),
        },
      };
      try {
        writeJsonAtomic(fileFor(accountId), record);
      } catch {
        stats.lastFailure = 'io';
        return { ok: false, reason: 'io' };
      }
      stats.draftDeletes += 1;
    }
    return { ok: true, removed: false };
  };

  const cancelDraft = (accountId, owner, nowIso) => {
    const result = removeOwnedDraft(accountId, owner, nowIso);
    if (!result.ok) return result;
    return { ok: true, canceled: result.removed };
  };

  const deleteOwnedDraft = (accountId, owner, nowIso) => {
    const result = removeOwnedDraft(accountId, owner, nowIso);
    if (!result.ok) return result;
    return { ok: true, deleted: result.removed };
  };

  const handleInvoke = async (event, request) => {
    const frame = event && typeof event === 'object' ? event.senderFrame : null;
    const trustedFrame = getTrustedFrame();
    if (!frame || !trustedFrame || frame !== trustedFrame || !sameOrigin(frame.url, expectedOrigin)) {
      deny('DENIED:untrusted-sender', 'sender');
    }
    if (!isPlainObject(request) || !hasOwnDataKey(request, 'operation')) {
      deny('DENIED:malformed-request', 'malformed');
    }
    const operation = ownValue(request, 'operation');
    if (typeof operation !== 'string' || !ALLOWED_OPERATIONS.has(operation)) {
      deny('DENIED:unknown-op', 'op');
    }
    const payloadKey =
      operation === 'cache.write'
        ? 'snapshot'
        : operation === 'draft.write' || operation === 'draft.writeOwned'
          ? 'draft'
          : null;
    const hasOwner =
      operation === 'draft.writeOwned' ||
      operation === 'draft.complete' ||
      operation === 'draft.deleteOwned' ||
      operation === 'draft.cancel';
    const expectedKeys = payloadKey
      ? hasOwner
        ? ['operation', 'accountId', payloadKey, 'owner']
        : ['operation', 'accountId', payloadKey]
      : hasOwner
        ? ['operation', 'accountId', 'owner']
        : ['operation', 'accountId'];
    if (!hasExactKeys(request, expectedKeys)) deny('DENIED:malformed-request', 'malformed');
    const accountId = ownValue(request, 'accountId');
    if (typeof accountId !== 'string' || !ACCOUNT_ID_RE.test(accountId)) {
      deny('DENIED:bad-account', 'account');
    }
    let owner = null;
    if (hasOwner) {
      owner = ownValue(request, 'owner');
      if (typeof owner !== 'string' || !OWNER_ID_RE.test(owner)) {
        deny('DENIED:malformed-request', 'malformed');
      }
    }

    const nowMs = now();
    const nowIso = new Date(nowMs).toISOString();
    if (operation === 'cache.read') return readCache(accountId, nowMs, nowIso);
    if (operation === 'draft.read') return readDraft(accountId, nowIso);
    if (operation === 'draft.reserve') return reserveDraft(accountId);
    if (operation === 'draft.delete') return deleteDraft(accountId, nowIso);
    if (operation === 'draft.complete') return completeOwnedDraft(accountId, owner, nowIso);
    if (operation === 'draft.cancel') return cancelDraft(accountId, owner, nowIso);
    if (operation === 'draft.deleteOwned') return deleteOwnedDraft(accountId, owner, nowIso);

    const rawPayload = ownValue(request, payloadKey);
    let serialized;
    try {
      serialized = JSON.stringify(rawPayload);
    } catch {
      serialized = undefined;
    }
    if (typeof serialized !== 'string') deny('DENIED:malformed-request', 'malformed');
    const maxBytes = payloadKey === 'snapshot' ? MAX_SNAPSHOT_BYTES : MAX_DRAFT_BYTES;
    if (Buffer.byteLength(serialized, 'utf8') > maxBytes) deny('DENIED:too-large', 'too-large');
    const payload = payloadKey === 'snapshot' ? normalizeSnapshot(rawPayload) : normalizeDraft(rawPayload);
    if (!payload) deny('DENIED:malformed-request', 'malformed');
    if (operation === 'cache.write') return writeSnapshot(accountId, payload, nowIso);
    if (operation === 'draft.write') return writeDraft(accountId, payload, nowIso);
    return writeOwnedDraft(accountId, payload, owner, nowIso);
  };

  return {
    handleInvoke,
    getStats: () => ({ ...stats }),
  };
}
