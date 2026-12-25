import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { listActions, pressAction } from '../../../actions/namedActions';
import { AppRoutes } from '../../../App';
import { PLAN_SAMPLE, planFixture, type PlanDataset, type PlanTask } from '../../../data/enginePlan';
import { ForecastGraph } from '../plan/ForecastGraph';
import { forecastPlan } from '../plan/planForecast';
import { PAST_RUNS_SAMPLE } from '../plan/planRuns';
import { useMinute } from '../plan/useMinute';

function renderPlan() {
  return render(
    <MemoryRouter initialEntries={['/engine/plan']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

const planWith = (tasks: PlanTask[]): PlanDataset => ({ ...PLAN_SAMPLE, tasks });

/** The sample plan with some of its steps changed. */
const change = (changes: Record<string, Partial<PlanTask>>, extra: PlanTask[] = []) =>
  vi
    .spyOn(planFixture, 'getPlan')
    .mockReturnValue(planWith([...PLAN_SAMPLE.tasks.map((task) => ({ ...task, ...changes[task.id] })), ...extra]));

const taskRows = () => document.querySelectorAll('[data-testid^="plan-task-"]');

describe('Engine Plan', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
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

  it('marks only the loop red, not the step that waits for it', () => {
    change({ 'P-06': { dependsOn: ['P-05', 'P-07'] }, 'P-07': { dependsOn: ['P-05', 'P-06'] } });
    renderPlan();
    expect(screen.getByTestId('plan-finish')).toHaveTextContent('P-06 and P-07 wait for each other');
    expect(screen.getByTestId('plan-finish')).not.toHaveTextContent('P-08');
    expect(document.querySelectorAll('svg g[data-tone="fail"]')).toHaveLength(2);
    expect(screen.getByTestId('flow-edge-P-07-P-06').firstChild).toHaveAttribute('data-loop');
    expect(screen.getByTestId('flow-edge-P-06-P-08').firstChild).not.toHaveAttribute('data-loop');
    expect(screen.getByTestId('plan-chain')).toHaveTextContent('P-08 after P-06 and P-07');
  });

  it('draws a step that was done before what it depends on, and says so', () => {
    change({ 'P-01': { dependsOn: ['P-05'] } });
    renderPlan();
    expect(screen.getByTestId('flow-edge-P-05-P-01').querySelector('path')!.getAttribute('d')).toMatch(/^M\d/);
    fireEvent.pointerEnter(screen.getByTestId('flow-node-P-01'));
    expect(screen.getByTestId('plan-chain')).toHaveTextContent('P-05 should have ended first, and is still open.');
  });

  it('does not count pass conditions that are not there as 0 of 0', () => {
    change({ 'P-02': { acceptance: [] }, 'P-06': { acceptance: [] } });
    renderPlan();
    expect(screen.getByTestId('flow-node-P-06')).toHaveAccessibleName(/No pass conditions\./);
    expect(screen.getByTestId('flow-node-P-06')).toHaveTextContent('no pass conditions');
    fireEvent.click(screen.getByTestId('flow-node-P-06'));
    expect(screen.getByTestId('panel-plan')).not.toHaveTextContent(/0\/0|0 of 0/);
    cleanup();

    const tasks = PLAN_SAMPLE.tasks.map((task) => ({ ...task, acceptance: undefined }));
    render(
      <ForecastGraph
        tasks={tasks}
        forecast={forecastPlan(tasks, PAST_RUNS_SAMPLE)}
        selectedId={null}
        chain={null}
        onPick={() => {}}
        onPoint={() => {}}
        headline={null}
        reason={null}
        small={null}
      />,
    );
    expect(screen.getByTestId('flow-node-P-06')).toHaveAccessibleName(/Pass conditions not known\./);
    expect(screen.getByTestId('flow-node-P-06')).toHaveTextContent('conditions not known');
  });

  it('never leaves out what a step waits for', () => {
    change({ 'P-05': { status: 'waiting' }, 'P-06': { status: 'ready' } });
    renderPlan();
    const chain = screen.getByTestId('plan-chain');
    expect(chain).toHaveTextContent('P-05: nothing before it, not marked ready');
    // Ready is not enough while something before it is open.
    expect(chain).toHaveTextContent('P-06 and P-07 after P-05');
    expect(screen.getByTestId('flow-node-P-06')).toHaveTextContent('waits for P-05');
    expect(screen.getByTestId('plan-finish')).toHaveTextContent('from now');
  });

  it('never says a step waits for you while what it depends on is not in the plan', () => {
    change({ 'P-05': { dependsOn: ['MISSING'] } });
    renderPlan();
    expect(screen.getAllByText('P-05 waits for MISSING, and MISSING is not in this plan.').length).toBeGreaterThan(0);
    expect(screen.getByTestId('plan-chain')).toHaveTextContent('P-05: MISSING is not in the plan');
    expect(screen.getByTestId('flow-node-P-05')).toHaveTextContent('△ waits for MISSING (not in this plan)');
    expect(screen.getByTestId('plan-inspector')).toHaveTextContent('MISSING is not in this plan. Add it or take the link out.');
    expect(screen.getByTestId('panel-plan')).not.toHaveTextContent(/for you|Your approval|has to end first|not marked ready|Nothing before it/);
    // No amber gate and no diamond either: they mean that the owner is all that is missing.
    expect(document.querySelectorAll('svg [data-held="true"]')).toHaveLength(0);
    expect(screen.getByTestId('panel-plan')).not.toHaveTextContent('◆');
  });

  it('keeps a missing step apart from the open ones, and from the step that does wait for you', () => {
    change({ 'P-06': { status: 'ready', dependsOn: ['P-05', 'MISSING'] } });
    renderPlan();
    const chain = screen.getByTestId('plan-chain');
    expect(chain).toHaveTextContent('P-05 waits for you');
    expect(chain).toHaveTextContent('P-06 and P-07 after P-05');
    expect(chain).toHaveTextContent('P-06: MISSING is not in the plan');
    expect(document.querySelectorAll('svg [data-held="true"]')).toHaveLength(2);
    fireEvent.click(screen.getByTestId('flow-node-P-06'));
    expect(screen.getByTestId('plan-inspector')).toHaveTextContent('P-05 has to end first.');
    expect(screen.getByTestId('plan-inspector')).toHaveTextContent('MISSING is not in this plan');
  });

  it('names the pass condition that a finding added, and the steps on both sides', () => {
    renderPlan();
    fireEvent.click(screen.getByTestId('plan-task-P-03'));
    expect(
      screen.getByText('Adds a pass condition to P-05: List each included file and its purpose.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Pass conditions of P-05' })).toHaveTextContent('Added by finding F-01');
    fireEvent.click(screen.getByTestId('plan-task-P-05'));
    const panel = within(screen.getByTestId('plan-inspector'));
    expect(panel.getByText('P-06 · Build export action')).toBeInTheDocument();
    expect(panel.getByText('P-07 · Build review list')).toBeInTheDocument();
    expect(panel.getByText('P-03 · Compare bundle contents')).toBeInTheDocument();
  });

  it('shows every panel of an ultrawide window as a sample too', () => {
    vi.stubGlobal('matchMedia', (media: string) => ({
      media,
      matches: media.includes('2400px'),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    renderPlan();
    const panels = [...screen.getByTestId('panel-plan').querySelectorAll(':scope > section')];
    expect(panels).toHaveLength(5);
    expect(screen.getByRole('heading', { name: 'Past runs' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Plan record' })).toBeInTheDocument();
    for (const panel of panels) expect(panel).toHaveAttribute('data-state', 'sample');
  });

  it('says what is missing when the plan has no steps, without a zero', () => {
    vi.spyOn(planFixture, 'getPlan').mockReturnValue({ ...planWith([]), questions: [], findings: [], sources: [] });
    renderPlan();
    expect(screen.getByTestId('plan-finish')).toHaveTextContent('not known');
    expect(screen.getByTestId('plan-no-steps')).toHaveTextContent('Nothing to finish yet');
    expect(screen.getByText('Nothing to prove')).toBeInTheDocument();
    expect(screen.getByTestId('panel-plan')).not.toHaveTextContent(/0 of 0|Every step is done/);
  });

  it('keeps the critical path in a plan with ten open steps', () => {
    const extra = [9, 10, 11, 12, 13, 14].map((n) => ({
      ...PLAN_SAMPLE.tasks[6]!,
      id: `P-${String(n).padStart(2, '0')}`,
      dependsOn: ['P-08'],
    }));
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1151);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(460);
    const tasks = [...PLAN_SAMPLE.tasks, ...extra];
    const runs = { ...PAST_RUNS_SAMPLE, ...Object.fromEntries(extra.map((task) => [task.id, [1, 2]])) };
    render(
      <ForecastGraph
        tasks={tasks}
        forecast={forecastPlan(tasks, runs)}
        selectedId={null}
        chain={null}
        onPick={() => {}}
        onPoint={() => {}}
        headline={null}
        reason={null}
        small={<p>too small</p>}
      />,
    );
    expect(screen.queryByText('too small')).toBeNull();
    expect(screen.getByTestId('plan-critical-path')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-testid^="flow-node-"]')).toHaveLength(14);
  });

  it('moves its clock once a minute, and not while the tab is hidden', () => {
    vi.useFakeTimers({ now: new Date(2026, 0, 5, 9, 0, 30) });
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const { unmount } = renderHook(() => useMinute());
    expect(vi.getTimerCount()).toBe(1);
    hidden.mockReturnValue(true);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(vi.getTimerCount()).toBe(0);
    hidden.mockReturnValue(false);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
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
