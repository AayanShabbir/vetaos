import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { StationProvider } from '../../../shell/useStation';
import { FitnessStation } from '../FitnessStation';

function renderFitness(readState?: 'denied' | 'empty' | 'unavailable') {
  return render(
    <MemoryRouter initialEntries={['/fitness']}>
      <StationProvider>
        <FitnessStation readState={readState} />
      </StationProvider>
    </MemoryRouter>,
  );
}

describe('P6b FitnessStation read-only shell', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
    document.documentElement.removeAttribute('data-theme');
  });

  it('defaults to unavailable · not connected with the Hevy / MyFitnessPal / Fitdays source', () => {
    render(
      <MemoryRouter initialEntries={['/fitness']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('fitness-station')).toHaveAttribute('data-station-state', 'unavailable');
    expect(screen.getByTestId('fitness-summary-source')).toHaveTextContent(
      'Hevy / MyFitnessPal / Fitdays · Unavailable · not connected · as of —',
    );
    expect(screen.queryByText(/Move 420|Exercise 24/)).toBeNull();
  });

  it('denied source renders denial text and no fixture data', () => {
    renderFitness('denied');
    expect(screen.getByTestId('fitness-summary-state')).toHaveAttribute('data-state', 'denied');
    expect(screen.getByTestId('fitness-summary-state')).toHaveTextContent('Access denied');
    expect(screen.getByTestId('fitness-summary-source')).toHaveTextContent(
      'Hevy / MyFitnessPal / Fitdays · Access denied · as of —',
    );
    expect(document.body.textContent).not.toMatch(/Move 420|Exercise 24|Stand 9|420\/600|Protein/);
  });

  it('empty source renders the empty state and source label', () => {
    renderFitness('empty');
    expect(screen.getByTestId('fitness-summary-state')).toHaveAttribute('data-state', 'empty');
    expect(screen.getByTestId('fitness-summary-state')).toHaveTextContent('Empty');
    expect(screen.getByTestId('fitness-summary-source')).toHaveTextContent(
      'Hevy / MyFitnessPal / Fitdays · Empty · as of —',
    );
  });

  it('switches Summary, Workouts, and Trends regions', () => {
    render(
      <MemoryRouter initialEntries={['/fitness']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('menubar-word-workouts'));
    expect(screen.getByTestId('fitness-workouts-source')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('menubar-word-trends'));
    expect(screen.getByTestId('fitness-trends-source')).toBeInTheDocument();
  });
});
