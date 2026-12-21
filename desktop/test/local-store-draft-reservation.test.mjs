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
const TRUSTED_ORIGIN = 'http://127.0.0.1:59013';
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-draft-reservation-'));
  try {
    return await run({ userDataDir, ...makeService(userDataDir, now) });
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

const storeDir = (userDataDir) => path.join(userDataDir, STORE_DIR_NAME);
const accountFile = (userDataDir, accountId = 'acct-a') =>
  path.join(storeDir(userDataDir), `${Buffer.from(accountId, 'utf8').toString('hex')}.json`);
const rawFile = (userDataDir, accountId = 'acct-a') => {
  try {
    return fs.readFileSync(accountFile(userDataDir, accountId), 'utf8');
  } catch {
    return '';
  }
};

let fallbackToken = 0;
async function reserveToken(invoke, accountId = 'acct-a') {
  try {
    const result = await invoke({ operation: 'draft.reserve', accountId });
    if (result && result.ok === true && typeof result.reservation === 'string') {
      return result.reservation;
    }
    throw new Error(`unexpected reserve response: ${JSON.stringify(result)}`);
  } catch (error) {
    if (error && error.code === 'DENIED:unknown-op') return `test-owner-${++fallbackToken}`;
    throw error;
  }
}

async function writeOwned(invoke, body, accountId = 'acct-a') {
  const owner = await reserveToken(invoke, accountId);
  const result = await invoke({ operation: 'draft.writeOwned', accountId, draft: body, owner });
  return { owner, result };
}

test('ordinary write between grant and save invalidates the reservation', async () => {
  await withStore(async ({ invoke }) => {
    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: draft('Prior', 'PRIOR-BODY') });
    const owner = await reserveToken(invoke, 'acct-a');
    const newer = draft('Newer ordinary', 'N-BODY');
    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: newer });
    assert.deepEqual(
      await invoke({ operation: 'draft.writeOwned', accountId: 'acct-a', draft: draft('A', 'A-BODY'), owner }),
      { ok: false, reason: 'canceled' },
    );
    assert.deepEqual((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft, newer);
  });
});

test('stale owner replay after newer ordinary commit keeps the newer draft', async () => {
  await withStore(async ({ invoke }) => {
    const prior = draft('Prior', 'PRIOR-BODY');
    const stale = draft('A', 'A-BODY');
    const newer = draft('Newer ordinary', 'N-BODY');
    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: prior });
    const { owner } = await writeOwned(invoke, stale);
    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: newer });
    assert.deepEqual(
      await invoke({ operation: 'draft.writeOwned', accountId: 'acct-a', draft: stale, owner }),
      { ok: false, reason: 'canceled' },
    );
    assert.deepEqual((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft, newer);
  });
});

test('only the current reservation may write and a newer grant invalidates the older one', async () => {
  await withStore(async ({ invoke }) => {
    const first = await reserveToken(invoke, 'acct-a');
    const second = await reserveToken(invoke, 'acct-a');
    assert.notEqual(first, second);
    assert.deepEqual(
      await invoke({ operation: 'draft.writeOwned', accountId: 'acct-a', draft: draft('First', 'FIRST'), owner: first }),
      { ok: false, reason: 'canceled' },
    );
    assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).state, 'absent');
    assert.equal(
      (await invoke({ operation: 'draft.writeOwned', accountId: 'acct-a', draft: draft('Second', 'SECOND'), owner: second }))
        .ok,
      true,
    );
    assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft.body, 'SECOND');
  });
});

test('a late write after cancel stays rejected after hundreds of later reservations and cancels', async () => {
  await withStore(async ({ invoke }) => {
    const { owner, result } = await writeOwned(invoke, draft('X', 'X-BODY'));
    assert.equal(result.ok, true);
    await invoke({ operation: 'draft.cancel', accountId: 'acct-a', owner });
    for (let i = 0; i < 300; i += 1) {
      const token = await reserveToken(invoke, 'acct-a');
      await invoke({ operation: 'draft.cancel', accountId: 'acct-a', owner: token });
    }
    assert.deepEqual(
      await invoke({ operation: 'draft.writeOwned', accountId: 'acct-a', draft: draft('X', 'X-LATE'), owner }),
      { ok: false, reason: 'canceled' },
    );
    assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).state, 'absent');
  });
});

test('a late write after cancel stays rejected after service restart', async () => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-draft-reservation-'));
  try {
    const first = makeService(userDataDir);
    const { owner } = await writeOwned(first.invoke, draft('X', 'X-BODY'));
    await first.invoke({ operation: 'draft.cancel', accountId: 'acct-a', owner });
    const second = makeService(userDataDir, () => FIXED_NOW + 5000);
    assert.deepEqual(
      await second.invoke({ operation: 'draft.writeOwned', accountId: 'acct-a', draft: draft('X', 'X-LATE'), owner }),
      { ok: false, reason: 'canceled' },
    );
    assert.equal((await second.invoke({ operation: 'draft.read', accountId: 'acct-a' })).state, 'absent');
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});

test('buried discard removes the body from disk and cannot resurrect it after restart', async () => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-draft-reservation-'));
  try {
    const first = makeService(userDataDir);
    const { owner: ownerA } = await writeOwned(first.invoke, draft('A', 'SECRET-A-BODY'));
    const { owner: ownerB } = await writeOwned(first.invoke, draft('B', 'B-BODY'));
    assert.deepEqual(await first.invoke({ operation: 'draft.deleteOwned', accountId: 'acct-a', owner: ownerA }), {
      ok: true,
      deleted: false,
    });
    assert.equal(rawFile(userDataDir).includes('SECRET-A-BODY'), false);
    assert.equal((await first.invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft.body, 'B-BODY');

    const second = makeService(userDataDir, () => FIXED_NOW + 5000);
    await second.invoke({ operation: 'draft.cancel', accountId: 'acct-a', owner: ownerB });
    assert.equal((await second.invoke({ operation: 'draft.read', accountId: 'acct-a' })).state, 'absent');
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});

test('current-owner discard restores the exact prior ordinary draft and keeps cache', async () => {
  let clock = FIXED_NOW;
  await withStore(
    async ({ invoke }) => {
      await invoke({ operation: 'cache.write', accountId: 'acct-a', snapshot: snapshot() });
      const prior = draft('Prior', 'PRIOR-BODY');
      await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: prior });
      clock = FIXED_NOW + 1000;
      const { owner } = await writeOwned(invoke, draft('A', 'A-BODY'));
      assert.deepEqual(await invoke({ operation: 'draft.deleteOwned', accountId: 'acct-a', owner }), {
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

test('nine overlapping owners restore the prior ordinary draft; a tenth is rejected without eviction', async () => {
  await withStore(async ({ userDataDir, invoke }) => {
    const prior = draft('Prior', 'PRIOR-BODY');
    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: prior });
    const owners = [];
    for (let i = 1; i <= MAX_DRAFT_HISTORY + 1; i += 1) {
      const { owner, result } = await writeOwned(invoke, draft('O', `O${i}-BODY`));
      assert.equal(result.ok, true);
      owners.push(owner);
    }
    const overload = await writeOwned(invoke, draft('O', 'OVERLOAD-BODY'));
    assert.deepEqual(overload.result, { ok: false, reason: 'overloaded' });
    assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft.body, `O${MAX_DRAFT_HISTORY + 1}-BODY`);
    assert.equal(rawFile(userDataDir).includes('PRIOR-BODY'), true);
    for (let i = owners.length - 1; i >= 0; i -= 1) {
      await invoke({ operation: 'draft.cancel', accountId: 'acct-a', owner: owners[i] });
    }
    const restored = await invoke({ operation: 'draft.read', accountId: 'acct-a' });
    assert.equal(restored.state, 'present');
    assert.deepEqual(restored.draft, prior);
    assert.equal(rawFile(userDataDir).includes('PRIOR-BODY'), true);
  });
});

test('identical content and timestamp keep the newer draft through stale cleanup', async () => {
  await withStore(async ({ invoke }) => {
    const same = draft('Same', 'SAME-BODY');
    const { owner: first } = await writeOwned(invoke, same);
    const { owner: second } = await writeOwned(invoke, same);
    assert.deepEqual(await invoke({ operation: 'draft.deleteOwned', accountId: 'acct-a', owner: first }), {
      ok: true,
      deleted: false,
    });
    assert.deepEqual(await invoke({ operation: 'draft.cancel', accountId: 'acct-a', owner: first }), {
      ok: true,
      canceled: false,
    });
    assert.deepEqual((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft, same);
    assert.deepEqual(await invoke({ operation: 'draft.deleteOwned', accountId: 'acct-a', owner: second }), {
      ok: true,
      deleted: true,
    });
    assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).state, 'absent');
  });
});

test('current-owner discard restores the prior owned draft before the ordinary draft', async () => {
  await withStore(async ({ invoke }) => {
    const prior = draft('Prior', 'PRIOR-BODY');
    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: prior });
    const { owner: ownerA } = await writeOwned(invoke, draft('A', 'A-BODY'));
    const { owner: ownerB } = await writeOwned(invoke, draft('B', 'B-BODY'));
    assert.deepEqual(await invoke({ operation: 'draft.deleteOwned', accountId: 'acct-a', owner: ownerB }), {
      ok: true,
      deleted: true,
    });
    assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft.body, 'A-BODY');
    assert.deepEqual(await invoke({ operation: 'draft.deleteOwned', accountId: 'acct-a', owner: ownerA }), {
      ok: true,
      deleted: true,
    });
    const restored = await invoke({ operation: 'draft.read', accountId: 'acct-a' });
    assert.deepEqual(restored.draft, prior);
    assert.equal(restored.updatedAt, T0);
  });
});
