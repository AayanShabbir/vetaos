import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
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
