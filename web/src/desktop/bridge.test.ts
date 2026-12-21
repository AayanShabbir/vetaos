import { afterEach, describe, expect, it, vi, type Mock } from 'vitest';
import {
  cancelOwnedLocalDraft,
  completeOwnedLocalDraft,
  deleteLocalDraft,
  deleteOwnedLocalDraft,
  hasDesktopLocalStoreBridge,
  hasDesktopWorkspaceBridge,
  readDesktopWorkspaces,
  readLocalCache,
  readLocalDraft,
  reserveLocalDraft,
  writeLocalCache,
  writeLocalDraft,
  writeOwnedLocalDraft,
  type LocalDraft,
  type LocalSnapshot,
} from './bridge';
import type { WorkspaceReadResult } from '../workspace/readContract';

const LIVE_RESULT: WorkspaceReadResult = {
  state: 'live',
  source: 'savant_live_snapshot',
  fetched_at: '2026-12-15T12:00:00Z',
  workspaces: [{ workspace_id: 'ws-1', name: 'Alpha', status: 'open' }],
};

afterEach(() => {
  delete window.vetaosDesktop;
});

describe('desktop workspace read bridge', () => {
  it('returns null when no preload bridge is present', async () => {
    expect(hasDesktopWorkspaceBridge()).toBe(false);
    await expect(readDesktopWorkspaces()).resolves.toBeNull();
  });

  it('validates the request and returns the parsed P0a result', async () => {
    const listWorkspaces = vi.fn(async () => LIVE_RESULT);
    window.vetaosDesktop = { listWorkspaces };
    expect(hasDesktopWorkspaceBridge()).toBe(true);
    await expect(readDesktopWorkspaces()).resolves.toEqual(LIVE_RESULT);
    expect(listWorkspaces).toHaveBeenCalledWith({ operation: 'listWorkspaces' });
  });

  it('rejects malformed bridge results, extra keys, and bridge errors as unavailable', async () => {
    window.vetaosDesktop = {
      listWorkspaces: vi.fn(async () => ({ ...LIVE_RESULT, extra: true })),
    };
    await expect(readDesktopWorkspaces()).resolves.toEqual({ state: 'unavailable' });

    window.vetaosDesktop = {
      listWorkspaces: vi.fn(async () => {
        throw new Error('DENIED:unknown-op');
      }),
    };
    await expect(readDesktopWorkspaces()).resolves.toEqual({ state: 'unavailable' });

    window.vetaosDesktop = {
      listWorkspaces: vi.fn(async () => undefined),
    };
    await expect(readDesktopWorkspaces()).resolves.toEqual({ state: 'unavailable' });
  });
});

describe('desktop local store bridge', () => {
  const SAVED_AT = '2026-12-15T12:00:00.000Z';
  const SNAPSHOT: LocalSnapshot = {
    source: 'savant_live_snapshot',
    fetched_at: '2026-12-15T12:00:00Z',
    workspaces: [{ workspace_id: 'ws-1', name: 'Alpha', status: 'open' }],
  };
  const DRAFT: LocalDraft = { workspace_id: 'ws-1', title: 'Draft', body: 'hello' };

  type StoreMock = Mock<(accountId: string, payload?: unknown) => Promise<unknown>>;

  function installStore(overrides: {
    cacheRead?: StoreMock;
    cacheWrite?: StoreMock;
    draftRead?: StoreMock;
    draftWrite?: StoreMock;
    draftDelete?: StoreMock;
  } = {}) {
    const cacheRead: StoreMock =
      overrides.cacheRead ?? vi.fn(async () => ({ state: 'absent' }));
    const cacheWrite: StoreMock =
      overrides.cacheWrite ?? vi.fn(async () => ({ ok: true, savedAt: SAVED_AT }));
    const draftRead: StoreMock =
      overrides.draftRead ?? vi.fn(async () => ({ state: 'absent' }));
    const draftWrite: StoreMock =
      overrides.draftWrite ?? vi.fn(async () => ({ ok: true, updatedAt: SAVED_AT }));
    const draftDelete: StoreMock =
      overrides.draftDelete ?? vi.fn(async () => ({ ok: true, deleted: true }));
    const store = {
      cache: { read: cacheRead, write: cacheWrite },
      draft: { read: draftRead, write: draftWrite, delete: draftDelete },
    };
    window.vetaosDesktop = { listWorkspaces: vi.fn(), store };
    return store;
  }

  it('fails closed when the local store namespace is absent', async () => {
    expect(hasDesktopLocalStoreBridge()).toBe(false);
    await expect(readLocalCache('acct-a')).resolves.toEqual({ state: 'absent' });
    await expect(readLocalDraft('acct-a')).resolves.toEqual({ state: 'absent' });
    await expect(writeLocalCache('acct-a', SNAPSHOT)).resolves.toEqual({
      ok: false,
      reason: 'denied',
    });

    window.vetaosDesktop = { listWorkspaces: vi.fn() };
    expect(hasDesktopLocalStoreBridge()).toBe(false);
  });

  it('forwards typed cache and draft operations with the exact account id', async () => {
    const cacheRead = vi.fn(async () => ({
      state: 'cached',
      savedAt: SAVED_AT,
      snapshot: SNAPSHOT,
    }));
    const draftRead = vi.fn(async () => ({
      state: 'present',
      updatedAt: SAVED_AT,
      draft: DRAFT,
    }));
    const store = installStore({ cacheRead, draftRead });
    expect(hasDesktopLocalStoreBridge()).toBe(true);
    expect(hasDesktopWorkspaceBridge()).toBe(true);

    await expect(readLocalCache('acct-a')).resolves.toEqual({
      state: 'cached',
      savedAt: SAVED_AT,
      snapshot: SNAPSHOT,
    });
    await expect(writeLocalCache('acct-a', SNAPSHOT)).resolves.toEqual({
      ok: true,
      savedAt: SAVED_AT,
    });
    await expect(readLocalDraft('acct-a')).resolves.toEqual({
      state: 'present',
      updatedAt: SAVED_AT,
      draft: DRAFT,
    });
    await expect(writeLocalDraft('acct-a', DRAFT)).resolves.toEqual({
      ok: true,
      updatedAt: SAVED_AT,
    });
    await expect(deleteLocalDraft('acct-a')).resolves.toEqual({ ok: true, deleted: true });

    expect(store.cache.read).toHaveBeenCalledWith('acct-a');
    expect(store.cache.write).toHaveBeenCalledWith('acct-a', SNAPSHOT);
    expect(store.draft.read).toHaveBeenCalledWith('acct-a');
    expect(store.draft.write).toHaveBeenCalledWith('acct-a', DRAFT);
    expect(store.draft.delete).toHaveBeenCalledWith('acct-a');
  });

  it('rejects invalid account ids before invoking the bridge', async () => {
    const store = installStore();
    for (const bad of ['../escape', 'a/b', '', 'acct.json', 'bad account', 'x'.repeat(65)]) {
      await expect(readLocalCache(bad)).resolves.toEqual({ state: 'absent' });
      await expect(writeLocalCache(bad, SNAPSHOT)).resolves.toEqual({
        ok: false,
        reason: 'denied',
      });
      await expect(readLocalDraft(bad)).resolves.toEqual({ state: 'absent' });
      await expect(writeLocalDraft(bad, DRAFT)).resolves.toEqual({
        ok: false,
        reason: 'denied',
      });
      await expect(deleteLocalDraft(bad)).resolves.toEqual({ ok: false, reason: 'denied' });
    }
    expect(store.cache.read).not.toHaveBeenCalled();
    expect(store.cache.write).not.toHaveBeenCalled();
    expect(store.draft.read).not.toHaveBeenCalled();
    expect(store.draft.write).not.toHaveBeenCalled();
    expect(store.draft.delete).not.toHaveBeenCalled();
  });

  it('maps malformed responses and bridge errors to absent or failed results', async () => {
    const releaseReason = installStore({
      cacheRead: vi.fn(async () => ({
        state: 'cached',
        savedAt: SAVED_AT,
        snapshot: { ...SNAPSHOT, extra: true },
      })),
      draftRead: vi.fn(async () => ({ state: 'present', updatedAt: SAVED_AT, draft: { bad: true } })),
      cacheWrite: vi.fn(async () => ({ ok: false, reason: 'future-version' })),
      draftDelete: vi.fn(async () => {
        throw new Error('DENIED:unknown-op');
      }),
    });
    await expect(readLocalCache('acct-a')).resolves.toEqual({ state: 'absent' });
    await expect(readLocalDraft('acct-a')).resolves.toEqual({ state: 'absent' });
    await expect(writeLocalCache('acct-a', SNAPSHOT)).resolves.toEqual({
      ok: false,
      reason: 'future-version',
    });
    await expect(deleteLocalDraft('acct-a')).resolves.toEqual({ ok: false, reason: 'denied' });
    expect(releaseReason.cache.read).toHaveBeenCalledOnce();
  });

  it('fails closed on an old preload without the owned draft methods', async () => {
    const store = installStore();
    await expect(reserveLocalDraft('acct-a')).resolves.toEqual({
      ok: false,
      reason: 'denied',
    });
    await expect(writeOwnedLocalDraft('acct-a', DRAFT, 'op-1')).resolves.toEqual({
      ok: false,
      reason: 'denied',
    });
    await expect(completeOwnedLocalDraft('acct-a', 'op-1')).resolves.toEqual({
      ok: false,
      reason: 'denied',
    });
    await expect(deleteOwnedLocalDraft('acct-a', 'op-1')).resolves.toEqual({
      ok: false,
      reason: 'denied',
    });
    await expect(cancelOwnedLocalDraft('acct-a', 'op-1')).resolves.toEqual({
      ok: false,
      reason: 'denied',
    });
    expect(store.draft.write).not.toHaveBeenCalled();
    expect(store.draft.delete).not.toHaveBeenCalled();
  });

  it('forwards owned draft operations with owner ids and validates responses', async () => {
    const reserve = vi.fn(async () => ({ ok: true, reservation: 'res-1' }));
    const writeOwned = vi.fn(async () => ({ ok: true, updatedAt: SAVED_AT }));
    const complete = vi.fn(async () => ({ ok: true, completed: true }));
    const deleteOwned = vi.fn(async () => ({ ok: true, deleted: true }));
    const cancel = vi.fn(async () => ({ ok: true, canceled: true }));
    window.vetaosDesktop = {
      listWorkspaces: vi.fn(),
      store: {
        cache: { read: vi.fn(), write: vi.fn() },
        draft: {
          read: vi.fn(),
          reserve,
          write: vi.fn(),
          delete: vi.fn(),
          writeOwned,
          complete,
          deleteOwned,
          cancel,
        },
      },
    };
    await expect(reserveLocalDraft('acct-a')).resolves.toEqual({ ok: true, reservation: 'res-1' });
    await expect(writeOwnedLocalDraft('acct-a', DRAFT, 'op-1')).resolves.toEqual({
      ok: true,
      updatedAt: SAVED_AT,
    });
    await expect(completeOwnedLocalDraft('acct-a', 'op-1')).resolves.toEqual({ ok: true, completed: true });
    await expect(deleteOwnedLocalDraft('acct-a', 'op-1')).resolves.toEqual({ ok: true, deleted: true });
    await expect(cancelOwnedLocalDraft('acct-a', 'op-1')).resolves.toEqual({ ok: true, canceled: true });
    expect(reserve).toHaveBeenCalledWith('acct-a');
    expect(writeOwned).toHaveBeenCalledWith('acct-a', DRAFT, 'op-1');
    expect(complete).toHaveBeenCalledWith('acct-a', 'op-1');
    expect(deleteOwned).toHaveBeenCalledWith('acct-a', 'op-1');
    expect(cancel).toHaveBeenCalledWith('acct-a', 'op-1');

    for (const bad of ['../escape', 'bad owner', '', 'x'.repeat(65)]) {
      await expect(writeOwnedLocalDraft('acct-a', DRAFT, bad)).resolves.toEqual({
        ok: false,
        reason: 'denied',
      });
      await expect(completeOwnedLocalDraft('acct-a', bad)).resolves.toEqual({
        ok: false,
        reason: 'denied',
      });
      await expect(deleteOwnedLocalDraft('acct-a', bad)).resolves.toEqual({
        ok: false,
        reason: 'denied',
      });
      await expect(cancelOwnedLocalDraft('acct-a', bad)).resolves.toEqual({
        ok: false,
        reason: 'denied',
      });
    }
    await expect(reserveLocalDraft('../escape')).resolves.toEqual({ ok: false, reason: 'denied' });
    expect(reserve).toHaveBeenCalledTimes(1);
    expect(writeOwned).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it('maps malformed owned responses and bridge errors to failed results', async () => {
    window.vetaosDesktop = {
      listWorkspaces: vi.fn(),
      store: {
        cache: { read: vi.fn(), write: vi.fn() },
        draft: {
          read: vi.fn(),
          reserve: vi.fn(async () => ({ ok: true, reservation: 42 })),
          write: vi.fn(),
          delete: vi.fn(),
          writeOwned: vi.fn(async () => ({ ok: false, reason: 'canceled' })),
          complete: vi.fn(async () => ({ ok: true })),
          deleteOwned: vi.fn(async () => ({ ok: true })),
          cancel: vi.fn(async () => {
            throw new Error('reply lost');
          }),
        },
      },
    };
    await expect(reserveLocalDraft('acct-a')).resolves.toEqual({ ok: false });
    await expect(writeOwnedLocalDraft('acct-a', DRAFT, 'op-1')).resolves.toEqual({
      ok: false,
      reason: 'canceled',
    });
    await expect(completeOwnedLocalDraft('acct-a', 'op-1')).resolves.toEqual({ ok: false });
    await expect(deleteOwnedLocalDraft('acct-a', 'op-1')).resolves.toEqual({ ok: false });
    await expect(cancelOwnedLocalDraft('acct-a', 'op-1')).resolves.toEqual({
      ok: false,
      reason: 'denied',
    });
  });
});
