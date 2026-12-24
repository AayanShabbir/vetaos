import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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
    expect(screen.getByRole('heading', { level: 1, name: 'Approval' })).toBeInTheDocument();
    expect(ENGINE_TAB_ORDER).toHaveLength(7);
    expect(screen.queryByTestId('engine-tab-phone')).toBeNull();

    fireEvent.click(screen.getByTestId('g12-show'));
    const root = screen.getByTestId('g12-phone-approval');
    expect(root).toHaveTextContent('Phone approvals');
    expect(root).toHaveTextContent('Not live · Not probed');
    // The tab says Example data once, in its heading; the section does not repeat it.
    expect(root).not.toHaveTextContent('Example data');
    expect(screen.getAllByText(/Example data/)).toHaveLength(1);
    expect(root).toHaveTextContent('Design target, not implemented');
    expect(root).toHaveTextContent('Read-only');
    expect(root).toHaveTextContent(
      'No phone is enrolled, no request exists, no ledger is read, and no approval is sent.',
    );
    expect(root).toHaveTextContent('Device frame is a plain outline');
    expect(root).toHaveTextContent('Example phone');
    expect(root).toHaveTextContent('Example account · masked');
    expect(root).toHaveTextContent('Example host');
    expect(root).toHaveTextContent('Enrolled');
    expect(root).toHaveTextContent('Needs approval');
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
    const g03Approve = screen.getByTestId('g03-approve');
    expect(g03Approve).toHaveAttribute('disabled');
    expect(g03Approve).not.toHaveAttribute('aria-disabled');
  });

  it('keeps every security-sensitive control disabled with a reason and triggers no network, bridge, storage or window action', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const listRuns = vi.fn(async () => ({}));
    const listWorkspaces = vi.fn(async () => ({}));
    setBridge(listRuns);
    const openSpy = vi.spyOn(window, 'open');
    render(<G12PhoneApprovalExample />);
    fireEvent.click(screen.getByTestId('g12-show'));

    const root = screen.getByTestId('g12-phone-approval');
    const toggle = within(root).getByTestId('g12-show');
    expect(within(root).getByTestId('g12-approve')).toHaveTextContent('Approve run on Example host');
    expect(within(root).getByTestId('g12-decline')).toHaveTextContent('Decline · keep request');
    expect(within(root).getByTestId('g12-revoke')).toHaveTextContent('Revoke device');
    expect(within(root).getByTestId('g12-lock')).toHaveTextContent('Lock device');
    expect(within(root).getByTestId('g12-proof')).toHaveTextContent('Send proof notification');
    expect(within(root).getByTestId('g12-check-ledger')).toHaveTextContent('Check run ledger');

    const buttons = within(root).getAllByRole('button').filter((button) => button !== toggle);
    expect(buttons.length).toBeGreaterThanOrEqual(6);
    for (const button of buttons) {
      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(button).not.toHaveAttribute('disabled');
      const reasonId = button.getAttribute('aria-describedby');
      expect(reasonId).toBeTruthy();
      expect(root.querySelector(`#${reasonId}`)?.textContent ?? '').toMatch(
        /Disabled|Requires owner approval/,
      );
      fireEvent.click(button);
      expect(button).toHaveAttribute('aria-disabled', 'true');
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
    const ledger = within(root).getByTestId('g12-check-ledger');
    expect(ledger).toHaveAttribute('aria-disabled', 'true');
    expect(ledger).not.toHaveAttribute('disabled');
    ledger.focus();
    expect(ledger).toHaveFocus();
    expect(within(root).getByTestId('g12-check-ledger-reason')).toHaveTextContent(
      'Disabled · no phone approval ledger read path in this build.',
    );
  });

  it('withholds example fixtures on simulated denial without claiming a cache was cleared', () => {
    const { rerender } = render(<G12PhoneApprovalExample />);
    fireEvent.click(screen.getByTestId('g12-show'));
    expect(screen.getByTestId('g12-phone-frame')).toBeInTheDocument();

    rerender(<G12PhoneApprovalExample readState="denied" />);
    const deniedRoot = screen.getByTestId('g12-phone-approval');
    expect(deniedRoot).toHaveTextContent('Denied · Example withheld');
    expect(deniedRoot).toHaveTextContent('example fixtures are withheld');
    expect(deniedRoot).not.toHaveTextContent(/cache cleared/i);
    expect(deniedRoot).not.toHaveTextContent('Example phone');
    expect(deniedRoot).not.toHaveTextContent('Example account');
    expect(deniedRoot).not.toHaveTextContent('Example digest');
    expect(deniedRoot.querySelectorAll('[data-testid^="g12-state-"]')).toHaveLength(0);
    expect(screen.queryByTestId('g12-phone-frame')).toBeNull();
    expect(localStorage.length).toBe(0);
  });

  it('shows example unavailable/withheld when the real ledger read is denied without claiming phone denial or cache clear', async () => {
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
    expect(root).toHaveAttribute('data-read-state', 'unavailable');
    expect(within(root).getByTestId('g12-state')).toHaveAttribute('data-state', 'unavailable');
    expect(root).toHaveTextContent('Unavailable · Example withheld by ledger state');
    expect(root).toHaveTextContent('Engine ledger access is denied');
    expect(root).not.toHaveTextContent(/cache cleared/i);
    expect(root).not.toHaveTextContent('No cached example');
    expect(root).not.toHaveTextContent('Denied ·');
    expect(root).not.toHaveTextContent('Example phone');
    expect(root).not.toHaveTextContent('Example account');
    expect(root).not.toHaveTextContent('Example digest');
    expect(screen.queryByTestId('g12-phone-frame')).toBeNull();
    expect(root.querySelectorAll('[data-testid^="g12-state-"]')).toHaveLength(0);
  });

  it('falls back safely to unavailable for unexpected readState input', () => {
    for (const bad of ['live', 'cached', 'checking', 'idle', 'garbage', '', 'Denied', 'local ']) {
      const { unmount } = render(<G12PhoneApprovalExample readState={bad as never} />);
      const root = screen.getByTestId('g12-phone-approval');
      expect(root).toHaveAttribute('data-read-state', 'unavailable');
      expect(within(root).getByTestId('g12-state')).toHaveAttribute('data-state', 'unavailable');
      expect(root).toHaveTextContent('Unavailable · No phone approval read path');
      expect(within(root).getByTestId('g12-provenance')).toHaveTextContent(
        'Simulated example · unavailable',
      );
      expect(root).not.toHaveTextContent('Example phone');
      expect(root).not.toHaveTextContent('Example account');
      expect(root).not.toHaveTextContent('Example digest');
      expect(root.querySelectorAll('[data-testid^="g12-state-"]')).toHaveLength(0);
      unmount();
    }
  });

  it('treats absent prop and absent URL param as the labelled local example but invalid URL overrides as unavailable', () => {
    render(<G12PhoneApprovalExample />);
    expect(screen.getByTestId('g12-phone-approval')).toHaveAttribute('data-read-state', 'local');
    fireEvent.click(screen.getByTestId('g12-show'));
    expect(screen.getByTestId('g12-phone-frame')).toBeInTheDocument();
    cleanup();

    for (const bad of ['', 'garbage', 'Denied', 'live', 'local ']) {
      window.history.replaceState({}, '', `/?readState=${encodeURIComponent(bad)}`);
      const fetchSpy = vi.fn();
      vi.stubGlobal('fetch', fetchSpy);
      const { unmount } = render(<G12PhoneApprovalExample />);
      const root = screen.getByTestId('g12-phone-approval');
      expect(root).toHaveAttribute('data-read-state', 'unavailable');
      expect(within(root).getByTestId('g12-state')).toHaveAttribute('data-state', 'unavailable');
      expect(root).not.toHaveTextContent('Example phone');
      expect(screen.queryByTestId('g12-phone-frame')).toBeNull();
      for (const button of within(root).getAllByRole('button')) {
        expect(button).toHaveAttribute('aria-disabled', 'true');
        fireEvent.click(button);
        expect(button).toHaveAttribute('aria-disabled', 'true');
      }
      expect(fetchSpy).not.toHaveBeenCalled();
      unmount();
      vi.unstubAllGlobals();
    }
  });

  it('honours valid URL overrides and keeps ledger denial precedence', () => {
    for (const valid of ['local', 'denied', 'empty', 'unavailable'] as const) {
      window.history.replaceState({}, '', `/?readState=${valid}`);
      const { unmount } = render(<G12PhoneApprovalExample />);
      expect(screen.getByTestId('g12-phone-approval')).toHaveAttribute('data-read-state', valid);
      unmount();
    }

    window.history.replaceState({}, '', '/?readState=garbage');
    const { rerender } = render(<G12PhoneApprovalExample ledgerDenied readState="local" />);
    expect(screen.getByTestId('g12-phone-approval')).toHaveAttribute('data-read-state', 'unavailable');
    expect(screen.getByTestId('g12-phone-approval')).toHaveTextContent(
      'Unavailable · Example withheld by ledger state',
    );
    expect(screen.queryByTestId('g12-phone-frame')).toBeNull();
    rerender(<G12PhoneApprovalExample ledgerDenied readState={'' as never} />);
    expect(screen.getByTestId('g12-phone-approval')).toHaveAttribute('data-read-state', 'unavailable');
    expect(screen.getByTestId('g12-phone-approval')).toHaveTextContent(
      'Unavailable · Example withheld by ledger state',
    );
    rerender(<G12PhoneApprovalExample ledgerDenied readState="denied" />);
    expect(screen.getByTestId('g12-phone-approval')).not.toHaveTextContent('Denied · Example withheld');
    expect(screen.getByTestId('g12-phone-approval')).toHaveTextContent('Example withheld by ledger state');
  });

  it('makes every security-sensitive control keyboard-focusable with an accessible reason', async () => {
    const user = userEvent.setup();
    render(<G12PhoneApprovalExample />);
    fireEvent.click(screen.getByTestId('g12-show'));
    const root = screen.getByTestId('g12-phone-approval');
    const toggle = within(root).getByTestId('g12-show');
    const buttons = within(root).getAllByRole('button').filter((button) => button !== toggle);
    expect(buttons.length).toBeGreaterThanOrEqual(6);
    for (const button of buttons) {
      expect(button).toHaveAttribute('aria-disabled', 'true');
      expect(button).not.toHaveAttribute('disabled');
      expect(button).toHaveAttribute('type', 'button');
      expect(button.getAttribute('onclick')).toBeNull();
      const reasonId = button.getAttribute('aria-describedby');
      expect(reasonId).toBeTruthy();
      const reason = root.querySelector(`#${reasonId}`);
      expect(reason?.textContent ?? '').toMatch(/Disabled|Requires owner approval/);
    }
    toggle.focus();
    expect(toggle).toHaveFocus();
    for (const button of buttons) {
      await user.tab();
      expect(button).toHaveFocus();
    }
  });

  it('does nothing on click, Enter, Space or synthesized events', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const listRuns = vi.fn(async () => ({}));
    const listWorkspaces = vi.fn(async () => ({}));
    setBridge(listRuns);
    const openSpy = vi.spyOn(window, 'open');
    const pushSpy = vi.spyOn(window.history, 'pushState');
    render(<G12PhoneApprovalExample />);
    fireEvent.click(screen.getByTestId('g12-show'));
    const root = screen.getByTestId('g12-phone-approval');
    const toggle = within(root).getByTestId('g12-show');
    const before = root.textContent;
    const beforeUrl = window.location.href;
    for (const button of within(root).getAllByRole('button').filter((b) => b !== toggle)) {
      fireEvent.click(button);
      fireEvent.keyDown(button, { key: 'Enter' });
      fireEvent.keyUp(button, { key: 'Enter' });
      fireEvent.keyDown(button, { key: ' ' });
      fireEvent.keyUp(button, { key: ' ' });
      button.click();
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      button.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );
    }
    expect(root.textContent).toBe(before);
    expect(window.location.href).toBe(beforeUrl);
    expect(root.querySelector('form')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(listRuns).not.toHaveBeenCalled();
    expect(listWorkspaces).not.toHaveBeenCalled();
    expect(openSpy).not.toHaveBeenCalled();
    expect(pushSpy).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
  });

  it('keeps example controls focusable without roving tabindex and preserves Engine tab keyboard navigation', async () => {
    const { listRuns } = renderApproval();
    await screen.findByTestId('g03-run-run-a');

    const tab = screen.getByTestId('engine-tab-approval');
    expect(tab).toHaveAttribute('role', 'tab');
    expect(tab).toHaveAttribute('aria-selected', 'true');
    expect(tab).toHaveAttribute('tabindex', '0');

    fireEvent.click(screen.getByTestId('g12-show'));
    const root = screen.getByTestId('g12-phone-approval');
    const toggle = within(root).getByTestId('g12-show');
    const buttons = within(root).getAllByRole('button').filter((button) => button !== toggle);
    expect(buttons.length).toBeGreaterThanOrEqual(6);
    for (const button of buttons) {
      expect(button).toHaveAttribute('aria-disabled', 'true');
      button.focus();
      expect(button).toHaveFocus();
    }
    expect(root.querySelector('[tabindex="0"]')).toBeNull();
    expect(root.querySelector('[role="tab"]')).toBeNull();

    tab.focus();
    fireEvent.keyDown(tab, { key: 'ArrowLeft' });
    expect(screen.getByTestId('engine-tab-pipelines')).toHaveFocus();
    expect(listRuns).toHaveBeenCalledTimes(1);
  });
});
