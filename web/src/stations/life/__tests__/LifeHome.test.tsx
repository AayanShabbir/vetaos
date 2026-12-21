import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { INITIAL_SCHOOL_DUE_ITEMS, type SchoolDueItem } from '../../../data/school';
import type { LedgerReadResult } from '../../../ledger/ledgerContract';
import { StationProvider, useStation } from '../../../shell';
import { resetLifeSelection } from '../lifeSelection';
import { buildLifeStations, summarizeSchoolHome } from '../lifeHomeModel';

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

describe('G01 Life Sun home helpers', () => {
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
      'Example data · 1 due today, 2 overdue. Opening the board reads only; nothing submits.',
    );
    expect(summary.stationMeta).toBe('Example data · 1 due today, 2 overdue.');
    expect(summary.stationRight).toBe('Example');
    expect(summary.why).not.toMatch(/\d{1,2}:\d{2}/);
  });

  it('reports empty and undated school states honestly', () => {
    const empty = summarizeSchoolHome(
      INITIAL_SCHOOL_DUE_ITEMS.map((item) => ({ ...item, done: true })),
      FROZEN_NOW,
    );
    expect(empty.headline).toBe('School: nothing due today');
    expect(empty.why).toBe(
      'Example data · No open School items. Opening the board reads only; nothing submits.',
    );
    expect(empty.stationMeta).toBe('Example data · No open items.');
    expect(empty.stationRight).toBe('Example');

    const undated: SchoolDueItem[] = [
      { id: 'u-1', course: 'PHIL-150', text: 'Reading brief', meta: 'PHIL-150', done: false },
    ];
    const undatedSummary = summarizeSchoolHome(undated, FROZEN_NOW);
    expect(undatedSummary.why).toBe(
      'Example data · 1 open item not due today. Opening the board reads only; nothing submits.',
    );
    expect(undatedSummary.stationMeta).toBe('Example data · 1 open.');
  });

  it('maps station rows from real data and honest ledger states', () => {
    const school = summarizeSchoolHome([...INITIAL_SCHOOL_DUE_ITEMS], FROZEN_NOW);
    const live = buildLifeStations({
      school,
      ledgerStatus: 'live',
      ledgerResult: RUNNING_AND_QUEUED,
    });
    expect(live.map((row) => row.label)).toEqual([
      'School · Mars',
      'Fitness · Venus',
      'Money · Jupiter',
      'Knowledge · Saturn',
      'Engine · Earth',
    ]);
    expect(live[0]).toMatchObject({
      meta: 'Example data · 1 due today, 2 overdue.',
      right: 'Example',
    });
    expect(live[1]).toMatchObject({ meta: 'Demo data only. No live sync.', right: 'Demo' });
    expect(live[2]).toMatchObject({ meta: 'Paper account only. No order path.', right: 'Paper' });
    expect(live[3]).toMatchObject({
      meta: 'Unavailable. Never shown as live.',
      right: 'Unavailable',
    });
    expect(live[4]).toMatchObject({ meta: '1 active run. Queue 1.', right: '1 run' });

    const unprobed = buildLifeStations({ school, ledgerStatus: 'idle', ledgerResult: null });
    expect(unprobed[4]).toMatchObject({
      meta: 'Not probed. No run status.',
      right: 'Unprobed',
    });
    const denied = buildLifeStations({
      school,
      ledgerStatus: 'denied',
      ledgerResult: { state: 'denied' },
    });
    expect(denied[4]).toMatchObject({ meta: 'Ledger denied. No run status.', right: 'Denied' });
    const unavailable = buildLifeStations({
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

describe('G01 Life Sun home slice', () => {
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

  it('renders one next action, five planet entries and a never-submitting draft', () => {
    const home = renderLife();
    expect(home).toBeInTheDocument();
    expect(home).toHaveTextContent('Life');
    expect(home).toHaveTextContent('Sun home · one next action · Today, Week, Goals');
    expect(within(home).getByText('Example data')).toBeInTheDocument();
    expect(within(home).getByRole('button', { name: 'Command ⌘K' })).toBeInTheDocument();
    expect(within(home).getByRole('button', { name: 'Veta' })).toBeInTheDocument();

    const headings = Array.from(home.querySelectorAll('h1, h2, h3, h4')).map((el) => [
      el.tagName,
      el.textContent,
    ]);
    expect(headings).toEqual([
      ['H1', 'Life'],
      ['H2', 'Next action'],
      ['H3', 'School: open the board'],
      ['H2', 'Stations'],
      ['H3', 'Direct planet entry'],
      ['H2', 'Draft'],
      ['H3', 'Session position'],
    ]);

    expect(home).toHaveTextContent(
      'Why: Example data · 1 due today, 2 overdue. Opening the board reads only; nothing submits.',
    );
    expect(within(home).getByRole('button', { name: 'Open School board' })).toBeInTheDocument();
    expect(home).toHaveTextContent(
      'Opens School on Mars. Selecting work never submits it.',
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
    expect(stationButtons.map((b) => b.querySelector('[data-life-station-label]')?.textContent)).toEqual([
      'School · Mars',
      'Fitness · Venus',
      'Money · Jupiter',
      'Knowledge · Saturn',
      'Engine · Earth',
    ]);
    expect(home).toHaveTextContent('Example data · 1 due today, 2 overdue.');
    const schoolRow = within(home).getByText('School · Mars').closest('button')!;
    expect(schoolRow).toHaveTextContent('Example data · 1 due today, 2 overdue.');
    expect(schoolRow).toHaveTextContent('Example');
    expect(schoolRow).not.toHaveTextContent(/\bToday\b/);
    expect(home).toHaveTextContent('Demo data only. No live sync.');
    expect(home).toHaveTextContent('Paper account only. No order path.');
    expect(home).toHaveTextContent('Unavailable. Never shown as live.');
    expect(home).toHaveTextContent('Not probed. No run status.');

    const draft = within(home).getByLabelText('Shared draft');
    expect(draft).toHaveAttribute('placeholder', 'Type a command or ask Veta');
    expect(home).toHaveTextContent('Never submits');
    expect(home).toHaveTextContent('Example data · 1 due today, 2 overdue.');
    expect(home).toHaveTextContent('Example data');
    expect(home).toHaveTextContent(
      'One draft for Veta, held in memory until reload. Command palette stays a command search. Draft never submits.',
    );
    expect(home).toHaveTextContent('Session position: empty · not saved across reloads');
    expect(within(home).queryByRole('button', { name: /send/i })).not.toBeInTheDocument();
    expect(home.querySelector('button[type="submit"], input[type="submit"]')).toBeNull();
  });

  it('never presents demo stations as live or synced', () => {
    const home = renderLife();
    expect(home).not.toHaveTextContent(/Last synced/);
    expect(home).not.toHaveTextContent(/Live · as of/);
    expect(home).toHaveTextContent('Example data');
  });

  it('keeps the real SolarStage mounted and adds no fake scene', () => {
    const home = renderLife();
    expect(document.getElementById('solar-stage')).toBeInTheDocument();
    expect(home.querySelectorAll('img, canvas, video')).toHaveLength(0);
  });

  it('opens School on Mars from Open School board', () => {
    renderLife();
    fireEvent.click(screen.getByRole('button', { name: 'Open School board' }));
    expect(document.documentElement.dataset.domain).toBe('school');
    expect(document.getElementById('panel-school')).toBeInTheDocument();
  });

  it.each([
    ['Fitness · Venus', 'fitness', 'panel-fitness'],
    ['Money · Jupiter', 'money', 'panel-money'],
    ['Knowledge · Saturn', 'knowledge', 'panel-knowledge'],
    ['Engine · Earth', 'engine', 'panel-orbital'],
  ] as const)('opens %s directly from its planet entry', (label, domain, panelId) => {
    renderLife();
    const row = screen.getByText(label).closest('button')!;
    fireEvent.click(row);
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
    expect(home).toHaveTextContent('held in memory until reload');
    expect(localStorage.getItem('vetaos.sharedDraft')).toBeNull();

    fireEvent.click(within(home).getByRole('button', { name: 'Veta' }));
    const drawerInput = document.getElementById('veta-ai-input') as HTMLInputElement;
    expect(document.getElementById('veta-ai-drawer')).toHaveAttribute('data-open', 'true');
    expect(drawerInput).toHaveValue('Plan tomorrow');

    fireEvent.change(drawerInput, { target: { value: 'Updated draft' } });
    expect(homeInput).toHaveValue('Updated draft');
    expect(localStorage.getItem('vetaos.sharedDraft')).toBeNull();
  });

  it('ignores an existing stored draft without reading or deleting it and loses the draft on remount', () => {
    const raw = JSON.stringify({ text: 'Existing private draft', savedAt: '2026-12-01T14:00:00.000Z', caret: 999, length: 999 });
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
          <button type="button" onClick={() => setDraft('abc', 99)}>above</button>
          <button type="button" onClick={() => setDraft('abc', -4)}>below</button>
          <button type="button" onClick={() => setDraft('abc', Number.NaN)}>nan</button>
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

  it('opens the Command palette from the header action', () => {
    renderLife();
    fireEvent.click(screen.getByRole('button', { name: 'Command ⌘K' }));
    expect(document.getElementById('command-palette')).toHaveAttribute('open');
  });

  it('preserves the existing Today list below the Sun home slice', () => {
    renderLife();
    expect(document.querySelector('.life-grid')).toBeInTheDocument();
    expect(document.querySelectorAll('.life-glance-value')).toHaveLength(3);
    expect(document.querySelector('.life-due .life-due-row')).toBeInTheDocument();
    expect(document.getElementById('life-inspector')).toBeInTheDocument();
    expect(document.getElementById('life-strip')).toBeInTheDocument();
  });
});
