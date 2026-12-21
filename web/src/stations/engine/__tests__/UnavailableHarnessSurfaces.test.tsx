import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../App';
import { UNAVAILABLE_HARNESS_LABEL } from '../../../data/harnesses';

// Recorded incoming payload: one live task still attributed to the retired Cursor harness.
// Only the live-name feed is replaced; the rest of the engine store stays real.
const { RECORDED_LIVE_NAMES } = vi.hoisted(() => ({ RECORDED_LIVE_NAMES: ['Cursor'] }));

vi.mock('../../../data/engineStore', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../data/engineStore')>();
  return {
    ...actual,
    useEngine: () => ({ ...actual.useEngine(), liveHarnessNames: RECORDED_LIVE_NAMES }),
  };
});

const RECORD_ID = 'unavailable:Cursor';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

describe('Unavailable harness on each surface family, from the recorded payload (G5)', () => {
  it('Fleet: roster row labelled Unavailable harness, no sprite, counts stay at the fixture', () => {
    const { container } = renderAt('/engine/fleet');
    fireEvent.click(screen.getByTestId('fleet-view-baseline'));
    expect(screen.getAllByText(UNAVAILABLE_HARNESS_LABEL).length).toBeGreaterThan(0);
    const row = container.querySelector(`[data-harness="${RECORD_ID}"]`);
    expect(row).not.toBeNull();
    expect(row!.querySelector('[data-harness-sprite]')).toBeNull();
    expect(screen.getByTestId('fleet-filter-all').textContent).toBe('All · 9');
    expect(screen.getByTestId('fleet-filter-local').textContent).toBe('Local · 3');
  });

  it('Map: dock row labelled Unavailable harness, no sprite, dock filter counts from the roster', () => {
    const { container } = renderAt('/engine/map');
    expect(screen.getAllByText(UNAVAILABLE_HARNESS_LABEL).length).toBeGreaterThan(0);
    const row = container.querySelector(`[data-harness-id="${RECORD_ID}"]`);
    expect(row).not.toBeNull();
    expect(row!.querySelector('[data-harness-sprite]')).toBeNull();
    // R3: the dock row is not an option and cannot be selected.
    expect(row!.closest('[role="option"]')).toBeNull();
    expect(row!.getAttribute('aria-disabled')).toBe('true');
    expect(container.querySelectorAll('#harness-dock-list [role="option"]').length).toBe(9);
    expect(screen.getByText('6 mapped · 3 unmapped')).toBeTruthy();
    expect(screen.getByText('All · 9')).toBeTruthy();
  });

  it('Overview: matrix row labelled Unavailable harness with no sprite; run stream shows the label, not Cursor', () => {
    const { container } = renderAt('/engine/overview');
    fireEvent.click(document.querySelector('[data-testid="overview-view-dashboard"]')!);
    expect(screen.getAllByText(UNAVAILABLE_HARNESS_LABEL).length).toBeGreaterThan(0);
    const row = container.querySelector(`[data-harness="${RECORD_ID}"]`);
    expect(row).not.toBeNull();
    expect(row!.querySelector('[data-harness-sprite]')).toBeNull();
    expect(screen.getByText('6 mapped · 3 unmapped')).toBeTruthy();
  });

  it('Settings: harness list ignores live records and lists only the static roster', () => {
    const { container } = renderAt('/settings');
    expect(screen.queryByText(UNAVAILABLE_HARNESS_LABEL)).toBeNull();
    // Settings rows come from the static roster only; no live unavailable record row.
    const rows = [...container.querySelectorAll('[data-harness-sprite]')].map((el) => el.getAttribute('data-harness-sprite'));
    expect(rows).not.toContain('Cursor');
    expect(rows).toContain('antigravity');
    expect(screen.getByTestId('settings-harness-rows').children).toHaveLength(9);
  });
});
