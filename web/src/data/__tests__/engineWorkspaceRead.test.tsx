import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../App';

function jsonResponse(status: number, payload: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(payload),
  } as unknown as Response;
}

const SNAPSHOT_WORKSPACES = [
  { workspace_id: 'ws-live', name: 'Live Workspace', status: 'open' },
];

function liveResult(fetchedAt = new Date().toISOString()) {
  return {
    state: 'live' as const,
    source: 'savant_live_snapshot' as const,
    fetched_at: fetchedAt,
    workspaces: SNAPSHOT_WORKSPACES,
  };
}

type DesktopSequence = {
  listWorkspaces: ReturnType<typeof vi.fn>;
  cacheRead: ReturnType<typeof vi.fn>;
  cacheWrite: ReturnType<typeof vi.fn>;
};

function installDesktopBridge(
  results: Array<Record<string, unknown>>,
  seedCache?: { savedAt: string; snapshot: Record<string, unknown> },
): DesktopSequence {
  let index = 0;
  let stored = seedCache ?? null;
  const listWorkspaces = vi.fn(async () => {
    const next = results[Math.min(index, results.length - 1)];
    index += 1;
    return next;
  });
  const cacheRead = vi.fn(async (accountId: string) => {
    if (accountId !== 'owner' || !stored) return { state: 'absent' };
    return { state: 'cached', savedAt: stored.savedAt, snapshot: stored.snapshot };
  });
  const cacheWrite = vi.fn(async (accountId: string, snapshot: Record<string, unknown>) => {
    if (accountId !== 'owner') return { ok: false, reason: 'denied' };
    const savedAt = new Date().toISOString();
    stored = { savedAt, snapshot };
    return { ok: true, savedAt };
  });
  window.vetaosDesktop = {
    listWorkspaces,
    store: {
      cache: { read: cacheRead, write: cacheWrite },
      draft: {
        read: vi.fn(async () => ({ state: 'absent' })),
        write: vi.fn(async () => ({ ok: true, updatedAt: new Date().toISOString() })),
        delete: vi.fn(async () => ({ ok: true, deleted: false })),
      },
    },
  };
  return { listWorkspaces, cacheRead, cacheWrite };
}

function renderWorkspaceRoute() {
  return render(
    <MemoryRouter initialEntries={['/engine/workspace']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

afterEach(() => {
  delete window.vetaosDesktop;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('desktop engine workspace live read (P3b)', () => {
  it('offline after a live read shows cached data with its saved age, never live', async () => {
    const desktop = installDesktopBridge([liveResult(), { state: 'unavailable' }]);
    renderWorkspaceRoute();

    fireEvent.click(screen.getByTestId('workspace-mode-live'));
    await waitFor(() => {
      expect(screen.getByTestId('workspace-status-badge')).toHaveTextContent(/Live/i);
    });
    expect(screen.getByTestId('workspace-item-ws-live')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('workspace-refresh'));
    await waitFor(() => {
      expect(screen.getByTestId('workspace-status-badge')).toHaveTextContent(/Cached/i);
    });
    expect(screen.getByTestId('workspace-status-badge')).not.toHaveTextContent(/Live/i);
    expect(screen.getByTestId('workspace-age-stamp')).toHaveTextContent(/as of .*ago/i);
    expect(screen.getByTestId('workspace-item-ws-live')).toBeInTheDocument();
    expect(desktop.cacheRead).toHaveBeenCalledWith('owner');
    expect(desktop.cacheWrite).toHaveBeenCalledWith('owner', {
      source: 'savant_live_snapshot',
      fetched_at: expect.any(String),
      workspaces: SNAPSHOT_WORKSPACES,
    });
  });

  it('denied never falls back to the P2 cache and carries no workspace content', async () => {
    const desktop = installDesktopBridge([{ state: 'denied' }], {
      savedAt: '2026-12-16T12:00:00.000Z',
      snapshot: {
        source: 'savant_live_snapshot',
        fetched_at: '2026-12-16T12:00:00.000Z',
        workspaces: [{ workspace_id: 'ws-cached', name: 'Cached Workspace', status: 'open' }],
      },
    });
    renderWorkspaceRoute();

    fireEvent.click(screen.getByTestId('workspace-mode-live'));
    await waitFor(() => {
      expect(screen.getByTestId('workspace-status-badge')).toHaveTextContent(/Denied/i);
    });
    const panel = screen.getByTestId('engine-workspace-panel');
    expect(panel).toHaveTextContent(/Workspace access denied/i);
    expect(screen.queryByTestId('workspace-item-ws-cached')).not.toBeInTheDocument();
    expect(panel).not.toHaveTextContent('Cached Workspace');
    expect(desktop.cacheRead).not.toHaveBeenCalled();
  });

  it('unavailable with an absent or expired P2 cache stays unavailable with no data', async () => {
    const desktop = installDesktopBridge([{ state: 'unavailable' }]);
    renderWorkspaceRoute();

    fireEvent.click(screen.getByTestId('workspace-mode-live'));
    await waitFor(() => {
      expect(screen.getByTestId('workspace-status-badge')).toHaveTextContent(/Unavailable/i);
    });
    expect(screen.queryByTestId('workspace-item-ws-live')).not.toBeInTheDocument();
    expect(desktop.cacheRead).toHaveBeenCalledWith('owner');
    expect(desktop.cacheWrite).not.toHaveBeenCalled();
  });

  it('stale bridge snapshot from desktop IPC is labelled cached with its age, not live', async () => {
    const staleIso = new Date(Date.now() - 120_000).toISOString();
    installDesktopBridge([
      {
        state: 'cached',
        source: 'savant_live_snapshot',
        fetched_at: staleIso,
        workspaces: [{ workspace_id: 'ws-stale', name: 'Stale Workspace', status: 'open' }],
      },
    ]);
    renderWorkspaceRoute();

    fireEvent.click(screen.getByTestId('workspace-mode-live'));
    await waitFor(() => {
      expect(screen.getByTestId('workspace-status-badge')).toHaveTextContent(/Cached/i);
    });
    expect(screen.getByTestId('workspace-status-badge')).not.toHaveTextContent(/Live/i);
    expect(screen.getByTestId('workspace-age-stamp')).toHaveTextContent(/as of .*2m ago/i);
    expect(screen.getByTestId('workspace-item-ws-stale')).toBeInTheDocument();
  });
});

describe('web path bridge mapping parity (P3b)', () => {
  it('stale snapshot over browser fetch is labelled cached with its age, not live', async () => {
    const staleIso = new Date(Date.now() - 10 * 60_000).toISOString();
    const fetchMock = vi.fn<typeof fetch>(async () =>
      jsonResponse(200, {
        status: 'ok',
        source: 'savant_live_snapshot',
        metadata_only: true,
        read_only: true,
        fetched_at: staleIso,
        workspaces: SNAPSHOT_WORKSPACES,
      }),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderWorkspaceRoute();

    fireEvent.click(screen.getByTestId('workspace-mode-live'));
    await waitFor(() => {
      expect(screen.getByTestId('workspace-status-badge')).toHaveTextContent(/Cached/i);
    });
    expect(screen.getByTestId('workspace-status-badge')).not.toHaveTextContent(/Live/i);
    expect(screen.getByTestId('workspace-age-stamp')).toHaveTextContent(/as of .*10m ago/i);
    expect(screen.getByTestId('workspace-item-ws-live')).toBeInTheDocument();
  });

  it('maps the bridge 503 Savant 401/403 error to denied with no cached fallback', async () => {
    for (const code of [401, 403]) {
      const fetchMock = vi.fn<typeof fetch>(async () =>
        jsonResponse(503, {
          status: 'unavailable',
          source: 'savant_live_snapshot',
          metadata_only: true,
          read_only: true,
          fetched_at: new Date().toISOString(),
          error: `Savant upstream returned HTTP ${code}`,
        }),
      );
      vi.stubGlobal('fetch', fetchMock);
      const view = renderWorkspaceRoute();
      const panel = screen.getByTestId('engine-workspace-panel');

      fireEvent.click(screen.getByTestId('workspace-mode-live'));
      await waitFor(() => {
        expect(screen.getByTestId('workspace-status-badge')).toHaveTextContent(/Denied/i);
      });
      expect(panel).toHaveTextContent(/Workspace access denied/i);
      expect(panel.querySelectorAll('[data-testid^="workspace-item-"]')).toHaveLength(0);
      for (const [url, init] of fetchMock.mock.calls) {
        expect(url).toBe('/api/savant/snapshot');
        expect(((init as RequestInit | undefined)?.method ?? 'GET').toUpperCase()).toBe('GET');
      }
      view.unmount();
      vi.unstubAllGlobals();
    }
  });
});
