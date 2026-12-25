import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listActions, pressAction } from '../../../actions/namedActions';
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

  it('lays out the rack, machines, services, runs, load and knowledge on one screen', async () => {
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
    expect(headers).toEqual([
      'Tool',
      'Runs, 10 to 23 Dec',
      'Accepted',
      'Limit burn',
      'Median',
      'Cost',
      'Last error',
      'Queue',
      'A / B',
    ]);
    const claudeRow = document.querySelector('#fleet-table-wrap tr[data-harness="claude"]')!;
    expect(claudeRow).toHaveTextContent('Mac');
    expect(claudeRow).toHaveTextContent('148 / 200');
    expect(within(claudeRow as HTMLElement).getByRole('meter', { name: 'Claude plan limit used' })).toHaveAttribute(
      'aria-valuenow',
      '74',
    );
    expect(within(claudeRow as HTMLElement).getByRole('img', { name: /^Claude, 14 days: 107 of 116 runs accepted/ })).toBeInTheDocument();
    const opencodeRow = document.querySelector('#fleet-table-wrap tr[data-harness="opencode"]')!;
    expect(opencodeRow).toHaveTextContent('Signed out');
    expect(opencodeRow).toHaveTextContent('Not reported');
    expect(opencodeRow).toHaveTextContent('no runs in 14 days');
    expect(opencodeRow).not.toHaveTextContent(/0%|\$0/);
    // It is offline, so its queue was not counted either.
    expect(opencodeRow.querySelector('td:nth-child(8)')).toHaveTextContent('not known');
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
    expect(sample).toHaveTextContent('SAMPLE');
    expect(sample).toHaveTextContent('Load 68%');
    expect(sample).toHaveTextContent('Latency 14 ms');
    expect(sample).toHaveTextContent('read_file');
    expect(sample.querySelector('[data-harness="opencode"]')).toHaveTextContent('Load not known');
    expect(document.querySelector('#fleet-table-wrap tr[data-harness="claude"] td:nth-child(8)')).toHaveTextContent('2');
    expect(document.getElementById('fleet-inspector')).toHaveTextContent('11:04:02 Dispatched the shell polish task');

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
    expect(inspector).toHaveTextContent('Engineer: worker core');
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

  const order = () =>
    [...document.querySelectorAll('#fleet-table-wrap tbody tr')].map((row) => row.getAttribute('data-harness'));
  const press = (name: string, arg?: string) => {
    let result: ReturnType<typeof pressAction>;
    act(() => {
      result = pressAction(name, arg);
    });
    return result!;
  };

  it('answers with the best tool that can take work, and ranks again on request', () => {
    renderFleet();
    const answer = screen.getByTestId('fleet-answer');
    expect(answer).toHaveAttribute('data-best', 'codex');
    expect(answer).toHaveTextContent('Best pick by highest share of runs accepted. Next best: Claude.');
    // DeepSeek waits for the owner and OpenCode is signed out: always last, whatever the measure.
    expect(order().slice(-2)).toEqual(['deepseek', 'opencode']);

    fireEvent.click(screen.getByTestId('fleet-rank-cost'));
    expect(screen.getByTestId('fleet-rank-cost')).toHaveAttribute('aria-pressed', 'true');
    expect(answer).toHaveAttribute('data-best', 'antigravity');
    // Grok's cost is not known, so it comes after every tool with a price.
    expect(order()).toEqual(['antigravity', 'perplexity', 'hermes', 'codex', 'claude', 'grok', 'deepseek', 'opencode']);

    expect(press('fleet.rankBy', 'speed')).toEqual({ ok: true });
    expect(answer).toHaveAttribute('data-best', 'perplexity');
    expect(press('fleet.rankBy', 'luck')).toMatchObject({ ok: false });
  });

  it('compares any two tools: the row is A, its vs button is B', () => {
    renderFleet();
    const compare = document.getElementById('fleet-compare')!;
    expect(compare).toHaveTextContent('AGY against Codex');
    expect(screen.getByTestId('fleet-verdict')).toHaveTextContent('AGY is better on 3 of 5');

    fireEvent.click(screen.getByRole('button', { name: 'Compare AGY with Claude' }));
    expect(compare).toHaveTextContent('AGY against Claude');
    // The button sits in the row, but it must not choose the row.
    expect(document.getElementById('fleet-insp-name')).toHaveTextContent('AGY');
    expect(screen.getByRole('button', { name: 'Compare AGY with Claude' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: 'Swap AGY and Claude' }));
    expect(compare).toHaveTextContent('Claude against AGY');
    expect(document.getElementById('fleet-insp-name')).toHaveTextContent('Claude');

    // Choosing the tool in place B for place A brings the best other tool into B.
    fireEvent.click(document.querySelector('#fleet-table-wrap tr[data-harness="antigravity"]')!);
    expect(compare).toHaveTextContent('AGY against Codex');

    fireEvent.click(screen.getByRole('button', { name: 'Compare AGY with OpenCode' }));
    expect(screen.getByTestId('fleet-verdict')).toHaveTextContent('Too little is known: 0 of 5 measures');
    expect(compare.querySelector('[data-measure="queue"]')).toHaveAttribute('data-lead', 'unknown');
    expect(compare).toHaveTextContent('Signed out');
    expect(compare.querySelector('[data-measure="accepted"]')).toHaveAttribute('data-lead', 'unknown');
    expect(compare.querySelector('[data-measure="accepted"]')).toHaveTextContent('not known');
  });

  it('gives every new button a name, says why one is blocked, and takes the names away again', () => {
    const names = ['choose', 'compareWith', 'rankBy', 'readKnowledge', 'readServices', 'show', 'swap'].map(
      (name) => `fleet.${name}`,
    );
    const view = renderFleet();
    expect(listActions().filter((name) => name.startsWith('fleet.'))).toEqual(names);
    expect(press('fleet.choose', 'grok')).toEqual({ ok: true });
    expect(document.getElementById('fleet-insp-name')).toHaveTextContent('Grok');
    expect(press('fleet.compareWith', 'grok')).toEqual({ ok: false, reason: 'Grok is already in place A' });
    expect(press('fleet.choose', 'cursor')).toEqual({ ok: false, reason: '"cursor" is not in the rack' });
    expect(press('fleet.show', 'rig')).toMatchObject({ ok: false });
    view.unmount();
    expect(listActions().filter((name) => name.startsWith('fleet.'))).toEqual([]);

    window.history.replaceState({}, '', '/engine/fleet?readState=denied');
    renderFleet();
    expect(listActions().filter((name) => name.startsWith('fleet.'))).toEqual([]);
  });

  it('opens one panel at a time under the rack, with the keyboard too', () => {
    const { container } = renderFleet();
    const open = () => [...container.querySelectorAll('[data-slot]:not([hidden])')].map((el) => el.getAttribute('data-slot'));
    expect(open()).toEqual(['runs']);
    fireEvent.click(screen.getByTestId('fleet-show-machines'));
    expect(open()).toEqual(['machines']);
    fireEvent.keyDown(screen.getByTestId('fleet-show-machines'), { key: 'ArrowRight' });
    expect(open()).toEqual(['services']);
    expect(screen.getByTestId('fleet-show-services')).toHaveFocus();
  });

  it('puts its state on every panel, and never LIVE without a read', () => {
    renderFleet();
    const states = [...document.querySelectorAll('#panel-fleet [data-part="truth"]')].map((el) => el.getAttribute('data-state'));
    expect(states.length).toBeGreaterThanOrEqual(8);
    expect(states).not.toContain('live');
    expect(document.querySelector('#fleet-roster [data-part="truth"]')).toHaveAttribute('data-state', 'sample');
    expect(document.querySelector('#fleet-machines [data-part="truth"]')).toHaveAttribute('data-state', 'unknown');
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
    expect(knowledge.querySelector('[data-part="truth"]')).toHaveAttribute('data-state', 'live');
    expect(document.querySelector('#fleet-runs [data-part="truth"]')).toHaveAttribute('data-state', 'live');
    // The rack has no reader yet, so a live ledger must not lend it its badge.
    expect(document.querySelector('#fleet-roster [data-part="truth"]')).toHaveAttribute('data-state', 'sample');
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

  const badge = (id: string) => document.querySelector(`#${id} [data-part="truth"]`);
  const LIVE_WORKSPACES = (fetched_at: string) => ({
    state: 'live',
    source: 'savant_live_snapshot',
    fetched_at,
    workspaces: [{ workspace_id: 'w1', name: 'One', status: 'open' }],
  });

  it('does not call the services LIVE because a bridge is present', async () => {
    setDesktopBridge({ listWorkspaces: async () => LIVE_WORKSPACES(new Date().toISOString()) });
    const { container } = renderFleet();
    expect(container.querySelector('[data-service="engine"]')).toHaveTextContent('Up');
    // Three lines say "not checked" or "down", so there is nothing with an age to be live about.
    await waitFor(() => expect(container.querySelector('[data-service="ledger"]')).toHaveTextContent('Down'));
    expect(badge('fleet-services')).toHaveAttribute('data-state', 'unknown');
    expect(document.getElementById('fleet-services')).toHaveTextContent('No service gave a reading. The lines say why.');

    fireEvent.click(screen.getByTestId('fleet-services-read'));
    await waitFor(() => expect(badge('fleet-services')).toHaveAttribute('data-state', 'live'));
    expect(document.getElementById('fleet-services')).toHaveTextContent('Counts only for the services that answered a read.');
  });

  it('lets LIVE run out by itself, and runs no timer while the tab is hidden', async () => {
    vi.useFakeTimers();
    let hidden = false;
    const spy = vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const turn = (next: boolean) => {
      hidden = next;
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
    };
    try {
      setDesktopBridge({
        listWorkspaces: async () => LIVE_WORKSPACES(new Date().toISOString()),
        dispatch: {
          tools: async () => ({
            state: 'live',
            fetched_at: new Date().toISOString(),
            tools: [
              {
                harness: 'codex',
                enabled: true,
                version: '1.0.0',
                queued: 0,
                last_run_at: null,
                last_run_ok: null,
                last_error: null,
              },
            ],
          }),
        },
        github: {
          read: async () => ({ state: 'live', fetchedAt: new Date().toISOString(), pulls: [], commitsPerDay: [] }),
        },
      } as BridgeWindow['vetaosDesktop']);
      const { container } = renderFleet();
      await pass(10);
      fireEvent.click(screen.getByTestId('fleet-knowledge-read'));
      await pass(10);
      const panels = ['fleet-tools', 'fleet-knowledge', 'fleet-services'];
      for (const id of panels) expect(badge(id), id).toHaveAttribute('data-state', 'live');

      await pass(31_000);
      expect(badge('fleet-tools')).toHaveAttribute('data-state', 'stale');
      expect(badge('fleet-knowledge')).toHaveAttribute('data-state', 'live');

      turn(true);
      await pass(60_000);
      expect(badge('fleet-knowledge')).toHaveAttribute('data-state', 'live');
      turn(false);
      expect(badge('fleet-knowledge')).toHaveAttribute('data-state', 'stale');
      expect(badge('fleet-services')).toHaveAttribute('data-state', 'stale');
      // The words follow the badge.
      expect(document.getElementById('fleet-knowledge')).toHaveTextContent('Cached');
      expect(container.querySelector('[data-service="github"]')).toHaveTextContent('Cached');
      expect(container.querySelector('[data-service="knowledge"]')).not.toHaveTextContent('Live');
    } finally {
      spy.mockRestore();
      vi.useRealTimers();
    }
  });

  it('shows load, context and latency at every width', () => {
    // Below 2400 px they are in the Load tab.
    const narrow = renderFleet();
    expect(document.getElementById('fleet-sample')).toHaveTextContent('Load 68%');
    narrow.unmount();

    // From 2400 px they are in the rack, and no rule may hide a column of it.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(width >= 2400px)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    renderFleet();
    expect(document.getElementById('fleet-sample')).toBeNull();
    const row = document.querySelector('#fleet-table-wrap tr[data-harness="claude"]')!;
    expect(row).toHaveTextContent('68%');
    expect(row).toHaveTextContent('Latency14 ms');
    const css = readFileSync(join(import.meta.dirname, '../fleet/EngineFleetView.module.css'), 'utf8');
    const hiding = [...css.matchAll(/([^{}]+)\{[^{}]*display:\s*none[^{}]*\}/g)].map((rule) => rule[1]!.trim());
    expect(hiding.length).toBeGreaterThan(0);
    expect(hiding.filter((selector) => /nth-child|\bt[hdr]\b/.test(selector))).toEqual([]);
  });

  it('draws the even-pace line for each tool with a known window, also when it is on pace', () => {
    renderFleet();
    const pace = (id: string) => document.querySelectorAll(`#fleet-table-wrap tr[data-harness="${id}"] [role="meter"] line`);
    // Codex lasts until its limit starts again, Claude does not. Grok gives no usage.
    expect(document.querySelector('#fleet-table-wrap tr[data-harness="codex"]')).not.toHaveTextContent('short');
    expect(pace('codex')).toHaveLength(1);
    expect(pace('claude')).toHaveLength(1);
    expect(pace('grok')).toHaveLength(0);
  });

  it('writes the whole name of a run, and draws its time only when it has ended', async () => {
    setDesktopBridge({
      listRuns: async () => ({
        state: 'live',
        source: 'engine_ledger',
        fetched_at: '2026-12-24T01:10:00Z',
        runs: [
          { run_id: 'a', command_id: 'first', state: 'running', started_at: '2026-12-24T01:05:00Z', ended_at: null, receipt_ref: null },
          { run_id: 'b', command_id: 'second', state: 'succeeded', started_at: '2026-12-24T01:02:00Z', ended_at: '2026-12-24T01:04:00Z', receipt_ref: null },
          { run_id: 'c', command_id: 'third', state: 'succeeded', started_at: '2026-12-24T01:00:00Z', ended_at: '2026-12-24T01:01:00Z', receipt_ref: null },
        ],
      }),
    });
    renderFleet();
    await waitFor(() => expect(document.getElementById('fleet-runs')).toHaveTextContent('3 runs'));
    const lines = [...document.querySelectorAll('#fleet-runs li')].map((row) => {
      const line = row.querySelector<HTMLElement>('[data-known]')!;
      return [line.dataset.known, line.querySelector('i')?.style.transform];
    });
    expect(lines).toEqual([
      ['false', undefined],
      ['true', 'scaleX(1)'],
      ['true', 'scaleX(0.5)'],
    ]);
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
    // The dark rack names the tools, and says of every reading that it is missing. No figure stands in it.
    const bays = document.querySelector('#panel-fleet [data-part="bays"]')!;
    expect(bays).toHaveTextContent('OpenCode');
    expect(bays.textContent!.match(/not known/g)).toHaveLength(HARNESS_TOTAL_COUNT * 4);
    expect(bays.textContent!.replace('14 days', '')).not.toMatch(/\d/);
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
