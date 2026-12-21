import { useEffect } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { EngineApprovalView } from '../approval/EngineApprovalView';
import { OverviewRunStreamCard } from '../overview/parts/OverviewRunStreamCard';
import { EngineOverviewView } from '../overview/EngineOverviewView';
import { AppRouteTree } from '../../../routes';
import { EngineChrome } from '../../../shell/EngineChrome';
import { LedgerProvider, useLedger } from '../../../ledger/ledgerStore';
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

function liveBody(fetchedAt: string, runs = RUNS) {
  return JSON.stringify({ state: 'live', source: 'engine_ledger', fetched_at: fetchedAt, runs });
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
  );
}

describe('G03 ledger freshness and error states', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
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
    const fetched = new Date().toISOString();
    const transport = vi.fn(async () => ({ status: 200, body: liveBody(fetched) }));
    const view = mount(transport, { now: () => Date.now(), maxAgeMs: 30 });
    await screen.findByTestId('g03-run-run-a');
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Live');

    await waitFor(() => {
      expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Cached');
    });
    expect(screen.getByTestId('g03-provenance')).not.toHaveTextContent('Live');

    cleanup();
    const clearSpy = vi.spyOn(globalThis, 'clearTimeout');
    const second = mount(transport, { now: () => Date.now(), maxAgeMs: 60_000 });
    await screen.findByTestId('g03-run-run-a');
    const before = clearSpy.mock.calls.length;
    second.unmount();
    expect(clearSpy.mock.calls.length).toBeGreaterThan(before);
    view.unmount();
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
            <EngineOverviewView />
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
