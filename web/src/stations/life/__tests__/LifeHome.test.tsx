import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { INITIAL_SCHOOL_DUE_ITEMS, type SchoolDueItem } from '../../../data/school';
import type { LedgerReadResult } from '../../../ledger/ledgerContract';
import { StationProvider, useStation } from '../../../shell';
import { resetLifeSelection } from '../lifeSelection';
import { buildLifeStations, dueRows, summarizeSchoolHome } from '../lifeHomeModel';

const FROZEN_NOW = new Date('2026-12-01T15:00:00.000Z');

const RUNNING_AND_QUEUED: LedgerReadResult = {
  state: 'live',
  source: 'engine_ledger',
  fetched_at: '2026-12-01T14:55:00.000Z',
  runs: [
    {
      run_id: 'run-1',
      command_id: 'cmd-1',
      state: 'running',
      started_at: '2026-12-01T14:50:00.000Z',
      ended_at: null,
      receipt_ref: null,
    },
    {
      run_id: 'run-2',
      command_id: 'cmd-2',
      state: 'queued',
      started_at: '2026-12-01T14:51:00.000Z',
      ended_at: null,
      receipt_ref: null,
    },
  ],
};

describe('Life home helpers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FROZEN_NOW);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('summarizes real school due items without inventing clock times', () => {
    const summary = summarizeSchoolHome([...INITIAL_SCHOOL_DUE_ITEMS], FROZEN_NOW);
    expect(summary.headline).toBe('School: open the board');
    expect(summary.why).toBe(
      '1 due today, 2 overdue. Opening the board reads only; nothing submits.',
    );
    expect(summary.stationMeta).toBe('1 due today, 2 overdue.');
    expect(summary.stationRight).toBe('Sample');
    expect(summary.why).not.toMatch(/\d{1,2}:\d{2}/);
  });

  it('reports empty and undated school states honestly', () => {
    const empty = summarizeSchoolHome(
      INITIAL_SCHOOL_DUE_ITEMS.map((item) => ({ ...item, done: true })),
      FROZEN_NOW,
    );
    expect(empty.headline).toBe('School: nothing due today');
    expect(empty.why).toBe('No open School items. Opening the board reads only; nothing submits.');
    expect(empty.stationMeta).toBe('No open items.');
    expect(empty.stationRight).toBe('Sample');

    const undated: SchoolDueItem[] = [
      { id: 'u-1', course: 'PHIL-150', text: 'Reading brief', meta: 'PHIL-150', done: false },
    ];
    const undatedSummary = summarizeSchoolHome(undated, FROZEN_NOW);
    expect(undatedSummary.why).toBe(
      '1 open item not due today. Opening the board reads only; nothing submits.',
    );
    expect(undatedSummary.stationMeta).toBe('1 open.');
  });

  it('maps station rows from real data and honest ledger states', () => {
    const school = summarizeSchoolHome([...INITIAL_SCHOOL_DUE_ITEMS], FROZEN_NOW);
    const live = buildLifeStations({
      now: FROZEN_NOW,
      school,
      ledgerStatus: 'live',
      ledgerResult: RUNNING_AND_QUEUED,
    });
    expect(live.map((row) => row.label)).toEqual([
      'School',
      'Fitness',
      'Money',
      'Knowledge',
      'Engine',
    ]);
    expect(live[0]).toMatchObject({
      meta: '1 due today, 2 overdue.',
      right: 'Sample',
    });
    expect(live[1]).toMatchObject({ meta: 'Demo data only. No live sync.', right: 'Sample' });
    expect(live[2]).toMatchObject({ meta: 'Paper account only. No order path.', right: 'Paper' });
    expect(live[3]).toMatchObject({
      meta: 'Unavailable. Never shown as live.',
      right: 'Unknown',
    });
    expect(live[4]).toMatchObject({
      meta: '1 active run. Queue 1.',
      short: '1 run · queue 1',
      right: 'Live',
    });

    const unprobed = buildLifeStations({
      now: FROZEN_NOW,
      school,
      ledgerStatus: 'idle',
      ledgerResult: null,
    });
    expect(unprobed[4]).toMatchObject({
      meta: 'Not probed. No run status.',
      right: 'Unprobed',
    });
    const denied = buildLifeStations({
      now: FROZEN_NOW,
      school,
      ledgerStatus: 'denied',
      ledgerResult: { state: 'denied' },
    });
    expect(denied[4]).toMatchObject({ meta: 'Ledger denied. No run status.', right: 'Denied' });
    const unavailable = buildLifeStations({
      now: FROZEN_NOW,
      school,
      ledgerStatus: 'unavailable',
      ledgerResult: { state: 'unavailable' },
    });
    expect(unavailable[4]).toMatchObject({
      meta: 'Ledger unavailable. No run status.',
      right: 'Unavailable',
    });
  });
});

describe('Life home', () => {
  function renderLife() {
    render(
      <MemoryRouter initialEntries={['/?tab=life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    return document.querySelector<HTMLElement>('[data-testid="life-home"]')!;
  }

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

  it('renders one next action, the body, five stations and a never-submitting draft', () => {
    const home = renderLife();
    expect(home).toBeInTheDocument();
    expect(within(home).getByRole('button', { name: 'Command ⌘K' })).toBeInTheDocument();
    expect(within(home).getByRole('button', { name: 'Ask Veta' })).toBeInTheDocument();

    const oldest = dueRows(INITIAL_SCHOOL_DUE_ITEMS, FROZEN_NOW).rows[0]!.item;
    const headings = ofTheScreen(home, 'h1, h2, h3, h4').map((el) => [
      el.tagName,
      el.textContent,
    ]);
    expect(headings).toEqual([
      ['H1', 'Life'],
      ['H2', 'Now'],
      ['H3', oldest.text],
      ['H2', 'Due · 2 late'],
      ['H2', 'Today'],
      ['H2', 'Body'],
      ['H2', 'Stations'],
      ['H2', 'Veta'],
      ['H2', 'Activity'],
      ['H2', 'Paper account'],
    ]);

    expect(screen.getByTestId('life-next-why')).toHaveTextContent('2 days late, oldest of 2');
    expect(within(home).getByRole('button', { name: 'Open School board' })).toHaveAttribute(
      'title',
      'Opens School. Selecting work never submits it.',
    );

    const stationButtons = Array.from(
      home.querySelectorAll<HTMLButtonElement>('[data-life-station]'),
    );
    expect(stationButtons.map((b) => b.dataset.lifeStation)).toEqual([
      'school',
      'fitness',
      'money',
      'knowledge',
      'engine',
    ]);
    expect(
      stationButtons.map((b) => b.querySelector('[data-life-station-label]')?.textContent),
    ).toEqual(['School', 'Fitness', 'Money', 'Knowledge', 'Engine']);
    expect(stationButtons[0]).toHaveTextContent('1 due today, 2 overdue.');
    expect(stationButtons[0]).toHaveTextContent('Sample');
    expect(stationButtons[0]).not.toHaveTextContent(/\bToday\b/);
    expect(home).toHaveTextContent('Demo data only. No live sync.');
    expect(home).toHaveTextContent('Paper account only. No order path.');
    expect(home).toHaveTextContent('Unavailable. Never shown as live.');
    expect(home).toHaveTextContent('Not probed. No run status.');

    const draft = within(home).getByLabelText('Shared draft');
    expect(draft).toHaveAttribute('placeholder', 'Type a command or ask Veta');
    expect(home).toHaveTextContent('Draft never submits.');
    expect(home).toHaveTextContent('Session position: empty · not saved across reloads');
    expect(within(home).queryByRole('button', { name: /send/i })).not.toBeInTheDocument();
    expect(home.querySelector('button[type="submit"], input[type="submit"]')).toBeNull();
  });

  // The hologram's own heading and badge are not shown here: the Body panel around it has them.
  const ofTheScreen = (home: HTMLElement, what: string) =>
    Array.from(home.querySelectorAll(what)).filter(
      (el) => !el.closest('[data-testid="body-hologram"]'),
    );

  it('names no planet and shows a source on every panel', () => {
    const home = renderLife();
    expect(home).not.toHaveTextContent(/\b(Sun|Mars|Venus|Jupiter|Saturn|Earth)\b/);
    const panels = ofTheScreen(home, 'h2');
    expect(ofTheScreen(home, '[data-part="truth"]')).toHaveLength(panels.length);
    for (const badge of ofTheScreen(home, '[data-part="truth"]')) {
      expect(badge).toHaveTextContent(/SAMPLE|STALE|UNKNOWN/i);
    }
  });

  it('never presents demo stations as live or synced', () => {
    const home = renderLife();
    expect(home).not.toHaveTextContent(/Last synced/);
    expect(home).not.toHaveTextContent(/Live · as of/);
    expect(home).not.toHaveTextContent('LIVE');
  });

  it('has one 3D scene, the body hologram in its slot, and no other picture', () => {
    const home = renderLife();
    expect(home.querySelectorAll('img, video')).toHaveLength(0);
    const scenes = home.querySelectorAll('canvas');
    expect(scenes).toHaveLength(1);
    expect(scenes[0]!.closest('[data-testid="life-hero"]')).not.toBeNull();
  });

  it('opens School from Open School board', () => {
    renderLife();
    fireEvent.click(screen.getByRole('button', { name: 'Open School board' }));
    expect(document.documentElement.dataset.domain).toBe('school');
    expect(document.getElementById('panel-school')).toBeInTheDocument();
  });

  it.each([
    ['Fitness', 'fitness', 'panel-fitness'],
    ['Money', 'money', 'panel-money'],
    ['Knowledge', 'knowledge', 'panel-knowledge'],
    ['Engine', 'engine', 'panel-orbital'],
  ] as const)('opens %s directly from its row', (_label, domain, panelId) => {
    renderLife();
    fireEvent.click(screen.getByTestId(`life-home-station-${domain}`));
    expect(document.documentElement.dataset.domain).toBe(domain);
    expect(document.getElementById(panelId)).toBeInTheDocument();
  });

  it('shares one draft between Life home and Veta in memory only and says it is not saved across reloads', () => {
    const home = renderLife();
    const homeInput = within(home).getByLabelText('Shared draft');
    fireEvent.change(homeInput, { target: { value: 'Plan tomorrow' } });
    expect(homeInput).toHaveValue('Plan tomorrow');
    expect(home).toHaveTextContent(
      /Session position: cursor \d+ of 13 · edited \d{2}:\d{2} · not saved across reloads/,
    );
    expect(localStorage.getItem('vetaos.sharedDraft')).toBeNull();

    fireEvent.click(within(home).getByRole('button', { name: 'Ask Veta' }));
    const drawerInput = document.getElementById('veta-ai-input') as HTMLInputElement;
    expect(document.getElementById('veta-ai-drawer')).toHaveAttribute('data-open', 'true');
    expect(drawerInput).toHaveValue('Plan tomorrow');

    fireEvent.change(drawerInput, { target: { value: 'Updated draft' } });
    expect(homeInput).toHaveValue('Updated draft');
    expect(localStorage.getItem('vetaos.sharedDraft')).toBeNull();
  });

  it('ignores an existing stored draft without reading or deleting it and loses the draft on remount', () => {
    const raw = JSON.stringify({
      text: 'Existing private draft',
      savedAt: '2026-12-01T14:00:00.000Z',
      caret: 999,
      length: 999,
    });
    localStorage.setItem('vetaos.sharedDraft', raw);
    const getItem = vi.spyOn(Storage.prototype, 'getItem');
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem');

    const first = render(
      <MemoryRouter initialEntries={['/?tab=life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const draftKeyCalls = (calls: readonly (readonly unknown[])[]) =>
      calls.filter(([key]) => key === 'vetaos.sharedDraft');

    expect(draftKeyCalls(getItem.mock.calls)).toEqual([]);
    const homeInput = screen.getByLabelText('Shared draft');
    expect(homeInput).toHaveValue('');
    fireEvent.change(homeInput, { target: { value: 'Session only' } });
    expect(draftKeyCalls(setItem.mock.calls)).toEqual([]);
    expect(draftKeyCalls(removeItem.mock.calls)).toEqual([]);

    first.unmount();
    render(
      <MemoryRouter initialEntries={['/?tab=life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByLabelText('Shared draft')).toHaveValue('');
    expect(draftKeyCalls(setItem.mock.calls)).toEqual([]);
    expect(draftKeyCalls(removeItem.mock.calls)).toEqual([]);
    getItem.mockRestore();
    setItem.mockRestore();
    removeItem.mockRestore();
    expect(localStorage.getItem('vetaos.sharedDraft')).toBe(raw);
  });

  it('clamps draft caret positions to the text length', () => {
    function DraftProbe() {
      const { draft, draftCaret, draftLength, setDraft } = useStation();
      return (
        <>
          <button type="button" onClick={() => setDraft('abc', 99)}>
            above
          </button>
          <button type="button" onClick={() => setDraft('abc', -4)}>
            below
          </button>
          <button type="button" onClick={() => setDraft('abc', Number.NaN)}>
            nan
          </button>
          <output data-testid="draft-probe">{`${draft}|${draftCaret}|${draftLength}`}</output>
        </>
      );
    }
    render(
      <MemoryRouter initialEntries={['/?tab=life']}>
        <StationProvider>
          <DraftProbe />
        </StationProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'above' }));
    expect(screen.getByTestId('draft-probe')).toHaveTextContent('abc|3|3');
    fireEvent.click(screen.getByRole('button', { name: 'below' }));
    expect(screen.getByTestId('draft-probe')).toHaveTextContent('abc|0|3');
    fireEvent.click(screen.getByRole('button', { name: 'nan' }));
    expect(screen.getByTestId('draft-probe')).toHaveTextContent('abc|3|3');
  });

  it('opens the Command palette from the Veta panel', () => {
    renderLife();
    fireEvent.click(screen.getByRole('button', { name: 'Command ⌘K' }));
    expect(document.getElementById('command-palette')).toHaveAttribute('open');
  });

  it('keeps the Today hooks that the shell and other stations read', () => {
    renderLife();
    expect(document.querySelector('.life-grid')).toBeInTheDocument();
    expect(document.querySelectorAll('.life-glance-value')).toHaveLength(3);
    expect(document.querySelector('.life-due .life-due-row')).toBeInTheDocument();
    expect(document.getElementById('life-inspector')).toBeInTheDocument();
    expect(document.getElementById('life-strip')).toBeInTheDocument();
  });
});
