import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { StationProvider } from '../../../shell/useStation';
import { MoneyStation } from '../MoneyStation';

describe('P6b MoneyStation navigation and back', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.setAttribute('data-motion', 'reduced');
  });

  afterEach(() => {
    document.documentElement.removeAttribute('data-motion');
  });

  it('reaches Money from the solar shell and Back restores focus', () => {
    render(
      <MemoryRouter initialEntries={['/life']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('dock-money'));
    expect(document.documentElement.dataset.domain).toBe('money');
    fireEvent.click(screen.getByTestId('money-back'));
    expect(document.documentElement.dataset.domain).toBe('life');
    expect(screen.getByTestId('dock-life')).toHaveFocus();
  });
});

describe('P6b Money leaves the backdrop alone (review-08)', () => {
  afterEach(() => {
    delete window.__vetaSolar;
  });

  it('an exiting MoneyStation does not claim the planet anchor', () => {
    const setAnchorSpy = vi.fn();
    window.__vetaSolar = { setAnchor: setAnchorSpy } as unknown as typeof window.__vetaSolar;
    render(
      <MemoryRouter initialEntries={['/money']}>
        <StationProvider>
          <MoneyStation isExiting />
        </StationProvider>
      </MemoryRouter>,
    );
    expect(setAnchorSpy).not.toHaveBeenCalled();
  });
});
