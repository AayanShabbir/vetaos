import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { pressAction } from '../../../actions/namedActions';
import { AppRoutes } from '../../../App';
import {
  LIFE_AREAS,
  LIFE_WEEK_DAYS,
  lifeDayPlan,
} from '../../../data/life';
import type { BodyState } from '../../../body/bodyTypes';
import { Ledger } from '../../fitness/fit/fit';
import { REGION_NAMES, REGIONS, type RegionId } from '../../fitness/fit/regions';
import { SAMPLE_AT, SAMPLE_LOG } from '../../fitness/fit/sampleLog';
import { saveTypedLog } from '../../fitness/fit/typedLog';
import { LifeBody } from '../LifeHome';
import { bodyVerdict, readLifeBody, type LifeBodyModel, type LifeBodyRegion } from '../lifeBody';
import {
  dayPace,
  duePace,
  longPace,
  nextAction,
  schoolSource,
  weekHeadline,
  weekModel,
} from '../lifeHomeModel';
import { resetLifeSelection } from '../lifeSelection';

// Local time: Tue 2026-12-01.
const TUESDAY = new Date(2026, 11, 1, 14, 30);

const region = (id: RegionId, recovered: number | null): LifeBodyRegion => ({
  id,
  label: REGION_NAMES[id],
  recovered,
  strain: recovered === null ? null : 5,
  restDays: recovered === null ? null : 1,
  last: recovered === null ? null : 'Back squat',
  history: [recovered],
});

/** The model as the log gives it, with other regions put in the place of its own. */
const bodyWith = (
  regions: readonly LifeBodyRegion[],
  overall: BodyState['overall'] = { recovered: null, strain: null, usual: null },
): LifeBodyModel => {
  const body = readLifeBody(TUESDAY.getTime());
  return { ...body, regions, state: { ...body.state, overall } };
};

describe('Life model', () => {
  it('takes the totals from the shared model, and one that is not known is never 0', () => {
    const body = readLifeBody(TUESDAY.getTime());
    const verdict = bodyVerdict(body);
    expect(verdict.recovered).toBe(Math.round(body.state.overall.recovered! * 100));
    expect(verdict.strain).toBe(Math.round(body.state.overall.strain! * 100));
    expect(verdict.read).toBe(REGIONS.length);
    expect(
      bodyVerdict(bodyWith([region('biceps', 80), region('glute_max', 60), region('calves', null)])),
    ).toMatchObject({ read: 2, spare: null });
    expect(bodyVerdict(bodyWith([region('calves', null)]))).toMatchObject({
      recovered: null,
      strain: null,
      read: 0,
      headline: 'Not known',
    });
  });

  it('names the lowest region under the line as the one to spare', () => {
    expect(bodyVerdict(bodyWith([region('biceps', 49), region('glute_max', 40)])).headline).toBe(
      'Ready. Spare the glutes.',
    );
    expect(bodyVerdict(bodyWith([region('biceps', 50)])).headline).toBe('Ready for a full session.');
  });

  it('gives the rails, the hologram and Fitness the same names and numbers', () => {
    const body = readLifeBody(TUESDAY.getTime());
    const day = new Ledger(SAMPLE_LOG).day(SAMPLE_AT);
    expect(body.regions.map((item) => item.id)).toEqual(REGIONS);
    for (const item of body.regions) {
      const shown = body.state.regions[item.id];
      expect(item.label).toBe(REGION_NAMES[item.id]);
      expect(item.recovered).toBe(Math.round(shown.recovery! * 100));
      expect(item.strain).toBe(Math.round(shown.strain! * 100));
      expect(shown.recovery).toBe(day.regions[item.id].recovery);
      expect(shown.strain).toBe(day.regions[item.id].strain);
      expect(item.history.at(-1)).toBe(item.recovered);
      expect(item.history).toHaveLength(14);
    }
  });

  it("reads the owner's own sets as soon as there are some, and says what it does not know", () => {
    const at = new Date(2026, 11, 1, 9).toISOString();
    saveTypedLog({
      sets: [{ time: at, exercise: 'bench_press', weight_g: 80_000, reps: 8, effort: null }],
      body_weight_g: null,
      injuries: {},
    });
    const body = readLifeBody(TUESDAY.getTime());
    expect(body.source).toEqual({ state: 'live', asOf: at });
    // One day of sets is no usual week, so nothing is known yet, and it does not say 0.
    expect(body.regions.every((item) => item.recovered === null && item.strain === null)).toBe(true);
    expect(bodyVerdict(body).headline).toBe('Not known');
  });

  it('compares finished days only, and only where the real hours were recorded', () => {
    const week = weekModel(LIFE_WEEK_DAYS, TUESDAY);
    expect(week.today).toBe(1);
    for (const { id } of LIFE_AREAS) {
      const cells = week.cells[id];
      expect(cells.map((cell) => cell.when)).toEqual([
        'past',
        'today',
        ...Array.from({ length: 5 }, () => 'ahead'),
      ]);
      expect(cells.slice(2).every((cell) => cell.real === null)).toBe(true);
    }
    const money = week.areas.find((area) => area.id === 'money')!;
    expect(money).toMatchObject({ missing: 1, plan: 0, real: 0 });
    expect(weekHeadline(week)).toMatch(/h behind plan, most of it School\.$/);
    expect(weekHeadline(weekModel(LIFE_WEEK_DAYS, new Date(2026, 10, 30, 9)))).toMatch(
      /starts today/,
    );
  });

  it('gives the day line the same two names as the week list', () => {
    LIFE_WEEK_DAYS.forEach((day, index) => {
      const titles = lifeDayPlan(new Date(2026, 10, 30 + index)).map((item) => item.title);
      for (const name of day.focus.split(' · ')) expect(titles).toContain(name);
    });
  });

  it('sets the pace by the clock, by the due date, or by the days of a long goal', () => {
    expect(dayPace(2, 4, TUESDAY)).toMatchObject({ pace: 2, behind: 0 });
    expect(dayPace(0, 4, new Date(2026, 11, 1, 6)).pace).toBe(0);
    expect(dayPace(1, 4, new Date(2026, 11, 1, 23))).toMatchObject({ pace: 4, behind: 3 });
    expect(duePace([], TUESDAY)).toMatchObject({ target: 0, behind: 0 });
    expect(
      longPace({ id: 'x', label: 'x', unit: '', value: 5, target: 10, day: 24, days: 45 }).behind,
    ).toBe(0);
  });

  it('says so when nothing is due, and never calls your own rows live', () => {
    const own = { id: 'a', course: 'c', text: 't', meta: '', done: false };
    expect(nextAction([{ ...own, done: true }], TUESDAY).title).toBe('Nothing is due');
    expect(nextAction([], TUESDAY).title).toBe('Nothing to do yet');
    expect(schoolSource([own])).toMatchObject({ state: 'stale' });
  });
});

describe('Life body, week and goals', () => {
  const show = (path = '/?tab=life') =>
    render(
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>,
    );

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(TUESDAY);
    localStorage.clear();
    resetLifeSelection();
  });
  afterEach(() => vi.useRealTimers());

  it('chooses a region by press and by the named action', () => {
    show();
    expect(screen.getByTestId('life-hero')).toHaveAttribute('data-region', 'quads');
    fireEvent.click(screen.getByTestId('life-region-lats'));
    expect(screen.getByTestId('life-region-lats')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('life-hero')).toHaveAttribute('data-region', 'lats');
    expect(within(screen.getByTestId('life-body-chosen')).getByText('Lats')).toBeInTheDocument();
    act(() => {
      pressAction('life.bodyRegion', 'glute_max');
      pressAction('life.bodyRegion', 'tail');
    });
    expect(screen.getByTestId('life-hero')).toHaveAttribute('data-region', 'glute_max');
  });

  it('shows a region without a reading in words', () => {
    render(
      <LifeBody
        body={bodyWith(
          readLifeBody(TUESDAY.getTime()).regions.map((item) =>
            item.id === 'calves' ? region('calves', null) : item,
          ),
        )}
        chosen="quads"
        chooseAction={{ name: 'life.bodyRegion', label: () => 'Show', run: () => {} }}
      />,
    );
    const calves = screen.getByTestId('life-region-calves');
    expect(calves).toHaveTextContent('not known');
    expect(calves).not.toHaveTextContent('%');
    expect(screen.getByTestId('life-region-quads')).toHaveTextContent('%');
  });

  it('gives the slot to one body hologram and draws no second body', () => {
    show();
    const slot = screen.getByTestId('life-hero');
    expect(within(slot).getAllByTestId('body-hologram')).toHaveLength(1);
    expect(screen.getAllByTestId('body-hologram')).toHaveLength(1);
    expect(slot.children).toHaveLength(1);
    expect(document.body).not.toHaveTextContent('no body model yet');
  });

  it('puts the plan beside the real hours for each area and day', () => {
    show('/?tab=life&life=week');
    const strip = screen.getByTestId('life-week-strip');
    expect(within(strip).getAllByRole('row')).toHaveLength(LIFE_AREAS.length + 1);
    expect(within(strip).getByText('today')).toBeInTheDocument();
    expect(strip).toHaveTextContent('real not recorded');
    expect(strip).toHaveTextContent('Not read yet');
    expect(within(strip).getAllByText(/not come yet/)).toHaveLength(LIFE_AREAS.length * 5);
  });

  it('moves a ladder and the verdict when an item is ticked', () => {
    show('/?tab=life&life=goals');
    const chart = () =>
      Array.from(document.querySelectorAll('.life-goal-chart')).find((item) =>
        item.textContent?.includes('Routine anchors'),
      )!;
    const climbed = () => chart().querySelectorAll('[data-climbed]').length;
    const before = climbed();
    fireEvent.click(
      document
        .querySelectorAll('.life-goal')[2]!
        .querySelector('.life-goal-item[aria-pressed="false"]')!,
    );
    expect(climbed()).toBe(before + 1);
    expect(screen.getByTestId('life-goals-verdict')).toHaveTextContent(/\d of 7 on pace/);
    expect(chart()).toHaveTextContent('by the clock');
  });
});
