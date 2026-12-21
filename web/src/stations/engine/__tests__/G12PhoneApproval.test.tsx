import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../App';
import { ENGINE_TAB_ORDER } from '../../../data/shell';
import { G12PhoneApprovalExample } from '../approval/G12PhoneApprovalExample';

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

function setBridge(listRuns: ReturnType<typeof vi.fn>) {
  window.vetaosDesktop = {
    listWorkspaces: vi.fn(async () => ({})),
    listRuns: listRuns as unknown as NonNullable<Window['vetaosDesktop']>['listRuns'],
  };
}

function renderApproval() {
  const listRuns = vi.fn(async () => ({
    state: 'live',
    source: 'engine_ledger',
    fetched_at: new Date().toISOString(),
    runs: RUNS,
  }));
  setBridge(listRuns);
  const view = render(
    <MemoryRouter initialEntries={['/engine/approval']}>
      <AppRoutes />
    </MemoryRouter>,
  );
  return { view, listRuns };
}

describe('G12 Phone approvals read-only example slice', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    delete window.vetaosDesktop;
    window.history.replaceState({}, '', '/');
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('adds a labelled static example inside the existing Engine approval route without a new tab or real status', async () => {
    renderApproval();
    await screen.findByTestId('g03-run-run-a');

    expect(document.getElementById('panel-approval')).toHaveClass('is-active');
    expect(screen.getByRole('heading', { level: 1, name: 'Run and approval' })).toBeInTheDocument();
    expect(ENGINE_TAB_ORDER).toHaveLength(7);
    expect(screen.queryByTestId('engine-tab-phone')).toBeNull();

    const root = screen.getByTestId('g12-phone-approval');
    expect(root).toHaveTextContent('Phone approvals');
    expect(root).toHaveTextContent('Route Engine › Phone approvals · Source Example data');
    expect(root).toHaveTextContent('Example data · Not live / Not probed');
    expect(root).toHaveTextContent('Design target, not implemented');
    expect(root).toHaveTextContent('Read-only');
    expect(root).toHaveTextContent(
      'Example data only. No phone is enrolled, no request exists, no ledger is read, and no approval is sent.',
    );
    expect(root).toHaveTextContent('Device frame is a plain outline');
    expect(root).toHaveTextContent('Example phone');
    expect(root).toHaveTextContent('Example account · masked');
    expect(root).toHaveTextContent('Example host');
    expect(root).toHaveTextContent('Example state · Enrolled');
    expect(root).toHaveTextContent('Example state · Needs approval');
    expect(root).toHaveTextContent('Content version v8 · bound to this hash');
    expect(root).toHaveTextContent('Example digest · not a real hash');
    expect(root).toHaveTextContent('Warning · Irreversible effect');
    expect(root).toHaveTextContent(
      'Approved runs cannot be replayed. A stop may leave partial results.',
    );
    for (const word of [
      'Enrolled',
      'Needs approval',
      'Revoked',
      'Locked',
      'Expired',
      'Lost link',
      'Unknown',
    ]) {
      expect(within(root).getByTestId('g12-states')).toHaveTextContent(word);
    }

    const text = root.textContent ?? '';
    expect(text).not.toMatch(/Live · as of|Accepted by Engine ledger|Receipt · accepted/);
    expect(text).not.toMatch(/[a-f0-9]{64}/);
    expect(root).toHaveTextContent('Static state words with shapes');

    // Existing real approval slice is preserved beside the example.
    expect(screen.getByTestId('g03-run-run-a')).toBeInTheDocument();
    expect(screen.getByTestId('g03-detail')).toHaveTextContent('Content binding unavailable');
  });

  it('keeps every security-sensitive control disabled with a reason and triggers no network, bridge, storage or window action', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const listRuns = vi.fn(async () => ({}));
    const listWorkspaces = vi.fn(async () => ({}));
    setBridge(listRuns);
    const openSpy = vi.spyOn(window, 'open');
    render(<G12PhoneApprovalExample />);

    const root = screen.getByTestId('g12-phone-approval');
    expect(within(root).getByTestId('g12-approve')).toHaveTextContent('Approve run on Example host');
    expect(within(root).getByTestId('g12-decline')).toHaveTextContent('Decline · keep request');
    expect(within(root).getByTestId('g12-revoke')).toHaveTextContent('Revoke device');
    expect(within(root).getByTestId('g12-lock')).toHaveTextContent('Lock device');
    expect(within(root).getByTestId('g12-proof')).toHaveTextContent('Send proof notification');
    expect(within(root).getByTestId('g12-check-ledger')).toHaveTextContent('Check run ledger');

    const buttons = within(root).getAllByRole('button');
    expect(buttons.length).toBeGreaterThanOrEqual(6);
    for (const button of buttons) {
      expect(button).toBeDisabled();
      const reasonId = button.getAttribute('aria-describedby');
      expect(reasonId).toBeTruthy();
      expect(root.querySelector(`#${reasonId}`)?.textContent ?? '').toMatch(
        /Disabled|Requires owner approval/,
      );
      fireEvent.click(button);
      expect(button).toBeDisabled();
    }

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(listRuns).not.toHaveBeenCalled();
    expect(listWorkspaces).not.toHaveBeenCalled();
    expect(openSpy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(root).toHaveTextContent(
      'Read only · nothing submits, declines, revokes, locks or sends.',
    );
  });

  it('shows an honest unavailable state with zero example fixtures and a disabled readback', () => {
    render(<G12PhoneApprovalExample readState="unavailable" />);
    const root = screen.getByTestId('g12-phone-approval');

    expect(root).toHaveTextContent('Phone approvals');
    expect(root).toHaveTextContent('Design target, not implemented');
    expect(root).toHaveTextContent('Simulated example · unavailable');
    expect(root).toHaveTextContent('Unavailable · No phone approval read path');
    expect(root).not.toHaveTextContent('Example phone');
    expect(root).not.toHaveTextContent('Example account');
    expect(root).not.toHaveTextContent('Example state ·');
    expect(root).not.toHaveTextContent('Example digest');
    expect(root.querySelectorAll('[data-testid^="g12-state-"]')).toHaveLength(0);
    expect(within(root).getByTestId('g12-check-ledger')).toBeDisabled();
    expect(within(root).getByTestId('g12-check-ledger-reason')).toHaveTextContent(
      'Disabled · no phone approval ledger read path in this build.',
    );
  });

  it('clears example fixtures on denial, retains no cache, and also hides them when the real ledger read is denied', async () => {
    const { rerender } = render(<G12PhoneApprovalExample />);
    expect(screen.getByTestId('g12-phone-frame')).toBeInTheDocument();

    rerender(<G12PhoneApprovalExample readState="denied" />);
    const deniedRoot = screen.getByTestId('g12-phone-approval');
    expect(deniedRoot).toHaveTextContent('Denied · Cache cleared');
    expect(deniedRoot).toHaveTextContent('No cached example requests are retained.');
    expect(deniedRoot).not.toHaveTextContent('Example phone');
    expect(deniedRoot).not.toHaveTextContent('Example account');
    expect(deniedRoot).not.toHaveTextContent('Example digest');
    expect(deniedRoot.querySelectorAll('[data-testid^="g12-state-"]')).toHaveLength(0);
    expect(screen.queryByTestId('g12-phone-frame')).toBeNull();
    expect(localStorage.length).toBe(0);
    cleanup();

    const listRuns = vi.fn(async () => ({ state: 'denied' }));
    setBridge(listRuns);
    render(
      <MemoryRouter initialEntries={['/engine/approval']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    await waitFor(() => {
      expect(screen.getByTestId('g03-state')).toHaveTextContent('Access denied');
    });
    expect(screen.getByTestId('g03-state')).toHaveTextContent('cache cleared');
    const root = screen.getByTestId('g12-phone-approval');
    expect(root).toHaveTextContent('Denied · Cache cleared');
    expect(root).not.toHaveTextContent('Example phone');
    expect(root).not.toHaveTextContent('Example account');
  });

  it('adds no tab stops and preserves existing Engine tab keyboard navigation', async () => {
    const { listRuns } = renderApproval();
    await screen.findByTestId('g03-run-run-a');

    const tab = screen.getByTestId('engine-tab-approval');
    expect(tab).toHaveAttribute('role', 'tab');
    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(tab).toHaveAttribute('tabindex', '0');

    const root = screen.getByTestId('g12-phone-approval');
    for (const button of within(root).getAllByRole('button')) {
      expect(button).toBeDisabled();
    }
    expect(root.querySelector('[tabindex="0"]')).toBeNull();
    expect(root.querySelector('[role="tab"]')).toBeNull();

    tab.focus();
    fireEvent.keyDown(tab, { key: 'ArrowLeft' });
    expect(screen.getByTestId('engine-tab-system')).toHaveFocus();
    expect(listRuns).toHaveBeenCalledTimes(1);
  });
});
