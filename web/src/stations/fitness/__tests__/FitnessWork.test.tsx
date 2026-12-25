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
    expect(screen.getByTestId('fitness-region-quads')).toHaveTextContent(/33%.*after the plan.*tired, in the plan/);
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
});
