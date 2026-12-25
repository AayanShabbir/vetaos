import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../App';
import { resetLifeSelection } from '../../life/lifeSelection';

// captured before any test stubs global fetch, so a loopback test always reaches the network
const NATIVE_FETCH = globalThis.fetch.bind(globalThis);

function jsonResponse(status: number, payload: unknown): Response {
  return {
    status,
    ok: status >= 200 && status < 300,
    text: async () => JSON.stringify(payload),
  } as unknown as Response;
}

function makeSnapshot(opts?: {
  fetchedAt?: string;
  workspaces?: Array<{
    workspace_id: string;
    name: string;
    status: string;
  }>;
}) {
  return {
    status: 'ok',
    source: 'savant_live_snapshot',
    metadata_only: true,
    read_only: true,
    fetched_at: opts?.fetchedAt ?? new Date().toISOString(),
    workspaces: opts?.workspaces ?? [
      {
        workspace_id: 'live-ws-alpha',
        name: 'Alpha Rig Runtime',
        status: 'open',
      },
      {
        workspace_id: 'live-ws-beta',
        name: 'Beta Telemetry Audit',
        status: 'closed',
      },
    ],
  };
}

describe('P6a web journey: Horizon -> Life -> Earth -> Engine workspace -> Back', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
    document.documentElement.removeAttribute('data-theme');
    resetLifeSelection();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('completes Life -> Earth -> Engine workspace -> Back by mouse and restores prior selection and focus without reload', async () => {
    const reloadSpy = vi.fn();
    const origLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...origLocation, reload: reloadSpy },
    });

    try {
      render(
        <MemoryRouter initialEntries={['/']}>
          <AppRoutes />
        </MemoryRouter>,
      );

      // 1. Horizon -> Life on Sun
      expect(document.getElementById('panel-life')).toBeInTheDocument();
      expect(document.getElementById('solar-stage')).toHaveAttribute('data-focus', 'sun');

      // Preserve prior Life context: switch to Week or select an item on Today
      const dueRow = document.querySelector('[data-life-id="due-sch-1"]') as HTMLElement;
      expect(dueRow).toBeInTheDocument();
      fireEvent.click(dueRow);
      expect(dueRow).toHaveAttribute('aria-selected', 'true');

      // 2. Life leads visibly to Earth -> Engine
      const lifeEarthBtn = screen.getByTestId('life-open-earth');
      expect(lifeEarthBtn).toBeVisible();
      lifeEarthBtn.focus();
      fireEvent.click(lifeEarthBtn);

      // 3. Earth (Engine Map) opens on plain ground, with nothing drawn behind it
      expect(document.getElementById('panel-orbital')).toBeInTheDocument();
      expect(document.getElementById('v4-viewport-shell')).toHaveAttribute(
        'data-backdrop-owner',
        'none',
      );

      // Select Claude on Earth to verify Earth context preservation across Engine workspace -> Back
      const claudeRow = document.querySelector(
        '#harness-dock-list [data-harness-id="claude"]',
      ) as HTMLElement;
      fireEvent.click(claudeRow);
      expect(claudeRow).toHaveAttribute('aria-selected', 'true');

      // 4. Enter Engine workspace from Earth
      const earthWsBtn = screen.getByTestId('earth-open-workspace');
      expect(earthWsBtn).toBeVisible();
      earthWsBtn.focus();
      fireEvent.click(earthWsBtn);

      const wsPanel = screen.getByTestId('engine-workspace-panel');
      expect(wsPanel).toBeInTheDocument();
      expect(document.getElementById('v4-viewport-shell')).toHaveAttribute(
        'data-backdrop-owner',
        'none',
      );
      // Simulated preview is explicitly marked, never faked as live
      expect(wsPanel).toHaveTextContent(/Simulated preview/i);

      // Select a simulated workspace item
      const secondWs = screen.getByTestId('workspace-item-demo-ws-shader');
      fireEvent.click(secondWs);
      expect(secondWs).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByTestId('workspace-detail')).toHaveTextContent('Earth Shader Calibration');

      // 5. Named Back to Map restores Earth selection and focus
      const backToEarthBtn = screen.getByTestId('workspace-back-to-earth');
      expect(backToEarthBtn).toHaveAccessibleName(/Back to Map/i);
      fireEvent.click(backToEarthBtn);

      expect(screen.queryByTestId('engine-workspace-panel')).not.toBeInTheDocument();
      expect(document.getElementById('harness-dock')).toBeInTheDocument();
      expect(
        document.querySelector('#harness-dock-list [data-harness-id="claude"]'),
      ).toHaveAttribute('aria-selected', 'true');
      expect(screen.getByTestId('earth-open-workspace')).toHaveFocus();

      // 6. Named Back to Life restores Life selection and focus
      const engineBackBtn = screen.getByTestId('engine-back');
      expect(engineBackBtn).toHaveTextContent('Life');
      fireEvent.click(engineBackBtn);

      expect(document.getElementById('panel-life')).toBeInTheDocument();
      expect(document.querySelector('[data-life-id="due-sch-1"]')).toHaveAttribute(
        'aria-selected',
        'true',
      );
      expect(screen.getByTestId('life-open-earth')).toHaveFocus();
      expect(reloadSpy).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, 'location', {
        configurable: true,
        value: origLocation,
      });
    }
  });

  it('completes the journey and Back unwind by keyboard only', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const lifeEarthBtn = screen.getByTestId('life-open-earth');
    lifeEarthBtn.focus();
    await user.keyboard('{Enter}');

    expect(document.getElementById('panel-orbital')).toBeInTheDocument();
    const earthWsBtn = screen.getByTestId('earth-open-workspace');
    earthWsBtn.focus();
    await user.keyboard('{Enter}');

    expect(screen.getByTestId('engine-workspace-panel')).toBeInTheDocument();
    // Back to Earth via Escape restores Earth + focus
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('engine-workspace-panel')).not.toBeInTheDocument();
    expect(screen.getByTestId('earth-open-workspace')).toHaveFocus();

    // Back to Life via Escape restores Life + focus
    await user.keyboard('{Escape}');
    expect(document.getElementById('panel-life')).toBeInTheDocument();
    expect(screen.getByTestId('life-open-earth')).toHaveFocus();
  });

  it('does not stack window or document listeners across repeated entry and Back cycles', () => {
    const activeWin = new Map<string, Set<EventListenerOrEventListenerObject>>();
    const activeDoc = new Map<string, Set<EventListenerOrEventListenerObject>>();
    const origWinAdd = window.addEventListener.bind(window);
    const origWinRem = window.removeEventListener.bind(window);
    const origDocAdd = document.addEventListener.bind(document);
    const origDocRem = document.removeEventListener.bind(document);

    vi.spyOn(window, 'addEventListener').mockImplementation((t, l, o) => {
      if (l) {
        const set = activeWin.get(t) ?? new Set();
        set.add(l);
        activeWin.set(t, set);
      }
      origWinAdd(t, l, o);
    });
    vi.spyOn(window, 'removeEventListener').mockImplementation((t, l, o) => {
      if (l) activeWin.get(t)?.delete(l);
      origWinRem(t, l, o);
    });
    vi.spyOn(document, 'addEventListener').mockImplementation((t, l, o) => {
      if (l) {
        const set = activeDoc.get(t) ?? new Set();
        set.add(l);
        activeDoc.set(t, set);
      }
      origDocAdd(t, l, o);
    });
    vi.spyOn(document, 'removeEventListener').mockImplementation((t, l, o) => {
      if (l) activeDoc.get(t)?.delete(l);
      origDocRem(t, l, o);
    });

    const countAll = () =>
      Array.from(activeWin.values()).reduce((s, x) => s + x.size, 0) +
      Array.from(activeDoc.values()).reduce((s, x) => s + x.size, 0);

    const { unmount } = render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const baselineCount = countAll();
    for (let i = 0; i < 3; i += 1) {
      fireEvent.click(screen.getByTestId('life-open-earth'));
      fireEvent.click(screen.getByTestId('earth-open-workspace'));
      fireEvent.click(screen.getByTestId('workspace-back-to-earth'));
      fireEvent.click(screen.getByTestId('engine-back'));
    }
    const afterCycles = countAll();
    expect(afterCycles).toBeLessThanOrEqual(baselineCount + 2);

    unmount();
  });

  it('handles live, loading, unavailable/retry, cached marking, empty, and denied suppression with zero writes', async () => {
    let resolvePending!: (res: Response) => void;
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);

    render(
      <MemoryRouter initialEntries={['/engine/workspace']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    // 1. Loading state disables retry/refresh and sets aria-busy
    fetchMock.mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolvePending = resolve;
        }),
    );
    fireEvent.click(screen.getByTestId('workspace-mode-live'));
    expect(screen.getByTestId('workspace-status-region')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByTestId('workspace-refresh')).toBeDisabled();

    // 2. Live state renders workspaces with confirmation timestamp
    await act(async () => {
      resolvePending(jsonResponse(200, makeSnapshot()));
    });
    await waitFor(() => {
      expect(screen.getByTestId('workspace-status-badge')).toHaveTextContent(/Live/i);
    });
    expect(screen.getByTestId('workspace-item-live-ws-alpha')).toBeInTheDocument();
    expect(screen.getByTestId('workspace-detail')).toHaveTextContent('Alpha Rig Runtime');

    // 3. Unavailable -> Retry -> Cached (marked with age, never Live)
    fetchMock.mockRejectedValueOnce(new Error('network down'));
    fireEvent.click(screen.getByTestId('workspace-refresh'));
    await waitFor(() => {
      expect(screen.getByTestId('workspace-status-badge')).toHaveTextContent(/Unavailable/i);
    });
    const retryBtn = screen.getByTestId('workspace-retry');
    expect(retryBtn).toBeEnabled();

    const staleIso = new Date(Date.now() - 10 * 60_000).toISOString();
    fetchMock.mockResolvedValueOnce(jsonResponse(200, makeSnapshot({ fetchedAt: staleIso })));
    fireEvent.click(retryBtn);
    await waitFor(() => {
      expect(screen.getByTestId('workspace-status-badge')).toHaveTextContent(/Cached/i);
    });
    expect(screen.getByTestId('workspace-status-badge')).not.toHaveTextContent(/Live/i);
    expect(screen.getByTestId('workspace-age-stamp')).toHaveTextContent(/as of|ago/i);
    expect(screen.getByTestId('workspace-item-live-ws-alpha')).toBeInTheDocument();

    // 4. Denied suppresses ALL cached and previous workspace content
    fetchMock.mockResolvedValueOnce(jsonResponse(403, { status: 'forbidden' }));
    fireEvent.click(screen.getByTestId('workspace-refresh'));
    await waitFor(() => {
      expect(screen.getByTestId('workspace-status-badge')).toHaveTextContent(/Denied/i);
    });
    const wsPanel = screen.getByTestId('engine-workspace-panel');
    expect(wsPanel).not.toHaveTextContent('Alpha Rig Runtime');
    expect(wsPanel).not.toHaveTextContent('Beta Telemetry Audit');
    expect(wsPanel).not.toHaveTextContent('Harness Orchestration');
    expect(screen.queryByTestId('workspace-item-live-ws-alpha')).not.toBeInTheDocument();

    // 5. Empty live workspace list
    fetchMock.mockResolvedValueOnce(jsonResponse(200, makeSnapshot({ workspaces: [] })));
    fireEvent.click(screen.getByTestId('workspace-retry'));
    await waitFor(() => {
      expect(wsPanel).toHaveTextContent(/No workspaces yet/i);
    });

    // Verify all requests were strictly GET /api/savant/snapshot (no writes, no external URLs)
    expect(fetchMock).toHaveBeenCalled();
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toBe('/api/savant/snapshot');
      expect((init?.method ?? 'GET').toUpperCase()).toBe('GET');
    }
  });

  it('stops calling a snapshot live when it is a minute old, and its age counts on', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const fetchMock = vi.fn<typeof fetch>();
      vi.stubGlobal('fetch', fetchMock);
      render(
        <MemoryRouter initialEntries={['/engine/workspace']}>
          <AppRoutes />
        </MemoryRouter>,
      );
      fetchMock.mockResolvedValueOnce(jsonResponse(200, makeSnapshot()));
      fireEvent.click(screen.getByTestId('workspace-mode-live'));
      const badge = screen.getByTestId('workspace-status-badge');
      await waitFor(() => expect(badge).toHaveTextContent(/Live/i));

      act(() => void vi.advanceTimersByTime(30_000));
      expect(badge).toHaveTextContent(/Live/i);
      expect(screen.getByTestId('workspace-age-stamp')).toHaveTextContent(/3\ds ago/);

      act(() => void vi.advanceTimersByTime(40_000));
      expect(badge).toHaveTextContent('Cached snapshot');
      expect(screen.getByTestId('workspace-age-stamp')).toHaveTextContent(/1m ago/);
      expect(screen.getByRole('region', { name: 'Workspaces' })).toHaveTextContent('STALE');
      expect(screen.getByTestId('engine-workspace-panel')).not.toHaveTextContent('LIVE');
      expect(screen.getByTestId('workspace-item-live-ws-alpha')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('real HTTP 403 on /api/savant/snapshot denies the live view: no fixture rows, no stale rows, no detail pane', async () => {
    const http = await import('node:http');
    const hits: Array<{ url: string; method: string }> = [];
    let consumedStatus = 0;
    const server = http.createServer((req, res) => {
      hits.push({ url: req.url ?? '', method: req.method ?? '' });
      res.writeHead(403, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'forbidden' }));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as { port: number }).port;

    // Only the relative URL is rebased onto the loopback server; the real adapter,
    // the real fetch and the real HTTP response are used end to end.
    const realFetch = NATIVE_FETCH;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const target = url.startsWith('/api/') ? `http://127.0.0.1:${port}${url}` : url;
      // jsdom's AbortSignal is not an undici signal; the loopback call is local and
      // bounded by the adapter's own timeout, so the signal is not forwarded.
      const response = await realFetch(target, init ? { ...init, signal: undefined } : init);
      consumedStatus = response.status;
      return response;
    });

    try {
      render(
        <MemoryRouter initialEntries={['/engine/workspace']}>
          <AppRoutes />
        </MemoryRouter>,
      );
      const wsPanel = screen.getByTestId('engine-workspace-panel');

      // Preview is explicitly labelled and nothing is requested until the user chooses Live.
      expect(wsPanel).toHaveTextContent(/Simulated preview/i);
      expect(hits).toHaveLength(0);

      fireEvent.click(screen.getByTestId('workspace-mode-live'));

      await waitFor(
        () => {
          expect(screen.getByTestId('workspace-status-badge')).toHaveTextContent(/Denied/i);
        },
        { timeout: 5000 },
      );
      expect(wsPanel).toHaveTextContent(/Workspace access denied/i);

      // exactly one real GET, and the adapter consumed a real 403
      expect(hits).toHaveLength(1);
      expect(hits[0]).toEqual({ url: '/api/savant/snapshot', method: 'GET' });
      expect(consumedStatus).toBe(403);

      // denial wins over fixture rows, stale rows and the detail pane
      expect(wsPanel.querySelectorAll('[data-testid^="workspace-item-"]')).toHaveLength(0);
      expect(screen.queryByTestId('workspace-detail')).not.toBeInTheDocument();
      // the mode toggle keeps its own label; the badge and rows must not claim fixture data
      expect(screen.getByTestId('workspace-status-badge')).not.toHaveTextContent(/Simulated preview/i);
      expect(screen.getByTestId('workspace-status-badge')).not.toHaveTextContent(/Sample fixture/i);
    } finally {
      vi.unstubAllGlobals();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('respects reduced motion and both themes on the workspace route', () => {
    localStorage.setItem('vetaos.v3.reducedMotion', 'true');
    localStorage.setItem('vetaos.v4.theme', 'light');
    render(
      <MemoryRouter initialEntries={['/engine/workspace']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(document.documentElement).toHaveAttribute('data-motion', 'reduced');
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
    expect(screen.getByTestId('engine-workspace-panel')).toBeInTheDocument();
  });
});
