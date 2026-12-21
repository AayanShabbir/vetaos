import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EngineProvider } from '../../data/engineStore';
import { EngineChrome } from '../../shell/EngineChrome';
import { StationProvider } from '../../shell/useStation';
import { StationSwitcher } from '../../shell/StationSwitcher';
import { parseLedgerReadRequest, type LedgerReadRequest } from '../ledgerContract';
import {
  unavailableLedgerTransport,
  type LedgerReadPolicy,
  type LedgerTransport,
} from '../ledgerReader';
import { LedgerProvider } from '../ledgerStore';

const FETCHED_AT = '2026-12-13T00:00:00Z';
const FETCHED_AT_MS = Date.parse(FETCHED_AT);
const RUNS = [
  {
    run_id: 'run-live-1',
    command_id: 'cmd-1',
    state: 'running',
    started_at: '2026-12-13T00:00:00Z',
    ended_at: null,
    receipt_ref: null,
  },
  {
    run_id: 'run-live-2',
    command_id: 'cmd-2',
    state: 'queued',
    started_at: '2026-12-13T00:00:01Z',
    ended_at: null,
    receipt_ref: null,
  },
  {
    run_id: 'run-live-3',
    command_id: 'cmd-3',
    state: 'succeeded',
    started_at: '2026-12-13T00:00:02Z',
    ended_at: '2026-12-13T00:00:03Z',
    receipt_ref: 'receipt-3',
  },
];

function liveJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    state: 'live',
    source: 'engine_ledger',
    fetched_at: FETCHED_AT,
    runs: RUNS,
    ...overrides,
  });
}

function renderEngine(transport: LedgerTransport, policy: LedgerReadPolicy) {
  const view = render(
    <MemoryRouter initialEntries={['/engine/overview']}>
      <EngineProvider>
        <LedgerProvider transport={transport} policy={policy}>
          <StationProvider>
            <StationSwitcher />
            <EngineChrome />
          </StationProvider>
        </LedgerProvider>
      </EngineProvider>
    </MemoryRouter>,
  );
  fireEvent.click(document.querySelector('[data-testid="overview-view-dashboard"]')!);
  return view;
}

describe('P5a Engine ledger binding', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete window.vetaosDesktop;
  });

  it('with a recording transport, open/refresh/unmount issue only typed listRuns reads and zero other requests', async () => {
    const requests: LedgerReadRequest[] = [];
    const recording: LedgerTransport = async (request) => {
      requests.push(request);
      return { status: 200, body: liveJson() };
    };
    const fetchSpy = vi.fn(() => Promise.reject(new Error('fetch must not be called')));
    vi.stubGlobal('fetch', fetchSpy);
    const listWorkspaces = vi.fn(() => Promise.reject(new Error('bridge read must not be called')));
    const cacheRead = vi.fn(() => Promise.reject(new Error('store read must not be called')));
    const cacheWrite = vi.fn(() => Promise.reject(new Error('store write must not be called')));
    const draftWrite = vi.fn(() => Promise.reject(new Error('draft write must not be called')));
    window.vetaosDesktop = {
      listWorkspaces,
      store: {
        cache: { read: cacheRead, write: cacheWrite },
        draft: { read: cacheRead, write: draftWrite, delete: draftWrite },
      },
    };

    const { unmount } = renderEngine(recording, { now: () => FETCHED_AT_MS, maxAgeMs: 60_000 });

    await waitFor(() => {
      expect(screen.getByTestId('ledger-run-run-live-1')).toBeInTheDocument();
    });
    expect(screen.getByTestId('engine-ledger-panel')).toHaveTextContent('As of');
    expect(screen.getByTestId('status-ledger')).toHaveTextContent(
      '1 active run · Queue 1 · as of 2026-12-13 00:00 UTC',
    );

    await act(async () => {
      fireEvent.click(screen.getByTestId('ledger-refresh'));
    });
    await waitFor(() => {
      expect(requests).toHaveLength(2);
    });
    unmount();

    expect(requests.map((request) => parseLedgerReadRequest(request))).toEqual([
      { operation: 'listRuns', limit: 200 },
      { operation: 'listRuns', limit: 200 },
    ]);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(listWorkspaces).not.toHaveBeenCalled();
    expect(cacheRead).not.toHaveBeenCalled();
    expect(cacheWrite).not.toHaveBeenCalled();
    expect(draftWrite).not.toHaveBeenCalled();
  });

  it('renders live ledger entries from the reader with an as-of stamp', async () => {
    const transport: LedgerTransport = async () => ({ status: 200, body: liveJson() });
    renderEngine(transport, { now: () => FETCHED_AT_MS, maxAgeMs: 60_000 });

    await waitFor(() => {
      expect(screen.getByTestId('ledger-run-run-live-1')).toBeInTheDocument();
    });
    const panel = screen.getByTestId('engine-ledger-panel');
    expect(panel).toHaveAttribute('data-ledger-state', 'live');
    expect(screen.getByTestId('ledger-as-of')).toHaveTextContent(
      'As of 2026-12-13 00:00 UTC · engine_ledger',
    );
    expect(panel).toHaveTextContent('run-live-3');
    expect(panel).toHaveTextContent('cmd-3');
    expect(panel).toHaveTextContent('succeeded');
    expect(panel).toHaveTextContent('receipt-3');
    expect(screen.getByTestId('status-ledger')).toHaveTextContent(
      '1 active run · Queue 1 · as of 2026-12-13 00:00 UTC',
    );
    expect(document.getElementById('engine-statusbar')).not.toHaveTextContent('Spend today');
  });

  it('marks stale reader results Cached with age, never Live', async () => {
    const transport: LedgerTransport = async () => ({ status: 200, body: liveJson() });
    renderEngine(transport, { now: () => FETCHED_AT_MS + 120_000, maxAgeMs: 60_000 });

    await waitFor(() => {
      expect(screen.getByTestId('engine-ledger-panel')).toHaveAttribute('data-ledger-state', 'cached');
    });
    const panel = screen.getByTestId('engine-ledger-panel');
    expect(panel).toHaveTextContent('Cached');
    expect(panel).not.toHaveTextContent('Live');
    expect(panel).toHaveTextContent('As of 2026-12-13 00:00 UTC');
    expect(screen.getByTestId('status-ledger')).toHaveTextContent('Cached · 1 active run');
    expect(screen.getByTestId('status-ledger')).toHaveTextContent('as of 2026-12-13 00:00 UTC');
  });

  it('denied suppresses every ledger entry and shows denial on panel and footer', async () => {
    const secretBody = liveJson({
      runs: [{ ...RUNS[0], run_id: 'secret-run-id', command_id: 'secret-cmd-id' }],
    });
    const transport: LedgerTransport = async () => ({ status: 403, body: secretBody });
    renderEngine(transport, { now: () => FETCHED_AT_MS, maxAgeMs: 60_000 });

    await waitFor(() => {
      expect(screen.getByTestId('ledger-state')).toHaveTextContent('Access denied');
    });
    const panel = screen.getByTestId('engine-ledger-panel');
    expect(panel).toHaveAttribute('data-ledger-state', 'denied');
    expect(panel.querySelectorAll('[data-testid^="ledger-run-"]')).toHaveLength(0);
    expect(panel).not.toHaveTextContent('secret-run-id');
    expect(panel).not.toHaveTextContent('secret-cmd-id');
    expect(screen.getByTestId('status-ledger')).toHaveTextContent('Access denied');
    expect(screen.getByTestId('status-ledger')).not.toHaveTextContent('secret-run-id');
  });

  it('unavailable shows the exact honest string and no ledger rows', async () => {
    renderEngine(unavailableLedgerTransport, { now: () => FETCHED_AT_MS, maxAgeMs: 60_000 });

    await waitFor(() => {
      expect(screen.getByTestId('ledger-state')).toHaveTextContent(
        'Unavailable · Engine ledger could not be read',
      );
    });
    expect(screen.getByTestId('engine-ledger-panel')).toHaveAttribute(
      'data-ledger-state',
      'unavailable',
    );
    expect((screen.getByTestId('ledger-state').textContent ?? '').trim()).toBe(
      'Unavailable · Engine ledger could not be read',
    );
    expect(screen.getByTestId('status-ledger')).toHaveTextContent(
      'Unavailable · Engine ledger could not be read',
    );
    expect(
      screen.getByTestId('engine-ledger-panel').querySelectorAll('[data-testid^="ledger-run-"]'),
    ).toHaveLength(0);
  });
});
