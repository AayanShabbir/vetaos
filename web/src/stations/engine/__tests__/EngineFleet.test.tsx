import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../App';
import { HARNESS_TOTAL_COUNT } from '../../../data/engineProvenance';

function renderFleet(path = '/engine/fleet') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

type BridgeWindow = {
  vetaosDesktop?: {
    listWorkspaces?: () => Promise<unknown>;
    listRuns?: () => Promise<unknown>;
  };
};

function setDesktopBridge(bridge: BridgeWindow['vetaosDesktop']) {
  (window as unknown as BridgeWindow).vetaosDesktop = bridge;
}

describe('Engine Fleet overview', () => {
  beforeEach(() => {
    localStorage.clear();
    window.history.replaceState({}, '', '/engine/fleet');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete (window as unknown as BridgeWindow).vetaosDesktop;
    window.history.replaceState({}, '', '/');
  });

  it('lays out machines, harnesses, services, runs, sample load and knowledge on one screen', async () => {
    const { container } = renderFleet();
    expect(screen.getByTestId('g09-provenance')).toHaveTextContent('Example data · Not live / Not probed');
    expect(document.body.textContent?.match(/Example data/g)).toHaveLength(1);
    expect(document.getElementById('panel-fleet')).toHaveTextContent(`${HARNESS_TOTAL_COUNT} harnesses ·`);

    const machines = [...container.querySelectorAll('[data-machine]')].map((el) => el.getAttribute('data-machine'));
    expect(machines).toEqual(['Mac', 'Rig', 'Cloud']);
    const mac = container.querySelector('[data-machine="Mac"]')!;
    expect(mac).toHaveTextContent('hardware not read yet');
    expect(mac).toHaveTextContent('Model server');
    expect(mac).toHaveTextContent('Claude');
    const rig = container.querySelector('[data-machine="Rig"]')!;
    expect(rig).toHaveTextContent('Linux');
    expect(rig).toHaveTextContent('hardware not read yet');
    expect(rig).toHaveTextContent('Chamber');
    expect(rig).toHaveTextContent('Hermes');
    const cloud = container.querySelector('[data-machine="Cloud"]')!;
    expect(cloud).toHaveTextContent('Hosted model APIs');
    expect(cloud).toHaveTextContent('Perplexity');

    expect(document.querySelectorAll('#fleet-table-wrap tbody tr[data-fleet-harness]')).toHaveLength(8);
    const headers = [...document.querySelectorAll('#fleet-table-wrap th')].map((th) => th.textContent);
    expect(headers).toEqual(['Harness', 'Machine', 'Login', 'Limit use', 'Current task', 'State']);
    const claudeRow = document.querySelector('#fleet-table-wrap tr[data-harness="claude"]')!;
    expect(claudeRow).toHaveTextContent('Mac');
    expect(claudeRow).toHaveTextContent('Signed in');
    expect(claudeRow).toHaveTextContent('148 / 200');
    expect(claudeRow).toHaveTextContent('Engineer: worker core');
    expect(within(claudeRow as HTMLElement).getByRole('meter', { name: 'Claude plan limit used' })).toBeInTheDocument();
    const opencodeRow = document.querySelector('#fleet-table-wrap tr[data-harness="opencode"]')!;
    expect(opencodeRow).toHaveTextContent('Signed out');
    expect(opencodeRow).toHaveTextContent('Not reported');
    expect(document.getElementById('fleet-insp-name')).toHaveTextContent('AGY');

    const services = [...container.querySelectorAll('[data-service]')].map((el) => [
      el.getAttribute('data-service'),
      el.getAttribute('data-state'),
    ]);
    expect(services.map(([id]) => id)).toEqual(['knowledge', 'engine', 'ledger', 'github']);
    expect(container.querySelector('[data-service="knowledge"]')).toHaveTextContent('Not checked');
    expect(container.querySelector('[data-service="engine"]')).toHaveTextContent('Not checked');
    expect(container.querySelector('[data-service="github"]')).toHaveTextContent('Not checked');
    // Entering Engine starts one ledger read with no bridge, so it settles on Down.
    await waitFor(() => expect(container.querySelector('[data-service="ledger"]')).toHaveTextContent('Down'));
    expect(container.querySelectorAll('[data-service]')).toHaveLength(4);
  });

  it('shows example runs and the unread knowledge card until a reader answers', async () => {
    const { container } = renderFleet();
    await waitFor(() =>
      expect(document.getElementById('fleet-runs')).toHaveTextContent('Example runs · ledger down'),
    );
    expect(document.querySelectorAll('#fleet-runs ul[aria-label="Recent runs"] li')).toHaveLength(8);
    expect(document.getElementById('fleet-runs')).toHaveTextContent('Verify pipeline');
    expect(document.getElementById('fleet-knowledge')).toHaveTextContent('Not checked');
    expect(document.getElementById('fleet-knowledge')).toHaveTextContent('Press Check to run the existing Savant read.');
    expect(document.getElementById('fleet-services')).toHaveTextContent('Savant knowledge store');
    expect(document.getElementById('fleet-services')).toHaveTextContent('GitHub bridge');
    const ledger = container.querySelector('[data-service="ledger"]');
    expect(ledger).toHaveTextContent('Down');
    expect(ledger).toHaveTextContent('Engine ledger could not be read.');

    expect(screen.queryByTestId('fleet-dorm')).toBeNull();
    const sample = document.getElementById('fleet-sample')!;
    expect(sample).toHaveTextContent('Sample · not a live read');
    expect(sample).toHaveTextContent('Load 68%');
    expect(sample).toHaveTextContent('Latency 14 ms');
    expect(sample).toHaveTextContent('Queue 2');
    expect(sample).toHaveTextContent('read_file');
    expect(sample).toHaveTextContent('11:04:12 Verified tokens.json 1:1 sync');

    for (const removed of [
      'fleet-posture-strip',
      'fleet-gates-chart',
      'fleet-orbit',
      'fleet-usage-list',
      'fleet-history',
    ]) {
      expect(document.getElementById(removed), removed).toBeNull();
    }
    expect(screen.queryByTestId('g09-row-01')).toBeNull();
    expect(screen.queryByTestId('fleet-view-baseline')).toBeNull();
    for (const id of ['btn-fleet-approve', 'btn-fleet-reject', 'btn-fleet-pause', 'btn-fleet-dispatch']) {
      expect(document.getElementById(id)).toBeNull();
    }
  });

  it('selects a harness row and shows read-only detail with no write controls', () => {
    renderFleet();
    fireEvent.click(document.querySelector('#fleet-table-wrap tr[data-harness="claude"]')!);
    expect(document.getElementById('fleet-insp-name')).toHaveTextContent('Claude');
    expect(document.getElementById('fleet-insp-gate-badge')).toHaveTextContent('AWAITING APPROVAL');
    const inspector = document.getElementById('fleet-inspector')!;
    expect(inspector).toHaveTextContent('Claude Opus');
    expect(inspector).toHaveTextContent('Signed in · 148 of 200 used');
    expect(inspector).toHaveTextContent('42%');
    expect(inspector).toHaveTextContent('11:04:12 Verified tokens.json 1:1 sync');

    fireEvent.click(document.querySelector('#fleet-table-wrap tr[data-harness="codex"]')!);
    expect(document.getElementById('fleet-insp-name')).toHaveTextContent('Codex');

    const diagnostics = screen.getByRole('button', { name: /Diagnostics/ });
    expect(diagnostics).toBeInTheDocument();
    const panel = document.getElementById('panel-fleet')!;
    for (const button of within(panel).getAllByRole('button')) {
      expect(button.textContent ?? '').not.toMatch(/\b(approve|reject|pause|dispatch|install|rollback)\b/i);
    }
    expect(panel.querySelector('[data-sim-action]')).toBeNull();
  });

  it('reads existing desktop readers for services, knowledge card and recent runs', async () => {
    const now = new Date().toISOString();
    const earlier = new Date(Date.now() - 62_000).toISOString();
    setDesktopBridge({
      listWorkspaces: async () => ({
        state: 'live',
        source: 'savant_live_snapshot',
        fetched_at: now,
        workspaces: [
          { workspace_id: 'w1', name: 'VetaOS Engine', status: 'open' },
          { workspace_id: 'w2', name: 'Fleet', status: 'open' },
          { workspace_id: 'w3', name: 'Archive', status: 'closed' },
        ],
      }),
      listRuns: async () => ({
        state: 'live',
        source: 'engine_ledger',
        fetched_at: now,
        runs: [
          {
            run_id: 'r1',
            command_id: 'run-checks',
            state: 'running',
            started_at: now,
            ended_at: null,
            receipt_ref: null,
          },
          {
            run_id: 'r2',
            command_id: 'verify-pipeline',
            state: 'succeeded',
            started_at: earlier,
            ended_at: now,
            receipt_ref: 'rcpt-1',
          },
        ],
      }),
    });

    const { container } = renderFleet();
    expect(container.querySelector('[data-service="engine"]')).toHaveTextContent('Up');
    expect(container.querySelector('[data-service="knowledge"]')).toHaveTextContent('Not checked');

    fireEvent.click(screen.getByTestId('fleet-services-read'));

    await waitFor(() => {
      expect(container.querySelector('[data-service="knowledge"]')).toHaveTextContent('Up');
      expect(container.querySelector('[data-service="ledger"]')).toHaveTextContent('Up');
    });
    expect(container.querySelector('[data-service="knowledge"]')).toHaveTextContent('3 workspaces · 2 open');
    expect(container.querySelector('[data-service="ledger"]')).toHaveTextContent('2 runs · 1 active · 0 queued');
    expect(container.querySelector('[data-service="github"]')).toHaveTextContent('Not checked');

    const knowledge = document.getElementById('fleet-knowledge')!;
    expect(knowledge).toHaveTextContent('Live');
    expect(knowledge).toHaveTextContent(/UTC/);
    expect(knowledge).toHaveTextContent('3 total · 2 open');
    expect(knowledge).toHaveTextContent('Not in the live read');
    expect(knowledge).toHaveTextContent('Open: VetaOS Engine · Fleet');

    const runs = document.getElementById('fleet-runs')!;
    expect(runs).toHaveTextContent('Up · 2 runs');
    expect(runs).toHaveTextContent('run-checks');
    expect(runs).toHaveTextContent('running');
    expect(runs).toHaveTextContent('verify-pipeline');
    expect(runs).toHaveTextContent('succeeded');
    expect(container.querySelectorAll('#fleet-runs ul[aria-label="Recent runs"] li')).toHaveLength(2);
  });

  it('keeps denied, empty and unavailable states honest with no rows or fixtures', () => {
    window.history.replaceState({}, '', '/engine/fleet?readState=denied');
    const denied = renderFleet();
    const state = screen.getByTestId('g09-state');
    expect(state).toHaveAttribute('data-state', 'denied');
    expect(state).toHaveTextContent('Access denied');
    expect(state).toHaveTextContent('Simulated example denied state');
    expect(document.body.textContent).not.toMatch(/Attempt 01|148 \/ 200|Example data/);
    expect(document.getElementById('fleet-table-wrap')).toBeNull();
    fireEvent.click(screen.getByTestId('g09-open-connections'));
    expect(screen.getByTestId('settings-tab-connections')).toHaveAttribute('aria-selected', 'true');
    denied.unmount();

    window.history.replaceState({}, '', '/engine/fleet?readState=unavailable');
    const unavailable = renderFleet();
    expect(screen.getByTestId('g09-state')).toHaveAttribute('data-state', 'unavailable');
    expect(screen.getByTestId('g09-state')).toHaveTextContent('Unavailable');
    expect(screen.getByTestId('g09-state')).toHaveTextContent(/No read transport exists in this build/);
    fireEvent.click(screen.getByTestId('g09-open-system'));
    expect(document.getElementById('panel-system')).toHaveClass('is-active');
    unavailable.unmount();

    window.history.replaceState({}, '', '/engine/fleet?readState=empty');
    renderFleet();
    expect(screen.getByTestId('g09-state')).toHaveAttribute('data-state', 'empty');
    expect(screen.getByTestId('g09-state')).toHaveTextContent('Empty');
    expect(screen.getByTestId('g09-state')).toHaveTextContent('Simulated example empty state');
    expect(screen.queryByTestId('g09-state')).not.toHaveTextContent('not reachable');
    expect(document.getElementById('fleet-table-wrap')).toBeNull();
  });

  it('shows what the desktop app read about this Mac, and only that', async () => {
    window.vetaosDesktop = {
      machine: async () => ({
        reachable: true,
        checkedAt: '2026-01-02T03:04:05.000Z',
        host: 'test-host',
        os: { name: 'TestOS', release: '1.0' },
        cpu: null,
        ramTotalGB: 16,
        uptimeSeconds: 90_000,
      }),
    } as unknown as typeof window.vetaosDesktop;
    try {
      renderFleet();
      expect(
        await screen.findByText(/test-host · TestOS 1\.0 · processor not read · 16 GB memory · up 1d 1h/),
      ).toBeInTheDocument();
    } finally {
      delete window.vetaosDesktop;
    }
  });
});
