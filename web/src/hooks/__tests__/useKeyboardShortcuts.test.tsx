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
  it('answers every single key the sheet lists, except the one that is not built', async () => {
    render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const place = { domain: 'engine', tab: 'orbital', previous: 'life' } as const;
    const lines = [...screenKeys(place).lines, ...SHELL_KEYS].filter((line) => line.keys.length === 1);
    expect(lines.map((line) => line.keys)).toEqual(expect.arrayContaining(['1', '7', ':', '?', 'n', '.']));
    for (const line of lines) {
      // fireEvent answers false when the shell took the key.
      expect(fireEvent.keyDown(window, { key: line.keys }), line.keys).toBe(Boolean(line.later));
      fireEvent.keyDown(window, { key: 'Escape' });
      if (document.documentElement.dataset.domain !== 'engine') fireEvent.keyDown(window, { key: '5' });
    }
    await screen.findByText(/^Needs you, /);
  });
});
