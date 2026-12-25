import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pressAction } from '../../../actions/namedActions';
import { AppRoutes } from '../../../App';

function renderOverview() {
  return render(
    <MemoryRouter initialEntries={['/engine/overview']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

function renderDashboard() {
  const view = renderOverview();
  fireEvent.click(screen.getByTestId('overview-view-dashboard'));
  return view;
}

/** The titles of the panels, without the counts after the dot. */
const panels = () => screen.getAllByRole('heading', { level: 2 }).map((title) => title.textContent!.split(' · ')[0]);
const order = () => screen.getAllByTestId(/^g02-alert-row-/).map((row) => row.dataset.testid!.slice(-2));

describe('G02 task-first Engine overview', () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('defaults to the task-first layout with the ranked needs, then what is only wrong, and only enabled actions', () => {
    renderOverview();

    expect(screen.getByRole('heading', { name: 'Overview' })).toBeInTheDocument();
    expect(screen.getByTestId('g02-provenance')).toHaveTextContent('Example data');
    const rows = screen.getAllByTestId(/^g02-alert-row-/);
    expect(rows).toHaveLength(6);
    // The decisions by how much other work each one holds up, not by age; then the rest in the same way.
    expect(order()).toEqual(['01', '03', '08', '05', '02', '04']);
    expect(rows[2]).toHaveTextContent('Smooth the slow-speed torque falloff');
    expect(rows[0]!.closest('li')).toHaveTextContent('3');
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

    // The screen's question on the left and the right of the hero, the last hour under it.
    for (const name of ['Since you left', 'Limits', 'Runs and tools', 'Needs you', 'Running', 'Runs, the last 60 minutes']) {
      expect(panels()).toContain(name);
    }
    // The lists behind it are one press away, in Dashboard.
    expect(panels()).not.toContain('GitHub');
    fireEvent.click(screen.getByTestId('overview-view-dashboard'));
    for (const name of ['GitHub', 'Tokens per day', 'Ask Veta', 'Fleet health', 'Step log']) expect(panels()).toContain(name);
    expect(screen.getByTestId('overview-running-flow')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('flow-graph')).toBeInTheDocument();
    expect(screen.getAllByTestId(/^ask-(needs|ready|budget|checks)$/)).toHaveLength(4);
  });

  it('shows the plan and Ask Veta on the first view of an ultrawide window', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('2400px'),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
    }));
    renderOverview();
    expect(screen.getByTestId('flow-graph')).toBeInTheDocument();
    expect(panels()).toContain('Ask Veta');
  });

  it('moves selection with arrow keys, opens the inspector with Enter, and closes it on Escape', () => {
    renderOverview();
    const row1 = screen.getByTestId('g02-alert-row-01');
    row1.focus();

    fireEvent.keyDown(row1, { key: 'ArrowDown' });
    const row2 = screen.getByTestId('g02-alert-row-03');
    expect(row2).toHaveFocus();
    expect(row2).toHaveAttribute('aria-current', 'true');
    expect(row1).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(row2, { key: 'Enter' });
    expect(screen.getByTestId('g02-alert-detail')).toHaveTextContent('#41 Engine worker core');
    expect(screen.getByTestId('g02-alert-detail')).toHaveTextContent('Holds upVerifier: independent check');
    expect(screen.queryByTestId('g02-approve-step')).toBeNull();
    expect(row2).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('g02-alert-detail')).toBeNull();
    expect(row2).toHaveFocus();
    expect(document.getElementById('panel-overview')).toHaveClass('is-active');
  });

  it('says one number for what needs the owner', () => {
    renderOverview();
    expect(screen.getByRole('heading', { level: 2, name: 'Needs you · 3' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'To look at · 3' })).toBeInTheDocument();
    // Of the three, two are about a tool, and the hero names the same two.
    expect(screen.getByTestId('hero-tools-attention')).toHaveTextContent('Needs you2');
    expect(screen.getByTestId('hero-tools-failed')).toHaveTextContent('Failed1');
    expect(screen.getByTestId('engine-reactor')).toHaveTextContent('Claude and Hermes need you');
    expect(screen.getByTestId('engine-reactor')).toHaveTextContent('2 of the running wait for you');
    // Broken but safe is amber, not red.
    expect(screen.getByTestId('g02-alert-state-02')).toHaveTextContent('◆');
  });

  it('opens the approval of built work on its own task', () => {
    renderOverview();
    fireEvent.click(screen.getByTestId('g02-alert-action-08'));
    const approval = document.getElementById('panel-approval')!;
    expect(approval).toHaveClass('is-active');
    expect(approval).toHaveTextContent('Smooth the slow-speed torque falloff');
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
    fireEvent.click(screen.getByTestId('g02-alert-action-05'));
    expect(document.getElementById('panel-orbital')).toHaveClass('is-active');
  });

  it('opens pull request details from GitHub', () => {
    renderDashboard();
    expect(screen.getByText('Commits per day · Sample year')).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: /types pass/ }).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByTestId('overview-pull-41'));
    expect(screen.getByTestId('pull-detail')).toHaveTextContent('Engine worker core');
    expect(screen.getByTestId('pull-merge')).toBeDisabled();
  });

  it('opens the approval alert on its pull request', () => {
    renderOverview();
    fireEvent.click(screen.getByTestId('g02-alert-action-03'));
    expect(document.getElementById('panel-approval')).toHaveClass('is-active');
  });

  it('filters every panel by one tool, and lets it go on Escape', () => {
    renderOverview();
    expect(screen.getByTestId('hero-runs-running')).toHaveTextContent('2');
    fireEvent.click(screen.getByTestId('hero-tool-codex'));

    expect(screen.getByTestId('g02-task-first')).toHaveAttribute('data-tool', 'codex');
    expect(screen.getByTestId('hero-tool-codex')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('fleet-card-codex')).toHaveAttribute('aria-pressed', 'true');
    expect(order()).toEqual(['04']);
    expect(screen.getByTestId('hero-runs-running').querySelector('.sr-only')).toHaveTextContent(/^0$/);
    expect(screen.getByTestId('overview-running')).toHaveTextContent('Nothing runs');
    // Every tool stays there to be picked next.
    expect(screen.getAllByTestId(/^hero-tool-/)).toHaveLength(8);

    // The detail lies on top, so Escape closes it before it lets the filter go.
    fireEvent.click(screen.getByTestId('g02-alert-row-04'));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('g02-alert-detail')).toBeNull();
    expect(screen.getByTestId('g02-task-first')).toHaveAttribute('data-tool', 'codex');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByTestId('g02-task-first')).not.toHaveAttribute('data-tool');
    expect(order()).toHaveLength(6);
    expect(document.getElementById('panel-overview')).toHaveClass('is-active');
  });

  it('does the same by name: filter, clear, open an alert, open a run', () => {
    renderOverview();
    act(() => void pressAction('overview.filterTool', 'codex'));
    expect(order()).toEqual(['04']);
    act(() => void pressAction('overview.clearFilter'));
    expect(order()).toHaveLength(6);

    // An alert that the filter hides lets the filter go.
    act(() => void pressAction('overview.filterTool', 'codex'));
    act(() => void pressAction('overview.openNeed', '01'));
    expect(screen.getByTestId('g02-alert-detail')).toHaveTextContent('Plan step 2 awaits approval');
    expect(order()).toHaveLength(6);

    expect(pressAction('overview.filterTool', 'nothing')).toEqual({ ok: false, reason: 'There is no such tool' });
    expect(pressAction('overview.openNeed', '99')).toEqual({ ok: false, reason: 'There is no such alert' });
    expect(pressAction('overview.openRun', 'nothing')).toEqual({ ok: false, reason: 'There is no such task' });

    act(() => void pressAction('overview.openRun', 'demo-t06'));
    expect(document.getElementById('panel-pipelines')).toHaveClass('is-active');
  });

  it('switches the plan between Flow and Tasks and picks a flow node', () => {
    renderDashboard();
    fireEvent.click(screen.getByTestId('flow-node-P-05'));
    expect(screen.getByText('P-05 · Define export contract')).toBeInTheDocument();
    expect(screen.getByText(/0\/2 pass conditions met/)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('overview-running-tasks'));
    expect(screen.queryByTestId('flow-graph')).toBeNull();
    expect(screen.getByText('P-01 · Lock goal and scope')).toBeInTheDocument();
  });

  it('answers the Ask Veta presets from on-screen data and names the source', () => {
    renderDashboard();
    expect(screen.getByTestId('ask-answer')).toHaveTextContent('Plan step 2 awaits approval');
    expect(screen.getByTestId('ask-source')).toHaveTextContent('Source: Needs you');

    fireEvent.click(screen.getByTestId('ask-checks'));
    expect(screen.getByTestId('ask-answer')).toHaveTextContent('#42');
    expect(screen.getByTestId('ask-answer')).toHaveTextContent('lint');
    expect(screen.getByTestId('ask-source')).toHaveTextContent('Source: GitHub');

    fireEvent.click(screen.getByTestId('ask-budget'));
    expect(screen.getByTestId('ask-answer')).toHaveTextContent('Engineer: worker core');
    expect(screen.getByTestId('ask-source')).toHaveTextContent('Source: Running · example tasks');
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
