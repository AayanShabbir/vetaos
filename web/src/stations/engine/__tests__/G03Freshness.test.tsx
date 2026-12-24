import { useEffect, useLayoutEffect, type ReactNode } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { EngineApprovalView } from '../approval/EngineApprovalView';
import { OverviewRunStreamCard } from '../overview/parts/OverviewRunStreamCard';
import { EngineStation } from '../EngineStation';
import { AppRouteTree } from '../../../routes';
import { EngineChrome } from '../../../shell/EngineChrome';
import { LedgerProvider, useLedger } from '../../../ledger/ledgerStore';
import { StationProvider } from '../../../shell/useStation';
import { EngineProvider } from '../../../data/engineStore';
import type { LedgerReadPolicy, LedgerTransport } from '../../../ledger/ledgerReader';

const RUNS = [
  {
    run_id: 'run-a',
    command_id: 'cmd-a',
    state: 'running',
    started_at: '2026-12-13T00:00:00Z',
    ended_at: null,
    receipt_ref: null,
  },
];

function liveBody(fetchedAt: string, runs: Array<Record<string, unknown>> = RUNS) {
  return JSON.stringify({ state: 'live', source: 'engine_ledger', fetched_at: fetchedAt, runs });
}

// The tab's heading needs the station, its list needs the Engine store.
function Providers({ children }: { children: ReactNode }) {
  return (
    <MemoryRouter initialEntries={['/engine/approval']}>
      <StationProvider>
        <EngineProvider>{children}</EngineProvider>
      </StationProvider>
    </MemoryRouter>
  );
}

// Mirrors EngineChrome: the first ledger read happens on Engine entry, not in the view.
function Trigger() {
  const { refreshLedger } = useLedger();
  useEffect(() => {
    void refreshLedger();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

function mount(transport: LedgerTransport, policy: LedgerReadPolicy) {
  return render(
    <LedgerProvider transport={transport} policy={policy}>
      <Trigger />
      <EngineApprovalView />
    </LedgerProvider>,
    { wrapper: Providers },
  );
}

describe('G03 ledger freshness and error states', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('hides prior live rows and labels the read Checking while a re-read is pending', async () => {
    let calls = 0;
    let release: () => void = () => {};
    const transport = vi.fn(async () => {
      calls += 1;
      if (calls === 1) return { status: 200, body: liveBody(new Date().toISOString()) };
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { status: 200, body: liveBody(new Date().toISOString()) };
    });
    mount(transport, { now: () => Date.now(), maxAgeMs: 60_000 });
    await screen.findByTestId('g03-run-run-a');
    fireEvent.click(screen.getByTestId('g03-check-ledger'));
    await waitFor(() => expect(calls).toBe(2));

    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Checking');
    expect(screen.getByTestId('g03-provenance')).not.toHaveTextContent('Live');
    expect(screen.queryByTestId('g03-run-run-a')).toBeNull();
    expect(screen.getByTestId('g03-state')).toHaveTextContent('Checking ledger');
    expect(screen.queryByTestId('g03-approve')).toBeNull();

    release();
    expect(await screen.findByTestId('g03-run-run-a')).toBeInTheDocument();
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Live');
  });

  it('downgrades live to Cached once age passes 60 s without a ledger read, keeping UTC age', async () => {
    let clock = Date.parse('2026-12-20T14:00:00Z');
    const fetched = new Date(clock).toISOString();
    const transport = vi.fn(async () => ({ status: 200, body: liveBody(fetched) }));
    mount(transport, { now: () => clock, maxAgeMs: 60_000 });
    await screen.findByTestId('g03-run-run-a');
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Live');

    clock += 10 * 60_000;
    fireEvent.click(screen.getByTestId('g03-run-run-a'));
    expect(transport).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent(
      'Cached · 10 min old · as of 2026-12-20 14:00 UTC',
    );
    expect(screen.getByTestId('g03-provenance')).not.toHaveTextContent('Live');
    expect(screen.getByTestId('g03-detail')).toHaveTextContent(
      'Cached · 10 min old. Last confirmed 2026-12-20 14:00 UTC. Recheck before approving.',
    );
    expect(screen.getByTestId('g03-approve')).toBeDisabled();
    expect(screen.getByTestId('g03-check-ledger')).toBeEnabled();
  });

  it('keeps the 60-second boundary: live at 60 s and cached at 60 s + 1 ms', async () => {
    const base = Date.parse('2026-12-20T14:00:00Z');
    const runs = [
      RUNS[0]!,
      {
        run_id: 'run-b',
        command_id: 'cmd-b',
        state: 'queued',
        started_at: '2026-12-13T00:01:00Z',
        ended_at: null,
        receipt_ref: null,
      },
    ];
    let clock = base;
    const transport = vi.fn(async () => ({
      status: 200,
      body: liveBody(new Date(base).toISOString(), runs),
    }));
    mount(transport, { now: () => clock, maxAgeMs: 60_000 });
    await screen.findByTestId('g03-run-run-a');

    clock = base + 60_000;
    fireEvent.click(screen.getByTestId('g03-run-run-b'));
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Live');

    clock = base + 60_001;
    fireEvent.click(screen.getByTestId('g03-run-run-a'));
    expect(screen.getByTestId('g03-provenance')).not.toHaveTextContent('Live');
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Cached · 1 min old');
  });

  it('transitions live to cached on its own timer without another render trigger, and disposes the timer', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T14:00:00Z'));
    const fetched = new Date(Date.now()).toISOString();
    const transport = vi.fn(async () => ({ status: 200, body: liveBody(fetched) }));
    const view = mount(transport, { now: () => Date.now(), maxAgeMs: 30 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId('g03-run-run-a')).toBeInTheDocument();
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Live');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30);
    });
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Live');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Cached');
    expect(screen.getByTestId('g03-provenance')).not.toHaveTextContent('Live');
    expect(screen.getByTestId('g03-run-run-a')).toBeInTheDocument();
    expect(screen.getByTestId('g03-detail')).toHaveTextContent('Cached · 1 min old');

    cleanup();
    const clearSpy = vi.spyOn(globalThis, 'clearTimeout');
    const second = mount(transport, { now: () => Date.now(), maxAgeMs: 60_000 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId('g03-run-run-a')).toBeInTheDocument();
    const before = clearSpy.mock.calls.length;
    second.unmount();
    expect(clearSpy.mock.calls.length).toBeGreaterThan(before);
    view.unmount();
  });

  it('leaves no expiry timer pending after unmount', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T14:00:00Z'));
    const fetched = new Date(Date.now()).toISOString();
    const transport = vi.fn(async () => ({ status: 200, body: liveBody(fetched) }));
    const view = mount(transport, { now: () => Date.now(), maxAgeMs: 30 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Live');
    // Two timers: the ledger expiry and the page heading's 1 s clock.
    expect(vi.getTimerCount()).toBe(2);
    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('re-arms the expiry timer when wall time lags the timer, then downgrades at the cutoff without another render', async () => {
    vi.useFakeTimers();
    const base = Date.parse('2026-12-20T14:00:00Z');
    let clock = base + 59_970;
    const fetched = new Date(base).toISOString();
    const transport = vi.fn(async () => ({ status: 200, body: liveBody(fetched) }));
    const view = mount(transport, { now: () => clock, maxAgeMs: 60_000 });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Live');

    // The timer fires after 31 ms of timer time while the injected wall clock has not advanced.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31);
    });
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Live');
    const rescheduledTimers = vi.getTimerCount();

    // Wall time crosses the cutoff; the re-armed timer must downgrade without an outside render.
    clock = base + 60_001;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31);
    });
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Cached');
    expect(screen.getByTestId('g03-provenance')).not.toHaveTextContent('Live');
    // The page heading's 1 s clock is always one of the pending timers.
    expect(rescheduledTimers).toBe(2);
    expect(vi.getTimerCount()).toBe(1);

    view.unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('downgrades an overdue snapshot when the expiry effect runs after the cutoff', async () => {
    const base = Date.parse('2026-12-20T14:00:00Z');
    let clock = base;
    let raced = false;
    let renders = 0;
    const fetched = new Date(base).toISOString();
    const transport = vi.fn(async () => ({ status: 200, body: liveBody(fetched) }));
    function AdvanceAfterLiveCommit() {
      const { ledgerReadStatus } = useLedger();
      useLayoutEffect(() => {
        renders += 1;
        if (ledgerReadStatus === 'live' && !raced) {
          raced = true;
          clock = base + 60_001;
        }
      });
      return <span data-testid="probe-status">{ledgerReadStatus}</span>;
    }
    render(
      <LedgerProvider transport={transport} policy={{ now: () => clock, maxAgeMs: 60_000 }}>
        <Trigger />
        <AdvanceAfterLiveCommit />
        <EngineApprovalView />
      </LedgerProvider>,
      { wrapper: Providers },
    );
    await screen.findByTestId('g03-run-run-a');
    expect(raced).toBe(true);
    await waitFor(() =>
      expect(screen.getByTestId('probe-status')).toHaveTextContent('cached'),
    );
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent(
      'Cached · 1 min old · as of 2026-12-20 14:00 UTC',
    );
    expect(screen.getByTestId('g03-provenance')).not.toHaveTextContent('Live');
    expect(screen.getByTestId('g03-run-run-a')).toBeInTheDocument();

    const settledRenders = renders;
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(renders).toBe(settledRenders);
    expect(screen.getByTestId('probe-status')).toHaveTextContent('cached');
  });

  it('shows Unavailable, never Live or Cached, for a future or invalid fetched_at', async () => {
    const base = Date.parse('2026-12-20T14:00:00Z');
    for (const fetchedAt of [
      new Date(base + 1).toISOString(),
      '2026-02-30T00:00:00Z',
      'not-a-timestamp',
    ]) {
      const transport = vi.fn(async () => ({
        status: 200,
        body: liveBody(fetchedAt),
      }));
      const view = mount(transport, { now: () => base, maxAgeMs: 60_000 });
      await waitFor(() =>
        expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Unavailable'),
      );
      expect(screen.getByTestId('g03-provenance')).not.toHaveTextContent(/Live|Cached/);
      expect(screen.queryByTestId('g03-run-run-a')).toBeNull();
      view.unmount();
    }
  });

  it('clears live rows and shows Denied when a re-read is denied', async () => {
    let calls = 0;
    const transport = vi.fn(async () => {
      calls += 1;
      if (calls === 1) return { status: 200, body: liveBody(new Date().toISOString()) };
      return { status: 403, body: '{"state":"denied"}' };
    });
    mount(transport, { now: () => Date.now(), maxAgeMs: 60_000 });
    await screen.findByTestId('g03-run-run-a');
    fireEvent.click(screen.getByTestId('g03-check-ledger'));
    await waitFor(() =>
      expect(screen.getByTestId('g03-state')).toHaveTextContent('Access denied'),
    );
    expect(screen.queryByTestId('g03-run-run-a')).toBeNull();
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Denied');
    expect(screen.queryByTestId('g03-approve')).toBeNull();
  });

  it('shows honest generic Unavailable wording for HTTP 500 and never claims not connected', async () => {
    let calls = 0;
    const transport = vi.fn(async () => {
      calls += 1;
      if (calls === 1) return { status: 200, body: liveBody(new Date().toISOString()) };
      return { status: 500, body: '' };
    });
    mount(transport, { now: () => Date.now(), maxAgeMs: 60_000 });
    await screen.findByTestId('g03-run-run-a');
    fireEvent.click(screen.getByTestId('g03-check-ledger'));
    await waitFor(() =>
      expect(screen.getByTestId('g03-state')).toHaveTextContent(
        'Unavailable · Engine ledger could not be read',
      ),
    );
    expect(screen.getByTestId('g03-state')).not.toHaveTextContent('not connected');
    expect(screen.queryByTestId('g03-run-run-a')).toBeNull();
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Unavailable');
  });

  it('uses the same generic Unavailable wording when no bridge exists', async () => {
    mount(async () => ({ status: 503, body: '' }), { now: () => Date.now(), maxAgeMs: 60_000 });
    await waitFor(() =>
      expect(screen.getByTestId('g03-state')).toHaveTextContent(
        'Unavailable · Engine ledger could not be read',
      ),
    );
    expect(screen.getByTestId('g03-state')).not.toHaveTextContent('not connected');
  });

  it('labels cancelled without an end time as Cancelled, not Stop requested', async () => {
    const cancelled = [
      {
        run_id: 'run-cancel',
        command_id: 'cmd-cancel',
        state: 'cancelled',
        started_at: '2026-12-13T00:00:00Z',
        ended_at: null,
        receipt_ref: null,
      },
    ];
    const transport = vi.fn(async () => ({
      status: 200,
      body: liveBody(new Date().toISOString(), cancelled),
    }));
    mount(transport, { now: () => Date.now(), maxAgeMs: 60_000 });
    await screen.findByTestId('g03-run-run-cancel');
    expect(screen.getByTestId('g03-run-run-cancel')).toHaveTextContent('Cancelled');
    expect(screen.getByTestId('g03-run-run-cancel')).not.toHaveTextContent('Stop requested');
    expect(screen.getByTestId('g03-detail')).not.toHaveTextContent('Stop requested');
    expect(screen.getByTestId('g03-detail')).not.toHaveTextContent('may still be writing');
  });

  it('shows one stopping run as Stopping in the busy style and keeps the other runs readable', async () => {
    const runs = [
      {
        run_id: 'run-busy',
        command_id: 'cmd-busy',
        state: 'running',
        started_at: '2026-12-13T00:00:00Z',
        ended_at: null,
        receipt_ref: null,
      },
      {
        run_id: 'run-stop',
        command_id: 'cmd-stop',
        state: 'stopping',
        started_at: '2026-12-13T00:00:01Z',
        ended_at: null,
        receipt_ref: null,
      },
      {
        run_id: 'run-bad',
        command_id: 'cmd-bad',
        state: 'failed',
        started_at: '2026-12-13T00:00:02Z',
        ended_at: '2026-12-13T00:00:03Z',
        receipt_ref: null,
      },
    ];
    const transport = vi.fn(async () => ({
      status: 200,
      body: liveBody(new Date().toISOString(), runs),
    }));
    mount(transport, { now: () => Date.now(), maxAgeMs: 60_000 });
    const stopRow = await screen.findByTestId('g03-run-run-stop');
    expect(screen.queryByText(/Unavailable · Engine ledger could not be read/)).toBeNull();
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Live');
    expect(stopRow).toHaveTextContent('Stopping');
    expect(stopRow).not.toHaveTextContent('Unknown outcome');
    expect(stopRow).not.toHaveTextContent('Error');
    expect(screen.getByTestId('g03-run-run-busy')).toBeInTheDocument();
    expect(screen.getByTestId('g03-run-run-bad')).toHaveTextContent('Error');

    // The state word span is the parent of the aria-hidden glyph span.
    const wordOf = (row: HTMLElement) =>
      row.querySelector('span[aria-hidden="true"]')?.parentElement as HTMLElement;
    const busyWord = wordOf(screen.getByTestId('g03-run-run-busy'));
    const stopWord = wordOf(stopRow);
    const failedWord = wordOf(screen.getByTestId('g03-run-run-bad'));
    expect(busyWord).toHaveTextContent('Working');
    expect(stopWord).toHaveTextContent('Stopping');
    expect(failedWord).toHaveTextContent('Error');
    expect(stopWord.className).toBe(busyWord.className);
    expect(stopWord.className).not.toBe(failedWord.className);

    fireEvent.click(stopRow);
    expect(screen.getByTestId('g03-detail')).toHaveTextContent('Stopping');
    expect(screen.getByTestId('g03-notice')).toHaveTextContent('Stopping');
    expect(screen.getByTestId('g03-notice')).not.toHaveTextContent('Stopped');
  });
});

const RUN_BRIDGE = [
  {
    run_id: 'run-bridge-1',
    command_id: 'cmd-bridge-1',
    state: 'running',
    started_at: '2026-12-16T00:00:00Z',
    ended_at: null,
    receipt_ref: null,
  },
];

function renderApp() {
  return render(
    <MemoryRouter initialEntries={['/engine/overview']}>
      <AppRouteTree
        gallery={() => null}
        shell={
          <>
            <EngineChrome />
            <EngineStation />
          </>
        }
      />
    </MemoryRouter>,
  );
}

function mountOverview(transport: LedgerTransport, policy: LedgerReadPolicy) {
  return render(
    <LedgerProvider transport={transport} policy={policy}>
      <Trigger />
      <OverviewRunStreamCard />
    </LedgerProvider>,
  );
}

describe('G03 shared ledger consumers', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    delete (window as unknown as { vetaosDesktop?: unknown }).vetaosDesktop;
  });

  it('overview shows Checking without live rows while retaining the prior snapshot in the store', async () => {
    let calls = 0;
    let release: () => void = () => {};
    const transport: LedgerTransport = async () => {
      calls += 1;
      if (calls === 1) {
        return { status: 200, body: liveBody(new Date().toISOString(), RUN_BRIDGE) };
      }
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { status: 200, body: liveBody(new Date().toISOString(), RUN_BRIDGE) };
    };
    mountOverview(transport, { now: () => Date.now(), maxAgeMs: 60_000 });
    await screen.findByTestId('ledger-run-run-bridge-1');
    fireEvent.click(screen.getByTestId('ledger-refresh'));
    await waitFor(() => expect(calls).toBe(2));

    const panel = screen.getByTestId('engine-ledger-panel');
    expect(panel).toHaveAttribute('data-ledger-state', 'loading');
    expect(panel).not.toHaveAttribute('data-ledger-state', 'live');
    expect(panel).toHaveTextContent('Checking');
    expect(panel).not.toHaveTextContent(/\bLive\b/);
    expect(screen.queryByTestId('ledger-run-run-bridge-1')).toBeNull();
    release();
    expect(await screen.findByTestId('ledger-run-run-bridge-1')).toBeInTheDocument();
  });

  it('overview keeps a server-declared cached source as Cached even with a fresh timestamp', async () => {
    const transport: LedgerTransport = async () => ({
      status: 200,
      body: JSON.stringify({
        state: 'cached',
        source: 'engine_ledger',
        fetched_at: new Date().toISOString(),
        runs: RUN_BRIDGE,
      }),
    });
    mountOverview(transport, { now: () => Date.now(), maxAgeMs: 60_000 });
    await waitFor(() =>
      expect(screen.getByTestId('engine-ledger-panel')).toHaveAttribute(
        'data-ledger-state',
        'cached',
      ),
    );
    const panel = screen.getByTestId('engine-ledger-panel');
    expect(panel).toHaveTextContent('Cached');
    expect(panel).not.toHaveTextContent(/\bLive\b/);
  });

  it('overview uses generic unavailable wording for HTTP 500 and clears prior rows', async () => {
    let calls = 0;
    const transport: LedgerTransport = async () => {
      calls += 1;
      if (calls === 1) {
        return { status: 200, body: liveBody(new Date().toISOString(), RUN_BRIDGE) };
      }
      return { status: 500, body: '' };
    };
    mountOverview(transport, { now: () => Date.now(), maxAgeMs: 60_000 });
    await screen.findByTestId('ledger-run-run-bridge-1');
    fireEvent.click(screen.getByTestId('ledger-refresh'));
    await waitFor(() =>
      expect(screen.getByTestId('ledger-state')).toHaveTextContent(
        'Unavailable · Engine ledger could not be read',
      ),
    );
    expect(screen.getByTestId('ledger-state')).not.toHaveTextContent('not connected');
    expect(screen.queryByTestId('ledger-run-run-bridge-1')).toBeNull();
  });

  it('overview clears prior rows and leaks no secret on denial', async () => {
    let calls = 0;
    const secret = { ...RUN_BRIDGE[0]!, run_id: 'secret-run-id', command_id: 'secret-cmd-id' };
    const transport: LedgerTransport = async () => {
      calls += 1;
      if (calls === 1) {
        return { status: 200, body: liveBody(new Date().toISOString(), [secret]) };
      }
      return { status: 403, body: JSON.stringify({ state: 'live', runs: [secret] }) };
    };
    mountOverview(transport, { now: () => Date.now(), maxAgeMs: 60_000 });
    await screen.findByTestId('ledger-run-secret-run-id');
    fireEvent.click(screen.getByTestId('ledger-refresh'));
    await waitFor(() =>
      expect(screen.getByTestId('engine-ledger-panel')).toHaveAttribute(
        'data-ledger-state',
        'denied',
      ),
    );
    const panel = screen.getByTestId('engine-ledger-panel');
    expect(panel).toHaveTextContent('Access denied');
    expect(panel).not.toHaveTextContent('secret-run-id');
    expect(panel).not.toHaveTextContent('secret-cmd-id');
  });

  it('chrome footer shows Checking during a pending re-read instead of Unavailable', async () => {
    let calls = 0;
    let release: () => void = () => {};
    const listRuns = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return {
          state: 'live',
          source: 'engine_ledger',
          fetched_at: new Date().toISOString(),
          runs: RUN_BRIDGE,
        };
      }
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return {
        state: 'live',
        source: 'engine_ledger',
        fetched_at: new Date().toISOString(),
        runs: RUN_BRIDGE,
      };
    });
    (window as unknown as { vetaosDesktop: unknown }).vetaosDesktop = {
      listWorkspaces: vi.fn(),
      listRuns,
    };
    renderApp();
    await screen.findByTestId('ledger-run-run-bridge-1');
    await waitFor(() =>
      expect(screen.getByTestId('status-ledger')).toHaveAttribute('data-ledger-state', 'live'),
    );
    fireEvent.click(screen.getByTestId('ledger-refresh'));
    await waitFor(() => expect(calls).toBe(2));
    const footer = screen.getByTestId('status-ledger');
    expect(footer).toHaveTextContent('Checking');
    expect(footer).not.toHaveTextContent('Unavailable');
    expect(screen.queryByTestId('ledger-run-run-bridge-1')).toBeNull();
    release();
    expect(await screen.findByTestId('ledger-run-run-bridge-1')).toBeInTheDocument();
  });

  it('chrome footer uses generic unavailable wording for a bridge failure', async () => {
    const listRuns = vi.fn(async () => {
      throw new Error('bridge 500');
    });
    (window as unknown as { vetaosDesktop: unknown }).vetaosDesktop = {
      listWorkspaces: vi.fn(),
      listRuns,
    };
    renderApp();
    await waitFor(() =>
      expect(screen.getByTestId('status-ledger')).toHaveAttribute(
        'data-ledger-state',
        'unavailable',
      ),
    );
    const footer = screen.getByTestId('status-ledger');
    expect(footer).toHaveTextContent('Unavailable · Engine ledger could not be read');
    expect(footer).not.toHaveTextContent('not connected');
  });

  it('chrome footer keeps a server-declared cached source Cached with a fresh timestamp', async () => {
    const listRuns = vi.fn(async () => ({
      state: 'cached',
      source: 'engine_ledger',
      fetched_at: new Date().toISOString(),
      runs: RUN_BRIDGE,
    }));
    (window as unknown as { vetaosDesktop: unknown }).vetaosDesktop = {
      listWorkspaces: vi.fn(),
      listRuns,
    };
    renderApp();
    await waitFor(() =>
      expect(screen.getByTestId('status-ledger')).toHaveAttribute(
        'data-ledger-state',
        'cached',
      ),
    );
    const footer = screen.getByTestId('status-ledger');
    expect(footer).toHaveTextContent('Cached');
    expect(footer).not.toHaveTextContent(/\bLive\b/);
  });
});

describe('G03 idle label and failed re-probe safety', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('labels initial idle Unprobed everywhere, never Checking, and lets the user run a check', async () => {
    const transport = vi.fn(async () => ({
      status: 200,
      body: liveBody(new Date().toISOString()),
    }));
    render(
      <LedgerProvider transport={transport} policy={{ now: () => Date.now(), maxAgeMs: 60_000 }}>
        <EngineApprovalView />
        <OverviewRunStreamCard />
      </LedgerProvider>,
      { wrapper: Providers },
    );
    expect(screen.getByTestId('g03-approval').textContent).not.toMatch(/Checking/);
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Unprobed');
    expect(screen.getByTestId('g03-state')).toHaveTextContent('Unprobed');
    expect(screen.getByTestId('g03-check-ledger')).toBeEnabled();
    const panel = screen.getByTestId('engine-ledger-panel');
    expect(panel).toHaveAttribute('data-ledger-state', 'idle');
    expect(panel).toHaveTextContent('Unprobed');
    expect(panel).not.toHaveTextContent(/Unavailable|Checking|Live/);
    expect(transport).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId('g03-check-ledger'));
    expect(await screen.findByTestId('g03-run-run-a')).toBeInTheDocument();
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Live');
  });

  it('chrome footer labels an unprobed ledger Unprobed on a non-Engine station', () => {
    const transport = vi.fn(async () => ({ status: 503, body: '' }));
    render(
      <MemoryRouter initialEntries={['/life']}>
        <LedgerProvider transport={transport} policy={{ now: () => Date.now(), maxAgeMs: 60_000 }}>
          <StationProvider>
            <EngineChrome />
          </StationProvider>
        </LedgerProvider>
      </MemoryRouter>,
    );
    const footer = screen.getByTestId('status-ledger');
    expect(footer).toHaveAttribute('data-ledger-state', 'idle');
    expect(footer).toHaveTextContent('Unprobed');
    expect(footer).not.toHaveTextContent(/Unavailable|Checking/);
    expect(transport).not.toHaveBeenCalled();
  });

  it('clears a prior allowed snapshot on a failed re-probe without inventing Stale retention', async () => {
    let calls = 0;
    const secret = { ...RUNS[0]!, run_id: 'prior-run-id', command_id: 'prior-cmd-id' };
    const transport = vi.fn(async () => {
      calls += 1;
      if (calls === 1) return { status: 200, body: liveBody(new Date().toISOString(), [secret]) };
      return { status: 503, body: '' };
    });
    mount(transport, { now: () => Date.now(), maxAgeMs: 60_000 });
    await screen.findByTestId('g03-run-prior-run-id');
    fireEvent.click(screen.getByTestId('g03-check-ledger'));
    await waitFor(() =>
      expect(screen.getByTestId('g03-state')).toHaveTextContent(
        'Unavailable · Engine ledger could not be read',
      ),
    );
    const approval = screen.getByTestId('g03-approval');
    expect(approval).not.toHaveTextContent(/prior-run-id|prior-cmd-id/);
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Unavailable');
    expect(screen.getByTestId('g03-provenance')).not.toHaveTextContent(/Stale|Cached|Live/);
    expect(screen.getByTestId('g03-check-ledger')).toBeEnabled();
    expect(screen.queryByTestId('g03-approve')).toBeNull();
  });

  it('ignores a slow live read overtaken by a newer unavailable read', async () => {
    let calls = 0;
    let releaseSlow: () => void = () => {};
    const transport: LedgerTransport = async () => {
      calls += 1;
      if (calls === 1) return { status: 200, body: liveBody(new Date().toISOString(), [RUN_BRIDGE[0]!]) };
      if (calls === 2) {
        await new Promise<void>((resolve) => {
          releaseSlow = resolve;
        });
        return { status: 200, body: liveBody(new Date().toISOString(), [RUN_BRIDGE[0]!]) };
      }
      return { status: 503, body: '' };
    };
    render(
      <LedgerProvider transport={transport} policy={{ now: () => Date.now(), maxAgeMs: 60_000 }}>
        <Trigger />
        <EngineApprovalView />
        <OverviewRunStreamCard />
      </LedgerProvider>,
      { wrapper: Providers },
    );
    await screen.findByTestId('g03-run-run-bridge-1');
    fireEvent.click(screen.getByTestId('g03-check-ledger'));
    await waitFor(() => expect(calls).toBe(2));
    fireEvent.click(screen.getByTestId('ledger-refresh'));
    await waitFor(() => expect(calls).toBe(3));
    await waitFor(() =>
      expect(screen.getByTestId('engine-ledger-panel')).toHaveAttribute(
        'data-ledger-state',
        'unavailable',
      ),
    );
    releaseSlow();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(screen.getByTestId('engine-ledger-panel')).toHaveAttribute('data-ledger-state', 'unavailable');
    expect(screen.getByTestId('g03-provenance')).not.toHaveTextContent(/Live|Cached/);
    expect(screen.queryByTestId('g03-run-run-bridge-1')).toBeNull();
    expect(screen.queryByTestId('ledger-run-run-bridge-1')).toBeNull();
  });
});
