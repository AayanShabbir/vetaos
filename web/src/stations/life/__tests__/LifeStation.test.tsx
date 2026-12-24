import { act, fireEvent, render, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { HARNESS_SPECS } from '../../../data/harnesses';
import {
  formatLifeClockDate,
  formatLifeClockTime,
  formatLifeWeekRange,
} from '../../../data/life';
import { resetLifeSelection } from '../lifeSelection';
import * as todayHelpers from '../lifeTodayHelpers';

const FROZEN_NOW = new Date('2026-12-01T15:00:00.000Z');

describe('LifeStation (R4 1:1 port)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FROZEN_NOW);
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
    resetLifeSelection();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders Today pane with clock, 3 glance counters, and all 8 widgets', () => {
    render(
      <MemoryRouter initialEntries={['/?tab=life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const panel = document.getElementById('panel-life');
    expect(panel).toBeInTheDocument();
    expect(panel).toHaveClass('is-active');
    expect(document.querySelector('[data-testid="life-tab-today"]')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(panel?.querySelector('.life-shell')).toHaveAttribute('data-pane', 'today');

    expect(panel?.querySelector('.life-clock-time')).toHaveTextContent(
      formatLifeClockTime(FROZEN_NOW),
    );
    expect(panel?.querySelector('.life-clock-date')).toHaveTextContent(
      formatLifeClockDate(FROZEN_NOW),
    );

    const glanceValues = Array.from(panel?.querySelectorAll('.life-glance-value') ?? []).map(
      (n) => n.textContent,
    );
    expect(glanceValues).toEqual(['48.4 h', '7', '4']);

    expect(panel?.querySelector('.life-class .life-course')).toHaveTextContent('PHYS-131');
    expect(panel?.querySelector('.life-class .life-class-kind')).toHaveTextContent('ACT');
    expect(panel?.querySelectorAll('.life-due .life-due-row')).toHaveLength(4);
    expect(panel?.querySelector('.life-rings svg')).toBeInTheDocument();
    expect(panel?.querySelectorAll('.life-move-day')).toHaveLength(0);
    expect(panel?.querySelector('.life-due .life-due-row')).toBeInTheDocument();

    const stockRows = panel?.querySelectorAll('.life-stocks .life-stock-row') ?? [];
    expect(stockRows).toHaveLength(3);
    expect(panel?.querySelector('.life-stocks')).toHaveTextContent('NVDA');
    expect(panel?.querySelector('.life-stocks')).toHaveTextContent('MSFT');
    expect(panel?.querySelector('.life-stocks')).toHaveTextContent('QQQ');
    expect(panel?.querySelector('.life-stocks')).toHaveTextContent(
      'Total $68,031.22 · Day +$952.06',
    );

    expect(panel?.querySelectorAll('.life-athena .life-priorities .life-detail-row')).toHaveLength(
      3,
    );
    expect(panel?.querySelector('.life-athena .life-ask')).toBeInTheDocument();

    expect(panel?.querySelectorAll('.life-agents .life-agent')).toHaveLength(HARNESS_SPECS.length);
    expect(panel?.querySelectorAll('.life-calendar .life-calendar-row')).toHaveLength(3);
    expect(panel?.querySelectorAll('.life-recent .life-recent-row')).toHaveLength(4);
    fireEvent.click(panel?.querySelector('[data-life-id="activity"]') as Element);
    expect(panel?.querySelectorAll('.life-move-day')).toHaveLength(7);
  });

  it('syncs sub-tab switching across StationWindow after MenuBar removal', () => {
    render(
      <MemoryRouter initialEntries={['/?tab=life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.click(document.querySelector('[data-testid="life-tab-week"]')!);

    expect(document.querySelector('.life-shell')).toHaveAttribute('data-pane', 'week');
    expect(document.querySelector('.life-week')).toBeInTheDocument();
    expect(document.querySelector('.life-grid')).not.toBeInTheDocument();
    expect(document.querySelector('.life-goals')).not.toBeInTheDocument();
    expect(document.querySelector('h1.life-section-title')).toHaveTextContent('This week');
    expect(document.querySelector('.life-section-date')).toHaveTextContent(
      formatLifeWeekRange(FROZEN_NOW),
    );
    expect(document.querySelectorAll('.life-week .life-day')).toHaveLength(7);
    expect(document.querySelector('.life-focus-chart')).not.toBeInTheDocument();
    expect(document.querySelector('[data-testid="life-week-timeline"] h2')).toHaveTextContent('Today');
    expect(document.querySelector('[data-testid="menubar-word-week"]')).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    fireEvent.click(document.querySelector('[data-testid="menubar-word-goals"]')!);

    expect(document.querySelector('.life-shell')).toHaveAttribute('data-pane', 'goals');
    expect(document.querySelector('[data-testid="life-tab-goals"]')).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(document.querySelector('h1.life-section-title')).toHaveTextContent('Goals');
    expect(document.querySelectorAll('.life-goals .life-goal')).toHaveLength(4);
    const summaryCounts = Array.from(
      document.querySelectorAll('.life-goal-summary .life-summary-item strong'),
    ).map((n) => n.textContent);
    expect(summaryCounts).toEqual(['0 / 7', '0 / 5', '2 / 4', '2 / 4']);

    fireEvent.click(document.querySelector('[data-testid="life-tab-today"]')!);
    expect(document.querySelector('.life-shell')).toHaveAttribute('data-pane', 'today');
    expect(document.querySelector('.life-grid')).toBeInTheDocument();
    expect(document.querySelector('.life-week')).not.toBeInTheDocument();
  });

  it('shares one selection on tab click without a pin or tether', () => {
    render(
      <MemoryRouter initialEntries={['/?tab=life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.click(document.querySelector('[data-life-id="due-sch-1"]')!);
    expect(document.querySelector('[data-life-id="due-sch-1"]')).toHaveAttribute('aria-selected', 'true');
    expect(document.getElementById('life-inspector')).toHaveTextContent('CQ9 Reactions & Stoichiometry check');

    fireEvent.click(document.querySelector('[data-testid="life-tab-week"]')!);
    expect(document.querySelector('[data-life-id="life-tab-week"]')).toHaveAttribute('aria-selected', 'true');
    expect(document.querySelector('.earth-marker-name')).not.toBeInTheDocument();
    expect(document.querySelectorAll('.tetherPath')).toHaveLength(0);
    expect(document.getElementById('life-tether-svg')).not.toBeInTheDocument();
    expect(document.getElementById('life-anchor-layer')).not.toBeInTheDocument();
  });

  it('does not set a planet anchor (no Earth yaw) when Life selection changes', () => {
    delete window.__planetPendingAnchor;
    render(
      <MemoryRouter initialEntries={['/?tab=life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-life-id="due-sch-1"]')!);
    fireEvent.click(document.querySelector('[data-testid="life-tab-goals"]')!);
    expect(window.__planetPendingAnchor ?? null).toBeNull();
  });

  it('selects the pane tab anchor on direct load of ?life=week', () => {
    render(
      <MemoryRouter initialEntries={['/?tab=life&life=week']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    expect(document.querySelector('[data-life-id="life-tab-week"]')).toHaveAttribute('aria-selected', 'true');
    expect(document.querySelector('.earth-marker-name')).not.toBeInTheDocument();
    expect(document.getElementById('life-strip')).not.toBeInTheDocument();
  });

  it('shows Back to the tab after an item is selected and restores the tab anchor', () => {
    render(
      <MemoryRouter initialEntries={['/?tab=life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.click(document.querySelector('[data-life-id="due-sch-1"]')!);
    fireEvent.click(document.querySelector('.life-back')!);

    expect(document.querySelector('[data-life-id="life-tab-today"]')).toHaveAttribute('aria-selected', 'true');
    expect(document.querySelector('.life-back')).not.toBeInTheDocument();
  });

  it('titles the Running agents roster with a derived count and ordered status rows', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/?tab=life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const roster = within(document.getElementById('life-inspector')!).getByRole('region', { name: 'Running agents' });
    expect(within(roster).getByRole('heading', { name: 'Running agents' })).toBeInTheDocument();
    const running = HARNESS_SPECS.filter((h) => h.holoStatus === 'working').length;
    expect(roster).toHaveTextContent(`${running} running`);
    expect(roster.querySelector('[aria-live]')).toBeNull();

    const labels = { working: 'Running', idle: 'Idle', attention: 'Error', offline: 'Offline' } as const;
    const rows = Array.from(roster.querySelectorAll<HTMLElement>('button[data-life-id^="agent-"]'));
    expect(rows.map((r) => [r.dataset.lifeId, r.querySelector('.life-agent-status')?.textContent])).toEqual(
      HARNESS_SPECS.map((h) => [`agent-${h.id}`, labels[h.holoStatus]]),
    );

    rows[1]!.focus();
    expect(rows[1]).toHaveFocus();
    await user.keyboard('{Enter}');
    const inspector = document.getElementById('life-inspector')!;
    expect(inspector).toHaveTextContent(HARNESS_SPECS[1]!.name);
    await user.click(inspector.querySelector('.life-back')!);
    expect(document.querySelector('.life-back')).not.toBeInTheDocument();
    expect(document.querySelector('[data-life-id="agent-claude"]')).toBeInTheDocument();
  });

  it('shows real due dates for Due Soon rows', () => {
    render(
      <MemoryRouter initialEntries={['/?tab=life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const dates = Array.from(document.querySelectorAll('.life-due .life-due-row .life-due-date')).map(
      (node) => node.textContent,
    );
    expect(dates).toHaveLength(4);
    for (const date of dates) expect(date).toMatch(/^[A-Z][a-z]{2} \d{1,2}$/);
  });

  it('keeps Due Soon rows in the Tab order and selects one with Enter', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/?tab=life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const row = document.querySelector('.life-due .life-due-row') as HTMLElement;
    expect(row).not.toHaveAttribute('tabindex', '-1');
    row.focus();
    await user.keyboard('{Enter}');
    expect(row).toHaveAttribute('aria-selected', 'true');
    expect(document.getElementById('life-inspector')).toHaveTextContent('CQ9 Reactions & Stoichiometry check');
  });

  it('opens AthenaDrawer from .life-ask and propagates goal toggles live to Today', () => {
    render(
      <MemoryRouter initialEntries={['/?tab=life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.click(document.querySelector('.life-ask')!);
    expect(document.getElementById('veta-ai-drawer')).toHaveAttribute('data-open', 'true');
    fireEvent.click(document.querySelector('[data-testid="athena-close"]')!);
    expect(document.getElementById('veta-ai-drawer')).toHaveAttribute('data-open', 'false');

    fireEvent.click(document.querySelector('[data-testid="life-tab-goals"]')!);
    const goalCards = document.querySelectorAll('.life-goals .life-goal');
    const firstSchoolBtn = goalCards[0]!.querySelector('.life-goal-item')!;
    const firstLifeBtn = goalCards[1]!.querySelector('.life-goal-item')!;

    expect(firstSchoolBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(firstSchoolBtn);
    expect(firstSchoolBtn).toHaveAttribute('aria-pressed', 'true');
    expect(firstSchoolBtn.querySelector('.life-goal-check')).toHaveClass('is-done');

    fireEvent.click(firstLifeBtn);
    expect(firstLifeBtn).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(document.querySelector('[data-testid="life-tab-goals"]')!);
    const summaryCounts = Array.from(
      document.querySelectorAll('.life-goal-summary .life-summary-item strong'),
    ).map((n) => n.textContent);
    expect(summaryCounts).toEqual(['1 / 7', '1 / 5', '2 / 4', '2 / 4']);

    fireEvent.click(document.querySelector('[data-testid="life-tab-today"]')!);
    const glanceValues = Array.from(document.querySelectorAll('.life-glance-value')).map(
      (n) => n.textContent,
    );
    expect(glanceValues).toEqual(['48.4 h', '6', '4']);
    expect(document.querySelector('.life-athena p')).toHaveTextContent(
      '6 school items are open.',
    );
  });

  it('toggles routine anchors and nutrition checklist items and updates progress', () => {
    render(
      <MemoryRouter initialEntries={['/?tab=life']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.click(document.querySelector('[data-testid="life-tab-goals"]')!);
    const goalCards = document.querySelectorAll('.life-goals .life-goal');
    const routineCard = goalCards[2]!;
    const nutritionCard = goalCards[3]!;

    expect(routineCard.querySelector('.life-goal-item')).toBeInTheDocument();
    expect(document.querySelectorAll('.life-goal-chart')).toHaveLength(4);
    const chartFor = (label: string) =>
      Array.from(document.querySelectorAll('.life-goal-chart')).find(
        (chart) => chart.querySelector('.life-goal-chart-label')?.textContent === label,
      );
    expect(chartFor('Routine anchors')).toHaveTextContent('50%');
    expect(chartFor('Nutrition checklist')).toHaveTextContent('50%');

    const routineNotDone = routineCard.querySelector('.life-goal-item[aria-pressed="false"]')!;
    const routineDone = routineCard.querySelector('.life-goal-item[aria-pressed="true"]')!;
    const nutritionNotDone = nutritionCard.querySelector('.life-goal-item[aria-pressed="false"]')!;
    const nutritionDone = nutritionCard.querySelector('.life-goal-item[aria-pressed="true"]')!;

    fireEvent.click(routineNotDone);
    expect(routineNotDone).toHaveAttribute('aria-pressed', 'true');
    expect(chartFor('Routine anchors')).toHaveTextContent('75%');

    fireEvent.click(routineNotDone);
    fireEvent.click(routineDone);
    expect(routineDone).toHaveAttribute('aria-pressed', 'false');
    expect(chartFor('Routine anchors')).toHaveTextContent('25%');

    fireEvent.click(nutritionNotDone);
    expect(nutritionNotDone).toHaveAttribute('aria-pressed', 'true');
    expect(chartFor('Nutrition checklist')).toHaveTextContent('75%');

    fireEvent.click(nutritionNotDone);
    fireEvent.click(nutritionDone);
    expect(nutritionDone).toHaveAttribute('aria-pressed', 'false');
    expect(chartFor('Nutrition checklist')).toHaveTextContent('25%');

    fireEvent.click(document.querySelector('[data-testid="life-tab-goals"]')!);
    const summaryCounts = Array.from(
      document.querySelectorAll('.life-goal-summary .life-summary-item strong'),
    ).map((n) => n.textContent);
    expect(summaryCounts).toEqual(['0 / 7', '0 / 5', '1 / 4', '1 / 4']);
  });

  it.each([
    ['school', 'panel-school'],
    ['fitness', 'panel-fitness'],
    ['money', 'panel-money'],
    ['engine', 'panel-orbital'],
  ] as const)(
    'unmounts LifeStation and clears clock interval when switching to %s',
    (target, expectedPanelId) => {
      const clearIntervalSpy = vi.spyOn(window, 'clearInterval');
      render(
        <MemoryRouter initialEntries={['/?tab=life']}>
          <AppRoutes />
        </MemoryRouter>,
      );

      fireEvent.click(document.querySelector(`[data-testid="dock-${target}"]`)!);
      act(() => {
        vi.advanceTimersByTime(160);
      });

      expect(document.getElementById('panel-life')).not.toBeInTheDocument();
      expect(document.getElementById(expectedPanelId)).toBeInTheDocument();
      expect(clearIntervalSpy).toHaveBeenCalled();
    },
  );

  describe('S3 Today derivations and markup hooks', () => {
    type TodayHelpers = {
      parseLeadingCourseCode?: (text: string) => { course: string | null; rest: string };
      coursePillTone?: (course: string | null | undefined) => 'blue' | 'teal';
      countHarnessStatuses?: (specs: readonly { holoStatus: 'working' | 'idle' | 'attention' | 'offline' }[]) => {
        running: number;
        idle: number;
        error: number;
        offline: number;
        summary: string;
        ariaLabel: string;
      };
      computeDueUrgency?: (due: Date | null, now: Date) => {
        tone: 'overdue' | 'today' | 'tomorrow' | 'neutral';
        badge: string;
        month: string;
        day: string;
      };
    };
    const helpers = todayHelpers as TodayHelpers;

    it('parses leading course codes and maps prefix tones without inventing courses', () => {
      expect(helpers.parseLeadingCourseCode?.('PHYS-131 Exam 1 review & Kinematics check')).toEqual({
        course: 'PHYS-131',
        rest: ' Exam 1 review & Kinematics check',
      });
      expect(helpers.parseLeadingCourseCode?.('CHEM-107 Partial Lab Report Methods')).toEqual({
        course: 'CHEM-107',
        rest: ' Partial Lab Report Methods',
      });
      expect(helpers.parseLeadingCourseCode?.('Upper body push/pull + 45m hitting conditioning')).toEqual({
        course: null,
        rest: 'Upper body push/pull + 45m hitting conditioning',
      });
      expect(helpers.coursePillTone?.('CHEM-107')).toBe('teal');
      expect(helpers.coursePillTone?.('PHYS-131')).toBe('blue');
      expect(helpers.coursePillTone?.('MATH-224/225')).toBe('blue');
    });

    it('derives agent status tally counts against HARNESS_SPECS', () => {
      const tally = helpers.countHarnessStatuses?.(HARNESS_SPECS);
      expect(tally).toEqual({
        running: 4,
        idle: 1,
        error: 2,
        offline: 1,
        summary: '4 running · 1 idle · 2 error · 1 offline',
        ariaLabel: '4 running, 1 idle, 2 error, 1 offline',
      });
    });

    it('derives calendar-day urgency badges and handles null due dates', () => {
      const base = new Date(2026, 11, 5, 22, 0, 0);
      expect(helpers.computeDueUrgency?.(new Date(2026, 11, 3, 8, 0, 0), base)).toEqual({
        tone: 'overdue',
        badge: '2d overdue',
        month: 'Dec',
        day: '3',
      });
      expect(helpers.computeDueUrgency?.(new Date(2026, 11, 5, 1, 0, 0), base)?.badge).toBe('Today');
      expect(helpers.computeDueUrgency?.(new Date(2026, 11, 6, 9, 0, 0), base)?.badge).toBe('Tomorrow');
      expect(helpers.computeDueUrgency?.(new Date(2026, 11, 10, 9, 0, 0), base)?.badge).toBe('Dec 10');
      expect(helpers.computeDueUrgency?.(null, base)).toEqual({
        tone: 'neutral',
        badge: '—',
        month: '—',
        day: '—',
      });
    });

    it('renders split agent tally capsule and Due Soon urgency badges in Today view', () => {
      render(
        <MemoryRouter initialEntries={['/?tab=life']}>
          <AppRoutes />
        </MemoryRouter>,
      );
      const inspector = document.getElementById('life-inspector')!;
      expect(inspector).toHaveTextContent('4 running · 1 idle · 2 error · 1 offline');
      expect(inspector).toHaveTextContent('4 running, 1 idle, 2 error, 1 offline');
      const dueRows = document.querySelectorAll('.life-due .life-due-row');
      expect(dueRows).toHaveLength(4);
      expect(dueRows[0]).toHaveAttribute('data-urgency');

      const scrollGrid = document.querySelector('.life-grid[data-life-pane="today"]');
      expect(scrollGrid).toHaveAttribute('tabindex', '0');
      expect(scrollGrid).toHaveAttribute('aria-label');
      expect(inspector).toHaveAttribute('tabindex', '0');
      expect(document.getElementById('life-strip')).toHaveAttribute('tabindex', '0');
    });
  });
});
