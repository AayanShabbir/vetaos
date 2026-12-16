import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  CACHE_TTL_MS,
  CURRENT_SCHEMA_VERSION,
  MAX_DRAFT_BYTES,
  MAX_SNAPSHOT_BYTES,
  STORE_DIR_NAME,
  createLocalStoreService,
} from '../src/localStoreService.mjs';

const FIXED_NOW = Date.parse('2026-12-15T12:00:00.000Z');
const TRUSTED_ORIGIN = 'http://127.0.0.1:59010';

function snapshot(overrides = {}) {
  return {
    source: 'savant_live_snapshot',
    fetched_at: '2026-12-15T12:00:00Z',
    workspaces: [{ workspace_id: 'ws-1', name: 'Alpha', status: 'open' }],
    ...overrides,
  };
}

function draft(overrides = {}) {
  return { workspace_id: 'ws-1', title: 'Offline draft', body: 'hello', ...overrides };
}

function snapshotOfSize(size) {
  const value = snapshot({
    workspaces: [{ workspace_id: 'ws-size', name: 'x', status: 'open' }],
  });
  const baseBytes = Buffer.byteLength(JSON.stringify(value));
  value.workspaces[0].name = 'x'.repeat(1 + size - baseBytes);
  assert.equal(Buffer.byteLength(JSON.stringify(value)), size);
  return value;
}

function draftOfSize(size) {
  const value = draft({ body: '' });
  const baseBytes = Buffer.byteLength(JSON.stringify(value));
  value.body = 'x'.repeat(size - baseBytes);
  assert.equal(Buffer.byteLength(JSON.stringify(value)), size);
  return value;
}

async function withStore(run, { now = () => FIXED_NOW } = {}) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-local-store-'));
  const trustedFrame = { url: `${TRUSTED_ORIGIN}/` };
  const service = createLocalStoreService({
    userDataDir,
    trustedOrigin: TRUSTED_ORIGIN,
    getTrustedFrame: () => trustedFrame,
    now,
  });
  const invoke = (request, event = { senderFrame: trustedFrame }) => service.handleInvoke(event, request);
  try {
    return await run({ userDataDir, service, trustedFrame, invoke });
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

const storeDir = (userDataDir) => path.join(userDataDir, STORE_DIR_NAME);
const accountFileName = (accountId) => `${Buffer.from(accountId, 'utf8').toString('hex')}.json`;
const accountFile = (userDataDir, accountId) => path.join(storeDir(userDataDir), accountFileName(accountId));

test('wrong-account restore: account B never restores account A cache or draft', async () => {
  await withStore(async ({ userDataDir, invoke }) => {
    assert.deepEqual(
      await invoke({ operation: 'cache.write', accountId: 'acct-a', snapshot: snapshot() }),
      { ok: true, savedAt: new Date(FIXED_NOW).toISOString() },
    );
    assert.deepEqual(
      await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: draft() }),
      { ok: true, updatedAt: new Date(FIXED_NOW).toISOString() },
    );

    assert.deepEqual(
      await invoke({ operation: 'cache.read', accountId: 'acct-b' }),
      { state: 'absent' },
    );
    assert.deepEqual(
      await invoke({ operation: 'draft.read', accountId: 'acct-b' }),
      { state: 'absent' },
    );

    const cacheA = await invoke({ operation: 'cache.read', accountId: 'acct-a' });
    assert.equal(cacheA.state, 'cached');
    assert.deepEqual(cacheA.snapshot, snapshot());
    const draftA = await invoke({ operation: 'draft.read', accountId: 'acct-a' });
    assert.equal(draftA.state, 'present');
    assert.deepEqual(draftA.draft, draft());
    assert.deepEqual(fs.readdirSync(storeDir(userDataDir)), [accountFileName('acct-a')]);
  });
});

test('accounts keep independent cache and draft files', async () => {
  await withStore(async ({ userDataDir, invoke }) => {
    await invoke({ operation: 'cache.write', accountId: 'acct-a', snapshot: snapshot() });
    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: draft({ body: 'from a' }) });
    await invoke({
      operation: 'cache.write',
      accountId: 'acct-b',
      snapshot: snapshot({
        fetched_at: '2026-12-14T10:00:00Z',
        workspaces: [{ workspace_id: 'ws-2', name: 'Beta', status: 'closed' }],
      }),
    });
    await invoke({ operation: 'draft.write', accountId: 'acct-b', draft: draft({ body: 'from b' }) });

    assert.equal(
      (await invoke({ operation: 'cache.read', accountId: 'acct-a' })).snapshot.workspaces[0].name,
      'Alpha',
    );
    assert.equal(
      (await invoke({ operation: 'cache.read', accountId: 'acct-b' })).snapshot.workspaces[0].name,
      'Beta',
    );
    assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft.body, 'from a');
    assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-b' })).draft.body, 'from b');

    assert.deepEqual(await invoke({ operation: 'draft.delete', accountId: 'acct-a' }), {
      ok: true,
      deleted: true,
    });
    assert.deepEqual(await invoke({ operation: 'draft.read', accountId: 'acct-a' }), { state: 'absent' });
    assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-b' })).draft.body, 'from b');
    assert.equal((await invoke({ operation: 'cache.read', accountId: 'acct-a' })).state, 'cached');

    assert.deepEqual(fs.readdirSync(storeDir(userDataDir)).sort(), [accountFileName('acct-a'), accountFileName('acct-b')].sort());
  });
});

test('case-only account ids never share a store file or data', async () => {
  await withStore(async ({ userDataDir, invoke }) => {
    await invoke({ operation: 'cache.write', accountId: 'AccountA', snapshot: snapshot() });
    await invoke({ operation: 'draft.write', accountId: 'AccountA', draft: draft() });

    assert.deepEqual(await invoke({ operation: 'cache.read', accountId: 'accounta' }), { state: 'absent' });
    assert.deepEqual(await invoke({ operation: 'draft.read', accountId: 'accounta' }), { state: 'absent' });

    await invoke({ operation: 'cache.write', accountId: 'accounta', snapshot: snapshot() });
    const names = fs.readdirSync(storeDir(userDataDir)).sort();
    assert.equal(names.length, 2);
    assert.notEqual(names[0].toLowerCase(), names[1].toLowerCase());
  });
});

test('cache and draft round trip, replace and delete', async () => {
  await withStore(async ({ userDataDir, invoke }) => {
    assert.deepEqual(await invoke({ operation: 'cache.read', accountId: 'acct-a' }), { state: 'absent' });
    await invoke({ operation: 'cache.write', accountId: 'acct-a', snapshot: snapshot() });
    const first = await invoke({ operation: 'cache.read', accountId: 'acct-a' });
    assert.equal(first.state, 'cached');
    assert.equal('live' in first, false);
    assert.equal(first.savedAt, new Date(FIXED_NOW).toISOString());
    assert.deepEqual(first.snapshot, snapshot());
    const mode = fs.statSync(accountFile(userDataDir, 'acct-a')).mode & 0o777;
    assert.equal(mode, 0o600);

    const next = snapshot({ fetched_at: '2026-12-15T11:00:00Z' });
    await invoke({ operation: 'cache.write', accountId: 'acct-a', snapshot: next });
    assert.deepEqual((await invoke({ operation: 'cache.read', accountId: 'acct-a' })).snapshot, next);

    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: draft() });
    const updated = draft({ title: 'Updated', body: 'second' });
    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: updated });
    assert.deepEqual((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft, updated);
    assert.deepEqual(await invoke({ operation: 'draft.delete', accountId: 'acct-a' }), {
      ok: true,
      deleted: true,
    });
    assert.deepEqual(await invoke({ operation: 'draft.delete', accountId: 'acct-a' }), {
      ok: true,
      deleted: false,
    });
    assert.equal((await invoke({ operation: 'cache.read', accountId: 'acct-a' })).state, 'cached');
  });
});

test('corrupt JSON returns absent without crashing or deleting other account data', async () => {
  await withStore(async ({ userDataDir, invoke }) => {
    await invoke({ operation: 'cache.write', accountId: 'acct-a', snapshot: snapshot() });
    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: draft() });
    await invoke({ operation: 'cache.write', accountId: 'acct-b', snapshot: snapshot() });
    await invoke({ operation: 'draft.write', accountId: 'acct-b', draft: draft() });

    fs.writeFileSync(accountFile(userDataDir, 'acct-a'), '{not json', 'utf8');
    assert.deepEqual(await invoke({ operation: 'cache.read', accountId: 'acct-a' }), { state: 'absent' });
    assert.deepEqual(await invoke({ operation: 'draft.read', accountId: 'acct-a' }), { state: 'absent' });
    assert.equal(fs.readFileSync(accountFile(userDataDir, 'acct-a'), 'utf8'), '{not json');
    assert.deepEqual(fs.readdirSync(storeDir(userDataDir)).sort(), [accountFileName('acct-a'), accountFileName('acct-b')].sort());

    assert.equal((await invoke({ operation: 'cache.read', accountId: 'acct-b' })).state, 'cached');
    assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-b' })).state, 'present');
  });
});

test('malformed stored record returns absent and is not deleted', async () => {
  await withStore(async ({ userDataDir, invoke }) => {
    const bad = JSON.stringify({ schemaVersion: 1, cache: { savedAt: 'bad', snapshot: {} }, draft: null });
    fs.mkdirSync(storeDir(userDataDir), { recursive: true });
    fs.writeFileSync(accountFile(userDataDir, 'acct-a'), bad, 'utf8');
    assert.deepEqual(await invoke({ operation: 'cache.read', accountId: 'acct-a' }), { state: 'absent' });
    assert.equal(fs.readFileSync(accountFile(userDataDir, 'acct-a'), 'utf8'), bad);
  });
});

test('schema v0 migrates to v1 through one migrator and persists', async () => {
  await withStore(async ({ userDataDir, invoke }) => {
    const legacy = {
      schemaVersion: 0,
      cache: snapshot(),
      draft: draft({ body: 'legacy draft' }),
    };
    fs.mkdirSync(storeDir(userDataDir), { recursive: true });
    fs.writeFileSync(accountFile(userDataDir, 'acct-a'), JSON.stringify(legacy), 'utf8');

    const cache = await invoke({ operation: 'cache.read', accountId: 'acct-a' });
    assert.equal(cache.state, 'cached');
    assert.equal(cache.savedAt, snapshot().fetched_at);
    assert.deepEqual(cache.snapshot, snapshot());
    const stored = await invoke({ operation: 'draft.read', accountId: 'acct-a' });
    assert.equal(stored.state, 'present');
    assert.equal(stored.draft.body, 'legacy draft');

    const migrated = JSON.parse(fs.readFileSync(accountFile(userDataDir, 'acct-a'), 'utf8'));
    assert.equal(migrated.schemaVersion, CURRENT_SCHEMA_VERSION);
    assert.equal(migrated.cache.savedAt, snapshot().fetched_at);
    assert.equal(migrated.draft.updatedAt, new Date(FIXED_NOW).toISOString());
  });
});

test('v0 cache expiry uses the record timestamp and never restamps to migration time', async () => {
  await withStore(async ({ userDataDir, invoke }) => {
    fs.mkdirSync(storeDir(userDataDir), { recursive: true });
    const old = snapshot({ fetched_at: '2026-10-30T12:00:00Z' });
    const fresh = snapshot({ fetched_at: '2026-12-10T12:00:00Z' });
    const noTimestamp = JSON.stringify({
      schemaVersion: 0,
      cache: { source: 'savant_live_snapshot', workspaces: [] },
      draft: null,
    });
    fs.writeFileSync(
      accountFile(userDataDir, 'acct-old'),
      JSON.stringify({ schemaVersion: 0, cache: old, draft: null }),
      'utf8',
    );
    fs.writeFileSync(
      accountFile(userDataDir, 'acct-fresh'),
      JSON.stringify({ schemaVersion: 0, cache: fresh, draft: null }),
      'utf8',
    );
    fs.writeFileSync(accountFile(userDataDir, 'acct-no-ts'), noTimestamp, 'utf8');

    assert.deepEqual(await invoke({ operation: 'cache.read', accountId: 'acct-old' }), { state: 'absent' });
    const oldMigrated = JSON.parse(fs.readFileSync(accountFile(userDataDir, 'acct-old'), 'utf8'));
    assert.equal(oldMigrated.cache.savedAt, old.fetched_at);

    const freshRead = await invoke({ operation: 'cache.read', accountId: 'acct-fresh' });
    assert.equal(freshRead.state, 'cached');
    assert.equal(freshRead.savedAt, fresh.fetched_at);

    assert.deepEqual(await invoke({ operation: 'cache.read', accountId: 'acct-no-ts' }), { state: 'absent' });
    assert.equal(fs.readFileSync(accountFile(userDataDir, 'acct-no-ts'), 'utf8'), noTimestamp);
  });
});

test('failing migration leaves the original file untouched and returns absent', async () => {
  await withStore(async ({ userDataDir, invoke, service }) => {
    const legacyBad = JSON.stringify({
      schemaVersion: 0,
      cache: { source: 'savant_live_snapshot', fetched_at: 'not-a-date', workspaces: [] },
      draft: draft(),
    });
    fs.mkdirSync(storeDir(userDataDir), { recursive: true });
    fs.writeFileSync(accountFile(userDataDir, 'acct-a'), legacyBad, 'utf8');

    assert.deepEqual(await invoke({ operation: 'cache.read', accountId: 'acct-a' }), { state: 'absent' });
    assert.equal(fs.readFileSync(accountFile(userDataDir, 'acct-a'), 'utf8'), legacyBad);
    assert.equal(service.getStats().migrationFailures, 1);

    assert.deepEqual(
      await invoke({ operation: 'cache.write', accountId: 'acct-a', snapshot: snapshot() }),
      { ok: false, reason: 'migration' },
    );
    assert.equal(fs.readFileSync(accountFile(userDataDir, 'acct-a'), 'utf8'), legacyBad);
  });
});

test('future schema version is absent and never overwritten', async () => {
  await withStore(async ({ userDataDir, invoke }) => {
    const future = JSON.stringify({
      schemaVersion: CURRENT_SCHEMA_VERSION + 5,
      cache: { savedAt: new Date(FIXED_NOW).toISOString(), snapshot: snapshot() },
      draft: { updatedAt: new Date(FIXED_NOW).toISOString(), draft: draft() },
    });
    fs.mkdirSync(storeDir(userDataDir), { recursive: true });
    fs.writeFileSync(accountFile(userDataDir, 'acct-a'), future, 'utf8');

    assert.deepEqual(await invoke({ operation: 'cache.read', accountId: 'acct-a' }), { state: 'absent' });
    assert.deepEqual(await invoke({ operation: 'draft.read', accountId: 'acct-a' }), { state: 'absent' });
    assert.equal(fs.readFileSync(accountFile(userDataDir, 'acct-a'), 'utf8'), future);

    assert.deepEqual(
      await invoke({ operation: 'cache.write', accountId: 'acct-a', snapshot: snapshot() }),
      { ok: false, reason: 'future-version' },
    );
    assert.deepEqual(
      await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: draft() }),
      { ok: false, reason: 'future-version' },
    );
    assert.deepEqual(await invoke({ operation: 'draft.delete', accountId: 'acct-a' }), {
      ok: false,
      reason: 'future-version',
    });
    assert.equal(fs.readFileSync(accountFile(userDataDir, 'acct-a'), 'utf8'), future);
  });
});

test('cache expiry uses one 7-day named TTL with injected clock and exact boundary', async () => {
  assert.equal(CACHE_TTL_MS, 7 * 24 * 60 * 60 * 1000);
  let clock = FIXED_NOW;
  await withStore(
    async ({ invoke }) => {
      await invoke({ operation: 'cache.write', accountId: 'acct-a', snapshot: snapshot() });

      clock = FIXED_NOW + CACHE_TTL_MS - 1;
      assert.equal((await invoke({ operation: 'cache.read', accountId: 'acct-a' })).state, 'cached');

      clock = FIXED_NOW + CACHE_TTL_MS;
      assert.equal((await invoke({ operation: 'cache.read', accountId: 'acct-a' })).state, 'cached');

      clock = FIXED_NOW + CACHE_TTL_MS + 1;
      assert.deepEqual(await invoke({ operation: 'cache.read', accountId: 'acct-a' }), { state: 'absent' });
    },
    { now: () => clock },
  );
});

test('drafts never silently expire; only explicit delete removes them', async () => {
  let clock = FIXED_NOW;
  await withStore(
    async ({ invoke }) => {
      await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: draft() });
      clock = FIXED_NOW + 30 * 24 * 60 * 60 * 1000;
      const result = await invoke({ operation: 'draft.read', accountId: 'acct-a' });
      assert.equal(result.state, 'present');
      assert.deepEqual(result.draft, draft());
      assert.deepEqual(await invoke({ operation: 'draft.delete', accountId: 'acct-a' }), {
        ok: true,
        deleted: true,
      });
      assert.deepEqual(await invoke({ operation: 'draft.read', accountId: 'acct-a' }), { state: 'absent' });
    },
    { now: () => clock },
  );
});

test('snapshot 4 MiB and draft 256 KiB limits accept exact limit and reject one byte over', async () => {
  assert.equal(MAX_SNAPSHOT_BYTES, 4 * 1024 * 1024);
  assert.equal(MAX_DRAFT_BYTES, 256 * 1024);
  await withStore(async ({ userDataDir, invoke, service }) => {
    const exactSnapshot = snapshotOfSize(MAX_SNAPSHOT_BYTES);
    assert.equal(
      (await invoke({ operation: 'cache.write', accountId: 'acct-snap', snapshot: exactSnapshot })).ok,
      true,
    );
    assert.equal((await invoke({ operation: 'cache.read', accountId: 'acct-snap' })).state, 'cached');

    await assert.rejects(
      invoke({
        operation: 'cache.write',
        accountId: 'acct-snap',
        snapshot: snapshotOfSize(MAX_SNAPSHOT_BYTES + 1),
      }),
      /DENIED:too-large/,
    );
    assert.deepEqual(
      (await invoke({ operation: 'cache.read', accountId: 'acct-snap' })).snapshot,
      exactSnapshot,
    );

    const exactDraft = draftOfSize(MAX_DRAFT_BYTES);
    assert.equal(
      (await invoke({ operation: 'draft.write', accountId: 'acct-draft', draft: exactDraft })).ok,
      true,
    );
    assert.deepEqual(
      (await invoke({ operation: 'draft.read', accountId: 'acct-draft' })).draft,
      exactDraft,
    );

    await assert.rejects(
      invoke({
        operation: 'draft.write',
        accountId: 'acct-draft',
        draft: draftOfSize(MAX_DRAFT_BYTES + 1),
      }),
      /DENIED:too-large/,
    );
    assert.deepEqual(
      (await invoke({ operation: 'draft.read', accountId: 'acct-draft' })).draft,
      exactDraft,
    );
    const stats = service.getStats();
    assert.equal(stats.deniedTooLarge, 2);
    assert.equal(stats.denials, 2);
    assert.deepEqual(fs.readdirSync(storeDir(userDataDir)).sort(), [
      accountFileName('acct-draft'),
      accountFileName('acct-snap'),
    ].sort());
  });
});

test('bad account ids are denied before disk writes and counted', async () => {
  await withStore(async ({ userDataDir, invoke, service }) => {
    const badIds = [
      '../escape',
      'a/b',
      '',
      'acct.json',
      'bad account',
      'x'.repeat(65),
      42,
      null,
    ];
    for (const accountId of badIds) {
      await assert.rejects(
        invoke({ operation: 'cache.write', accountId, snapshot: snapshot() }),
        /DENIED:bad-account/,
      );
    }
    await assert.rejects(invoke({ operation: 'cache.read', accountId: '../escape' }), /DENIED:bad-account/);
    await assert.rejects(
      invoke({ operation: 'draft.delete', accountId: 'has space' }),
      /DENIED:bad-account/,
    );
    const stats = service.getStats();
    assert.equal(stats.deniedAccounts, badIds.length + 2);
    assert.equal(stats.denials, badIds.length + 2);
    assert.equal(stats.lastDenial, 'DENIED:bad-account');
    assert.equal(fs.existsSync(storeDir(userDataDir)), false);

    const maxId = 'a'.repeat(64);
    assert.equal(
      (await invoke({ operation: 'cache.write', accountId: maxId, snapshot: snapshot() })).ok,
      true,
    );
    assert.equal(fs.existsSync(accountFile(userDataDir, maxId)), true);
    assert.deepEqual(fs.readdirSync(userDataDir), [STORE_DIR_NAME]);
  });
});

test('unknown operations are denied and counted without disk writes', async () => {
  await withStore(async ({ userDataDir, invoke, service }) => {
    const unknown = [
      { operation: 'command_submit', accountId: 'acct-a' },
      { operation: 'cache.clear', accountId: 'acct-a' },
      { operation: 'listWorkspaces' },
      { operation: '' },
      { operation: 42 },
      { operation: 'store.write', accountId: 'acct-a' },
    ];
    for (const req of unknown) await assert.rejects(invoke(req), /DENIED:unknown-op/);
    const stats = service.getStats();
    assert.equal(stats.deniedOps, unknown.length);
    assert.equal(stats.deniedAccounts, 0);
    assert.equal(stats.denials, unknown.length);
    assert.equal(fs.existsSync(storeDir(userDataDir)), false);
  });
});

test('malformed requests and extra keys are denied before disk access', async () => {
  await withStore(async ({ userDataDir, invoke, service }) => {
    const malformed = [
      null,
      'cache.read',
      ['cache.read'],
      {},
      { op: 'cache.read', accountId: 'acct-a' },
      { operation: 'cache.read' },
      { operation: 'cache.read', accountId: 'acct-a', extra: true },
      { operation: 'cache.write', accountId: 'acct-a' },
      { operation: 'cache.write', accountId: 'acct-a', snapshot: snapshot(), extra: 1 },
      { operation: 'draft.read', accountId: 'acct-a', url: 'http://127.0.0.1:8474/' },
      { operation: 'draft.write', accountId: 'acct-a', draft: draft(), path: '/etc/passwd' },
      Object.assign(Object.create({ inherited: true }), {
        operation: 'cache.read',
        accountId: 'acct-a',
      }),
      (() => {
        const obj = { operation: 'cache.read', accountId: 'acct-a' };
        Object.defineProperty(obj, 'hidden', { value: true, enumerable: false });
        return obj;
      })(),
    ];
    for (const req of malformed) await assert.rejects(invoke(req), /DENIED:malformed-request/);
    const stats = service.getStats();
    assert.equal(stats.deniedMalformed, malformed.length);
    assert.equal(stats.denials, malformed.length);
    assert.equal(fs.existsSync(storeDir(userDataDir)), false);
  });
});

test('typed snapshot and draft validation rejects unknown keys and invalid values', async () => {
  await withStore(async ({ userDataDir, invoke, service }) => {
    const badSnapshots = [
      { ...snapshot(), state: 'live' },
      snapshot({ source: 'other' }),
      snapshot({ fetched_at: '2026-13-40T99:00:00Z' }),
      snapshot({ workspaces: [{ workspace_id: 'ws-1', name: '', status: 'open' }] }),
      snapshot({
        workspaces: [
          { workspace_id: 'dup', name: 'A', status: 'open' },
          { workspace_id: 'dup', name: 'B', status: 'closed' },
        ],
      }),
      { ...snapshot(), url: 'http://127.0.0.1:8474/' },
      null,
    ];
    for (const bad of badSnapshots) {
      await assert.rejects(
        invoke({ operation: 'cache.write', accountId: 'acct-a', snapshot: bad }),
        /DENIED:malformed-request/,
      );
    }
    const badDrafts = [
      { ...draft(), extra: true },
      draft({ workspace_id: '' }),
      draft({ body: 42 }),
      draft({ title: null }),
      null,
    ];
    for (const bad of badDrafts) {
      await assert.rejects(
        invoke({ operation: 'draft.write', accountId: 'acct-a', draft: bad }),
        /DENIED:malformed-request/,
      );
    }
    assert.equal(fs.existsSync(storeDir(userDataDir)), false);
    assert.equal(service.getStats().deniedMalformed, badSnapshots.length + badDrafts.length);
  });
});

test('untrusted sender frames are rejected before any disk access', async () => {
  await withStore(async ({ userDataDir, service, trustedFrame }) => {
    const foreign = { url: 'https://evil.example/' };
    const requests = [
      [{ senderFrame: foreign }, { operation: 'cache.write', accountId: 'acct-a', snapshot: snapshot() }],
      [
        { senderFrame: { url: 'http://127.0.0.1:59010.evil.example/' } },
        { operation: 'draft.write', accountId: 'acct-a', draft: draft() },
      ],
      [null, { operation: 'cache.read', accountId: 'acct-a' }],
      [undefined, { operation: 'cache.read', accountId: 'acct-a' }],
      [{ senderFrame: { url: 'http://127.0.0.1:59999/' } }, { operation: 'cache.read', accountId: 'acct-a' }],
    ];
    for (const [event, request] of requests) {
      await assert.rejects(service.handleInvoke(event, request), /DENIED:untrusted-sender/);
    }
    trustedFrame.url = 'http://127.0.0.1:59010.evil.example/';
    await assert.rejects(
      service.handleInvoke({ senderFrame: trustedFrame }, { operation: 'cache.read', accountId: 'acct-a' }),
      /DENIED:untrusted-sender/,
    );
    assert.equal(service.getStats().deniedSenders, requests.length + 1);
    assert.equal(fs.existsSync(storeDir(userDataDir)), false);
  });
});

test('records persist across service instances on the same user data dir', async () => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-local-store-'));
  const trustedFrame = { url: `${TRUSTED_ORIGIN}/` };
  const makeService = (now) =>
    createLocalStoreService({
      userDataDir,
      trustedOrigin: TRUSTED_ORIGIN,
      getTrustedFrame: () => trustedFrame,
      now: () => now,
    });
  try {
    const first = makeService(FIXED_NOW);
    await first.handleInvoke(
      { senderFrame: trustedFrame },
      { operation: 'cache.write', accountId: 'acct-a', snapshot: snapshot() },
    );
    await first.handleInvoke(
      { senderFrame: trustedFrame },
      { operation: 'draft.write', accountId: 'acct-a', draft: draft() },
    );
    const second = makeService(FIXED_NOW + 1000);
    const cache = await second.handleInvoke(
      { senderFrame: trustedFrame },
      { operation: 'cache.read', accountId: 'acct-a' },
    );
    assert.equal(cache.state, 'cached');
    assert.equal(cache.savedAt, new Date(FIXED_NOW).toISOString());
    const storedDraft = await second.handleInvoke(
      { senderFrame: trustedFrame },
      { operation: 'draft.read', accountId: 'acct-a' },
    );
    assert.equal(storedDraft.state, 'present');
    assert.deepEqual(storedDraft.draft, draft());
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});
