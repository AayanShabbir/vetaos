import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../App';
import { screenKeys, SHELL_KEYS } from '../../shell/command/keys';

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

describe('the key sheet and the shell agree', () => {
  const place = { domain: 'engine', tab: 'orbital', previous: 'life' } as const;
  const lines = [...screenKeys(place).lines, ...SHELL_KEYS].filter((line) => line.keys.length === 1);

  it('lists the keys of this screen and of the shell', () => {
    expect(lines.map((line) => line.keys)).toEqual(expect.arrayContaining(['1', '7', ':', '?', 'n', 'b', 'i', 'm', '.']));
  });

  // Each key opens a real screen, so each has a test and a time limit of its own.
  it.each(lines)('answers $keys, or says that it is not built', async (line) => {
    render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    // fireEvent answers false when the shell took the key.
    expect(fireEvent.keyDown(window, { key: line.keys }), line.keys).toBe(Boolean(line.later));
    if (line.keys === 'n') await screen.findByText(/^Needs you, /);
  });
});
