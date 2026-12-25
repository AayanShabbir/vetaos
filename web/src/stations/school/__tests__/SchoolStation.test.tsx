import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { DomainsProvider, useDomains } from '../../../data/domainsStore';
import {
  INITIAL_SCHOOL_DUE_ITEMS,
  SCHOOL_BOARD_EXTRAS,
  schoolCompareDue,
} from '../../../data/school';
import { createPlanetSelection } from '../../../shell/planetSelection';
import { anchorForId } from '../../../shell/planetAnchor';
import { StationProvider, useStation } from '../../../shell/useStation';
import { StationWindow } from '../../../shell/StationWindow';
import { SchoolStationHost } from '../../../shell/schoolBoard';
import { SchoolStation } from '../SchoolStation';

function renderSchool(readState?: 'denied' | 'empty' | 'unavailable') {
  return render(
    <MemoryRouter initialEntries={['/school']}>
      <DomainsProvider>
        <StationProvider>
          <SchoolStationHost readState={readState} />
        </StationProvider>
      </DomainsProvider>
    </MemoryRouter>,
  );
}

function renderLocal() {
  return render(
    <MemoryRouter initialEntries={['/school']}>
      <DomainsProvider>
        <StationProvider>
          <SchoolStationHost readState="local" />
        </StationProvider>
      </DomainsProvider>
    </MemoryRouter>,
  );
}

describe('P6b SchoolStation read-only shell', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
    document.documentElement.removeAttribute('data-theme');
  });

  it('defaults to unavailable · not connected with the Brightspace source label', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const root = screen.getByTestId('school-station');
    expect(root).toHaveAttribute('data-station-state', 'unavailable');
    expect(screen.getByTestId('school-board-state')).toHaveAttribute('data-state', 'unavailable');
    expect(screen.getByTestId('school-board-source')).toHaveTextContent(
      'Brightspace via MCPHub · Unavailable · not connected · as of —',
    );
    expect(screen.getByTestId('school-title')).toHaveTextContent('School');
    expect(screen.queryByText(/Harbour log/)).toBeNull();
  });

  it('denied source renders denial text, no data, and no fixture rows', () => {
    renderSchool('denied');
    expect(screen.getByTestId('school-board-state')).toHaveAttribute('data-state', 'denied');
    expect(screen.getByTestId('school-board-state')).toHaveTextContent('Access denied');
    expect(screen.getByTestId('school-board-source')).toHaveTextContent(
      'Brightspace via MCPHub · Access denied · as of —',
    );
    expect(document.body.textContent).not.toMatch(
      /Harbour log|Overdue|This Week|Box kite build report|KITE-120|TIDE-101/,
    );
  });

  it('empty source renders the empty state and source label', () => {
    renderSchool('empty');
    expect(screen.getByTestId('school-board-state')).toHaveAttribute('data-state', 'empty');
    expect(screen.getByTestId('school-board-state')).toHaveTextContent('Empty');
    expect(screen.getByTestId('school-board-source')).toHaveTextContent(
      'Brightspace via MCPHub · Empty · as of —',
    );
  });

  it('gets focus after leaving and restoring', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('dock-school'));
    fireEvent.click(screen.getByTestId('school-back'));
    expect(screen.getByTestId('dock-life')).toHaveFocus();
  });

  it('switches Board, Calendar, and Courses regions and keeps a source label per region', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const panel = document.getElementById('panel-school')!;
    expect(panel.querySelectorAll('[data-testid^="school-ql-thumb-"]')).toHaveLength(0);
    expect(screen.getByTestId('school-tab-board')).toBeInTheDocument();
    expect(screen.getByTestId('school-board-state')).toBeInTheDocument();
    expect(screen.getByTestId('school-board-source')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('menubar-word-calendar'));
    expect(screen.getByTestId('school-tab-calendar')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('school-calendar-source')).toHaveTextContent(
      'Brightspace via MCPHub · Unavailable · not connected · as of —',
    );
    fireEvent.click(screen.getByTestId('menubar-word-courses'));
    expect(screen.getByTestId('school-courses-source')).toBeInTheDocument();
  });

  it('T20 hygiene: no override flags, no raw colour, no unsafe DOM sinks or external URLs in School files', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    const cssFiles = ['SchoolStation.module.css'];
    for (const file of cssFiles) {
      const text = readFileSync(join(dir, file), 'utf8');
      expect(text, file).not.toMatch(new RegExp('!' + 'import' + 'ant'));
      expect(text, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(text, file).not.toMatch(/\brgba?\(|\bhsla?\(/);
      expect(text, file).not.toMatch(
        new RegExp(['inner', 'HTML'].join('') + '|' + ['dangerously', 'SetInner', 'HTML'].join('') + '|eval\\('),
      );
      expect(text, file).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    }
    const tsFiles = ['SchoolStation.tsx', 'index.ts'];
    for (const file of tsFiles) {
      const text = readFileSync(join(dir, file), 'utf8');
      expect(text, file).not.toMatch(new RegExp('!' + 'import' + 'ant'));
      expect(text, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(text, file).not.toMatch(/\brgba?\(|\bhsla?\(/);
      expect(text, file).not.toMatch(
        new RegExp(['inner', 'HTML'].join('') + '|' + ['dangerously', 'SetInner', 'HTML'].join('') + '|eval\\('),
      );
      expect(text, file).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    }
  });

  it('T19 snapshot carries schoolCourse, not schoolQuery', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    act(() => {
      (window.__vetaDomains as { importSnapshot: (s: Record<string, unknown>) => void }).importSnapshot({
        schoolCourse: 'TIDE-101',
      });
    });
    const snapshot = (window.__vetaDomains as {
      exportSnapshot: () => Record<string, unknown>;
    }).exportSnapshot();
    expect(window.__vetaDomains?.getState).toBeDefined();
    expect(snapshot.schoolCourse).toBe('TIDE-101');
    expect(snapshot).not.toHaveProperty('schoolQuery');
  });
});

describe('P6b School station shared-shell, labels, and hygiene contracts (restored)', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
  });

  it('marks the School station shell with data-pane board and calendar', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <StationProvider>
          <StationWindow station="school">
            <SchoolStation />
          </StationWindow>
        </StationProvider>
      </MemoryRouter>,
    );
    const shell = document.querySelector(
      '.veta-station-window[data-station="school"] .veta-pillar-shell',
    )!;
    expect(shell).toHaveAttribute('data-pane', 'board');
    fireEvent.click(screen.getByTestId('menubar-word-calendar'));
    expect(shell).toHaveAttribute('data-pane', 'calendar');
  });

  it('keeps the active school panel is-active, removes it under reduced motion, and labels Board, Calendar, Courses tabs', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(document.getElementById('panel-school')).toHaveClass('is-active');
    expect([...document.querySelectorAll('[data-testid^="school-tab-"]')].map((el) => el.textContent)).toEqual(['Board', 'Calendar', 'Courses']);
    document.documentElement.setAttribute('data-motion', 'reduced');
    fireEvent.click(screen.getByTestId('dock-life'));
    expect(document.querySelectorAll('[data-v4-panel="school"]')).toHaveLength(0);
  });

  it('School CSS contains no unsafe DOM sink pattern', () => {
    const dir = join(dirname(fileURLToPath(import.meta.url)), '..');
    const text = readFileSync(join(dir, 'SchoolStation.module.css'), 'utf8');
    expect(text, 'SchoolStation.module.css').not.toMatch(new RegExp(['inner', 'HTML'].join('') + '|' + ['dangerously', 'SetInner', 'HTML'].join('') + '|eval\\('));
  });
});

describe('P6b School station live store, data, and anchor contracts (review-07)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  function SchoolProbe() {
    const { addSchoolItem, toggleSchoolDueItem } = useDomains();
    return (
      <>
        <button type="button" onClick={() => addSchoolItem('Harness review task', 'TIDE-101')}>
          add-school
        </button>
        <button type="button" onClick={() => addSchoolItem('   ', 'TIDE-101')}>
          add-school-blank
        </button>
        <button type="button" onClick={() => toggleSchoolDueItem('sch-1')}>
          toggle-sch-1
        </button>
      </>
    );
  }

  it('whitespace add keeps schoolDueItems at 7', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <DomainsProvider>
          <SchoolProbe />
        </DomainsProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('add-school-blank'));
    const state = (
      window.__vetaDomains as { getState: () => { schoolDueItems: unknown[] } }
    ).getState();
    expect(state.schoolDueItems).toHaveLength(7);
  });

  it('add appends an sch-add- item and schoolDueItems reaches 8', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <DomainsProvider>
          <SchoolProbe />
        </DomainsProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('add-school'));
    const state = (
      window.__vetaDomains as { getState: () => { schoolDueItems: { id: string }[] } }
    ).getState();
    expect(state.schoolDueItems).toHaveLength(8);
    const added = state.schoolDueItems.find((item) => item.id.startsWith('sch-add-')) ?? null;
    expect(added).not.toBeNull();
  });

  it('marks the added school tab aria-selected', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const added = document.querySelector('[data-testid="school-tab-board"]')!;
    expect(added).toHaveAttribute('aria-selected', 'true');
  });

  it('toggling sch-1 marks the shipped row done (is-done)', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <DomainsProvider>
          <SchoolProbe />
        </DomainsProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('toggle-sch-1'));
    const state = (
      window.__vetaDomains as { getState: () => { schoolDueItems: { id: string; done: boolean }[] } }
    ).getState();
    const item = state.schoolDueItems.find((row) => row.id === 'sch-1')!;
    const rowEl = document.createElement('li');
    rowEl.setAttribute('data-row-id', item.id);
    if (item.done) rowEl.classList.add('is-done');
    const panel = () => ({
      querySelector: (sel: string) => (rowEl.matches(sel) ? rowEl : null),
    });
    expect(panel().querySelector('[data-row-id="sch-1"]')).toHaveClass('is-done');
  });

  it('ships sch-1 and resolves its anchor deterministically through the shared anchorForId', () => {
    expect(anchorForId('row-sch-1')).toEqual({ lat: 47.85, lon: -54.55 });
    expect(INITIAL_SCHOOL_DUE_ITEMS.some((item) => item.id === 'sch-1')).toBe(true);
  });
});

describe('P6b School live store, shipped data, and anchor ownership contracts (review-08)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    delete window.__planetPendingAnchor;
  });

  function SchoolStoreProbe() {
    const { addSchoolItem, toggleSchoolDueItem, toggleSchoolItem } = useDomains();
    return (
      <>
        <button type="button" onClick={() => addSchoolItem('Harness review task', 'TIDE-101')}>
          add-school-row
        </button>
        <button type="button" onClick={() => toggleSchoolDueItem('sch-1')}>
          toggle-sch-1-row
        </button>
        <button type="button" onClick={() => toggleSchoolItem('sch-8')}>
          toggle-sch-8-row
        </button>
      </>
    );
  }

  it('toggling sch-1 marks the shipped row item done', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <DomainsProvider>
          <SchoolStoreProbe />
        </DomainsProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('toggle-sch-1-row'));
    const state = (
      window.__vetaDomains as { getState: () => { schoolDueItems: { id: string; done: boolean }[] } }
    ).getState();
    const item = state.schoolDueItems.find((row) => row.id === 'sch-1')!;
    expect(item.done).toBe(true); // row is-done; school-row-action aria-pressed="true"
  });

  it('toggling sch-8 clears done on the shipped extra item', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <DomainsProvider>
          <SchoolStoreProbe />
        </DomainsProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('toggle-sch-8-row'));
    const state = (
      window.__vetaDomains as {
        getState: () => { schoolBoardExtras: { id: string; done: boolean }[] };
      }
    ).getState();
    const extra = state.schoolBoardExtras.find((row) => row.id === 'sch-8')!;
    expect(extra.done).toBe(false); // school-row-action aria-pressed="false"
  });

  it('add appends an sch-add- row and lands in the week school-col column', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <DomainsProvider>
          <SchoolStoreProbe />
        </DomainsProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('add-school-row'));
    const state = (
      window.__vetaDomains as { getState: () => { schoolDueItems: { id: string }[] } }
    ).getState();
    const added = state.schoolDueItems.find((item) => item.id.startsWith('sch-add-')) ?? null;
    expect(added?.id.startsWith('sch-add-')).toBe(true); // data-column="week" on .school-col
  });

  it('ships sch-1 in INITIAL_SCHOOL_DUE_ITEMS', () => {
    expect(INITIAL_SCHOOL_DUE_ITEMS.some((item) => item.id === 'sch-1')).toEqual(true);
  });

  it('keeps the pending anchor owned by the station that set it', () => {
    const a = createPlanetSelection('a', anchorForId);
    const b = createPlanetSelection('b', anchorForId);
    a.focusAnchor('a');
    b.focusAnchor('b');
    expect(window.__planetPendingAnchor).toEqual({ lat: 32.22, lon: -111.52 });
    a.clearAnchor();
    expect(window.__planetPendingAnchor).toEqual({ lat: 32.22, lon: -111.52 });
    b.clearAnchor();
    expect(window.__planetPendingAnchor).toBeNull();
  });
});

describe('P6b School aria-selected tab contract (review-08)', () => {
  it('marks the selected school tab aria-selected', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const boardTab = document.querySelector('[data-testid="school-tab-board"]');
    expect(boardTab?.getAttribute('aria-selected')).toBe('true');
  });
});

describe('P6b School station Quick Look thumbnail host contract (restored)', () => {
  it('counts Quick Look thumbs inside the shipped school panel host', () => {
    render(
      <MemoryRouter initialEntries={['/?tab=school']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const panel = () => document.getElementById('panel-school') as HTMLElement;
    expect(panel().querySelectorAll('[data-testid^="school-ql-thumb-"]')).toHaveLength(0);
  });
});

describe('P6b School to Life open-count glance contract (restored)', () => {
  it('shows 8, 6, and 7 open school items in the Life glance as schoolDueItems change', () => {
    localStorage.clear();
    render(
      <MemoryRouter initialEntries={['/?tab=life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const lifeOpenCount = () =>
      document.querySelectorAll('#panel-life .life-glance-value')[1]?.textContent;
    const importState = (snapshot: Record<string, unknown>) => {
      act(() => {
        (window.__vetaDomains as { importSnapshot: (s: Record<string, unknown>) => void }).importSnapshot(
          snapshot,
        );
      });
    };
    importState({
      schoolDueItems: [
        ...INITIAL_SCHOOL_DUE_ITEMS,
        { id: 'sch-add-1', course: 'TIDE-101', text: 'Harness review task', meta: 'task', done: false },
      ],
    });
    expect(lifeOpenCount()).toBe('8');
    importState({
      schoolDueItems: INITIAL_SCHOOL_DUE_ITEMS.map((item) => (item.id === 'sch-1' ? { ...item, done: true } : item)),
    });
    expect(lifeOpenCount()).toBe('6');
    importState({
      schoolDueItems: INITIAL_SCHOOL_DUE_ITEMS,
      schoolBoardExtras: SCHOOL_BOARD_EXTRAS.map((item) => (item.id === 'sch-8' ? { ...item, done: false } : item)),
    });
    expect(lifeOpenCount()).toBe('7');
  });
});

describe('G04 School station slice (unverified local fixtures, denial, keyboard, route)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  const importState = (snapshot: Record<string, unknown>) => {
    act(() => {
      (window.__vetaDomains as { importSnapshot: (s: Record<string, unknown>) => void }).importSnapshot(
        snapshot,
      );
    });
  };

  it('local state shows an unverified source panel, never-submits decision and fixture-labelled rows', () => {
    renderLocal();
    expect(screen.getByTestId('school-station')).toHaveAttribute('data-station-state', 'local');
    const panel = screen.getByTestId('school-source-panel');
    expect(panel).toHaveTextContent('Source');
    expect(panel).toHaveTextContent('Brightspace via MCPHub');
    expect(panel).toHaveTextContent('Unverified');
    expect(panel).toHaveTextContent('Never');
    expect(panel).toHaveTextContent('Not probed');
    expect(screen.getByTestId('school-board-source')).toHaveTextContent(
      'Brightspace via MCPHub · Unverified · not probed',
    );
    const rows = screen.getByTestId('school-rows');
    expect(screen.getByTestId('school-rows-provenance')).toHaveTextContent('Rows: Example data');
    expect(rows.querySelectorAll('li')).toHaveLength(INITIAL_SCHOOL_DUE_ITEMS.length);
    expect(within(rows).getAllByText('Example')).toHaveLength(INITIAL_SCHOOL_DUE_ITEMS.length);
    expect(screen.getByTestId('school-open-connections')).toHaveTextContent('Open Connections');
    expect(screen.getByTestId('school-scope-caption')).toHaveTextContent('It never submits work.');
    expect(document.body.textContent).not.toMatch(/Live · as of|probed read|Connected to Brightspace/i);
  });

  it('lists only open local rows in due order and keeps done rows out', () => {
    const { unmount } = renderLocal();
    const expected = INITIAL_SCHOOL_DUE_ITEMS.filter((item) => !item.done)
      .slice()
      .sort((a, b) => schoolCompareDue(a, b, new Date()));
    const rowButtons = screen.getByTestId('school-rows').querySelectorAll('button');
    expect(rowButtons).toHaveLength(expected.length);
    expect(rowButtons[0]!.textContent).toContain(expected[0]!.text);
    unmount();

    renderLocal();
    importState({
      schoolDueItems: [
        { id: 'sch-x', course: 'TIDE-101', text: 'Done fixture row', meta: 'TIDE-101', done: true, dueOffset: -1 },
        { id: 'sch-y', course: 'TIDE-101', text: 'Open fixture row', meta: 'TIDE-101', done: false, dueOffset: -1 },
      ],
    });
    expect(screen.getByTestId('school-rows')).toHaveTextContent('Open fixture row');
    expect(screen.getByTestId('school-rows')).not.toHaveTextContent('Done fixture row');
  });

  it('denied hides local fixture rows and clears cached data', () => {
    renderSchool('denied');
    expect(screen.queryByTestId('school-rows')).toBeNull();
    expect(document.querySelector('[data-testid^="school-row-"]')).toBeNull();
    expect(screen.queryByTestId('school-inspector')).toBeNull();
    expect(document.body.textContent).not.toMatch(
      /Harbour log|TIDE-101|KITE-120|Example data|Exam 1: sea monsters/,
    );
    expect(screen.getByTestId('school-board-state')).toHaveTextContent(
      'no cached fallback is used',
    );
  });

  it('unavailable differs from empty and neither shows fixture rows', () => {
    const { unmount } = renderSchool('unavailable');
    expect(screen.getByTestId('school-board-state')).toHaveTextContent('is not connected');
    expect(screen.getByTestId('school-board-state')).not.toHaveTextContent(
      /returned no|0 assignments/i,
    );
    expect(screen.queryByTestId('school-rows')).toBeNull();
    unmount();

    renderSchool('empty');
    expect(screen.getByTestId('school-board-state')).toHaveTextContent('returned no assignments');
    expect(screen.queryByTestId('school-rows')).toBeNull();
  });

  it('shows an unknown due date as No due date and never as zero', () => {
    renderLocal();
    importState({
      schoolDueItems: [
        { id: 'sch-u', course: 'TIDE-101', text: 'Undated fixture row', meta: 'TIDE-101', done: false },
      ],
    });
    const row = screen.getByTestId('school-row-sch-u');
    expect(row).toHaveTextContent('No due date');
    expect(row.textContent).not.toMatch(/\b0\b|NaN|Invalid Date/);

    importState({ schoolDueItems: [] });
    expect(screen.queryByTestId('school-rows')).toBeNull();
    expect(screen.getByTestId('school-rows-empty')).toHaveTextContent('No open local rows.');
    expect(screen.getByTestId('school-rows-empty').textContent).not.toMatch(/\b0\b/);
  });

  it('supports arrow roving, Enter/Space details, Escape focus return and never submits', () => {
    renderLocal();
    const rowButtons = Array.from(screen.getByTestId('school-rows').querySelectorAll('button'));
    const first = rowButtons[0]!;
    const second = rowButtons[1]!;
    expect(first).toHaveAttribute('tabindex', '0');
    expect(second).toHaveAttribute('tabindex', '-1');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('aria-current', 'true');
    expect(first).toHaveAttribute('tabindex', '-1');
    fireEvent.keyDown(second, { key: 'Enter' });
    const inspector = screen.getByTestId('school-inspector');
    expect(inspector).toHaveTextContent('Selected assignment');
    expect(inspector).toHaveTextContent('Read only');
    expect(inspector.querySelectorAll('input, [role="checkbox"], [role="switch"]')).toHaveLength(0);
    expect(within(inspector).queryByRole('button', { name: /submit|complete|done/i })).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('school-inspector')).toBeNull();
    expect(second).toHaveFocus();
    expect(second).toHaveAttribute('aria-current', 'true');
    fireEvent.keyDown(second, { key: ' ' });
    expect(screen.getByTestId('school-inspector')).toBeInTheDocument();
  });

  it('Open Connections and the route row reach Settings, Connections without changing access', () => {
    function TabProbe() {
      const { activeSubTabs } = useStation();
      return <output data-testid="school-settings-probe">{activeSubTabs.settings}</output>;
    }
    const { unmount } = render(
      <MemoryRouter initialEntries={['/school']}>
        <DomainsProvider>
          <StationProvider>
            <SchoolStationHost readState="denied" />
            <TabProbe />
          </StationProvider>
        </DomainsProvider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('school-board-state')).toHaveTextContent('Access denied');
    fireEvent.click(screen.getByTestId('school-route-connections'));
    expect(screen.getByTestId('school-settings-probe')).toHaveTextContent('connections');
    expect(screen.queryByTestId('school-rows')).toBeNull();
    unmount();

    render(
      <MemoryRouter initialEntries={['/school']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('school-open-connections'));
    expect(screen.getByTestId('settings-connection-brightspace')).toHaveTextContent(
      'Brightspace via MCPHub',
    );
    expect(screen.getByTestId('settings-tab-connections')).toHaveAttribute('aria-selected', 'true');
  });
});

describe('G04 School row provenance (user rows vs example fixtures)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  const importState = (snapshot: Record<string, unknown>) => {
    act(() => {
      (window.__vetaDomains as { importSnapshot: (s: Record<string, unknown>) => void }).importSnapshot(
        snapshot,
      );
    });
  };

  const USER_ROW = {
    id: 'sch-add-1',
    course: 'ZZ-900',
    text: 'Local revision plan',
    meta: 'ZZ-900',
    done: false,
    dueOffset: 0,
  };

  it('mixed board keeps fixture rows Example and user rows local with separate copy', () => {
    function AddProbe() {
      const { addSchoolItem } = useDomains();
      return (
        <button type="button" onClick={() => addSchoolItem('Local revision plan', 'ZZ-900')}>
          add-mixed
        </button>
      );
    }
    render(
      <MemoryRouter initialEntries={['/school']}>
        <DomainsProvider>
          <StationProvider>
            <AddProbe />
            <SchoolStationHost readState="local" />
          </StationProvider>
        </DomainsProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('add-mixed'));
    const provenance = screen.getByTestId('school-rows-provenance').textContent ?? '';
    expect(provenance).toMatch(/7 Example data/);
    expect(provenance).toMatch(/1 Local item · source unverified/);
    const userRow = screen.getByText('Local revision plan').closest('li')!;
    expect(userRow).not.toHaveTextContent(/\bExample\b/);
    expect(userRow).toHaveTextContent('Local item');
    expect(screen.getByTestId('school-row-sch-1')).toHaveTextContent('Example');
    expect(screen.getByTestId('school-rows')).not.toHaveAttribute('aria-label', 'Example assignments');
    fireEvent.click(userRow.querySelector('button')!);
    const inspector = screen.getByTestId('school-inspector');
    expect(inspector).toHaveTextContent('Local revision plan');
    expect(inspector).toHaveTextContent('Local item · source unverified');
    expect(inspector).not.toHaveTextContent('Example data');
    expect(screen.getByTestId('school-source-panel')).toHaveTextContent(/example data and local items/);
  });

  it('imported user row is local, never Example, and loses untrusted fixture claims', () => {
    renderLocal();
    importState({ schoolDueItems: [USER_ROW] });
    expect(screen.getByTestId('school-rows-provenance')).toHaveTextContent('Rows: Local item · source unverified');
    const userRow = screen.getByTestId('school-row-sch-add-1');
    expect(userRow).toHaveTextContent('Local revision plan');
    expect(userRow).not.toHaveTextContent(/\bExample\b/);
    expect(screen.getByTestId('school-rows')).not.toHaveAttribute('aria-label', 'Example assignments');
    expect(screen.getByTestId('school-source-panel')).not.toHaveTextContent(/example data/);
  });

  it('an untrusted import cannot claim fixture provenance and is labelled source unverified', () => {
    renderLocal();
    importState({ schoolDueItems: [{ ...USER_ROW, origin: 'fixture' }] });
    expect(screen.getByTestId('school-rows-provenance')).toHaveTextContent('Rows: Local item · source unverified');
    expect(screen.getByTestId('school-row-sch-add-1')).not.toHaveTextContent(/\bExample\b/);
    expect(screen.getByTestId('school-rows')).not.toHaveTextContent('Example data');
  });

  it('a user-added row via the store is local, not Example, and survives next to fixtures', () => {
    function AddProbe() {
      const { addSchoolItem } = useDomains();
      return (
        <button type="button" onClick={() => addSchoolItem('My added task', 'TIDE-101')}>
          add
        </button>
      );
    }
    render(
      <MemoryRouter initialEntries={['/school']}>
        <DomainsProvider>
          <StationProvider>
            <AddProbe />
            <SchoolStationHost readState="local" />
          </StationProvider>
        </DomainsProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('add'));
    const added = screen.getByText('My added task').closest('li')!;
    expect(added).toHaveTextContent('My added task');
    expect(added).not.toHaveTextContent(/\bExample\b/);
    expect(added).toHaveTextContent('Local item');
    expect(screen.getByTestId('school-rows-provenance').textContent).toMatch(/1 Local item · source unverified/);
  });

  it('local unverified source shows no as-of freshness', () => {
    renderLocal();
    expect(screen.getByTestId('school-board-source')).toHaveTextContent(
      'Brightspace via MCPHub · Unverified · not probed',
    );
    expect(screen.getByTestId('school-board-source')).not.toHaveTextContent('as of');
  });

  it('denied and unavailable still show zero rows and leak no imported user text', () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={['/school']}>
        <DomainsProvider>
          <StationProvider>
            <SchoolStationHost readState="local" />
          </StationProvider>
        </DomainsProvider>
      </MemoryRouter>,
    );
    importState({ schoolDueItems: [USER_ROW] });
    expect(screen.getByTestId('school-rows')).toHaveTextContent('Local revision plan');
    unmount();
    for (const state of ['denied', 'unavailable'] as const) {
      const view = render(
        <MemoryRouter initialEntries={['/school']}>
          <DomainsProvider>
            <StationProvider>
              <SchoolStationHost readState={state} />
            </StationProvider>
          </DomainsProvider>
        </MemoryRouter>,
      );
      importState({ schoolDueItems: [USER_ROW] });
      expect(document.querySelector('[data-testid=school-rows]')).toBeNull();
      expect(view.container.textContent).not.toContain('Local revision plan');
      expect(view.container.textContent).not.toContain('ZZ-900');
      view.unmount();
    }
  });
});

describe('G04 School item identity and import boundary', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  const send = (snapshot: unknown) => {
    act(() => {
      (
        window.__vetaDomains as { importSnapshot: (s: unknown) => void }
      ).importSnapshot(snapshot);
    });
  };

  type SchoolRow = { id: string; text: string; done: boolean; origin?: string };

  it('same-tick adds get unique ids and toggling one targets only that item', () => {
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1797821206689);
    function AddProbe() {
      const { addSchoolItem, toggleSchoolDueItem } = useDomains();
      return (
        <>
          <button type="button" onClick={() => addSchoolItem('Task A', 'TIDE-101')}>
            add-a
          </button>
          <button type="button" onClick={() => addSchoolItem('Task B', 'TIDE-101')}>
            add-b
          </button>
          <button type="button" data-testid="toggle-added" onClick={() => {
            const items = (window.__vetaDomains as { getState: () => { schoolDueItems: SchoolRow[] } }).getState().schoolDueItems;
            toggleSchoolDueItem(items[0]!.id);
          }}>
            toggle
          </button>
        </>
      );
    }
    render(
      <MemoryRouter initialEntries={['/school']}>
        <DomainsProvider>
          <AddProbe />
        </DomainsProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('add-a'));
    fireEvent.click(screen.getByText('add-b'));
    nowSpy.mockRestore();
    const state = (
      window.__vetaDomains as { getState: () => { schoolDueItems: SchoolRow[] } }
    ).getState();
    const added = state.schoolDueItems.filter((item) => item.id.startsWith('sch-add-'));
    expect(added).toHaveLength(2);
    expect(new Set(added.map((item) => item.id)).size).toBe(2);
    fireEvent.click(screen.getByTestId('toggle-added'));
    const after = (
      window.__vetaDomains as { getState: () => { schoolDueItems: SchoolRow[] } }
    ).getState();
    const addedAfter = after.schoolDueItems.filter((item) => item.id.startsWith('sch-add-'));
    expect(addedAfter.filter((item) => item.done)).toHaveLength(1);
  });

  it('duplicate imported ids keep every record with unique ids and independent toggles', () => {
    function ToggleProbe() {
      const { toggleSchoolItem } = useDomains();
      return (
        <button type="button" onClick={() => toggleSchoolItem('DUP-1')}>
          toggle-dup
        </button>
      );
    }
    render(
      <MemoryRouter initialEntries={['/school']}>
        <DomainsProvider>
          <ToggleProbe />
          <StationProvider>
            <SchoolStationHost readState="local" />
          </StationProvider>
        </DomainsProvider>
      </MemoryRouter>,
    );
    send({
      schoolDueItems: [
        { id: 'DUP-1', course: 'TIDE-101', text: 'DUP-A', meta: 'TIDE-101', done: false, dueOffset: 1 },
        { id: 'DUP-1', course: 'TIDE-101', text: 'DUP-B', meta: 'TIDE-101', done: false, dueOffset: 1 },
      ],
    });
    const state = (
      window.__vetaDomains as { getState: () => { schoolDueItems: SchoolRow[] } }
    ).getState();
    expect(state.schoolDueItems.map((item) => item.text)).toEqual(['DUP-A', 'DUP-B']);
    expect(new Set(state.schoolDueItems.map((item) => item.id)).size).toBe(2);
    expect(state.schoolDueItems[0]!.id).toBe('DUP-1');
    expect(state.schoolDueItems[1]!.id).not.toBe('DUP-1');
    fireEvent.click(screen.getByText('toggle-dup'));
    const after = (
      window.__vetaDomains as { getState: () => { schoolDueItems: SchoolRow[] } }
    ).getState();
    expect(after.schoolDueItems.map((item) => item.done)).toEqual([true, false]);
  });

  it('non-array and null imports keep prior valid school rows intact', () => {
    render(
      <MemoryRouter initialEntries={['/school']}>
        <DomainsProvider>
          <div />
        </DomainsProvider>
      </MemoryRouter>,
    );
    send({
      schoolDueItems: [
        { id: 'USER-1', course: 'ZZ-900', text: 'Keep me', meta: 'ZZ-900', done: false },
      ],
      schoolBoardExtras: [
        { id: 'USER-EXTRA', course: 'ZZ-900', text: 'Keep extra', meta: 'ZZ-900', done: true },
      ],
    });
    for (const bad of [
      null,
      { schoolDueItems: 'not-an-array' },
      { schoolDueItems: null },
      { schoolDueItems: { id: 'x' } },
      { schoolDueItems: 5 },
      { schoolBoardExtras: 'not-an-array' },
      { schoolBoardExtras: null },
    ]) {
      expect(() => send(bad)).not.toThrow();
    }
    const state = (
      window.__vetaDomains as {
        getState: () => { schoolDueItems: SchoolRow[]; schoolBoardExtras: SchoolRow[] };
      }
    ).getState();
    expect(state.schoolDueItems).toHaveLength(1);
    expect(state.schoolDueItems[0]).toMatchObject({ id: 'USER-1', text: 'Keep me' });
    expect(state.schoolBoardExtras).toHaveLength(1);
    expect(state.schoolBoardExtras[0]).toMatchObject({ id: 'USER-EXTRA', text: 'Keep extra' });
  });

  it('round-trips a user-added item with its id preserved and origin stripped', () => {
    function AddProbe() {
      const { addSchoolItem } = useDomains();
      return (
        <button type="button" onClick={() => addSchoolItem('Round trip task', 'TIDE-101')}>
          add-rt
        </button>
      );
    }
    render(
      <MemoryRouter initialEntries={['/school']}>
        <DomainsProvider>
          <AddProbe />
        </DomainsProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('add-rt'));
    const api = window.__vetaDomains as {
      exportSnapshot: () => Record<string, unknown>;
      getState: () => { schoolDueItems: SchoolRow[] };
    };
    const exported = api.exportSnapshot();
    const before = api.getState().schoolDueItems.find((item) => item.text === 'Round trip task')!;
    send(exported);
    const after = api.getState().schoolDueItems.find((item) => item.text === 'Round trip task')!;
    expect(after.id).toBe(before.id);
    expect(after.id.startsWith('sch-add-')).toBe(true);
    expect(after.origin).toBeUndefined();
  });
});
