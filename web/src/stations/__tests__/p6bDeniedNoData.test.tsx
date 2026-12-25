import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../App';

const STATIONS = [
  {
    id: 'school',
    title: 'School',
    fixture: /Harbour log 3|Overdue|Box kite build report|KITE-120|TIDE-101/,
  },
  {
    id: 'fitness',
    title: 'Fitness',
    fixture: /Move 420|Exercise 24|Stand 9|420\/600|Protein/,
  },
  {
    id: 'money',
    title: 'Money',
    fixture: /NVDA|AAPL|MSFT|QQQ|Long Bias|Paper trade/,
  },
  {
    id: 'knowledge',
    title: 'Knowledge',
    fixture: /VetaOS Design System|Kahn Topological|Liquid Glass|14 notes/,
  },
] as const;

describe('P6b denied source shows no fixture or cached data', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
    document.documentElement.removeAttribute('data-theme');
  });

  afterEach(() => {
    window.history.replaceState({}, '', '/');
  });

  for (const station of STATIONS) {
    it(`${station.id}: a denied read renders denial text and zero data`, () => {
      const route = `/?tab=${station.id}&readState=denied`;
      window.history.replaceState({}, '', route);
      render(
        <MemoryRouter initialEntries={[route]}>
          <AppRoutes />
        </MemoryRouter>,
      );
      const root = document.getElementById(`panel-${station.id}`) ?? document.body;
      const text = root.textContent ?? '';
      expect(text).toContain(station.title);
      expect(text).not.toMatch(station.fixture);
      expect(text).toContain('Access denied');
    });
  }
});
