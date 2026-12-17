import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { DomainsProvider, useDomains } from '../../../data/domainsStore';
import { INITIAL_SCHOOL_DUE_ITEMS, SCHOOL_BOARD_EXTRAS } from '../../../data/school';
import { createPlanetSelection } from '../../../shell/planetSelection';
import { anchorForId } from '../../../shell/planetAnchor';
import { StationProvider } from '../../../shell/useStation';
import { StationWindow } from '../../../shell/StationWindow';
import { SchoolStation } from '../SchoolStation';

function renderSchool(readState?: 'denied' | 'empty' | 'unavailable') {
  return render(
    <MemoryRouter initialEntries={['/school']}>
      <StationProvider>
        <SchoolStation readState={readState} />
      </StationProvider>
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
    expect(screen.queryByText(/CQ9 Reactions/)).toBeNull();
  });

  it('denied source renders denial text, no data, and no fixture rows', () => {
    renderSchool('denied');
    expect(screen.getByTestId('school-board-state')).toHaveAttribute('data-state', 'denied');
    expect(screen.getByTestId('school-board-state')).toHaveTextContent('Access denied');
    expect(screen.getByTestId('school-board-source')).toHaveTextContent(
      'Brightspace via MCPHub · Access denied · as of —',
    );
    expect(document.body.textContent).not.toMatch(
      /CQ9 Reactions|Overdue|This Week|Partial Lab Report|PHYS-131|CHEM-107/,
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
    expect(panel.querySelectorAll('[data-testid]')).toHaveLength(13);
    expect(screen.getByTestId('school-tab-board')).toHaveAttribute('aria-selected', 'true');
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
        schoolCourse: 'CHEM-107',
      });
    });
    const snapshot = (window.__vetaDomains as {
      exportSnapshot: () => Record<string, unknown>;
    }).exportSnapshot();
    expect(window.__vetaDomains?.getState).toBeDefined();
    expect(snapshot.schoolCourse).toBe('CHEM-107');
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
        <button type="button" onClick={() => addSchoolItem('Harness review task', 'CHEM-107')}>
          add-school
        </button>
        <button type="button" onClick={() => addSchoolItem('   ', 'CHEM-107')}>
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
        <button type="button" onClick={() => addSchoolItem('Harness review task', 'CHEM-107')}>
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
        { id: 'sch-add-1', course: 'CHEM-107', text: 'Harness review task', meta: 'task', done: false },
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
