import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../App';
import type { WorkspaceReadStatus } from '../../../data/engineStore';

const { mockStatus } = vi.hoisted(() => ({
  mockStatus: {
    workspaceReadStatus: 'idle' as WorkspaceReadStatus,
    liveFetchedAt: null as string | null,
  },
}));

vi.mock('../../../data/engineStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../data/engineStore')>();
  return {
    ...actual,
    useEngine: () => ({ ...actual.useEngine(), ...mockStatus }),
  };
});

function renderOverview() {
  return render(
    <MemoryRouter initialEntries={['/engine/overview']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('G02 task-first Engine overview provenance', () => {
  beforeEach(() => {
    mockStatus.workspaceReadStatus = 'idle';
    mockStatus.liveFetchedAt = null;
  });

  afterEach(() => {
    cleanup();
  });

  it('says example data once for the static rows while a distinct live source is shown', () => {
    mockStatus.workspaceReadStatus = 'live';
    mockStatus.liveFetchedAt = '2026-12-13T00:00:00Z';
    renderOverview();

    expect(screen.getByTestId('g02-provenance')).toHaveTextContent(/^Live · as of \d{2}:\d{2}$/);
    expect(screen.getByTestId('g02-source-status')).toHaveTextContent(/^Live · as of/);
    expect(screen.getByRole('heading', { name: 'Needs you · 3' })).toBeInTheDocument();
    expect(screen.getByTestId('page-heading').textContent).toContain('Example data');
    expect(screen.getAllByText(/example data/i)).toHaveLength(1);
  });

  it('shows the denied source state without presenting cached rows as live', () => {
    mockStatus.workspaceReadStatus = 'denied';
    renderOverview();

    expect(screen.getByTestId('g02-provenance')).toHaveTextContent('Denied · cache cleared');
    expect(screen.queryByText(/Live · as of/)).toBeNull();
    expect(screen.getByText(/Cached rows are cleared and nothing is replayed/)).toBeInTheDocument();
    expect(screen.getByTestId('page-heading').textContent).toContain('Example data');
  });
});
