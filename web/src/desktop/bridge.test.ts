import { afterEach, describe, expect, it, vi } from 'vitest';
import { hasDesktopWorkspaceBridge, readDesktopWorkspaces } from './bridge';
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
