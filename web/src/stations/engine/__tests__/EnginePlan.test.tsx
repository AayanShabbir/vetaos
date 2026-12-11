import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

describe('Engine Plan', () => {
  afterEach(() => {
    cleanup();
  });

  it('registers the Plan tab and renders the plan columns', () => {
    renderPlan();
    expect(document.getElementById('panel-plan')).toHaveClass('is-active');
    expect(screen.getByTestId('engine-tab-plan')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Export diagnostics' })).toBeInTheDocument();
    expect(document.querySelectorAll('[data-testid^="plan-task-"]')).toHaveLength(4);
    expect(document.querySelectorAll('[data-testid^="plan-node-"]')).toHaveLength(4);
    expect(screen.getByRole('heading', { name: 'Define export contract' })).toBeInTheDocument();
  });

  it('shows the Sample marker once', () => {
    renderPlan();
    expect(screen.getAllByText('Sample')).toHaveLength(1);
  });

  it('filters the task view by role and opens that role task', () => {
    renderPlan();
    fireEvent.click(screen.getByTestId('plan-role-engineer'));
    expect(screen.getByTestId('plan-task-P-03')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('heading', { name: 'Build export action' })).toBeInTheDocument();
    expect(screen.getByText('4 tasks · 1 for Engineer')).toBeInTheDocument();
  });

  it('switches to research and review dispatch', () => {
    renderPlan();
    fireEvent.click(screen.getByTestId('plan-view-research'));
    expect(screen.getAllByText('What belongs in the bundle?').length).toBeGreaterThan(0);
    expect(screen.getByText('Make the bundle contents reviewable')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('plan-view-review'));
    expect(screen.getByText('Not yet dispatched')).toBeInTheDocument();
    expect(screen.getByTestId('plan-approve-dispatch')).toBeEnabled();
    expect(screen.queryByTestId('plan-open-review')).toBeNull();
  });

  it('keeps dispatch reserved: only a ready task can be approved', () => {
    renderPlan();
    fireEvent.click(screen.getByTestId('plan-view-review'));
    fireEvent.click(screen.getByTestId('plan-role-engineer'));
    expect(screen.getByTestId('plan-approve-dispatch')).toBeDisabled();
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
    }
  });
});
