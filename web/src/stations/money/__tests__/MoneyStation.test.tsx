import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';
import { StationProvider } from '../../../shell/useStation';
import { MoneyStation } from '../MoneyStation';

function renderMoney(readState?: 'denied' | 'empty' | 'unavailable') {
  return render(
    <MemoryRouter initialEntries={['/money']}>
      <StationProvider>
        <MoneyStation readState={readState} />
      </StationProvider>
    </MemoryRouter>,
  );
}

describe('P6b MoneyStation read-only shell', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-motion');
    document.documentElement.removeAttribute('data-theme');
  });

  it('defaults to unavailable · not connected with the Alpaca paper source', () => {
    render(
      <MemoryRouter initialEntries={['/money']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    expect(screen.getByTestId('money-station')).toHaveAttribute('data-station-state', 'unavailable');
    expect(screen.getByTestId('money-stocks-source')).toHaveTextContent(
      'Alpaca paper (unverified) · Unavailable · not connected · as of —',
    );
    expect(screen.queryByText(/NVDA/)).toBeNull();
  });

  it('denied source renders denial text and no fixture data', () => {
    renderMoney('denied');
    expect(screen.getByTestId('money-stocks-state')).toHaveAttribute('data-state', 'denied');
    expect(screen.getByTestId('money-stocks-state')).toHaveTextContent('Access denied');
    expect(screen.getByTestId('money-stocks-source')).toHaveTextContent(
      'Alpaca paper (unverified) · Access denied · as of —',
    );
    expect(document.body.textContent).not.toMatch(/NVDA|AAPL|Long Bias|Paper trade/);
  });

  it('empty source renders the empty state and source label', () => {
    renderMoney('empty');
    expect(screen.getByTestId('money-stocks-state')).toHaveAttribute('data-state', 'empty');
    expect(screen.getByTestId('money-stocks-state')).toHaveTextContent('Empty');
    expect(screen.getByTestId('money-stocks-source')).toHaveTextContent(
      'Alpaca paper (unverified) · Empty · as of —',
    );
  });

  it('switches Stocks, Budget, and Paper regions', () => {
    render(
      <MemoryRouter initialEntries={['/money']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('menubar-word-budget'));
    expect(screen.getByTestId('money-budget-source')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('menubar-word-paper'));
    expect(screen.getByTestId('money-paper-source')).toBeInTheDocument();
  });
});
