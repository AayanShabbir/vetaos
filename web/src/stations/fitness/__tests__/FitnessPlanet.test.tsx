import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { DEMO_ACTIVITY, DEMO_FITNESS_WORKOUTS } from '../../../data/fitness';
import { fitnessStyles } from '../index';

describe('P6b FitnessStation navigation and back', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.setAttribute('data-motion', 'reduced');
  });

  afterEach(() => {
    document.documentElement.removeAttribute('data-motion');
  });

  it('reaches Fitness from the solar shell and Back restores focus', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('dock-fitness'));
    expect(document.documentElement.dataset.domain).toBe('fitness');
    fireEvent.click(screen.getByTestId('fitness-back'));
    expect(document.documentElement.dataset.domain).toBe('life');
    expect(screen.getByTestId('dock-life')).toHaveFocus();
  });

  it('Escape leaves Fitness and restores the previous station', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('dock-fitness'));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.documentElement.dataset.domain).toBe('life');
  });
});

describe('Fitness data and style exports (restored)', () => {
  it('keeps the fitness styles export and fixture shapes', () => {
    expect(fitnessStyles).toBeDefined();
    expect(DEMO_ACTIVITY).toHaveLength(3);
    expect(DEMO_FITNESS_WORKOUTS).toHaveLength(3);
  });
});
