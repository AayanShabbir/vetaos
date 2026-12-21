import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  STORE_DIR_NAME,
  createLocalStoreService,
} from '../src/localStoreService.mjs';

const FIXED_NOW = Date.parse('2026-12-15T12:00:00.000Z');
const TRUSTED_ORIGIN = 'http://127.0.0.1:59011';
const T0 = new Date(FIXED_NOW).toISOString();

const draft = (overrides = {}) => ({ workspace_id: 'ws-1', title: 'Draft', body: 'hello', ...overrides });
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
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-draft-owner-'));
  try {
    return await run({ userDataDir, ...makeService(userDataDir, now) });
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
}

const storeDir = (userDataDir) => path.join(userDataDir, STORE_DIR_NAME);
const accountFile = (userDataDir, accountId) =>
  path.join(storeDir(userDataDir), `${Buffer.from(accountId, 'utf8').toString('hex')}.json`);

async function reserve(invoke, accountId = 'acct-a') {
  const result = await invoke({ operation: 'draft.reserve', accountId });
  assert.equal(result.ok, true);
  assert.equal(typeof result.reservation, 'string');
  return result.reservation;
}

async function writeOwned(invoke, body, accountId = 'acct-a') {
  const owner = await reserve(invoke, accountId);
  const result = await invoke({ operation: 'draft.writeOwned', accountId, draft: body, owner });
  return { owner, result };
}

test('owned write, cancel and matching discard preserve prior draft and cache', async () => {
  let clock = FIXED_NOW;
  await withStore(
    async ({ invoke }) => {
      await invoke({ operation: 'cache.write', accountId: 'acct-a', snapshot: snapshot() });
      const prior = draft({ body: 'prior' });
      await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: prior });
      clock = FIXED_NOW + 1000;
      const first = await writeOwned(invoke, draft({ body: 'ptt' }));
      assert.deepEqual(first.result, { ok: true, updatedAt: new Date(clock).toISOString() });
      const stored = await invoke({ operation: 'draft.read', accountId: 'acct-a' });
      assert.deepEqual(Object.keys(stored).sort(), ['draft', 'state', 'updatedAt']);
      assert.equal(stored.draft.body, 'ptt');

      assert.deepEqual(await invoke({ operation: 'draft.cancel', accountId: 'acct-a', owner: first.owner }), {
        ok: true,
        canceled: true,
      });
      const restored = await invoke({ operation: 'draft.read', accountId: 'acct-a' });
      assert.equal(restored.draft.body, 'prior');
      assert.equal(restored.updatedAt, T0);
      assert.equal((await invoke({ operation: 'cache.read', accountId: 'acct-a' })).state, 'cached');

      clock = FIXED_NOW + 2000;
      const second = await writeOwned(invoke, draft({ body: 'ptt-2' }));
      assert.deepEqual(await invoke({ operation: 'draft.deleteOwned', accountId: 'acct-a', owner: second.owner }), {
        ok: true,
        deleted: true,
      });
      const afterDiscard = await invoke({ operation: 'draft.read', accountId: 'acct-a' });
      assert.equal(afterDiscard.state, 'present');
      assert.deepEqual(afterDiscard.draft, prior);
      assert.equal(afterDiscard.updatedAt, T0);
      assert.equal((await invoke({ operation: 'cache.read', accountId: 'acct-a' })).state, 'cached');

      assert.deepEqual(await invoke({ operation: 'draft.delete', accountId: 'acct-a' }), {
        ok: true,
        deleted: true,
      });
      assert.deepEqual(await invoke({ operation: 'draft.read', accountId: 'acct-a' }), { state: 'absent' });
    },
    { now: () => clock },
  );
});

test('cancel before a late owned write rejects it and preserves a newer draft', async () => {
  await withStore(async ({ invoke }) => {
    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: draft({ body: 'prior' }) });
    const owner = await reserve(invoke, 'acct-a');
    await invoke({ operation: 'draft.cancel', accountId: 'acct-a', owner });
    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: draft({ body: 'newer' }) });
    assert.deepEqual(
      await invoke({ operation: 'draft.writeOwned', accountId: 'acct-a', draft: draft({ body: 'late' }), owner }),
      { ok: false, reason: 'canceled' },
    );
    assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft.body, 'newer');
  });
});

test('stale cancel and discard never touch newer identical-time identical-content drafts', async () => {
  await withStore(async ({ invoke }) => {
    const same = draft({ body: 'same' });
    const first = await writeOwned(invoke, same);
    const second = await writeOwned(invoke, same);
    assert.deepEqual(await invoke({ operation: 'draft.cancel', accountId: 'acct-a', owner: first.owner }), {
      ok: true,
      canceled: false,
    });
    assert.deepEqual(await invoke({ operation: 'draft.deleteOwned', accountId: 'acct-a', owner: first.owner }), {
      ok: true,
      deleted: false,
    });
    assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).state, 'present');
    assert.deepEqual(await invoke({ operation: 'draft.deleteOwned', accountId: 'acct-a', owner: second.owner }), {
      ok: true,
      deleted: true,
    });
    assert.deepEqual(await invoke({ operation: 'draft.read', accountId: 'acct-a' }), { state: 'absent' });
  });
});

test('stale owned cleanup never touches a newer regular write with identical time and content', async () => {
  await withStore(async ({ invoke }) => {
    const same = draft({ body: 'same' });
    const owned = await writeOwned(invoke, same);
    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: same });
    assert.deepEqual(await invoke({ operation: 'draft.cancel', accountId: 'acct-a', owner: owned.owner }), {
      ok: true,
      canceled: false,
    });
    assert.deepEqual(await invoke({ operation: 'draft.deleteOwned', accountId: 'acct-a', owner: owned.owner }), {
      ok: true,
      deleted: false,
    });
    assert.deepEqual((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft, same);
  });
});

test('two overlapping owned generations restore the original draft when both cancel', async () => {
  await withStore(async ({ invoke }) => {
    await invoke({ operation: 'draft.write', accountId: 'acct-a', draft: draft({ body: 'original' }) });
    const gen1 = await writeOwned(invoke, draft({ body: 'gen-1' }));
    const gen2 = await writeOwned(invoke, draft({ body: 'gen-2' }));
    assert.deepEqual(await invoke({ operation: 'draft.cancel', accountId: 'acct-a', owner: gen1.owner }), {
      ok: true,
      canceled: false,
    });
    assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft.body, 'gen-2');
    assert.deepEqual(await invoke({ operation: 'draft.cancel', accountId: 'acct-a', owner: gen2.owner }), {
      ok: true,
      canceled: true,
    });
    assert.equal((await invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft.body, 'original');
  });
});

test('owned cleanup preserves other accounts, cache and legacy v1 records across instances', async () => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vetaos-draft-owner-'));
  try {
    const first = makeService(userDataDir, () => FIXED_NOW);
    await first.invoke({ operation: 'cache.write', accountId: 'acct-a', snapshot: snapshot() });
    await first.invoke({ operation: 'draft.write', accountId: 'acct-b', draft: draft({ body: 'other account' }) });
    fs.mkdirSync(storeDir(userDataDir), { recursive: true });
    const legacy = JSON.stringify({
      schemaVersion: 1,
      cache: null,
      draft: { updatedAt: T0, draft: draft({ body: 'legacy' }) },
    });
    fs.writeFileSync(accountFile(userDataDir, 'acct-legacy'), legacy, 'utf8');

    await first.invoke({ operation: 'draft.write', accountId: 'acct-a', draft: draft({ body: 'prior' }) });
    const owned = await writeOwned(first.invoke, draft({ body: 'ptt' }));

    const second = makeService(userDataDir, () => FIXED_NOW + 5000);
    assert.deepEqual(
      await second.invoke({ operation: 'draft.cancel', accountId: 'acct-a', owner: owned.owner }),
      { ok: true, canceled: true },
    );
    assert.equal((await second.invoke({ operation: 'draft.read', accountId: 'acct-a' })).draft.body, 'prior');
    assert.equal((await second.invoke({ operation: 'cache.read', accountId: 'acct-a' })).state, 'cached');
    assert.equal((await second.invoke({ operation: 'draft.read', accountId: 'acct-b' })).draft.body, 'other account');
    assert.equal((await second.invoke({ operation: 'draft.read', accountId: 'acct-legacy' })).draft.body, 'legacy');
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
});

test('malformed and untrusted owned requests are denied before disk access', async () => {
  await withStore(async ({ userDataDir, invoke, service, trustedFrame }) => {
    const badRequests = [
      { operation: 'draft.reserve' },
      { operation: 'draft.reserve', accountId: 'acct-a', extra: true },
      { operation: 'draft.writeOwned', accountId: 'acct-a', draft: draft() },
      { operation: 'draft.writeOwned', accountId: 'acct-a', draft: draft(), owner: '' },
      { operation: 'draft.writeOwned', accountId: 'acct-a', draft: draft(), owner: 'bad owner' },
      { operation: 'draft.writeOwned', accountId: 'acct-a', draft: draft(), owner: 'x'.repeat(65) },
      { operation: 'draft.writeOwned', accountId: 'acct-a', draft: draft(), owner: 42 },
      { operation: 'draft.writeOwned', accountId: 'acct-a', draft: draft(), owner: 'op-1', extra: true },
      { operation: 'draft.writeOwned', accountId: 'acct-a', draft: draft({ extra: true }), owner: 'op-1' },
      { operation: 'draft.cancel', accountId: 'acct-a' },
      { operation: 'draft.cancel', accountId: 'acct-a', owner: null },
      { operation: 'draft.cancel', accountId: 'acct-a', owner: 'op-1', extra: true },
      { operation: 'draft.complete', accountId: 'acct-a' },
      { operation: 'draft.complete', accountId: 'acct-a', owner: 'bad owner' },
      { operation: 'draft.complete', accountId: 'acct-a', owner: null },
      { operation: 'draft.complete', accountId: 'acct-a', owner: 'op-1', extra: true },
      { operation: 'draft.deleteOwned', accountId: 'acct-a' },
      { operation: 'draft.deleteOwned', accountId: 'acct-a', owner: '../escape' },
      { operation: 'draft.deleteOwned', accountId: 'acct-a', owner: 'op-1', path: '/etc/passwd' },
    ];
    for (const request of badRequests) {
      await assert.rejects(invoke(request), /DENIED:malformed-request/);
    }
    await assert.rejects(
      invoke({ operation: 'draft.reserve', accountId: 'bad/acct' }),
      /DENIED:bad-account/,
    );
    await assert.rejects(
      service.handleInvoke(
        { senderFrame: { url: 'https://evil.example/' } },
        { operation: 'draft.reserve', accountId: 'acct-a' },
      ),
      /DENIED:untrusted-sender/,
    );
    assert.deepEqual(
      await invoke({ operation: 'draft.writeOwned', accountId: 'acct-a', draft: draft(), owner: 'not-reserved' }),
      { ok: false, reason: 'canceled' },
    );
    assert.equal(fs.existsSync(storeDir(userDataDir)), false);
    assert.equal(service.getStats().deniedMalformed, badRequests.length);
    assert.equal(service.getStats().deniedAccounts, 1);
    assert.equal(service.getStats().deniedSenders, 1);
    trustedFrame.url = `${TRUSTED_ORIGIN}/`;
  });
});
