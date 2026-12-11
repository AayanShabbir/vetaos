import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../App';

describe('Engine overview signal', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders the sample signal card with a chart and gate breakdown', () => {
    render(
      <MemoryRouter initialEntries={['/engine/overview']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    const card = screen.getByTestId('overview-signal');
    expect(card).toBeInTheDocument();
    expect(screen.getByTestId('overview-signal-chart')).toBeInTheDocument();
    expect(card).toHaveTextContent('Sample');
    expect(card).toHaveTextContent('Verified');
    expect(card).toHaveTextContent('Blocked');
  });
});
