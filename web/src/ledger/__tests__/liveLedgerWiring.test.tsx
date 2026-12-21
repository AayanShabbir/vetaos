import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRouteTree } from '../../routes';
import { EngineChrome } from '../../shell/EngineChrome';
import { EngineOverviewView } from '../../stations/engine/overview/EngineOverviewView';

// P5b item 8: with a live bridge present, the renderer must read the ledger through
// the typed listRuns op. On the unchanged base it makes zero bridge calls and keeps
// showing "Unavailable · Engine ledger not connected".
const BRIDGE_RUNS = [
  {
    run_id: 'run-bridge-1',
    command_id: 'cmd-bridge-1',
    state: 'succeeded',
    started_at: '2026-12-16T00:00:00Z',
    ended_at: '2026-12-16T00:00:01Z',
    receipt_ref: 'run-bridge-1',
  },
];

function renderApp() {
  return render(
    <MemoryRouter initialEntries={['/engine/overview']}>
      <AppRouteTree
        gallery={() => null}
        shell={
          <>
            <EngineChrome />
            <EngineOverviewView />
          </>
        }
      />
    </MemoryRouter>,
  );
}

describe('P5b live ledger wiring', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    delete window.vetaosDesktop;
  });

  it('desktop renderer reads the ledger through the bridge listRuns op', async () => {
    const listRuns = vi.fn(async () => ({
      state: 'live',
      source: 'engine_ledger',
      fetched_at: new Date().toISOString(),
      runs: BRIDGE_RUNS,
    }));
    window.vetaosDesktop = { listWorkspaces: vi.fn(), listRuns };

    renderApp();
    fireEvent.click(document.querySelector('[data-testid="overview-view-dashboard"]')!);

    await waitFor(() => {
      expect(listRuns).toHaveBeenCalled();
    });
    expect(listRuns).toHaveBeenCalledWith({ operation: 'listRuns', limit: 200 });
    expect(await screen.findByTestId('ledger-run-run-bridge-1')).toBeTruthy();
    expect(screen.queryByText('Unavailable · Engine ledger not connected')).toBeNull();
  });

  it('shows live ledger runs on the default task-first view without switching', async () => {
    const listRuns = vi.fn(async () => ({
      state: 'live',
      source: 'engine_ledger',
      fetched_at: new Date().toISOString(),
      runs: BRIDGE_RUNS,
    }));
    window.vetaosDesktop = { listWorkspaces: vi.fn(), listRuns };

    renderApp();

    expect(await screen.findByTestId('ledger-run-run-bridge-1')).toBeTruthy();
    expect(screen.getByTestId('engine-ledger-panel')).toHaveAttribute('data-ledger-state', 'live');
    expect(screen.queryByText('Unavailable · Engine ledger not connected')).toBeNull();
  });

  it('browser mode without a bridge keeps the P5a unavailable panel and makes no calls', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    renderApp();
    fireEvent.click(document.querySelector('[data-testid="overview-view-dashboard"]')!);

    expect(
      (await screen.findAllByText('Unavailable · Engine ledger not connected')).length,
    ).toBeGreaterThan(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
