import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { listActions, pressAction } from '../../../actions/namedActions';
import type { StationReadState } from '../../../components/StationReadout';
import { StationProvider } from '../../../shell/useStation';
import { FitnessStation } from '../FitnessStation';

const show = (readState?: StationReadState) =>
  render(
    <MemoryRouter initialEntries={['/fitness']}>
      <StationProvider>
        <FitnessStation readState={readState} />
      </StationProvider>
    </MemoryRouter>,
  );
const type = (field: string, value: string) =>
  fireEvent.change(screen.getByTestId(`fitness-${field}`), { target: { value } });
const press = (name: string, arg?: string) => {
  let result: ReturnType<typeof pressAction> | undefined;
  act(() => {
    result = pressAction(name, arg);
  });
  return result!;
};
const saved = () => JSON.parse(localStorage.getItem('vetaos.fitness.log') ?? '{"sets":[]}') as { sets: unknown[] };
const body = () => screen.getByTestId('fitness-map');

describe('Fitness: the body and the work behind it', () => {
  beforeEach(() => localStorage.clear());

  it('shows made-up numbers only under SAMPLE, with a slot for the hologram', () => {
    show();
    expect(within(body()).getByTestId('fitness-hero')).toBeInTheDocument();
    for (const id of ['map', 'muscle', 'bench']) {
      const panel = screen.getByTestId(`fitness-${id}`);
      expect(panel).toHaveTextContent('SAMPLE');
      expect(panel).not.toHaveTextContent('LIVE');
    }
  });

  it.each(['denied', 'empty'] as const)('shows no sample when the source is %s', (state) => {
    show(state);
    expect(body()).toHaveTextContent('UNKNOWN');
    expect(document.body).not.toHaveTextContent('SAMPLE');
    expect(press('fitness.log', 'sample')).toMatchObject({ ok: false });
  });

  it('opens the chosen region in the muscle panel, by pointer, arrow key and named action', () => {
    show();
    const muscle = () => screen.getByTestId('fitness-muscle');
    fireEvent.click(screen.getByTestId('fitness-region-chest_lower'));
    expect(muscle()).toHaveTextContent('Lower chest');
    fireEvent.keyDown(screen.getByTestId('fitness-region-chest_lower'), { key: 'ArrowDown' });
    expect(screen.getByTestId('fitness-region-biceps')).toHaveFocus();
    expect(muscle()).toHaveTextContent('Biceps');
    expect(press('fitness.region', 'lats')).toEqual({ ok: true });
    expect(muscle()).toHaveTextContent('Lats');
    for (const words of ['Sets, 7 days', 'Last trained', 'usual week', 'heaviest set each week']) {
      expect(muscle()).toHaveTextContent(words);
    }
    expect(press('fitness.region', 'wings')).toMatchObject({ ok: false });
  });

  it('previews what the plan hits, warns on tired regions, and saves nothing', () => {
    show();
    type('lift', 'back_squat');
    type('weight', '110');
    fireEvent.click(screen.getByTestId('fitness-plan'));
    expect(body()).toHaveTextContent('The plan hits 3 tired regions');
    expect(screen.getByTestId('fitness-region-quads')).toHaveTextContent(/35%.*after the plan.*tired, in the plan/);
    expect(screen.getByRole('table', { name: 'What the plan hits' })).toHaveTextContent(/Quads tired\+1,188/);
    expect(saved().sets).toHaveLength(0);
    expect(press('fitness.planClear')).toEqual({ ok: true });
    expect(body()).toHaveTextContent('4 of 24 regions are tired');
  });

  it('plans with the weight of last time, but logs only a weight that was typed', () => {
    show();
    expect(screen.getByTestId('fitness-log-set')).toHaveAttribute('aria-disabled', 'true');
    expect(press('fitness.logSet')).toEqual({ ok: false, reason: 'Type the weight that you lifted.' });
    fireEvent.click(screen.getByTestId('fitness-plan'));
    expect(screen.getByRole('list', { name: 'Planned lifts' })).toHaveTextContent('3 × 8 × 80 kg');
  });

  it('logs a set in local storage, opens the own log as LIVE, and invents no estimate from it', () => {
    show();
    type('weight', '80');
    type('sets', '2');
    fireEvent.click(screen.getByTestId('fitness-log-set'));
    expect(saved().sets).toHaveLength(2);
    expect(saved().sets[0]).toMatchObject({ exercise: 'bench_press', weight_g: 80_000, reps: 8, effort: null });
    expect(body()).toHaveTextContent('LIVE');
    expect(body()).toHaveTextContent('Recovery is not known');
    expect(document.body).not.toHaveTextContent('SAMPLE');
    expect(screen.getByTestId('fitness-bench')).toHaveTextContent('kept in local storage of this browser');
  });

  it('names the missing body weight in the formula, and works it out once that is typed', () => {
    show();
    type('lift', 'pull_up');
    fireEvent.click(screen.getByTestId('fitness-log-set'));
    press('fitness.formula');
    const formula = () => screen.getByTestId('fitness-formula');
    expect(formula()).toHaveTextContent('Pull-up: not known. A body-weight lift counts here and your body weight is not typed in.');
    fireEvent.click(screen.getByTestId('fitness-tab-summary'));
    const field = screen.getByLabelText('Your body weight, kg');
    fireEvent.change(field, { target: { value: '70' } });
    fireEvent.blur(field);
    press('fitness.formula');
    expect(formula()).toHaveTextContent('Pull-up: (100% of 70 kg + 0 kg) × 8 × 50%');
  });

  it('refuses wrong numbers and a time in the future, with the reason', () => {
    show();
    type('weight', 'heavy');
    expect(press('fitness.logSet')).toEqual({ ok: false, reason: 'The weight is not a number.' });
    type('weight', '80');
    type('sets', '0');
    expect(press('fitness.plan')).toMatchObject({ ok: false });
    type('sets', '3');
    fireEvent.change(screen.getByLabelText('Done at, empty means now'), { target: { value: '2999-01-01T10:00' } });
    expect(press('fitness.logSet')).toEqual({ ok: false, reason: 'The time must not be in the future.' });
    expect(saved().sets).toHaveLength(0);
  });

  it('removes typed sets and puts them back', () => {
    show();
    type('weight', '80');
    fireEvent.click(screen.getByTestId('fitness-log-set'));
    fireEvent.click(screen.getByTestId('fitness-tab-workouts'));
    const before = saved();
    fireEvent.click(screen.getByRole('button', { name: /^Remove Bench press/ }));
    expect(saved().sets).toHaveLength(0);
    fireEvent.click(within(screen.getByTestId('fitness-sets')).getByRole('button', { name: /Undo|Put the removed/ }));
    expect(saved()).toEqual(before);
  });

  it('says estimate, and the link goes to the formula', () => {
    show();
    fireEvent.click(within(body()).getByRole('button', { name: /see the formula|how the estimate/i }));
    expect(screen.getByTestId('fitness-tab-workouts')).toHaveAttribute('aria-selected', 'true');
    const formula = document.getElementById('fitness-formula')!;
    expect(formula).toHaveFocus();
    expect(formula).toHaveTextContent('Every number is an estimate.');
    expect(formula).toHaveTextContent('weight × reps × share of the region');
    expect(formula).toHaveTextContent('not medical advice');
  });

  it('puts the vitals in the Diagnostics tab', () => {
    show();
    fireEvent.click(screen.getByTestId('fitness-tab-trends'));
    expect(screen.getByRole('heading', { name: 'Diagnostics' })).toBeInTheDocument();
    expect(document.body).toHaveTextContent('Readiness');
  });

  it('registers its named actions and takes them away again', () => {
    const { unmount } = show();
    const mine = () => listActions().filter((name) => name.startsWith('fitness.'));
    expect(mine().sort()).toEqual(
      ['connections', 'formula', 'lens', 'log', 'logSet', 'plan', 'planClear', 'planLog', 'planRemove', 'region', 'setRemove', 'setRestore', 'unit'].map(
        (name) => `fitness.${name}`,
      ),
    );
    unmount();
    expect(mine()).toEqual([]);
  });

  it('logs a plan only when each weight in it was typed', () => {
    show();
    fireEvent.click(screen.getByTestId('fitness-plan'));
    const reason = 'Bench press has the weight of last time. Take it out and add it with your own.';
    expect(press('fitness.planLog')).toEqual({ ok: false, reason });
    expect(screen.getByTestId('fitness-bench')).toHaveTextContent(reason);
    expect(screen.getByRole('list', { name: 'Planned lifts' })).toHaveTextContent('80 kg, as last time');
    // The plan stays when the log is switched, and so does its guess.
    press('fitness.log', 'typed');
    expect(press('fitness.planLog')).toMatchObject({ ok: false });
    expect(saved().sets).toHaveLength(0);
    press('fitness.planRemove', '0');
    type('weight', '82.5');
    fireEvent.click(screen.getByTestId('fitness-plan'));
    expect(press('fitness.planLog')).toEqual({ ok: true });
    expect(saved().sets).toHaveLength(3);
    expect(saved().sets[0]).toMatchObject({ weight_g: 82_500 });
  });

  it('keeps a typed weight the same weight when the unit changes', () => {
    show();
    type('weight', '100');
    press('fitness.unit', 'lb');
    expect(screen.getByTestId('fitness-weight')).toHaveValue('220.5');
    press('fitness.unit', 'lb');
    expect(screen.getByTestId('fitness-weight')).toHaveValue('220.5');
    press('fitness.unit', 'kg');
    expect(screen.getByTestId('fitness-weight')).toHaveValue('100');
    type('weight', 'heavy');
    press('fitness.unit', 'lb');
    expect(screen.getByTestId('fitness-weight')).toHaveValue('heavy');
  });

  it('takes nothing out of the plan or the log without a place', () => {
    show();
    type('weight', '80');
    fireEvent.click(screen.getByTestId('fitness-plan'));
    for (const arg of [undefined, '', ' ', '1']) expect(press('fitness.planRemove', arg)).toMatchObject({ ok: false });
    expect(screen.getByRole('list', { name: 'Planned lifts' })).toHaveTextContent('Bench press');
    fireEvent.click(screen.getByTestId('fitness-log-set'));
    for (const arg of ['', '0,', '9']) expect(press('fitness.setRemove', arg)).toMatchObject({ ok: false });
    expect(saved().sets).toHaveLength(3);
    expect(press('fitness.planRemove', '0')).toEqual({ ok: true });
  });

  it.each(['unavailable', 'denied'] as const)('shows the way to Connections without opening the line, when %s', (state) => {
    show(state);
    expect(screen.getByTestId('fitness-open-connections').closest('details')).toBeNull();
    expect(screen.getByTestId('fitness-summary-state')).not.toHaveAttribute('open');
  });

  it('says what is wrong with new fields after an earlier action', () => {
    show();
    type('weight', '80');
    fireEvent.click(screen.getByTestId('fitness-plan'));
    const status = () => within(screen.getByTestId('fitness-bench')).getByRole('status');
    expect(status()).toHaveTextContent('Planned: Bench press, 3 sets.');
    type('weight', 'heavy');
    expect(status()).toHaveTextContent('The weight is not a number.');
    expect(status()).not.toHaveTextContent('Planned');
  });

  it('offers Undo only beside the words about what was removed', () => {
    show();
    type('lift', 'back_squat');
    type('weight', '100');
    type('sets', '1');
    fireEvent.click(screen.getByTestId('fitness-log-set'));
    press('fitness.setRemove', '0');
    const bench = () => within(screen.getByTestId('fitness-bench')).getByRole('status');
    expect(bench()).toHaveTextContent('Removed 1 set.');
    expect(within(bench()).getByRole('button')).toHaveTextContent('Undo');
    type('lift', 'bench_press');
    type('weight', '80');
    fireEvent.click(screen.getByTestId('fitness-plan'));
    expect(bench()).toHaveTextContent('Planned: Bench press, 1 set.');
    expect(within(bench()).queryByRole('button')).toBeNull();
    // The removed set can still come back, where it is named.
    fireEvent.click(screen.getByTestId('fitness-tab-workouts'));
    const sets = within(screen.getByTestId('fitness-sets')).getByRole('status');
    expect(sets).toHaveTextContent('Removed 1 set.');
    expect(sets).not.toHaveTextContent('Planned');
    fireEvent.click(within(sets).getByRole('button'));
    expect(saved().sets).toHaveLength(1);
  });

  it('shows what a plan hits when its load is not known', () => {
    show('empty');
    type('lift', 'pull_up');
    fireEvent.click(screen.getByTestId('fitness-plan'));
    expect(body()).toHaveTextContent('The plan hits 5 regions');
    expect(body()).toHaveTextContent('Recovery not known for 5 of 5. Load not known without your body weight');
    expect(body()).not.toHaveTextContent('nothing in the table');
    expect(screen.getByTestId('fitness-region-lats')).toHaveTextContent(/after the plan\s*—.*in the plan/);
    expect(screen.getByTestId('fitness-region-quads')).not.toHaveTextContent('in the plan');
    const table = screen.getByRole('table', { name: 'What the plan hits' });
    expect(within(table).getAllByRole('row')).toHaveLength(6);
    expect(table).toHaveTextContent(/Lats\s*not known/);
    expect(table).not.toHaveTextContent('+0');
    expect(screen.getByTestId('fitness-bench')).toHaveTextContent('your body weight is not typed in');
  });

  it('says that a plan without weight adds no load', () => {
    show();
    type('weight', '0');
    fireEvent.click(screen.getByTestId('fitness-plan'));
    expect(body()).toHaveTextContent('The plan adds no load');
    expect(screen.queryByRole('table', { name: 'What the plan hits' })).toBeNull();
  });

  describe('with a log that has gaps', () => {
    const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
    const set = (exercise: string, days: number, weight_g: number) => ({ exercise, weight_g, reps: 8, effort: null, time: daysAgo(days) });
    const keep = (...sets: object[]) =>
      localStorage.setItem('vetaos.fitness.log', JSON.stringify({ sets, body_weight_g: null, injuries: {} }));

    it('counts the regions that are not known in the headline', () => {
      keep(set('back_squat', 20, 100_000), set('pull_up', 0.1, 0));
      show();
      expect(body()).toHaveTextContent('None of 19 known regions is tired');
      expect(body()).toHaveTextContent('5 not known');
      expect(body()).not.toHaveTextContent('No region is tired');
    });

    it('gives a region that is not known no verdict and no end', () => {
      keep(set('back_squat', 20, 100_000), set('pull_up', 0.1, 0));
      show();
      press('fitness.region', 'lats');
      const muscle = screen.getByTestId('fitness-muscle');
      expect(muscle).toHaveTextContent('no estimate');
      expect(muscle).toHaveTextContent(/Nothing felt after\s*not known/);
      expect(muscle).not.toHaveTextContent(/recovered/);
    });

    it('gives the true reason when no region is known', () => {
      const lifts = ['back_squat', 'bench_press', 'incline_bench_press', 'overhead_press', 'lat_pulldown', 'barbell_row', 'face_pull', 'deadlift',
        'hip_abduction', 'standing_calf_raise', 'tibialis_raise', 'cable_crunch', 'neck_extension'];
      keep(set('back_squat', 20, 100_000), ...lifts.map((id) => ({ ...set(id, 0.1, 0), weight_g: null })));
      show();
      expect(body()).toHaveTextContent('Recovery is not known');
      expect(body()).toHaveTextContent('A set that counts here has no weight.');
      expect(body()).not.toHaveTextContent('younger than 14 days');
    });

    it('feels nothing of a set without load', () => {
      keep(set('back_squat', 20, 100_000), set('back_squat', 0.1, 0));
      show();
      expect(screen.getByTestId('fitness-muscle')).toHaveTextContent(/100%.*fresh.*Nothing felt after\s*now/);
    });

    it('shows an old log as STALE with its age', () => {
      keep(set('back_squat', 40, 100_000), set('back_squat', 20.5, 100_000));
      show();
      expect(body()).toHaveTextContent(/STALE\s*20 ?d/);
    });

    it('says how many lines are not listed', () => {
      keep(...Array.from({ length: 65 }, (_, i) => set('back_squat', i + 1, 100_000)));
      show();
      fireEvent.click(screen.getByTestId('fitness-tab-workouts'));
      expect(screen.getByTestId('fitness-sets')).toHaveTextContent('5 older lines count in the numbers and are not listed.');
    });
  });

  it('blames no short log when there is no log', () => {
    show('empty');
    fireEvent.click(screen.getByTestId('fitness-tab-workouts'));
    expect(screen.getByTestId('fitness-tape')).toHaveTextContent('No sets typed in yet.');
    expect(screen.getByTestId('fitness-tape')).not.toHaveTextContent('younger than 14 days');
  });

  it('keeps red out of a refused source, which is not critical', () => {
    const css = readFileSync(join(process.cwd(), 'src/stations/fitness/work/Sources.module.css'), 'utf8');
    expect(css).not.toContain('--hv-status-offline');
  });
});
