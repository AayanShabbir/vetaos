import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  MAX_DRAFT_HISTORY,
  STORE_DIR_NAME,
  createLocalStoreService,
} from '../src/localStoreService.mjs';

const FIXED_NOW = Date.parse('2026-12-15T12:00:00.000Z');
const TRUSTED_ORIGIN = 'http://127.0.0.1:59014';
const T0 = new Date(FIXED_NOW).toISOString();

const draft = (title, body) => ({ workspace_id: 'workshop', title, body });
const snapshot = () => ({
  source: 'savant_live_snapshot',
  fetched_at: '2026-12-15T12:00:00Z',
  workspaces: [{ workspace_id: 'ws-1', name: 'Alpha', status: 'open' }],
});

function makeService(userDataDir, now = () => FIXED_NOW) {
  const trustedFrame = { url: `${TRUSTED_ORIGIN}/` };
  const service = createLocalStoreService({
    userDataDir,
    trustedOrigin: TRUSTED_ORIGIN,
    getTrustedFrame: () => trustedFrame,
    now,
  });
  const invoke = (request, event = { senderFrame: trustedFrame }) => service.handleInvoke(event, request);
  return { service, invoke, trustedFrame };
}

async function withStore(run, { now = () => FIXED_NOW } = {}) {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-draft-completion-'));
  try {
    return await run({ userDataDir, ...makeService(userDataDir, now) });
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

const storeDir = (userDataDir) => path.join(userDataDir, STORE_DIR_NAME);
const accountFile = (userDataDir, accountId = 'acct-a') =>
  path.join(storeDir(userDataDir), `${Buffer.from(accountId, 'utf8').toString('hex')}.json`);
const rawRecord = (userDataDir) => {
  try {
    return JSON.parse(fs.readFileSync(accountFile(userDataDir), 'utf8'));
  } catch {
    return null;
  }
};

async function reserve(invoke, accountId = 'acct-a') {
  const result = await invoke({ operation: 'draft.reserve', accountId });
  assert.equal(result.ok, true);
  return result.reservation;
}

async function complete(invoke, owner, accountId = 'acct-a') {
  try {
    return await invoke({ operation: 'draft.complete', accountId, owner });
  } catch (error) {
    if (error && error.code === 'DENIED:unknown-op') return { ok: true, completed: false, unsupported: true };
    throw error;
  }
}

async function writeOwned(invoke, title, body, accountId = 'acct-a') {
  const owner = await reserve(invoke, accountId);
  const result = await invoke({ operation: 'draft.writeOwned', accountId, draft: draft(title, body), owner });
  return { owner, result };
}

async function acknowledgedSave(invoke, title, body, accountId = 'acct-a') {
  const written = await writeOwned(invoke, title, body, accountId);
  const completion = written.result.ok ? await complete(invoke, written.owner, accountId) : null;
  return { ...written, completion };
}

test('twelve sequential acknowledged saves succeed and one discard leaves the store absent', async () => {
  let clock = FIXED_NOW;
  await withStore(
    async ({ userDataDir, invoke }) => {
      const owners = [];
      const completions = [];
      for (let i = 1; i <= 12; i += 1) {
        clock += 1000;
        const saved = await acknowledgedSave(invoke, `Push-to-talk recording · 00:${String(i).padStart(2, '0')}`, `BODY-${i}`);
        assert.equal(saved.result.ok, true, `save ${i} failed: ${JSON.stringify(saved.result)}`);
        owners.push(saved.owner);
        completions.push(saved.completion);
      }
      for (const completion of completions) assert.equal(completion.completed, true);
      const latest = await invoke({ operation: 'draft.read', accountId: 'acct-a' });
      assert.equal(latest.state, 'present');
      assert.equal(latest.draft.title, 'Push-to-talk recording · 00:12');
      assert.equal(rawRecord(userDataDir).draft.history.length, 0);
      assert.deepEqual(await invoke({ operation: 'draft.deleteOwned', accountId: 'acct-a', owner: owners[11] }), {
        ok: true,
        deleted: true,
      });
      assert.deepEqual(await invoke({ operation: 'draft.read', accountId: 'acct-a' }), { state: 'absent' });
      const raw = fs.readFileSync(accountFile(userDataDir), 'utf8');
      assert.equal(raw.includes('BODY-11'), false);
      assert.equal(raw.includes('BODY-1"'), false);
    },
    { now: () => clock },
  );
});

test('twelve acknowledged saves over an ordinary prior draft keep prior and cache, and discard restores exact prior', async () => {
  let clock = FIXED_NOW;
  await withStore(
    async ({ userDataDir, invoke }) => {
      await invoke({ operation: 'cache.write', accountId: 'acct-a', snapshot: snapshot() });
      const prior = draft('Prior', 'PRIOR-BODY');
      await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: prior });
      let latestOwner = null;
      for (let i = 1; i <= 12; i += 1) {
        clock += 1000;
        const saved = await acknowledgedSave(invoke, `Push-to-talk recording · 00:${String(i).padStart(2, '0')}`, `BODY-${i}`);
        assert.equal(saved.result.ok, true, `save ${i} failed: ${JSON.stringify(saved.result)}`);
        latestOwner = saved.owner;
      }
      assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft.title, 'Push-to-talk recording · 00:12');
      assert.equal(rawRecord(userDataDir).draft.history.length, 0);
      assert.equal(fs.readFileSync(accountFile(userDataDir), 'utf8').includes('PRIOR-BODY'), true);
      assert.equal((await invoke({ operation: 'cache.read', accountId: 'acct-a' })).state, 'cached');
      assert.deepEqual(await invoke({ operation: 'draft.deleteOwned', accountId: 'acct-a', owner: latestOwner }), {
        ok: true,
        deleted: true,
      });
      const restored = await invoke({ operation: 'draft.read', accountId: 'acct-a' });
      assert.equal(restored.state, 'present');
      assert.deepEqual(restored.draft, prior);
      assert.equal(restored.updatedAt, T0);
      assert.equal((await invoke({ operation: 'cache.read', accountId: 'acct-a' })).state, 'cached');
    },
    { now: () => clock },
  );
});

test('twelve acknowledged saves with a service restart between saves all succeed and discard restores prior', async () => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-draft-completion-'));
  let clock = FIXED_NOW;
  try {
    const initial = makeService(userDataDir, () => clock);
    const prior = draft('Prior', 'PRIOR-BODY');
    await initial.invoke({ operation: 'draft.write', accountId: 'acct-a', draft: prior });
    let latestOwner = null;
    for (let i = 1; i <= 12; i += 1) {
      clock += 1000;
      const service = makeService(userDataDir, () => clock);
      const saved = await acknowledgedSave(
        service.invoke,
        `Push-to-talk recording · 00:${String(i).padStart(2, '0')}`,
        `BODY-${i}`,
      );
      assert.equal(saved.result.ok, true, `save ${i} failed: ${JSON.stringify(saved.result)}`);
      latestOwner = saved.owner;
    }
    const finalService = makeService(userDataDir, () => clock + 1000);
    assert.equal(rawRecord(userDataDir).draft.history.length, 0);
    assert.equal((await finalService.invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft.title, 'Push-to-talk recording · 00:12');
    assert.deepEqual(
      await finalService.invoke({ operation: 'draft.deleteOwned', accountId: 'acct-a', owner: latestOwner }),
      { ok: true, deleted: true },
    );
    const restored = await finalService.invoke({ operation: 'draft.read', accountId: 'acct-a' });
    assert.deepEqual(restored.draft, prior);
    assert.equal(restored.updatedAt, T0);
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});

test('stale completion cannot clear newer owned history or touch a newer ordinary draft', async () => {
  await withStore(async ({ userDataDir, invoke }) => {
    const prior = draft('Prior', 'PRIOR-BODY');
    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: prior });
    const accepted = await acknowledgedSave(invoke, 'A', 'A-BODY');
    const newer = await writeOwned(invoke, 'B', 'B-BODY');
    assert.equal(newer.result.ok, true);
    const staleOwned = await complete(invoke, accepted.owner);
    assert.equal(staleOwned.ok, true);
    assert.equal(staleOwned.completed, false);
    assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft.body, 'B-BODY');
    assert.equal(rawRecord(userDataDir).draft.history.length, 1);
    await invoke({ operation: 'draft.cancel', accountId: 'acct-a', owner: newer.owner });
    assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft.body, 'A-BODY');

    const ordinary = draft('Newer ordinary', 'N-BODY');
    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: ordinary });
    const staleOrdinary = await complete(invoke, accepted.owner);
    assert.equal(staleOrdinary.ok, true);
    assert.equal(staleOrdinary.completed, false);
    assert.deepEqual((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft, ordinary);
  });
});

test('unconfirmed write cancel restores the previous accepted owned draft', async () => {
  await withStore(async ({ invoke }) => {
    const prior = draft('Prior', 'PRIOR-BODY');
    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: prior });
    const accepted = await acknowledgedSave(invoke, 'A', 'A-BODY');
    const pending = await writeOwned(invoke, 'B', 'B-BODY');
    assert.equal(pending.result.ok, true);
    assert.deepEqual(await invoke({ operation: 'draft.cancel', accountId: 'acct-a', owner: pending.owner }), {
      ok: true,
      canceled: true,
    });
    const restored = await invoke({ operation: 'draft.read', accountId: 'acct-a' });
    assert.equal(restored.draft.body, 'A-BODY');
    assert.equal(restored.updatedAt, accepted.result.updatedAt);
  });
});

test('ten genuinely unacknowledged overlapping writes still reject the tenth without eviction', async () => {
  await withStore(async ({ userDataDir, invoke }) => {
    const prior = draft('Prior', 'PRIOR-BODY');
    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: prior });
    const owners = [];
    for (let i = 1; i <= MAX_DRAFT_HISTORY + 1; i += 1) {
      const saved = await writeOwned(invoke, `O${i}`, `O${i}-BODY`);
      assert.equal(saved.result.ok, true);
      owners.push(saved.owner);
    }
    const tenth = await writeOwned(invoke, 'O10', 'O10-BODY');
    assert.deepEqual(tenth.result, { ok: false, reason: 'overloaded' });
    assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft.body, `O${MAX_DRAFT_HISTORY + 1}-BODY`);
    assert.equal(rawRecord(userDataDir).draft.history.length, MAX_DRAFT_HISTORY);
    assert.equal(fs.readFileSync(accountFile(userDataDir), 'utf8').includes('PRIOR-BODY'), true);
  });
});
