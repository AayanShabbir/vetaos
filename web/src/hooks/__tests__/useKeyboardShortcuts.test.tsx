import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../App';

const STATIONS = ['school', 'fitness', 'money', 'knowledge', 'settings'] as const;

describe('useKeyboardShortcuts leaveStation branch', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
    document.documentElement.removeAttribute('data-theme');
  });

  it.each(STATIONS)('Escape leaves %s and restores Life with focus', (station) => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId(`dock-${station}`));
    expect(document.documentElement.dataset.domain).toBe(station);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(document.documentElement.dataset.domain).toBe('life');
    expect(screen.getByTestId('dock-life')).toHaveFocus();
  });
});
