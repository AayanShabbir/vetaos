import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { listActions, pressAction } from '../../../actions/namedActions';
import { AppRoutes } from '../../../App';
import { PLAN_SAMPLE, planFixture, type PlanDataset, type PlanTask } from '../../../data/enginePlan';

function renderPlan() {
  return render(
    <MemoryRouter initialEntries={['/engine/plan']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

const planWith = (tasks: PlanTask[]): PlanDataset => ({ ...PLAN_SAMPLE, tasks });

const taskRows = () => document.querySelectorAll('[data-testid^="plan-task-"]');

describe('Engine Plan', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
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

  it('answers when it finishes, as a range, under a SAMPLE badge', () => {
    renderPlan();
    const finish = screen.getByTestId('plan-finish');
    expect(finish).toHaveTextContent('Finishes in');
    expect(finish).toHaveTextContent('4 h 05 min');
    expect(finish).toHaveTextContent('once you start P-05');
    expect(finish).toHaveTextContent(/8 of 10 draws: .+ to .+/);
    const hero = finish.closest('section')!;
    expect(hero).toHaveAttribute('data-hero', 'true');
    for (const panel of screen.getByTestId('panel-plan').querySelectorAll(':scope > section'))
      expect(panel).toHaveAttribute('data-state', 'sample');
  });

  it('lights the critical path from the start to the finish', () => {
    renderPlan();
    expect(screen.getByTestId('plan-critical-path')).toHaveAttribute('data-path', 'P-05 P-06 P-08');
    expect(screen.getByTestId('flow-edge-P-05-P-06')).toHaveAttribute('data-critical', 'true');
    expect(screen.getByTestId('flow-edge-P-06-P-08')).toHaveAttribute('data-critical', 'true');
    expect(screen.getByTestId('flow-edge-P-05-P-07')).toHaveAttribute('data-critical', 'false');
    const left = (id: string) => parseFloat(screen.getByTestId(`flow-node-${id}`).style.left);
    expect(left('P-04')).toBeLessThan(left('P-05'));
    expect(left('P-06')).toBe(left('P-07'));
    expect(left('P-06')).toBeLessThan(left('P-08'));
  });

  it('shows what blocks a step on hover and on keyboard focus, and the whole plan without them', () => {
    renderPlan();
    const chain = screen.getByTestId('plan-chain');
    expect(chain).toHaveAttribute('data-target', 'finish');
    expect(chain).toHaveTextContent('P-05 waits for you');
    expect(chain).toHaveTextContent('P-08 after P-06 and P-07');
    expect(screen.queryByTestId('plan-chain-wire')).toBeNull();

    fireEvent.pointerEnter(screen.getByTestId('flow-node-P-07'));
    expect(chain).toHaveTextContent('What blocks P-07');
    expect(chain).toHaveTextContent('P-07 after P-05');
    expect(chain).not.toHaveTextContent('P-08');
    expect(screen.getByTestId('plan-chain-wire')).toBeInTheDocument();
    expect(screen.getByTestId('flow-node-P-08')).toHaveAttribute('data-dim', 'true');
    expect(screen.getByTestId('flow-node-P-05')).not.toHaveAttribute('data-dim');
    fireEvent.pointerLeave(screen.getByTestId('flow-node-P-07'));
    expect(chain).toHaveAttribute('data-target', 'finish');

    act(() => screen.getByTestId('flow-node-P-01').focus());
    expect(chain).toHaveTextContent('Nothing. It is done.');
  });

  it('fills one mark for each pass condition that is proven', () => {
    renderPlan();
    const rows = within(screen.getByRole('group', { name: 'Pass conditions by role' })).getAllByText(/^(Proven|Open):/);
    expect(rows.filter((row) => row.textContent!.startsWith('Proven'))).toHaveLength(4);
    expect(rows).toHaveLength(10);
    expect(screen.getByText('4 of 10 proven')).toBeInTheDocument();
  });

  it('shows the first blocker again by name, and says why it cannot when it is shown', () => {
    renderPlan();
    expect(listActions()).toContain('plan.showStep');
    expect(pressAction('plan.showStep', 'P-05')).toEqual({ ok: false, reason: 'P-05 is already shown' });
    expect(pressAction('plan.showStep', 'P-99')).toEqual({ ok: false, reason: 'P-99 is not in this plan' });
    expect(screen.queryByRole('button', { name: 'Show P-05' })).toBeNull();
    fireEvent.click(screen.getByTestId('flow-node-P-08'));
    expect(screen.getByRole('heading', { name: 'Check bundle contents' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show P-05' }));
    expect(screen.getByRole('heading', { name: 'Define export contract' })).toBeInTheDocument();
  });

  it('keeps the graph and says not known when a step has no past runs', () => {
    const extra = { ...PLAN_SAMPLE.tasks[7]!, id: 'P-09', title: 'Ship it', dependsOn: ['P-08'], acceptance: [], checks: [] };
    vi.spyOn(planFixture, 'getPlan').mockReturnValue(planWith([...PLAN_SAMPLE.tasks, extra]));
    renderPlan();
    expect(screen.getByTestId('plan-finish')).toHaveTextContent('not known');
    expect(screen.getByTestId('plan-finish').closest('section')).toHaveAttribute('data-state', 'unknown');
    expect(screen.getAllByText('No past runs to measure P-09 by.').length).toBeGreaterThan(0);
    expect(screen.queryByTestId('plan-critical-path')).toBeNull();
    expect(screen.getByTestId('flow-node-P-09')).toHaveAccessibleName(/How long it takes is not known/);
  });

  it('says a plan with a loop cannot finish, and one that is done is finished', () => {
    const loop = planWith(
      PLAN_SAMPLE.tasks.map((task) => (task.id === 'P-06' ? { ...task, dependsOn: ['P-05', 'P-08'] } : task)),
    );
    const spy = vi.spyOn(planFixture, 'getPlan').mockReturnValue(loop);
    renderPlan();
    expect(screen.getByTestId('plan-finish')).toHaveTextContent('This plan cannot finish');
    expect(screen.getByTestId('plan-finish')).toHaveTextContent('P-06 and P-08 wait for each other');
    cleanup();

    spy.mockReturnValue(planWith(PLAN_SAMPLE.tasks.map((task) => ({ ...task, status: 'complete' as const }))));
    renderPlan();
    expect(screen.getByTestId('plan-finish')).toHaveTextContent('8 of 8 steps done');
    expect(document.querySelectorAll('[data-testid^="flow-node-"]')).toHaveLength(8);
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
