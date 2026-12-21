import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { vi } from 'vitest';
import { AppRoutes } from '../../../App';
import { HARNESS_TOTAL_COUNT } from '../../../data/engineProvenance';

const FLEET_IDS = [
  'panel-fleet',
  'fleet-roster',
  'fleet-filter-group',
  'btn-fleet-view-table',
  'btn-fleet-view-cards',
  'fleet-posture-strip',
  'fleet-posture-working',
  'fleet-posture-verified',
  'fleet-posture-awaiting',
  'fleet-posture-blocked',
  'fleet-table-wrap',
  'fleet-history',
  'fleet-latency-chart',
  'fleet-gates-chart',
  'fleet-cards-controls',
  'fleet-grid',
  'fleet-inspector',
  'btn-toggle-fleet-inspector',
  'fleet-inspector-body',
  'fleet-insp-state-notice',
  'fleet-insp-orb-wrap',
  'fleet-insp-name',
  'fleet-insp-role',
  'fleet-insp-gate-badge',
  'fleet-insp-model',
  'fleet-insp-location',
  'fleet-insp-latency',
  'fleet-insp-repair-count',
  'fleet-insp-verifier',
  'fleet-insp-workspace-mode',
  'fleet-insp-context-value',
  'fleet-insp-context-fill',
  'btn-fleet-approve',
  'btn-fleet-reject',
  'btn-fleet-pause',
  'btn-fleet-dispatch',
] as const;

const FLEET_TESTIDS = [
  'fleet-filter-all',
  'fleet-filter-mapped',
  'fleet-filter-local',
  'fleet-filter-brand',
  'fleet-view-table',
  'fleet-view-cards',
] as const;

describe('Engine Fleet', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    delete (window as unknown as { uPlot?: unknown }).uPlot;
  });

  it('T1: renders #panel-fleet, all 36 IDs, all 6 testids, and Antigravity selected by default', () => {
    render(
      <MemoryRouter initialEntries={['/engine/fleet']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('fleet-view-baseline'));

    const panel = document.getElementById('panel-fleet');
    expect(panel).toBeInTheDocument();
    expect(panel).toHaveClass('is-active');

    for (const id of FLEET_IDS) {
      expect(document.getElementById(id), `missing #${id}`).toBeInTheDocument();
    }
    for (const testId of FLEET_TESTIDS) {
      expect(screen.getByTestId(testId), `missing data-testid=${testId}`).toBeInTheDocument();
    }

    expect(document.querySelector('#fleet-roster .panel-title')).toHaveTextContent('Roster · 9');
    expect(document.querySelectorAll('#fleet-table-wrap tbody tr.fleet-row')).toHaveLength(9);
    expect(document.getElementById('fleet-insp-name')).toHaveTextContent('Antigravity');
    expect(panel).toHaveTextContent(`${HARNESS_TOTAL_COUNT} harnesses · control plane`);
    expect(panel).toHaveTextContent(`${HARNESS_TOTAL_COUNT} Harnesses · Control Plane`);
  });

  it('T2: toggles between Table and Cards views and supports ?fleetView=cards', () => {
    render(
      <MemoryRouter initialEntries={['/engine/fleet']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId('fleet-view-baseline'));
    fireEvent.click(screen.getByTestId('fleet-view-cards'));
    expect(document.getElementById('fleet-grid')).not.toHaveAttribute('hidden');
    expect(document.getElementById('fleet-table-wrap')).toHaveAttribute('hidden');
    expect(document.getElementById('fleet-history')).toHaveAttribute('hidden');
    expect(document.querySelectorAll('#fleet-grid .v4-fleet-card')).toHaveLength(9);

    const thinkingBtn = document.querySelector('[data-fleet-sim-state="thinking"]')!;
    fireEvent.click(thinkingBtn);
    expect(document.querySelector('.v4-fleet-orb-ring')).toHaveAttribute('data-sim-state', 'thinking');

    fireEvent.click(screen.getByTestId('fleet-view-table'));
    expect(document.getElementById('fleet-table-wrap')).not.toHaveAttribute('hidden');
    expect(document.getElementById('fleet-grid')).toHaveAttribute('hidden');
  });

  it('T3: sorts table columns and filters roster/table/cards', () => {
    render(
      <MemoryRouter initialEntries={['/engine/fleet']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByTestId('fleet-view-baseline'));
    const nameSortBtn = document.querySelector('[data-fleet-sort="name"]')!;
    fireEvent.click(nameSortBtn);
    expect(nameSortBtn.parentElement).toHaveAttribute('aria-sort', 'ascending');
    const firstAsc = document.querySelector('#fleet-table-wrap tbody tr.fleet-row');
    expect(firstAsc).toHaveAttribute('data-fleet-harness', 'antigravity');

    fireEvent.click(nameSortBtn);
    expect(nameSortBtn.parentElement).toHaveAttribute('aria-sort', 'descending');
    const firstDesc = document.querySelector('#fleet-table-wrap tbody tr.fleet-row');
    expect(firstDesc).toHaveAttribute('data-fleet-harness', 'perplexity');

    fireEvent.click(screen.getByTestId('fleet-filter-mapped'));
    expect(document.querySelector('#fleet-roster .panel-title')).toHaveTextContent('Roster · 6');
    expect(document.querySelectorAll('#fleet-table-wrap tbody tr.fleet-row')).toHaveLength(6);

    fireEvent.click(screen.getByTestId('fleet-filter-local'));
    expect(document.querySelectorAll('#fleet-table-wrap tbody tr.fleet-row')).toHaveLength(3);

    fireEvent.click(screen.getByTestId('fleet-filter-brand'));
    expect(document.querySelectorAll('#fleet-table-wrap tbody tr.fleet-row')).toHaveLength(2);
  });

  it('T4: selects Claude, runs gate actions, collapses inspector, and syncs from Map -> Fleet', () => {
    render(
      <MemoryRouter initialEntries={['/engine/map']}>
        <AppRoutes />
      </MemoryRouter>,
    );

    fireEvent.click(document.querySelector('[data-harness-id="claude"]')!);
    fireEvent.click(document.getElementById('btn-orbital-to-fleet')!);

    expect(document.getElementById('panel-fleet')).toHaveClass('is-active');
    fireEvent.click(screen.getByTestId('fleet-view-baseline'));
    expect(document.getElementById('fleet-insp-name')).toHaveTextContent('Claude');

    fireEvent.click(document.getElementById('btn-fleet-reject')!);
    expect(document.getElementById('fleet-insp-gate-badge')).toHaveTextContent('BLOCKED');

    fireEvent.click(document.getElementById('btn-fleet-approve')!);
    expect(document.getElementById('fleet-insp-gate-badge')).toHaveTextContent('VERIFIED');

    fireEvent.click(document.getElementById('btn-toggle-fleet-inspector')!);
    expect(document.getElementById('fleet-inspector')).toHaveAttribute('data-collapsed', 'true');
  });

  it('T5: destroys uPlot chart and disconnects ResizeObserver on hide, re-show, and unmount with 0 leaked listeners', () => {
    const destroySpy = vi.fn();
    const disconnectSpy = vi.fn();
    const observeSpy = vi.fn();
    let activeObservers = 0;
    let activeCharts = 0;

    class MockResizeObserver {
      private cb: ResizeObserverCallback;
      private disconnected = false;
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
        activeObservers += 1;
      }
      observe(target: Element) {
        observeSpy(target);
        Object.defineProperty(target, 'clientWidth', { configurable: true, value: 420 });
        Object.defineProperty(target, 'clientHeight', { configurable: true, value: 140 });
        this.cb([], this as unknown as ResizeObserver);
      }
      unobserve() {}
      disconnect() {
        if (!this.disconnected) {
          this.disconnected = true;
          activeObservers -= 1;
        }
        disconnectSpy();
      }
    }

    const uPlotCtorSpy = vi.fn();
    class MockUPlot {
      width = 420;
      private destroyed = false;
      constructor(opts: unknown, data: unknown, host: unknown) {
        activeCharts += 1;
        uPlotCtorSpy(opts, data, host);
      }
      destroy = () => {
        if (!this.destroyed) {
          this.destroyed = true;
          activeCharts -= 1;
        }
        destroySpy();
      };
    }

    vi.stubGlobal('ResizeObserver', MockResizeObserver);
    (window as unknown as { uPlot: unknown }).uPlot = MockUPlot;

    let netWindowListeners = 0;
    let netDocListeners = 0;
    const origWinAdd = window.addEventListener.bind(window);
    const origWinRem = window.removeEventListener.bind(window);
    const origDocAdd = document.addEventListener.bind(document);
    const origDocRem = document.removeEventListener.bind(document);

    vi.spyOn(window, 'addEventListener').mockImplementation((...args) => {
      netWindowListeners += 1;
      return origWinAdd(...(args as Parameters<typeof window.addEventListener>));
    });
    vi.spyOn(window, 'removeEventListener').mockImplementation((...args) => {
      netWindowListeners -= 1;
      return origWinRem(...(args as Parameters<typeof window.removeEventListener>));
    });
    vi.spyOn(document, 'addEventListener').mockImplementation((...args) => {
      netDocListeners += 1;
      return origDocAdd(...(args as Parameters<typeof document.addEventListener>));
    });
    vi.spyOn(document, 'removeEventListener').mockImplementation((...args) => {
      netDocListeners -= 1;
      return origDocRem(...(args as Parameters<typeof document.removeEventListener>));
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/?tab=fleet']}>
        <AppRoutes />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByTestId('fleet-view-baseline'));

    expect(observeSpy).toHaveBeenCalled();
    expect(uPlotCtorSpy).toHaveBeenCalledTimes(1);
    expect(activeCharts).toBe(1);
    expect(activeObservers).toBe(1);

    // Switching to Cards hides FleetHistoryCharts -> destroys uPlot
    fireEvent.click(screen.getByTestId('fleet-view-cards'));
    expect(destroySpy).toHaveBeenCalledTimes(1);
    expect(activeCharts).toBe(0);

    // Switching back to Table re-creates uPlot
    fireEvent.click(screen.getByTestId('fleet-view-table'));
    expect(uPlotCtorSpy).toHaveBeenCalledTimes(2);
    expect(activeCharts).toBe(1);

    unmount();
    expect(destroySpy).toHaveBeenCalledTimes(2);
    expect(activeCharts).toBe(0);
    expect(disconnectSpy).toHaveBeenCalled();
    expect(activeObservers).toBe(0);
    expect(netWindowListeners).toBe(0);
    expect(netDocListeners).toBe(0);
  });
});
