import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { StationProvider } from '../../../shell/useStation';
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
    fireEvent.click(screen.getByTestId('menubar-word-calendar'));
    expect(screen.getByTestId('school-tab-calendar')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByTestId('school-calendar-source')).toHaveTextContent(
      'Brightspace via MCPHub · Unavailable · not connected · as of —',
    );
    fireEvent.click(screen.getByTestId('menubar-word-courses'));
    expect(screen.getByTestId('school-courses-source')).toBeInTheDocument();
  });
});
