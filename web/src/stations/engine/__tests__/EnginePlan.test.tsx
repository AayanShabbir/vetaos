import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { PLAN_SAMPLE, planFixture } from '../../../data/enginePlan';

function renderPlan() {
  return render(
    <MemoryRouter initialEntries={['/engine/plan']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

const taskRows = () => document.querySelectorAll('[data-testid^="plan-task-"]');

describe('Engine Plan', () => {
  afterEach(() => {
    cleanup();
  });

  it('registers the Plan tab and renders role groups, the flow graph and the inspector', () => {
    renderPlan();
    expect(document.getElementById('panel-plan')).toHaveClass('is-active');
    expect(screen.getByTestId('engine-tab-plan')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Plan' })).toBeInTheDocument();
    expect(document.querySelectorAll('[data-testid^="plan-role-"]')).toHaveLength(4);
    expect(taskRows()).toHaveLength(8);
    expect(screen.getByTestId('flow-graph')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-testid^="flow-node-"]')).toHaveLength(8);
    const edgeCount = PLAN_SAMPLE.tasks.reduce((sum, task) => sum + task.dependsOn.length, 0);
    expect(screen.getAllByTestId(/^flow-edge-/)).toHaveLength(edgeCount);
    expect(screen.getByRole('heading', { name: 'Define export contract' })).toBeInTheDocument();
  });

  it('says Example data once', () => {
    renderPlan();
    expect(screen.getAllByText(/Example data/)).toHaveLength(1);
  });

  it('highlights the chosen role without disabling other tasks', () => {
    renderPlan();
    const engineer = screen.getByTestId('plan-role-engineer');
    fireEvent.click(engineer);
    expect(engineer).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('plan-task-P-06')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'Build export action' })).toBeInTheDocument();
    expect(taskRows()).toHaveLength(8);
    for (const row of taskRows()) expect(row).toBeEnabled();

    fireEvent.click(screen.getByTestId('plan-role-verifier'));
    expect(screen.getByTestId('plan-role-verifier')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('plan-task-P-06')).toBeEnabled();
    fireEvent.click(screen.getByTestId('plan-task-P-01'));
    expect(screen.getByTestId('plan-task-P-01')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('plan-role-architect')).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows pass conditions once and gives the architect scope and decisions', () => {
    renderPlan();
    fireEvent.click(screen.getByTestId('plan-task-P-05'));
    expect(screen.getAllByText('List each included file and its purpose.')).toHaveLength(1);
    expect(screen.getAllByText('Specify how sensitive values are excluded.')).toHaveLength(1);
    expect(screen.getByText('Write the manifest before any bundle file.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Architect' })).toBeInTheDocument();
    expect(screen.getByText('Exclude every field identified as sensitive.')).toBeInTheDocument();
  });

  it('gives researcher, engineer and verifier sections their own depth and names missing data', () => {
    renderPlan();
    fireEvent.click(screen.getByTestId('plan-task-P-03'));
    expect(screen.getByText(/What belongs in the bundle\?/)).toBeInTheDocument();
    expect(screen.getByText(/Make the bundle contents reviewable/)).toBeInTheDocument();
    expect(screen.getByText('Example project brief')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('plan-task-P-04'));
    expect(screen.getByText(/What should be excluded\?/)).toBeInTheDocument();
    expect(screen.getAllByText('No source yet').length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByTestId('plan-task-P-06'));
    expect(within(screen.getByTestId('plan-inspector')).getByText('Codex')).toBeInTheDocument();
    expect(screen.getByText('2 h · 40k tokens')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('plan-task-P-07'));
    expect(within(screen.getByTestId('plan-inspector')).getByText('Claude')).toBeInTheDocument();
    expect(screen.getAllByText('No source yet').length).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByTestId('plan-task-P-08'));
    expect(screen.getByText(/Every exported file is listed in the manifest\./)).toBeInTheDocument();
    expect(screen.getAllByText('No source yet').length).toBeGreaterThanOrEqual(2);
  });

  it('has no approve dispatch button or dead review view', () => {
    renderPlan();
    expect(screen.queryByTestId('plan-approve-dispatch')).toBeNull();
    expect(screen.queryByText(/Approve dispatch/i)).toBeNull();
    expect(screen.queryByTestId('plan-view-review')).toBeNull();
  });

  it('exposes a typed data source a GitHub backend can replace', () => {
    const plan = planFixture.getPlan();
    expect(plan).toBe(PLAN_SAMPLE);
    expect(plan.provenance).toBe('Sample');
    const ids = plan.tasks.flatMap((task) => task.acceptance.map((c) => c.id));
    expect(new Set(ids).size).toBe(ids.length);
    for (const task of plan.tasks) {
      for (const dep of task.dependsOn) {
        expect(plan.tasks.some((t) => t.id === dep)).toBe(true);
      }
      for (const questionId of task.questionIds ?? []) {
        expect(plan.questions.some((question) => question.id === questionId)).toBe(true);
      }
      const checkIds = (task.checks ?? []).map((check) => check.id);
      expect(new Set(checkIds).size).toBe(checkIds.length);
    }
  });
});
