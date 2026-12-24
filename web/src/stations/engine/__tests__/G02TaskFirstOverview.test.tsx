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

  it('defaults to the task-first layout with five ranked alerts and only enabled actions', () => {
    renderOverview();

    expect(screen.getByRole('heading', { name: 'Overview' })).toBeInTheDocument();
    expect(screen.getByTestId('g02-provenance')).toHaveTextContent('Example data');
    const rows = screen.getAllByTestId(/^g02-alert-row-/);
    expect(rows).toHaveLength(5);
    expect(rows[0]).toHaveAttribute('data-testid', 'g02-alert-row-01');
    expect(rows[1]).toHaveAttribute('data-testid', 'g02-alert-row-02');
    expect(screen.getByTestId('g02-alert-row-01')).toHaveAttribute('aria-current', 'true');
    expect(screen.getByTestId('g02-alert-row-01')).toHaveTextContent('Plan step 2 awaits approval');
    expect(screen.getByTestId('g02-alert-state-01')).toHaveTextContent('Needs approval');
    expect(screen.getByTestId('g02-alert-action-01')).toHaveTextContent('Open Plan');

    // Example data is never presented as a live read.
    expect(screen.queryByText(/Live · as of/)).toBeNull();
    expect(screen.getByText(/Status comes only from a probed read/)).toBeInTheDocument();

    // Every action works; the removed disabled action and explanation text are gone.
    for (const button of screen.getAllByTestId(/^g02-alert-action-/)) {
      expect(button).toBeEnabled();
    }
    expect(screen.queryByTestId('g02-alert-action-06')).toBeNull();
    expect(screen.queryByText(/Disabled · no live dispatch target/)).toBeNull();
    expect(screen.queryByText('Pipelines in progress')).toBeNull();
    expect(screen.queryByText('Step log')).toBeNull();
    expect(screen.queryByTestId('overview-signal')).toBeNull();

    // Left: Needs you over Fleet health. Middle: GitHub | Tokens over the Earth. Right: Running now over Ask Veta.
    expect(screen.getByRole('heading', { name: 'Needs you' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Fleet health' })).toBeInTheDocument();
    expect(screen.getByTestId('overview-center-github')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('overview-center-tokens')).toHaveTextContent('Tokens');
    expect(screen.getByRole('heading', { name: 'Running now' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Ask Veta' })).toBeInTheDocument();
    expect(screen.getByTestId('overview-running-flow')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('flow-graph')).toBeInTheDocument();
    expect(screen.getAllByTestId(/^ask-(needs|ready|budget|checks)$/)).toHaveLength(4);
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
    expect(screen.queryByTestId('g02-approve-step')).toBeNull();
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

  it('switches GitHub to Tokens and opens pull request details', () => {
    renderOverview();
    expect(screen.getByText('Commits per day · Sample year')).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: /types pass/ }).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByTestId('overview-pull-41'));
    expect(screen.getByTestId('overview-pull-detail')).toHaveTextContent('#41 Engine worker core');
    expect(screen.getByTestId('overview-pull-detail')).toHaveTextContent('Open in Approval');
    fireEvent.click(screen.getByTestId('overview-pull-open'));
    expect(document.getElementById('panel-approval')).toHaveClass('is-active');
  });

  it('switches the middle panel to the token heatmap', () => {
    renderOverview();
    fireEvent.click(screen.getByTestId('overview-center-tokens'));
    expect(screen.getByRole('heading', { name: 'Tokens per day' })).toBeInTheDocument();
    expect(screen.getByTestId('overview-center-tokens')).toHaveAttribute('aria-selected', 'true');
  });

  it('switches Running now between Flow and Tasks and picks a flow node', () => {
    renderOverview();
    fireEvent.click(screen.getByTestId('flow-node-P-05'));
    expect(screen.getByText('P-05 · Define export contract')).toBeInTheDocument();
    expect(screen.getByText(/0\/2 pass conditions met/)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('overview-running-tasks'));
    expect(screen.queryByTestId('flow-graph')).toBeNull();
    expect(screen.getByText('P-01 · Lock goal and scope')).toBeInTheDocument();
  });

  it('answers the Ask Veta presets from on-screen data and names the source', () => {
    renderOverview();
    expect(screen.getByTestId('ask-answer')).toHaveTextContent('Plan step 2 awaits approval');
    expect(screen.getByTestId('ask-source')).toHaveTextContent('Source: Needs you');

    fireEvent.click(screen.getByTestId('ask-checks'));
    expect(screen.getByTestId('ask-answer')).toHaveTextContent('#42');
    expect(screen.getByTestId('ask-answer')).toHaveTextContent('lint');
    expect(screen.getByTestId('ask-source')).toHaveTextContent('Source: GitHub');

    fireEvent.click(screen.getByTestId('ask-budget'));
    expect(screen.getByTestId('ask-answer')).toHaveTextContent('Engineer: worker core');
    expect(screen.getByTestId('ask-source')).toHaveTextContent('Source: Running now');
  });

  it('keeps bridge and ledger status visible on the default task-first view', async () => {
    renderOverview();

    const pill = document.getElementById('overview-bridge-pill');
    expect(pill).not.toBeNull();
    expect(pill).toHaveAttribute('role', 'status');
    expect(pill).toHaveAttribute('aria-live', 'polite');
    expect(pill).toHaveTextContent('Control Plane · Status unknown');

    await waitFor(() =>
      expect(screen.getByTestId('status-ledger')).toHaveAttribute('data-ledger-state', 'unavailable'),
    );
  });

  it('keeps the existing dashboard reachable without degrading it', () => {
    renderOverview();
    fireEvent.click(screen.getByTestId('overview-view-dashboard'));
    expect(document.getElementById('overview-workstreams')).toBeInTheDocument();
    expect(document.getElementById('overview-status-queue')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('overview-view-task-first'));
    expect(screen.getByRole('heading', { name: 'Overview' })).toBeInTheDocument();
  });
});
