import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { AppRoutes } from '../../../App';

function renderOverview() {
  return render(
    <MemoryRouter initialEntries={['/engine/overview']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('G02 task-first Engine overview', () => {
  afterEach(() => {
    cleanup();
  });

  it('defaults to the task-first overview with six example alerts and honest disabled actions', () => {
    renderOverview();

    expect(screen.getByRole('heading', { name: 'Start from a task' })).toBeInTheDocument();
    expect(screen.getByTestId('g02-provenance')).toHaveTextContent('Example data');
    expect(screen.getAllByTestId(/^g02-alert-row-/)).toHaveLength(6);
    expect(screen.getByTestId('g02-alert-row-01')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByTestId('g02-alert-row-01')).toHaveTextContent('Plan step 2 awaits approval');
    expect(screen.getByTestId('g02-alert-row-01')).toHaveTextContent('Needs approval');
    expect(screen.getByTestId('g02-alert-action-01')).toHaveTextContent('Open Plan');

    // Example data is never presented as a live read.
    expect(screen.queryByText(/Live · as of/)).toBeNull();
    expect(screen.getByText(/Status comes only from a probed read/)).toBeInTheDocument();

    // Unsupported actions stay visible with a plain-text reason.
    expect(screen.getByTestId('g02-new-task')).toBeDisabled();
    expect(screen.getByTestId('g02-grooming')).toBeDisabled();
    expect(screen.getByText(/no task creation or grooming transport/i)).toBeInTheDocument();
    expect(screen.getByTestId('g02-alert-action-06')).toBeDisabled();
    expect(screen.getByTestId('g02-dispatch-reason')).toHaveTextContent(
      'Disabled · no live dispatch target.',
    );
  });

  it('moves selection with arrow keys, opens the inspector with Enter, and closes it on Escape', () => {
    renderOverview();
    const row1 = screen.getByTestId('g02-alert-row-01');
    row1.focus();

    fireEvent.keyDown(row1, { key: 'ArrowDown' });
    const row2 = screen.getByTestId('g02-alert-row-02');
    expect(row2).toHaveFocus();
    expect(row2).toHaveAttribute('aria-current', 'true');
    expect(row1).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(row2, { key: 'Enter' });
    expect(screen.getByTestId('g02-alert-detail')).toHaveTextContent('History read failed');
    expect(screen.getByTestId('g02-alert-detail')).toHaveTextContent('Error');
    expect(screen.getByTestId('g02-approve-step')).toBeDisabled();
    expect(row2).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('g02-alert-detail')).toBeNull();
    expect(row2).toHaveFocus();
    expect(document.getElementById('panel-overview')).toHaveClass('is-active');
  });

  it('uses existing Engine routes for supported alert actions', () => {
    renderOverview();
    fireEvent.click(screen.getByTestId('g02-alert-action-01'));
    expect(document.getElementById('panel-plan')).toHaveClass('is-active');
  });

  it('navigates from System and Map alerts to their existing Engine tabs', () => {
    renderOverview();
    fireEvent.click(screen.getByTestId('g02-alert-action-02'));
    expect(document.getElementById('panel-system')).toHaveClass('is-active');

    cleanup();
    renderOverview();
    fireEvent.click(screen.getByTestId('g02-alert-action-03'));
    expect(document.getElementById('panel-orbital')).toHaveClass('is-active');
  });

  it('keeps bridge and ledger status visible on the default task-first view', async () => {
    renderOverview();

    const pill = document.getElementById('overview-bridge-pill');
    expect(pill).not.toBeNull();
    expect(pill).toHaveAttribute('role', 'status');
    expect(pill).toHaveAttribute('aria-live', 'polite');
    expect(pill).toHaveTextContent('Control Plane · Status unknown');

    const ledger = screen.getByTestId('engine-ledger-panel');
    await waitFor(() => expect(ledger).toHaveAttribute('data-ledger-state', 'unavailable'));
    expect(screen.getByTestId('ledger-state')).toHaveTextContent(
      'Unavailable · Engine ledger could not be read',
    );
  });

  it('keeps the existing dashboard reachable without degrading it', () => {
    renderOverview();
    fireEvent.click(screen.getByTestId('overview-view-dashboard'));
    expect(document.getElementById('overview-workstreams')).toBeInTheDocument();
    expect(document.getElementById('overview-status-queue')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('overview-view-task-first'));
    expect(screen.getByRole('heading', { name: 'Start from a task' })).toBeInTheDocument();
  });
});
