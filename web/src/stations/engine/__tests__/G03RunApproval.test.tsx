import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { listActions, pressAction } from '../../../actions/namedActions';
import { AppRoutes } from '../../../App';
import type { SavantTask } from '../../../data/savant';
import type { Pull } from '../github/githubContract';
import { HOLD_MS, HoldButton } from '../approval/HoldButton';
import { answerOf, riskOf } from '../approval/risk';
import { evidenceOf } from '../approval/evidence';
import { useNamedActions } from '../approval/useNamedActions';
import { exampleRequestBridge } from '../approval/requestExample';
import { useSlowNow } from '../approval/useSlowNow';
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

/** Keeps a button pressed for `ms` and lets go. The timers of the hold are real everywhere else. */
function holdFor(button: HTMLElement, ms: number) {
  vi.useFakeTimers();
  try {
    fireEvent.pointerDown(button, { button: 0 });
    act(() => void vi.advanceTimersByTime(ms));
    fireEvent.pointerUp(button, { button: 0 });
    fireEvent.click(button);
  } finally {
    vi.useRealTimers();
  }
}

const choice = () => localStorage.getItem('vetaos.approval.choice.demo-t06');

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

    expect(getRow('run-a')).toHaveTextContent('Running');
    expect(getRow('run-b')).toHaveTextContent('Unknown outcome');
    expect(getRow('run-c')).toHaveTextContent('Receipt');
    expect(getRow('run-d')).toHaveTextContent('Unconfirmed');
    expect(getRow('run-d')).toHaveTextContent('No ledger receipt');
    expect(getRow('run-e')).toHaveTextContent('Stopped');
    expect(getRow('run-f')).toHaveTextContent('Cancelled');
    expect(getRow('run-f')).not.toHaveTextContent('Stop requested');
  });

  it('shows queue, decision and evidence with agent, files, checks, verdict, unlocks and equal buttons', async () => {
    const listRuns = vi.fn(async () => ledgerBody());
    setBridge(listRuns);

    renderApproval();
    await screen.findByTestId('g03-run-run-a');

    expect(screen.getByRole('region', { name: 'Queue' })).toBeInTheDocument();
    expect(screen.getByTestId('g03-detail')).toBeInTheDocument();
    expect(screen.getByTestId('g03-evidence')).toBeInTheDocument();
    expect(screen.getAllByText(/Example data/)).toHaveLength(1);
    expect(screen.queryByTestId('g12-phone-approval')).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Pull requests' })).toBeNull();

    const detail = screen.getByTestId('g03-detail');
    expect(detail).toHaveTextContent('Engineer: worker core');
    expect(detail).toHaveTextContent('Claude on Mac');
    expect(within(detail).getByRole('region', { name: 'Files changed' })).toBeInTheDocument();
    expect(detail).toHaveTextContent('engine/sort.py');
    expect(detail).toHaveTextContent('+142');
    expect(detail).toHaveTextContent('−31');
    expect(detail).toHaveTextContent('Checks');
    expect(detail).toHaveTextContent('e2e');
    expect(detail).toHaveTextContent('Verifier verdict');
    expect(detail).toHaveTextContent('DeepSeek · Awaiting');
    const blast = screen.getByTestId('g03-blast');
    expect(blast).toHaveTextContent('Files changed');
    expect(blast).toHaveTextContent('Unlocks');
    expect(blast).toHaveTextContent('Verifier: independent check');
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

  it('shows the plan and the proof beside the change, and the evidence in its own column, at 2400px and up', async () => {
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
    const evidence = screen.getByTestId('g03-evidence');
    const change = within(detail).getByRole('region', { name: 'Files changed' });
    expect(change).toContainElement(screen.getByTestId('g03-where'));
    expect(change).toContainElement(screen.getByTestId('proof-pane'));
    expect(screen.queryByTestId('g03-view-proof')).toBeNull();
    expect(detail.compareDocumentPosition(evidence) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(change).toHaveTextContent('engine/sort.py');
    expect(change).toHaveTextContent('+142');
    expect(change).toHaveTextContent('−31');
    expect(detail).toHaveTextContent('Checks');
    expect(detail).toHaveTextContent('Verifier verdict');
    expect(evidence).toHaveTextContent('Unlocks');
    expect(evidence).toContainElement(screen.getByTestId('g03-risk'));
    expect(evidence).toContainElement(screen.getByTestId('g03-reviewers'));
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

    holdFor(screen.getByTestId('g03-approve'), HOLD_MS);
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

    await waitFor(() => expect(screen.getByTestId('g03-approve')).toHaveTextContent('sample4'));
    holdFor(screen.getByTestId('g03-approve'), HOLD_MS);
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

    fireEvent.click(screen.getByTestId('g03-view-proof'));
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
    act(() => expect(pressAction('approval.stopRun')).toEqual({ ok: true }));
    expect(cancel).not.toHaveBeenCalled();
    expect(screen.getByTestId('g03-stop-reason')).toHaveTextContent('cancel cmd-a: this run only, no other');
    holdFor(stop, HOLD_MS);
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

  describe('Approve wants a hold and one commit', () => {
    const SHA_A = 'a1b2c3d4'.repeat(5);
    const SHA_B = 'b9e8d7c6'.repeat(5);

    async function openWithGitHub() {
      let headSha = SHA_A;
      const approve = vi.fn(async () => ({ ok: true as const }));
      const read = vi.fn(async () => ({
        state: 'live',
        fetchedAt: new Date().toISOString(),
        pulls: GITHUB_SAMPLE.pulls.map((pull) => (pull.number === 41 ? { ...pull, headSha } : pull)),
        commitsPerDay: [],
      }));
      setBridge(vi.fn(async () => ledgerBody()), { github: { read, approve, merge: vi.fn() } });
      renderApproval();
      await screen.findByTestId('g03-run-run-a');
      await waitFor(() => expect(screen.getByTestId('g03-approve')).toHaveTextContent(SHA_A.slice(0, 7)));
      const move = async () => {
        headSha = SHA_B;
        fireEvent.click(screen.getByRole('button', { name: 'Read GitHub again' }));
        await screen.findByTestId('g03-lock');
      };
      return { approve, move };
    }

    it('sends nothing for a click, a short press, a press that slides off, or a press by name', async () => {
      const { approve } = await openWithGitHub();
      const button = screen.getByTestId('g03-approve');

      fireEvent.click(button);
      holdFor(button, HOLD_MS - 1);
      vi.useFakeTimers();
      fireEvent.pointerDown(button, { button: 0 });
      fireEvent.pointerLeave(button);
      act(() => void vi.advanceTimersByTime(HOLD_MS * 2));
      vi.useRealTimers();
      act(() => expect(pressAction('approval.approve')).toEqual({ ok: true }));

      expect(button).toHaveFocus();
      expect(screen.getByTestId('g03-approve-reason')).toHaveAttribute('data-asked', 'true');
      expect(approve).not.toHaveBeenCalled();
      expect(choice()).toBeNull();
    });

    it('approves the commit on the button once, after the full hold, also from the keyboard', async () => {
      const { approve } = await openWithGitHub();
      const button = screen.getByTestId('g03-approve');
      button.focus();
      vi.useFakeTimers();
      fireEvent.keyDown(button, { key: 'Enter' });
      act(() => void vi.advanceTimersByTime(HOLD_MS - 1));
      fireEvent.keyDown(button, { key: 'Enter', repeat: true });
      expect(approve).not.toHaveBeenCalled();
      act(() => void vi.advanceTimersByTime(1));
      act(() => void vi.advanceTimersByTime(HOLD_MS * 2));
      fireEvent.keyUp(button, { key: 'Enter' });
      vi.useRealTimers();
      expect(await screen.findByTestId('g03-choice-result')).toHaveTextContent('approval of #41 accepted');
      expect(approve).toHaveBeenCalledTimes(1);
      expect(approve).toHaveBeenCalledWith({ repo: 'example/vetaos', number: 41, headSha: SHA_A });
    });

    it('locks when the commit changes, and opens again only when the owner takes the new one', async () => {
      const { approve, move } = await openWithGitHub();
      await move();
      const button = screen.getByTestId('g03-approve');
      expect(screen.getByTestId('g03-lock')).toHaveTextContent(
        `Locked: the commit changed from ${SHA_A.slice(0, 7)} to ${SHA_B.slice(0, 7)}.`,
      );
      expect(button).toBeDisabled();
      expect(button).toHaveTextContent(SHA_A.slice(0, 7));
      holdFor(button, HOLD_MS);
      expect(pressAction('approval.approve')).toMatchObject({ ok: false });
      expect(approve).not.toHaveBeenCalled();

      fireEvent.click(screen.getByTestId('g03-take-commit'));
      expect(screen.queryByTestId('g03-lock')).toBeNull();
      expect(button).toHaveTextContent(SHA_B.slice(0, 7));
      holdFor(button, HOLD_MS);
      await waitFor(() => expect(approve).toHaveBeenCalledTimes(1));
      expect(approve).toHaveBeenCalledWith({ repo: 'example/vetaos', number: 41, headSha: SHA_B });
      await screen.findByTestId('g03-choice-result');
    });

    it('drops a hold that was on its way when the commit changed', async () => {
      const { approve, move } = await openWithGitHub();
      const button = screen.getByTestId('g03-approve');
      fireEvent.pointerDown(button, { button: 0 });
      await move();
      await act(() => new Promise((resolve) => setTimeout(resolve, HOLD_MS + 50)));
      expect(approve).not.toHaveBeenCalled();
    });

    it('says what live GitHub data cannot show, and gives no example steps for a live commit', async () => {
      await openWithGitHub();
      expect(screen.getByTestId('g03-reviewers')).toHaveTextContent('UNKNOWN');
      expect(screen.getByTestId('g03-risk')).toHaveTextContent('Not counted');
      expect(screen.getByTestId('proof-log')).toHaveTextContent('check e2e');
      fireEvent.click(screen.getByTestId('proof-tab-engineer'));
      expect(screen.getByTestId('proof-log')).toHaveTextContent('Unknown');
      expect(screen.getByTestId('proof-log')).not.toHaveTextContent('Unit tests pass');
    });
  });

  it('registers its buttons as named actions, and names why one is blocked', async () => {
    const cancel = vi.fn(async () => ({ state: 'accepted' }));
    setBridge(vi.fn(async () => ledgerBody({}, new Date(Date.now() - 125_000).toISOString())), { engine: { cancel } });
    renderApproval();
    await screen.findByTestId('g03-run-run-a');
    expect(listActions()).toEqual(
      expect.arrayContaining(['approval.approve', 'approval.holdBack', 'approval.checkLedger', 'approval.stopAll']),
    );
    const stale = pressAction('approval.approve');
    expect(stale.ok === false && stale.reason).toContain('Recheck before approving.');
    expect(pressAction('approval.holdBack').ok).toBe(false);
    expect(choice()).toBeNull();
  });

  it('checks a press against what is on screen, never against the draw before', () => {
    const results: unknown[] = [];
    function Button({ blocked }: { blocked: string | null }) {
      useNamedActions([{ name: 'test.press', label: () => 'Press', blocked: () => blocked, run: () => {} }]);
      return null;
    }
    function PressAtOnce({ blocked }: { blocked: string | null }) {
      useLayoutEffect(() => void results.push(pressAction('test.press').ok));
      return <Button blocked={blocked} />;
    }
    const view = render(<PressAtOnce blocked={null} />);
    view.rerender(<PressAtOnce blocked="Locked" />);
    view.rerender(<PressAtOnce blocked={null} />);
    expect(results).toEqual([true, false, true]);
  });

  it('lists every reason, and the score is their sum', async () => {
    setBridge(vi.fn(async () => ledgerBody()));
    renderApproval();
    await screen.findByTestId('g03-run-run-a');
    const risk = screen.getByTestId('g03-risk');
    const points = within(within(risk).getByRole('list', { name: 'Reasons for the score' }))
      .getAllByRole('listitem')
      .map((item) => Number(item.firstElementChild?.textContent));
    const sum = points.reduce((total, value) => total + value, 0);
    expect(points.length).toBeGreaterThan(3);
    expect(risk).toHaveTextContent(`${points.length} reasons add up to ${sum}`);
    expect(screen.getByTestId('approval-task-demo-t06')).toHaveTextContent(`risk ${sum}`);
  });

  it('opens the exact line a reviewer speaks about', async () => {
    setBridge(vi.fn(async () => ledgerBody()));
    renderApproval();
    await screen.findByTestId('g03-run-run-a');
    const reviewers = screen.getByTestId('g03-reviewers');
    expect(reviewers).toHaveTextContent('Hermes');
    expect(reviewers).toHaveTextContent('disagrees');
    expect(reviewers).toHaveTextContent('Codex');
    expect(reviewers).toHaveTextContent('agrees');
    fireEvent.click(within(reviewers).getByRole('button', { name: /engine\/pg\.py, line/ }));
    const diff = screen.getByLabelText('Diff of engine/pg.py');
    expect(diff).toHaveTextContent('The query now names four columns.');
    // One line is marked, and it is the one the quote is about.
    const here = diff.querySelectorAll('[data-here]');
    expect(here).toHaveLength(1);
    expect(here[0]).toHaveTextContent('SELECT task_id, title, depends_on');
    expect(here[0]).toHaveAttribute('data-now', '113');
  });

  describe('what was not read is never good news', () => {
    const SHA = 'c0ffee12'.repeat(5);
    const passing = (over: Partial<Pull> = {}): Pull => ({
      ...GITHUB_SAMPLE.pulls.find((pull) => pull.number === 41)!,
      headSha: SHA,
      review: 'approved',
      mergeable: true,
      behind: 0,
      canApprove: true,
      approveReason: undefined,
      checks: [{ name: 'unit', state: 'pass' }],
      files: [{ path: 'src/sort.test.ts', additions: 4, deletions: 1 }],
      ...over,
    });
    const verified = { gateState: 'VERIFIED', verifier: 'DeepSeek' } as SavantTask;
    const known = { sample: true, files: [], drawn: 0, reviews: [], untested: new Map(), callers: [] };

    async function openLive(pull: Pull, fetchedAt = new Date().toISOString()) {
      const approve = vi.fn(async () => ({ ok: true as const }));
      const read = vi.fn(async () => ({ state: 'live', fetchedAt, pulls: [pull], commitsPerDay: [] }));
      setBridge(vi.fn(async () => ledgerBody()), { github: { read, approve, merge: vi.fn() } });
      renderApproval();
      await screen.findByTestId('g03-run-run-a');
      await waitFor(() => expect(screen.getByTestId('g03-approve')).toHaveTextContent(SHA.slice(0, 7)));
      return { approve, detail: screen.getByTestId('g03-detail') };
    }

    it('says "Nothing against it" only when everything was read', () => {
      expect(answerOf(riskOf(verified, passing(), known)).word).toBe('Nothing against it');
      for (const [pull, evidence, missing] of [
        [passing({ mergeable: null }), known, 'conflicts'],
        [passing({ behind: null }), known, 'how far it is behind'],
        [passing(), { ...known, reviews: null }, 'what each reviewer wrote'],
        [passing(), { ...known, untested: null }, 'lines without a test'],
        [passing(), { ...known, sample: false }, 'the checker’s verdict'],
      ] as const) {
        const risk = riskOf(verified, pull, evidence);
        const answer = answerOf(risk);
        expect(answer.word).toBe('Not fully known');
        expect(answer.tone).not.toBe('ok');
        expect(answer.why).toContain(missing);
        expect(risk.word).toBe('Not fully known');
      }
    });

    it('does not count the sample verdict against a change from GitHub', () => {
      const silent = { ...verified, gateState: 'AWAITING APPROVAL' } as SavantTask;
      const ids = (sample: boolean) => riskOf(silent, passing(), evidenceOf(passing(), sample)).reasons.map(({ id }) => id);
      expect(ids(true)).toContain('verifier');
      expect(ids(false)).not.toContain('verifier');
    });

    it('answers a clean but half-read change with what is missing, on screen', async () => {
      const { detail } = await openLive(passing({ mergeable: null }));
      expect(within(detail).getByRole('heading', { name: 'Not fully known' })).toBeInTheDocument();
      expect(detail).not.toHaveTextContent('Nothing against it.');
      expect(screen.getByTestId('approval-task-demo-t06')).toHaveTextContent('or more');
    });

    it('marks the sample gate inside a live answer, and shows the verdict sentence at a normal width', async () => {
      const { detail } = await openLive(passing());
      expect(detail.querySelector('header')).toHaveTextContent('LIVE');
      const gate = within(detail).getByText('Engineer: worker core', { selector: 'header b' }).parentElement!;
      expect(gate).toHaveTextContent('SAMPLE');
      const verdict = within(detail).getByText('GitHub has an approval on #41. DeepSeek itself gave no verdict.').closest('p')!;
      expect(detail).not.toHaveTextContent('No signoff');
      expect(verdict).toHaveTextContent('DeepSeek · Awaiting');
      expect(verdict).toHaveTextContent('SAMPLE');
      expect(screen.getByTestId('g03-where')).toHaveTextContent('SAMPLE');
    });

    it('blocks Approve when GitHub takes none, says why, and sends nothing', async () => {
      const { approve } = await openLive(passing({ canApprove: false, approveReason: 'This is your own pull request.' }));
      const button = screen.getByTestId('g03-approve');
      expect(button).toBeDisabled();
      expect(screen.getByTestId('g03-approve-reason')).toHaveTextContent('This is your own pull request.');
      expect(pressAction('approval.approve')).toEqual({ ok: false, reason: 'This is your own pull request.' });
      holdFor(button, HOLD_MS);
      expect(approve).not.toHaveBeenCalled();
      expect(choice()).toBeNull();
      expect(screen.getByTestId('g03-hold')).toBeEnabled();
    });

    it('lets LIVE wear off when nobody reads GitHub again', async () => {
      const { detail } = await openLive(passing(), new Date(Date.now() - 6 * 60_000).toISOString());
      expect(detail.querySelector('header')).toHaveTextContent('STALE');
      expect(detail.querySelector('header')).not.toHaveTextContent('LIVE');
    });

    it('says not known, never none, when GitHub cannot be read', async () => {
      const read = vi.fn(async () => ({ state: 'unavailable', reason: 'GitHub could not be read.' }));
      setBridge(vi.fn(async () => ledgerBody()), { github: { read, approve: vi.fn(), merge: vi.fn() } });
      renderApproval();
      await screen.findByTestId('g03-run-run-a');
      const detail = screen.getByTestId('g03-detail');
      await waitFor(() => expect(detail).toHaveTextContent('Pull request not known.'));
      expect(within(detail).getByRole('list', { name: 'Checks' })).toHaveTextContent('not known');
      expect(detail).not.toHaveTextContent('No pull request is linked.');
      expect(detail).not.toHaveTextContent('No files are attached');
    });

    it('waits for the owner, and does not call it a failure, when GitHub gives no answer', async () => {
      const { approve } = await openLive(passing());
      approve.mockRejectedValueOnce(new Error('timeout'));
      holdFor(screen.getByTestId('g03-approve'), HOLD_MS);
      const result = await screen.findByTestId('g03-choice-result');
      expect(result).toHaveTextContent('GitHub did not answer.');
      expect(result).toHaveAttribute('data-tone', 'wait');
      expect(choice()).toBeNull();
    });
  });

  describe('an approval goes only to what was on screen', () => {
    const SHA = 'feed1234'.repeat(5);
    const base: Pull = {
      ...GITHUB_SAMPLE.pulls.find((pull) => pull.number === 41)!,
      headSha: SHA,
      checks: [{ name: 'unit', state: 'pass' }],
    };

    async function open(pulls: readonly Pull[], fetchedAt = () => new Date().toISOString()) {
      const now = { pulls, reply: null as unknown };
      const approve = vi.fn(async () => ({ ok: true as const }));
      const read = vi.fn(async () => now.reply ?? { state: 'live', fetchedAt: fetchedAt(), pulls: now.pulls, commitsPerDay: [] });
      setBridge(vi.fn(async () => ledgerBody()), { github: { read, approve, merge: vi.fn() } });
      renderApproval();
      await screen.findByTestId('g03-run-run-a');
      await waitFor(() => expect(read).toHaveBeenCalled());
      await act(async () => {});
      const button = screen.getByTestId('g03-approve');
      /** Presses, lets GitHub answer something else half way, and holds on to the end. */
      const holdWhile = async (change: () => void) => {
        fireEvent.pointerDown(button, { button: 0 });
        change();
        fireEvent.click(screen.getByRole('button', { name: 'Read GitHub again' }));
        // The answer is drawn while the button is still down.
        await act(async () => {});
        await act(() => new Promise((resolve) => setTimeout(resolve, HOLD_MS + 50)));
        fireEvent.pointerUp(button, { button: 0 });
      };
      return { now, approve, button, holdWhile, detail: screen.getByTestId('g03-detail') };
    }
    const reasonText = () => screen.getByTestId('g03-approve-reason').textContent;

    it('names the repository, and locks when another one takes its place under the same number and commit', async () => {
      const { now, approve, button, holdWhile, detail } = await open([base]);
      expect(detail).toHaveTextContent('example/vetaos#41');
      await holdWhile(() => (now.pulls = [{ ...base, repo: 'other/repo' }]));
      expect(approve).not.toHaveBeenCalled();
      expect(button).toBeDisabled();
      expect(screen.getByTestId('g03-lock')).toHaveTextContent(
        'Locked: the pull request changed from example/vetaos#41 to other/repo#41.',
      );
    });

    it('takes no approval when two pull requests fit the gate, in either order', async () => {
      const twin = { ...base, repo: 'other/repo' };
      const { approve, button } = await open([twin, base]);
      expect(button).toBeDisabled();
      expect(reasonText()).toBe('other/repo#41 and example/vetaos#41 both fit this gate. Approve the right one on GitHub.');
      holdFor(button, HOLD_MS);
      expect(approve).not.toHaveBeenCalled();
      expect(choice()).toBeNull();
    });

    it('is not confused by a merged pull request with the same words', async () => {
      const { button } = await open([{ ...base, number: 7, state: 'merged', canApprove: false }, base]);
      expect(button).toBeEnabled();
      expect(button).toHaveTextContent(SHA.slice(0, 7));
    });

    it.each<[string, Pull[], (() => string) | undefined, string]>([
      ['an old read', [base], () => new Date(Date.now() - 6 * 60_000).toISOString(), 'too old to approve'],
      ['no file', [{ ...base, files: [] }], undefined, 'no changed file'],
      ['no check', [{ ...base, checks: [] }], undefined, 'no check'],
      ['no pull request', [], undefined, 'No pull request is linked'],
    ])('takes no approval on %s', async (_name, pulls, fetchedAt, words) => {
      const { approve, button } = await open(pulls, fetchedAt);
      expect(button).toBeDisabled();
      expect(reasonText()).toContain(words);
      expect(pressAction('approval.approve')).toMatchObject({ ok: false });
      holdFor(button, HOLD_MS);
      expect(approve).not.toHaveBeenCalled();
      expect(choice()).toBeNull();
    });

    it('records nothing when GitHub gives no access', async () => {
      const read = vi.fn(async () => ({ state: 'denied', reason: 'GitHub denied access.' }));
      setBridge(vi.fn(async () => ledgerBody()), { github: { read, approve: vi.fn(), merge: vi.fn() } });
      renderApproval();
      await screen.findByTestId('g03-run-run-a');
      await waitFor(() => expect(screen.getByTestId('g03-detail')).toHaveTextContent('GitHub denied access.'));
      const button = screen.getByTestId('g03-approve');
      expect(button).toBeDisabled();
      holdFor(button, HOLD_MS);
      expect(choice()).toBeNull();
    });

    it('does not let a hold that named no commit approve one that arrives', async () => {
      const { now, approve, holdWhile, button } = await open([]);
      await holdWhile(() => (now.pulls = [base]));
      expect(approve).not.toHaveBeenCalled();
      expect(choice()).toBeNull();
      expect(button).toBeEnabled();
    });

    it.each([
      ['a check fails', { checks: [{ name: 'unit', state: 'fail' }] }, 'its checks changed'],
      ['a review asks for changes', { review: 'changes' }, 'its review on GitHub changed'],
      ['a conflict appears', { mergeable: false }, 'how it merges changed'],
      ['a file is added', { files: [...base.files, { path: 'a.py', additions: 1, deletions: 0 }] }, 'its files changed'],
    ] as const)('drops the hold when %s on the same commit, until it was judged again', async (_name, change, words) => {
      const { now, approve, button, holdWhile } = await open([base]);
      await holdWhile(() => (now.pulls = [{ ...base, ...change } as Pull]));
      expect(approve).not.toHaveBeenCalled();
      expect(screen.getByTestId('g03-lock')).toHaveTextContent(`Locked: ${words}`);
      expect(button).toBeDisabled();
      fireEvent.click(screen.getByTestId('g03-take-commit'));
      expect(button).toBeEnabled();
      holdFor(button, HOLD_MS);
      await waitFor(() => expect(approve).toHaveBeenCalledWith({ repo: 'example/vetaos', number: 41, headSha: SHA }));
      await screen.findByTestId('g03-choice-result');
    });

    it('stays open when GitHub gives the same evidence in another order', async () => {
      const checks = [{ name: 'unit', state: 'pass' }, { name: 'lint', state: 'pass' }] as Pull['checks'];
      const { now, button } = await open([{ ...base, checks }]);
      now.pulls = [{ ...base, checks: [...checks].reverse(), files: [...base.files].reverse(), updatedAt: '2026-12-24T00:00:00Z' }];
      fireEvent.click(screen.getByRole('button', { name: 'Read GitHub again' }));
      await act(async () => {});
      expect(screen.queryByTestId('g03-lock')).toBeNull();
      expect(button).toBeEnabled();
    });

    it.each([
      ['approved', 'pass', 'GitHub has an approval on #41. DeepSeek itself gave no verdict.'],
      ['approved', 'running', 'GitHub has an approval on #41. Still 1 running check.'],
      ['changes', 'pass', 'A review on GitHub asks for changes on #41. DeepSeek itself gave no verdict.'],
      ['none', 'pass', 'No signoff is recorded on pull request #41.'],
    ] as const)('says of a review "%s" with a check "%s" what GitHub says', async (review, state, words) => {
      const { detail } = await open([{ ...base, review, checks: [{ name: 'unit', state }] }]);
      expect(within(detail).getByText(words)).toBeInTheDocument();
    });
  });

  describe('the open request follows its list', () => {
    const live = () => new Date().toISOString();
    async function open() {
      const pageOne = (await exampleRequestBridge.list(null)) as { requests: { request_id: string }[] };
      const [first, ...rest] = pageOne.requests;
      const now = { denied: false, state: 'draft' };
      const approve = vi.fn(async () => ({ state: 'accepted' }));
      const list = vi.fn(async (before: string | null) =>
        now.denied
          ? { state: 'denied' }
          : before === null
            ? { ...pageOne, fetched_at: live(), requests: [{ ...first, state: now.state }], next: 'example-1' }
            : { ...pageOne, fetched_at: live(), requests: rest, next: null },
      );
      const read = vi.fn(async (id: string) => {
        if (now.denied) return { state: 'denied' };
        const reply = (await exampleRequestBridge.read(id)) as { request: object };
        return { ...reply, fetched_at: live(), request: { ...reply.request, state: now.state } };
      });
      const watch = vi.fn(() => new Promise(() => {}));
      setBridge(vi.fn(async () => ledgerBody()), { dispatch: { ...exampleRequestBridge, list, read, approve, watch } });
      renderApproval();
      fireEvent.click(await screen.findByTestId('request-row-example-1'));
      fireEvent.click(screen.getByRole('button', { name: 'Older requests' }));
      await screen.findByTestId('request-row-example-3');
      return { now, list, approve, button: await screen.findByTestId('request-approve') };
    }
    const comeBack = async () => {
      fireEvent.focus(window);
      await act(async () => {});
    };

    it('reads the open request again when the owner comes back', async () => {
      const { now } = await open();
      expect(screen.getByTestId('request-detail')).toHaveTextContent('Needs your yes');
      now.state = 'active';
      await comeBack();
      expect(screen.getByTestId('request-row-example-1')).toHaveTextContent('Running');
      expect(screen.getByTestId('request-detail')).toHaveTextContent('Running');
      expect(screen.queryByTestId('request-approve')).toBeNull();
    });

    it('takes no approval while that read is on its way', async () => {
      const { button } = await open();
      expect(button).toBeEnabled();
      act(() => void window.dispatchEvent(new Event('focus')));
      expect(pressAction('approval.approveRequest')).toEqual({ ok: false, reason: 'Reading the request again.' });
      await act(async () => {});
      expect(button).toBeEnabled();
    });

    it('clears every page, the open request and a hold on it when access is denied', async () => {
      const { now, approve, button } = await open();
      fireEvent.pointerDown(button, { button: 0 });
      now.denied = true;
      await comeBack();
      await act(() => new Promise((resolve) => setTimeout(resolve, HOLD_MS + 50)));
      expect(approve).not.toHaveBeenCalled();
      expect(document.querySelectorAll('[data-testid^="request-row-"]')).toHaveLength(0);
      expect(screen.queryByTestId('request-detail')).toBeNull();
      expect(screen.queryByTestId('request-approve')).toBeNull();
      expect(screen.getAllByText('Access denied.').length).toBeGreaterThan(0);

      now.denied = false;
      await comeBack();
      expect(await screen.findByTestId('request-approve')).toBeEnabled();
      expect(screen.queryByTestId('request-row-example-3')).toBeNull();
    });
  });

  it('gives a run without an end no length, and never a length of 0', async () => {
    setBridge(vi.fn(async () => ledgerBody()));
    renderApproval();
    fireEvent.click(await screen.findByTestId('g03-run-run-b'));
    const lane = within(screen.getByRole('list', { name: 'Runs by time' })).getByText('run-b').closest('li')!;
    expect(lane).toHaveTextContent('no end recorded');
    expect(lane).not.toHaveTextContent('0s');
  });

  it('does not count gates it may not see', async () => {
    setBridge(vi.fn(async () => ({ state: 'denied' })));
    renderApproval();
    expect(await screen.findByText(/Gates not known/)).toBeInTheDocument();
    expect(screen.queryByText(/0 gates/)).toBeNull();
  });

  describe('the hold itself', () => {
    const draw = (blocked: string | null, onHeld: () => void) => (
      <HoldButton action={{ name: 'test.hold', label: () => 'Hold', blocked: () => blocked, run: () => {} }} arg="" onHeld={onHeld}>
        Hold
      </HoldButton>
    );
    afterEach(() => void vi.useRealTimers());

    it('stays spoiled when a block came and went before the time was up', () => {
      vi.useFakeTimers();
      const onHeld = vi.fn();
      const view = render(draw(null, onHeld));
      const button = screen.getByRole('button');
      fireEvent.pointerDown(button, { button: 0 });
      act(() => void vi.advanceTimersByTime(HOLD_MS / 2));
      view.rerender(draw('The commit changed', onHeld));
      view.rerender(draw(null, onHeld));
      act(() => void vi.advanceTimersByTime(HOLD_MS));
      expect(onHeld).not.toHaveBeenCalled();

      fireEvent.pointerUp(button, { button: 0 });
      fireEvent.pointerDown(button, { button: 0 });
      act(() => void vi.advanceTimersByTime(HOLD_MS));
      expect(onHeld).toHaveBeenCalledTimes(1);
    });

    it('ends when the page goes out of sight', () => {
      vi.useFakeTimers();
      const onHeld = vi.fn();
      render(draw(null, onHeld));
      fireEvent.pointerDown(screen.getByRole('button'), { button: 0 });
      act(() => void document.dispatchEvent(new Event('visibilitychange')));
      expect(vi.getTimerCount()).toBe(0);
      act(() => void vi.advanceTimersByTime(HOLD_MS));
      expect(onHeld).not.toHaveBeenCalled();
    });

    it('has a slow clock that stands still while the page is hidden and catches up after', () => {
      vi.useFakeTimers();
      const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
      const turn = (value: boolean) => {
        hidden.mockReturnValue(value);
        act(() => void document.dispatchEvent(new Event('visibilitychange')));
      };
      function Clock() {
        return <output>{useSlowNow(30_000)}</output>;
      }
      render(<Clock />);
      const shown = () => Number(screen.getByRole('status').textContent);
      const start = shown();
      turn(true);
      expect(vi.getTimerCount()).toBe(0);
      act(() => void vi.advanceTimersByTime(90_000));
      expect(shown()).toBe(start);
      turn(false);
      expect(shown()).toBe(start + 90_000);
      expect(vi.getTimerCount()).toBe(1);
    });
  });
});
