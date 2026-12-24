import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../App';
import { GITHUB_SAMPLE } from '../github/githubSample';

const RUNS = [
  {
    run_id: 'run-a',
    command_id: 'cmd-a',
    state: 'running',
    started_at: '2026-12-13T00:00:00Z',
    ended_at: null,
    receipt_ref: null,
  },
  {
    run_id: 'run-b',
    command_id: 'cmd-b',
    state: 'unknown',
    started_at: '2026-12-13T00:01:00Z',
    ended_at: null,
    receipt_ref: null,
  },
  {
    run_id: 'run-c',
    command_id: 'cmd-c',
    state: 'succeeded',
    started_at: '2026-12-13T00:02:00Z',
    ended_at: '2026-12-13T00:02:10Z',
    receipt_ref: 'receipt-c',
  },
  {
    run_id: 'run-d',
    command_id: 'cmd-d',
    state: 'succeeded',
    started_at: '2026-12-13T00:03:00Z',
    ended_at: null,
    receipt_ref: null,
  },
  {
    run_id: 'run-e',
    command_id: 'cmd-e',
    state: 'cancelled',
    started_at: '2026-12-13T00:04:00Z',
    ended_at: '2026-12-13T00:04:05Z',
    receipt_ref: null,
  },
  {
    run_id: 'run-f',
    command_id: 'cmd-f',
    state: 'cancelled',
    started_at: '2026-12-13T00:05:00Z',
    ended_at: null,
    receipt_ref: null,
  },
];

function ledgerBody(overrides: Record<string, unknown> = {}, fetchedAt = new Date().toISOString()) {
  return {
    state: 'live',
    source: 'engine_ledger',
    fetched_at: fetchedAt,
    runs: RUNS,
    ...overrides,
  };
}

function setBridge(listRuns: ReturnType<typeof vi.fn>, extra: Record<string, unknown> = {}) {
  window.vetaosDesktop = {
    listWorkspaces: vi.fn(async () => ({})),
    listRuns: listRuns as unknown as NonNullable<Window['vetaosDesktop']>['listRuns'],
    ...extra,
  } as unknown as Window['vetaosDesktop'];
}

function renderApproval() {
  return render(
    <MemoryRouter initialEntries={['/engine/approval']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

const getRow = (id: string) => screen.getByTestId(`g03-run-${id}`);

describe('G03 Run and approval slice', () => {
  afterEach(() => {
    cleanup();
    localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete window.vetaosDesktop;
  });

  it('registers the Run and approval tab and renders the live ledger timeline with provenance', async () => {
    const listRuns = vi.fn(async () => ledgerBody());
    setBridge(listRuns);

    renderApproval();

    expect(document.getElementById('panel-approval')).toHaveClass('is-active');
    expect(screen.getByTestId('engine-tab-approval')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Approval' })).toBeInTheDocument();
    expect(await screen.findByTestId('g03-run-run-a')).toBeInTheDocument();
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Source: Engine ledger · Live · as of');
    expect(screen.getByTestId('g03-provenance')).not.toHaveTextContent('Example data');
    expect(screen.getByRole('region', { name: 'Run timeline' })).toBeInTheDocument();
    expect(listRuns).toHaveBeenCalledWith({ operation: 'listRuns', limit: 200 });
  });

  it('names each run state without colour alone and keeps unknown distinct from zero', async () => {
    const listRuns = vi.fn(async () => ledgerBody());
    setBridge(listRuns);

    renderApproval();
    await screen.findByTestId('g03-run-run-a');

    expect(getRow('run-a')).toHaveTextContent('Working');
    expect(getRow('run-b')).toHaveTextContent('Unknown outcome');
    expect(getRow('run-c')).toHaveTextContent('Receipt');
    expect(getRow('run-d')).toHaveTextContent('Unconfirmed');
    expect(getRow('run-d')).toHaveTextContent('No ledger receipt');
    expect(getRow('run-e')).toHaveTextContent('Stopped');
    expect(getRow('run-f')).toHaveTextContent('Cancelled');
    expect(getRow('run-f')).not.toHaveTextContent('Stop requested');
  });

  it('shows three panes and one decision with agent, files, checks, verdict, unlocks and equal buttons', async () => {
    const listRuns = vi.fn(async () => ledgerBody());
    setBridge(listRuns);

    renderApproval();
    await screen.findByTestId('g03-run-run-a');

    expect(screen.getByRole('region', { name: 'Queue' })).toBeInTheDocument();
    expect(screen.getByTestId('g03-detail')).toBeInTheDocument();
    expect(screen.getByTestId('proof-pane')).toBeInTheDocument();
    expect(screen.getAllByText(/Example data/)).toHaveLength(1);
    expect(screen.queryByTestId('g12-phone-approval')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Pull requests' })).toBeNull();

    const detail = screen.getByTestId('g03-detail');
    expect(detail).toHaveTextContent('Engineer: worker core');
    expect(detail).toHaveTextContent('Claude on Mac');
    expect(detail).toHaveTextContent('Files changed');
    expect(detail).toHaveTextContent('engine/sort.py');
    expect(detail).toHaveTextContent('+142');
    expect(detail).toHaveTextContent('−31');
    expect(detail).toHaveTextContent('Checks');
    expect(detail).toHaveTextContent('e2e');
    expect(detail).toHaveTextContent('Verifier verdict');
    expect(detail).toHaveTextContent('DeepSeek · Awaiting');
    expect(detail).toHaveTextContent('What approving unlocks');
    expect(detail).toHaveTextContent('Verifier: independent check');
    expect(screen.getByTestId('g03-warning')).toHaveTextContent(
      'Irreversible effect. Approved runs cannot be replayed. A stop may leave partial results.',
    );

    const approve = screen.getByTestId('g03-approve');
    const hold = screen.getByTestId('g03-hold');
    expect(approve).toBeEnabled();
    expect(hold).toBeEnabled();
    expect(approve).toHaveTextContent('Approve');
    expect(hold).toHaveTextContent('Hold');
    expect(approve.className).toContain('bigBtn');
    expect(hold.className).toContain('bigBtn');
  });

  it('keeps files, checks, verdict and unlocks below the graph in the middle column at 2400px and up', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(width >= 2400px)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const listRuns = vi.fn(async () => ledgerBody());
    setBridge(listRuns);

    renderApproval();
    await screen.findByTestId('g03-run-run-a');

    const detail = screen.getByTestId('g03-detail');
    const where = screen.getByTestId('g03-where');
    const evidence = screen.getByTestId('g03-evidence');
    expect(detail).toContainElement(where);
    expect(detail).toContainElement(evidence);
    expect(where.compareDocumentPosition(evidence) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(evidence).toHaveTextContent('Files changed');
    expect(evidence).toHaveTextContent('engine/sort.py');
    expect(evidence).toHaveTextContent('+142');
    expect(evidence).toHaveTextContent('−31');
    expect(evidence).toHaveTextContent('Checks');
    expect(evidence).toHaveTextContent('Verifier verdict');
    expect(evidence).toHaveTextContent('What approving unlocks');
    expect(screen.getAllByText('Files changed')).toHaveLength(1);
  });

  it('fills the decision and proof columns at 2400px with the workspace graph and both proof logs', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(width >= 2400px)',
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const listRuns = vi.fn(async () => ledgerBody());
    setBridge(listRuns);

    renderApproval();
    await screen.findByTestId('g03-run-run-a');

    const where = screen.getByTestId('g03-where');
    expect(where).toHaveTextContent('Where this sits');
    expect(screen.getByTestId('flow-node-demo-t06')).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('flow-node-demo-t01')).toHaveTextContent('Plan: lock goal and scope');
    expect(screen.getByTestId('flow-edge-demo-t05-demo-t06')).toBeInTheDocument();

    expect(screen.queryByTestId('proof-tab-engineer')).toBeNull();
    expect(screen.getByTestId('proof-log-engineer')).toHaveTextContent('Topological sort in place');
    expect(screen.getByTestId('proof-log-verifier')).toHaveTextContent('check e2e');
    expect(screen.getByTestId('proof-log-verifier')).toHaveTextContent('DeepSeek · AWAITING APPROVAL');
  });

  it('records Approve and Hold locally as an example when no desktop bridge exists and sends nothing', async () => {
    const listRuns = vi.fn(async () => ledgerBody());
    setBridge(listRuns);
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    renderApproval();
    await screen.findByTestId('g03-run-run-a');

    fireEvent.click(screen.getByTestId('g03-approve'));
    expect(screen.getByTestId('g03-choice-result')).toHaveTextContent(
      'Example choice recorded locally · Approve. Nothing was sent.',
    );
    expect(JSON.parse(localStorage.getItem('vetaos.approval.choice.demo-t06') ?? '{}')).toMatchObject({
      decision: 'approved',
      sent: 'local',
      example: true,
    });

    fireEvent.click(screen.getByTestId('g03-hold'));
    expect(screen.getByTestId('g03-choice-result')).toHaveTextContent(
      'Example choice recorded locally · Hold. Nothing was sent.',
    );
    expect(JSON.parse(localStorage.getItem('vetaos.approval.choice.demo-t06') ?? '{}')).toMatchObject({
      decision: 'held',
      sent: 'local',
      example: true,
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('uses the GitHub approve action when the desktop bridge is present', async () => {
    const listRuns = vi.fn(async () => ledgerBody());
    const read = vi.fn(async () => ({
      state: 'live',
      fetchedAt: new Date().toISOString(),
      pulls: GITHUB_SAMPLE.pulls,
      commitsPerDay: [],
    }));
    const approve = vi.fn(async () => ({ ok: true as const }));
    setBridge(listRuns, { github: { read, approve, merge: vi.fn() } });

    renderApproval();
    await screen.findByTestId('g03-run-run-a');
    await waitFor(() => expect(read).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId('g03-approve'));
    await waitFor(() =>
      expect(approve).toHaveBeenCalledWith({
        repo: 'example/vetaos',
        number: 41,
        headSha: 'sample41',
      }),
    );
    expect(await screen.findByTestId('g03-choice-result')).toHaveTextContent(
      'Sent to GitHub · approval of #41 accepted.',
    );
    expect(JSON.parse(localStorage.getItem('vetaos.approval.choice.demo-t06') ?? '{}')).toMatchObject({
      decision: 'approved',
      sent: 'github:example/vetaos#41',
    });
  });

  it('shows Engineer and Verifier proof tabs, sample commands and results, and follow tail', async () => {
    const listRuns = vi.fn(async () => ledgerBody());
    setBridge(listRuns);

    renderApproval();
    await screen.findByTestId('g03-run-run-a');

    const proof = screen.getByTestId('proof-pane');
    expect(proof).toHaveTextContent('Example output');
    expect(proof).toHaveTextContent('not a live terminal');
    const log = screen.getByTestId('proof-log');
    expect(log).toHaveTextContent('build');
    expect(log).toHaveTextContent('Topological sort in place');
    expect(log).toHaveTextContent('Unit tests pass');

    fireEvent.click(screen.getByTestId('proof-tab-verifier'));
    expect(screen.getByTestId('proof-log')).toHaveTextContent('check e2e');
    expect(screen.getByTestId('proof-log')).toHaveTextContent('running');
    expect(screen.getByTestId('proof-log')).toHaveTextContent('DeepSeek · AWAITING APPROVAL');

    const follow = screen.getByTestId('proof-follow');
    expect(follow).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('proof-log')).toHaveAttribute('data-follow', 'true');
    fireEvent.click(follow);
    expect(follow).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('proof-log')).toHaveAttribute('data-follow', 'false');
  });

  it('keeps run records read-only with a disabled Approve and stop transport state', async () => {
    const listRuns = vi.fn(async () => ledgerBody());
    setBridge(listRuns);

    renderApproval();
    await screen.findByTestId('g03-run-run-a');

    fireEvent.click(getRow('run-a'));
    const approve = screen.getByTestId('g03-approve');
    expect(approve).toBeDisabled();
    expect(approve).toHaveTextContent('Approve');
    expect(screen.getByTestId('g03-approve-reason')).toHaveTextContent(
      'Runs are read-only ledger records here. Approve a queued request instead.',
    );
    const stop = screen.getByTestId('g03-stop');
    expect(stop).toBeDisabled();
    expect(screen.getByTestId('g03-stop-reason')).toHaveTextContent(
      'Stop unavailable · no stop transport connected.',
    );
  });

  it('sends a stop request through the desktop Engine bridge when present', async () => {
    const listRuns = vi.fn(async () => ledgerBody());
    const cancel = vi.fn(async () => ({ state: 'accepted' }));
    setBridge(listRuns, { engine: { cancel } });

    renderApproval();
    await screen.findByTestId('g03-run-run-a');

    fireEvent.click(getRow('run-a'));
    const stop = screen.getByTestId('g03-stop');
    expect(stop).toBeEnabled();
    fireEvent.click(stop);
    await waitFor(() => expect(cancel).toHaveBeenCalledWith('cmd-a'));
    expect(await screen.findByTestId('g03-stop-result')).toHaveTextContent(
      'Stop request accepted. A stop is confirmed only by the Engine ledger.',
    );
  });

  it('moves selection with arrow keys, exposes aria-current, and offers unknown readback without replay', async () => {
    const listRuns = vi.fn(async () => ledgerBody());
    setBridge(listRuns);

    renderApproval();
    await screen.findByTestId('g03-run-run-a');

    const rowA = getRow('run-a');
    fireEvent.click(rowA);
    expect(rowA).toHaveAttribute('aria-current', 'true');
    rowA.focus();
    fireEvent.keyDown(rowA, { key: 'ArrowDown' });

    const rowB = getRow('run-b');
    expect(rowB).toHaveFocus();
    expect(rowB).toHaveAttribute('aria-current', 'true');
    expect(rowA).toHaveAttribute('tabindex', '-1');
    expect(screen.getByTestId('g03-detail')).toHaveTextContent(
      'Outcome unknown. The run may have started. Check the run ledger before approving again. No replay.',
    );
    expect(screen.queryByTestId('g03-replay')).toBeNull();

    fireEvent.click(screen.getByTestId('g03-check-ledger'));
    await waitFor(() => {
      expect(listRuns).toHaveBeenCalledTimes(2);
    });
  });

  it('shows receipt semantics only with a ledger receipt and stop distinctions from the ledger', async () => {
    const listRuns = vi.fn(async () => ledgerBody());
    setBridge(listRuns);

    renderApproval();
    await screen.findByTestId('g03-run-run-c');

    fireEvent.click(getRow('run-c'));
    expect(screen.getByTestId('g03-detail')).toHaveTextContent('Accepted by Engine ledger');
    expect(screen.getByTestId('g03-detail')).toHaveTextContent('receipt-c');
    expect(screen.getByTestId('g03-detail')).toHaveTextContent(
      'A receipt confirms acceptance, not completion.',
    );

    fireEvent.click(getRow('run-d'));
    expect(screen.getByTestId('g03-detail')).toHaveTextContent('Success is not confirmed');
    expect(screen.getByTestId('g03-detail')).not.toHaveTextContent('Accepted by Engine ledger');

    fireEvent.click(getRow('run-e'));
    expect(screen.getByTestId('g03-detail')).toHaveTextContent(
      'Stopped. Confirmed by Engine ledger at 2026-12-13 00:04 UTC.',
    );

    fireEvent.click(getRow('run-f'));
    expect(screen.getByTestId('g03-detail')).toHaveTextContent('Cancelled.');
    expect(screen.getByTestId('g03-detail')).not.toHaveTextContent('Stop requested');
  });

  it('shows verified zero as first run, distinct from unavailable', async () => {
    const listRuns = vi.fn(async () => ledgerBody({ runs: [] }));
    setBridge(listRuns);

    renderApproval();
    await waitFor(() => {
      expect(screen.getByTestId('g03-state')).toHaveTextContent('No runs in ledger');
    });
    expect(screen.getByTestId('g03-state')).toHaveTextContent('First run');
    expect(screen.getByTestId('g03-state')).not.toHaveTextContent('Unavailable');
    expect(document.querySelectorAll('[data-testid^="g03-run-"]')).toHaveLength(0);
  });

  it('labels a stale snapshot Cached with age and never Live, and keeps readback available', async () => {
    const listRuns = vi.fn(async () =>
      ledgerBody({}, new Date(Date.now() - 125_000).toISOString()),
    );
    setBridge(listRuns);

    renderApproval();
    await screen.findByTestId('g03-run-run-a');

    const provenance = screen.getByTestId('g03-provenance');
    expect(provenance).toHaveTextContent('Cached · 2 min old');
    expect(provenance).not.toHaveTextContent('Live · as of');
    expect(screen.getByTestId('g03-detail')).toHaveTextContent('Recheck before approving.');
    expect(screen.getByTestId('g03-approve')).toBeDisabled();
    expect(screen.getByTestId('g03-hold')).toBeDisabled();
    expect(screen.getByTestId('g03-check-ledger')).toBeEnabled();
  });

  it('clears cached rows on denial and shows zero ledger rows', async () => {
    const listRuns = vi.fn(async () => ({ state: 'denied' }));
    setBridge(listRuns);

    renderApproval();
    await waitFor(() => {
      expect(screen.getByTestId('g03-state')).toHaveTextContent('Access denied');
    });

    expect(screen.getByTestId('g03-state')).toHaveTextContent('cache cleared');
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Denied');
    expect(screen.getByTestId('g03-provenance')).not.toHaveTextContent('Live');
    expect(document.querySelectorAll('[data-testid^="g03-run-"]')).toHaveLength(0);
    expect(document.getElementById('panel-approval')).not.toHaveTextContent('run-a');
    expect(screen.queryByTestId('g03-approve')).toBeNull();
  });

  it('stays unavailable with no rows and zero state-changing requests when no bridge exists', async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error('unexpected fetch')));
    vi.stubGlobal('fetch', fetchSpy);

    renderApproval();
    await waitFor(() => {
      expect(screen.getByTestId('g03-state')).toHaveTextContent(
        'Unavailable · Engine ledger could not be read',
      );
    });
    expect(screen.getByTestId('g03-provenance')).toHaveTextContent('Unavailable');
    expect(document.querySelectorAll('[data-testid^="g03-run-"]')).toHaveLength(0);
    fireEvent.click(screen.getByTestId('g03-check-ledger'));
    await waitFor(() => {
      expect(screen.getByTestId('g03-state')).toHaveTextContent(
        'Unavailable · Engine ledger could not be read',
      );
    });
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
