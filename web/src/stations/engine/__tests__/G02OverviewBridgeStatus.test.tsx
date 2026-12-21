import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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

const STATUSES: readonly WorkspaceReadStatus[] = [
  'live',
  'cached',
  'denied',
  'unavailable',
  'idle',
  'loading',
];

function renderOverview() {
  return render(
    <MemoryRouter initialEntries={['/engine/overview']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('Engine overview control-plane pill truthfulness', () => {
  beforeEach(() => {
    mockStatus.workspaceReadStatus = 'idle';
    mockStatus.liveFetchedAt = null;
  });

  afterEach(() => {
    cleanup();
  });

  for (const status of STATUSES) {
    it(`shows unknown control-plane status in both modes when source status is ${status}`, async () => {
      mockStatus.workspaceReadStatus = status;
      mockStatus.liveFetchedAt = status === 'live' || status === 'cached' ? '2026-12-13T00:00:00Z' : null;
      renderOverview();

      const taskFirstPill = document.getElementById('overview-bridge-pill');
      expect(taskFirstPill).not.toBeNull();
      expect(taskFirstPill).toHaveAttribute('role', 'status');
      expect(taskFirstPill).toHaveAttribute('aria-live', 'polite');
      expect(document.getElementById('overview-bridge-text')).toHaveTextContent(
        'Control Plane · Status unknown',
      );
      expect(taskFirstPill).not.toHaveTextContent(/Active|Live|Connected/);

      // Genuine ledger status stays visible alongside the unknown pill.
      await waitFor(() =>
        expect(screen.getByTestId('engine-ledger-panel')).toHaveAttribute(
          'data-ledger-state',
          'unavailable',
        ),
      );
      expect(screen.getByTestId('ledger-state')).toHaveTextContent(
        'Unavailable · Engine ledger could not be read',
      );

      fireEvent.click(screen.getByTestId('overview-view-dashboard'));
      const dashboardPill = document.getElementById('overview-bridge-pill');
      expect(dashboardPill).not.toBeNull();
      expect(dashboardPill).toHaveAttribute('role', 'status');
      expect(dashboardPill).toHaveAttribute('aria-live', 'polite');
      expect(document.getElementById('overview-bridge-text')).toHaveTextContent(
        'Control Plane · Status unknown',
      );
      expect(dashboardPill).not.toHaveTextContent(/Active|Live|Connected/);
      expect(document.getElementById('overview-run-stream')).toHaveTextContent(
        'Unavailable · Engine ledger could not be read',
      );
    });
  }
});
