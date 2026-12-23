import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../App';

const UNAVAILABLE = 'Unavailable · Engine ledger could not be read';

describe('P5a Engine ledger panel honesty', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete window.vetaosDesktop;
    localStorage.clear();
  });

  it('removes the CH-01 constant counters shown as live', () => {
    render(
      <MemoryRouter initialEntries={['/engine/overview']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    const footer = document.querySelector('[data-testid="page-heading"]');
    expect(footer).not.toBeNull();
    expect(footer).not.toHaveTextContent('5 active runs');
    expect(footer).not.toHaveTextContent('Queue 12');
    expect(footer).not.toHaveTextContent('Spend today $4.12');
  });

  it('opens the Engine station and ledger panel, refreshes and unmounts with zero state-changing requests', async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error('unexpected fetch')));
    vi.stubGlobal('fetch', fetchSpy);
    const listWorkspaces = vi.fn(() => Promise.reject(new Error('unexpected bridge call')));
    window.vetaosDesktop = { listWorkspaces };

    const { unmount } = render(
      <MemoryRouter initialEntries={['/engine/overview']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(document.querySelector('[data-testid="overview-view-dashboard"]')!);

    const footer = document.querySelector('[data-testid="page-heading"]');
    await waitFor(() => expect(footer).toHaveTextContent(UNAVAILABLE));
    expect(footer).not.toHaveTextContent('5 active runs');

    const panel = screen.getByTestId('engine-ledger-panel');
    expect(panel).toBeInTheDocument();
    await waitFor(() => expect(panel).toHaveTextContent(UNAVAILABLE));
    expect(screen.getByTestId('ledger-state')).toHaveTextContent(UNAVAILABLE);
    expect(panel.querySelectorAll('[data-testid^="ledger-run-"]')).toHaveLength(0);

    const refresh = screen.getByTestId('ledger-refresh');
    fireEvent.click(refresh);
    await waitFor(() => {
      expect(screen.getByTestId('ledger-state')).toHaveTextContent(UNAVAILABLE);
    });

    unmount();

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(listWorkspaces).not.toHaveBeenCalled();
  });
});
