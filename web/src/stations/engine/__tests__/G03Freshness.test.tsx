import { useEffect } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EngineApprovalView } from '../approval/EngineApprovalView';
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
