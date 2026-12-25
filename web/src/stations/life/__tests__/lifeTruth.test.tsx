import { act, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import {
  INITIAL_LIFE_TASKS,
  LIFE_WEEK_DAYS,
  lifeDayPlan,
} from '../../../data/life';
import { DomainsProvider } from '../../../data/domainsStore';
import { INITIAL_SCHOOL_DUE_ITEMS } from '../../../data/school';
import type { LedgerReadResult } from '../../../ledger/ledgerContract';
import { LifeBody } from '../LifeHome';
import { bodyVerdict, readLifeBody, type LifeBodyModel } from '../lifeBody';
import { LifeWeekTimeline } from '../LifeWeekTimeline';
import {
  buildLifeStations,
  lifeBrief,
  listSource,
  mixedSource,
  SAMPLE,
  schoolSource,
  summarizeSchoolHome,
  weekHeadline,
  weekModel,
} from '../lifeHomeModel';
import { resetLifeSelection } from '../lifeSelection';

/** A body of which no region was read. */
function unreadBody(): LifeBodyModel {
  const known = readLifeBody(TUESDAY.getTime());
  const source = { state: 'unknown' as const, asOf: null };
  const regions = Object.fromEntries(
    Object.entries(known.state.regions).map(([id, region]) => [id, { ...region, recovery: null, strain: null }]),
  ) as LifeBodyModel['state']['regions'];
  return {
    source,
    state: { ...known.state, source, regions, overall: { recovered: null, strain: null, usual: null } },
    regions: known.regions.map((region) => ({ ...region, recovered: null, strain: null, restDays: null })),
  };
}

// Local time: Tue 2026-12-01.
const TUESDAY = new Date(2026, 11, 1, 14, 30);
const OWN = {
  id: 'own-1',
  course: 'TIDE-101',
  text: 'My own row',
  meta: '',
  done: false,
  dueOffset: 1,
  origin: 'local' as const,
};

const show = (path = '/?tab=life') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
const load = (snapshot: Record<string, unknown>) =>
  act(() => {
    const api = (
      window as unknown as { __vetaDomains: { importSnapshot: (s: unknown) => { ok: boolean } } }
    ).__vetaDomains;
    expect(api.importSnapshot(snapshot)).toEqual({ ok: true });
  });
const badge = (panel: Element | null | undefined) =>
  panel?.querySelector('[data-part="truth"]')?.getAttribute('data-state');
const panelOf = (heading: string | RegExp) =>
  screen
    .getByRole('heading', { name: heading, level: 2 })
    .closest('section, article, div[class*="panel"]');

describe('Life tells what it knows', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(TUESDAY);
    localStorage.clear();
    resetLifeSelection();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('gives the afternoon block the kind of the thing that is in it, on every day', () => {
    const blocks = LIFE_WEEK_DAYS.map((_, index) => {
      const plan = lifeDayPlan(new Date(2026, 10, 30 + index));
      return plan.find((item) => item.id === 'plan-block')!;
    });
    expect(blocks.map((item) => `${item.title} / ${item.note}`)).toEqual([
      'Garden planner sketch / Build',
      'Garden planner build / Build',
      'Reading block / School',
      'Quiz practice / School',
      'Weekly notes / School',
      'Garden planner tests / Build',
      'Plan next week / Routine',
    ]);
    const training = LIFE_WEEK_DAYS.map(
      (_, index) =>
        lifeDayPlan(new Date(2026, 10, 30 + index)).find((item) => item.note === 'Training')!.title,
    );
    expect(training).toEqual(LIFE_WEEK_DAYS.map((day) => day.focus.split(' · ')[1]));
  });

  it('says where the School row comes from', () => {
    const right = (items: Parameters<typeof summarizeSchoolHome>[0]) =>
      summarizeSchoolHome(items, TUESDAY).stationRight;
    expect(right(INITIAL_SCHOOL_DUE_ITEMS)).toBe('Sample');
    expect(right([OWN])).toBe('Stale');
    expect(right([])).toBe('Unknown');
  });

  it('gives a kept ledger reading its age, and a live one the word', () => {
    const row = (state: 'live' | 'cached') =>
      buildLifeStations({
        now: TUESDAY,
        school: summarizeSchoolHome([], TUESDAY),
        ledgerStatus: state,
        ledgerResult: {
          state,
          source: 'engine_ledger',
          fetched_at: new Date(TUESDAY.getTime() - 14 * 60_000).toISOString(),
          runs: [],
        } as LedgerReadResult,
      })[4]!.right;
    expect(row('live')).toBe('Live');
    expect(row('cached')).toBe('Stale 14m');
  });

  it('calls own rows own rows in every list, and an empty list unknown', () => {
    expect(listSource(INITIAL_LIFE_TASKS)).toEqual(SAMPLE);
    const own = { ...INITIAL_LIFE_TASKS[0]!, text: 'Changed by hand' };
    expect(listSource([own]).state).toBe('stale');
    expect(listSource([own, INITIAL_LIFE_TASKS[1]!])).toMatchObject({
      state: 'sample',
      reason: 'samples and your own rows',
    });
    expect(listSource([]).state).toBe('unknown');
    expect(mixedSource(SAMPLE, schoolSource([OWN])).reason).toBe('samples and your own rows');
    expect(mixedSource(SAMPLE, schoolSource([]))).toEqual(SAMPLE);
  });

  it('shows the source of the chosen item in the inspector', () => {
    show();
    load({ schoolDueItems: [{ ...OWN, origin: undefined }], schoolBoardExtras: [] });
    const inspector = document.getElementById('life-inspector');
    fireEvent.click(document.querySelector('[data-life-id="due-own-1"]')!);
    expect(inspector).toHaveTextContent('My own row');
    expect(badge(inspector)).toBe('stale');
    fireEvent.click(document.querySelector('[data-life-id="glance-school"]')!);
    expect(badge(inspector)).toBe('stale');
    fireEvent.click(document.querySelector('[data-life-id="glance-focus"]')!);
    expect(badge(inspector)).toBe('sample');
  });

  it('never calls a week without readings on plan', () => {
    const week = weekModel(LIFE_WEEK_DAYS, TUESDAY);
    const unread = {
      ...week,
      plan: 0,
      real: 0,
      missing: 4,
      areas: week.areas.map((area) => ({ ...area, plan: 0, real: 0, missing: 1 })),
    };
    expect(weekHeadline(unread)).toBe('No finished day has been read yet.');
    expect(lifeBrief([], bodyVerdict(unreadBody()), unread, TUESDAY)).toEqual([
      'I have no school list to read.',
      'I have no reading of your body.',
      'No finished day has been read yet.',
    ]);
  });

  it('counts what lies outside the day line and draws no block for it', () => {
    const plan = [
      { id: 'early', title: 'Early', note: 'x', start: 5 * 60, end: 6 * 60 },
      { id: 'edge', title: 'Edge', note: 'x', start: 6 * 60, end: 8 * 60 },
      { id: 'late', title: 'Late', note: 'x', start: 22 * 60, end: 23 * 60 },
    ];
    render(
      <DomainsProvider>
        <LifeWeekTimeline now={TUESDAY} plan={plan} />
      </DomainsProvider>,
    );
    expect(screen.queryByTestId('life-timeline-block-early')).toBeNull();
    expect(screen.queryByTestId('life-timeline-block-late')).toBeNull();
    expect(screen.getByTestId('life-timeline-outside')).toHaveTextContent(
      '2 items are before 7a or after 10p',
    );
    for (const block of document.querySelectorAll<HTMLElement>('[data-start]')) {
      expect(parseFloat(block.style.height)).toBeGreaterThan(0);
    }
  });

  it('leaves an empty list out of the pace, with no rung, no mark and no number', () => {
    show('/?tab=life&life=goals');
    load({ schoolDueItems: [], lifeTasks: [], routineAnchors: [], primalChecklist: [] });
    expect(screen.getByTestId('life-goals-verdict')).toHaveTextContent(/^\d of 3 on pace/);
    for (const chart of document.querySelectorAll('.life-goal-chart')) {
      expect(chart).toHaveTextContent('No items');
      expect(chart).not.toHaveTextContent(/\d/);
      expect(chart.querySelector('[class*="rung"], [class*="paceMark"]')).toBeNull();
    }
    fireEvent.click(document.querySelector('[data-life-id="summary-1"]')!);
    const chip = [...document.querySelectorAll('#life-inspector span')].find(
      (node) => node.textContent === '○Empty',
    );
    expect(chip).toBeDefined();
  });

  it('draws one rung for each step, so the rungs and the count agree', () => {
    show('/?tab=life&life=goals');
    const items = Array.from({ length: 14 }, (_, index) => ({
      ...OWN,
      id: `own-${index}`,
      origin: undefined,
      done: index < 3,
    }));
    load({ schoolDueItems: items });
    const chart = document.querySelector('.life-goal-chart')!;
    expect(chart.querySelectorAll('[data-climbed]')).toHaveLength(3);
    expect(chart).toHaveTextContent('3 of 14');
  });

  it('counts the due items that have no room beside the week, and says whose they are', () => {
    show('/?tab=life&life=week');
    const items = Array.from({ length: 7 }, (_, index) => ({
      ...OWN,
      id: `own-${index}`,
      origin: undefined,
      dueOffset: index % 5,
    }));
    load({ schoolDueItems: items });
    const agenda = panelOf('Agenda');
    expect(agenda).toHaveTextContent('3 more in Today');
    expect(agenda).toHaveTextContent('samples and your own rows');
  });

  it('shows no School count when there is no School list', () => {
    show();
    load({ schoolDueItems: [], schoolBoardExtras: [] });
    expect(document.querySelectorAll('.life-glance-value')[1]).toHaveTextContent('—');
    expect(badge(panelOf('Now'))).toBe('unknown');
    expect(badge(panelOf('Due'))).toBe('unknown');
  });

  it('says that the body is unknown when no region was read', () => {
    render(
      <LifeBody
        body={unreadBody()}
        chosen="neck"
        chooseAction={{ name: 'life.bodyRegion', label: () => 'Show', run: () => {} }}
      />,
    );
    expect(document.querySelector('[data-part="truth"]')).toHaveAttribute('data-state', 'unknown');
    expect(screen.getByTestId('life-body-verdict')).toHaveTextContent('Not known');
    expect(document.body).not.toHaveTextContent(/(recovered|strain|recovery) ?\d/i);
  });

  it('has a solid ground of its own, so nothing behind the screen shows through', () => {
    const css = readFileSync(
      join(process.cwd(), 'src/stations/life/LifeStation.module.css'),
      'utf8',
    );
    const deck = css.slice(css.indexOf('.deck {'), css.indexOf('}', css.indexOf('.deck {')));
    expect(deck).toContain('inset: 0;');
    expect(deck).toContain('background: var(--bg-void);');
  });

  it('changes nothing between two minutes and keeps no timer in a hidden tab', async () => {
    show();
    const panel = document.getElementById('panel-life')!;
    // The body model comes in on its own. The watch starts when it stands.
    await act(async () => void (await vi.dynamicImportSettled()));
    const changes: MutationRecord[] = [];
    const watcher = new MutationObserver((records) => changes.push(...records));
    watcher.observe(panel, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(changes).toHaveLength(0);
    const clock = () => document.querySelector('.life-clock-time')!.textContent;
    expect(clock()).toMatch(/2:30/);
    await act(() => vi.advanceTimersByTimeAsync(45_000));
    expect(clock()).toMatch(/2:31/);

    let hidden = true;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    await act(() => vi.advanceTimersByTimeAsync(180_000));
    expect(clock()).toMatch(/2:31/);
    hidden = false;
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(clock()).toMatch(/2:34/);
    watcher.disconnect();
  });
});
