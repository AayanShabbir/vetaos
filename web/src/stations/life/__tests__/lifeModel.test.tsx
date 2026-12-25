import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { pressAction } from '../../../actions/namedActions';
import { AppRoutes } from '../../../App';
import {
  LIFE_AREAS,
  LIFE_BODY_REGIONS,
  LIFE_WEEK_DAYS,
  lifeDayPlan,
  type LifeBodyRegion,
} from '../../../data/life';
import { LifeBody } from '../LifeHome';
import {
  bodyVerdict,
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

const region = (id: string, recovered: number | null): LifeBodyRegion => ({
  ...LIFE_BODY_REGIONS[0]!,
  id,
  label: id,
  recovered,
  strain: recovered === null ? null : 5,
});

describe('Life model', () => {
  it('leaves a region without a reading out of the total and never counts it as 0', () => {
    const verdict = bodyVerdict([region('arms', 80), region('hips', 60), region('calves', null)]);
    expect(verdict).toMatchObject({ recovered: 70, read: 2, spare: null });
    expect(bodyVerdict([region('calves', null)])).toMatchObject({
      recovered: null,
      strain: null,
      headline: 'No reading of your body.',
    });
  });

  it('names the lowest region under the line as the one to spare', () => {
    expect(bodyVerdict([region('arms', 59), region('hips', 40)]).headline).toBe(
      'Ready. Spare the hips.',
    );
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
    expect(screen.getByTestId('life-hero')).toHaveAttribute('data-region', 'lower-back');
    fireEvent.click(screen.getByTestId('life-region-thighs'));
    expect(screen.getByTestId('life-region-thighs')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('life-hero')).toHaveAttribute('data-region', 'thighs');
    expect(within(screen.getByTestId('life-body-chosen')).getByText('Thighs')).toBeInTheDocument();
    act(() => {
      pressAction('life.bodyRegion', 'hips');
      pressAction('life.bodyRegion', 'tail');
    });
    expect(screen.getByTestId('life-hero')).toHaveAttribute('data-region', 'hips');
  });

  it('shows a region without a reading in words', () => {
    show();
    const calves = screen.getByTestId('life-region-calves');
    expect(calves).toHaveTextContent('not read');
    expect(calves).not.toHaveTextContent('%');
  });

  it('gives the whole slot to a body model when there is one', () => {
    render(
      <LifeBody
        chosen="hips"
        chooseAction={{ name: 'life.bodyRegion', label: () => 'Show', run: () => {} }}
      >
        <i data-testid="model" />
      </LifeBody>,
    );
    const slot = screen.getByTestId('life-hero');
    expect(slot.children).toHaveLength(1);
    expect(slot.firstElementChild).toBe(screen.getByTestId('model'));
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
