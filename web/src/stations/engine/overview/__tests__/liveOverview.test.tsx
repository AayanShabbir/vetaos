import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRoutes } from '../../../../App';

const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();

function openLive(runs: unknown[]) {
  window.vetaosDesktop = {
    listWorkspaces: async () => ({}),
    listRuns: async () => ({ state: 'live', source: 'engine_ledger', fetched_at: at(0), runs }),
  } as unknown as Window['vetaosDesktop'];
  render(
    <MemoryRouter initialEntries={['/engine/overview']}>
      <AppRoutes />
    </MemoryRouter>,
  );
}
const run = (id: string, state: string, start: number, end: number | null) => ({
  run_id: id,
  command_id: `cmd-${id}`,
  state,
  started_at: at(start),
  ended_at: end === null ? null : at(end),
  receipt_ref: null,
});

describe('the Overview on a live ledger', () => {
  afterEach(() => {
    cleanup();
    delete window.vetaosDesktop;
  });

  it('draws the runs it read, never the sample, and lights no lane that nobody chose', async () => {
    openLive([run('a', 'running', 10, null), run('b', 'failed', 40, 30)]);
    const fall = screen.getByTestId('overview-waterfall');
    await waitFor(() => expect(fall).toHaveTextContent('LIVE'));
    expect(screen.getAllByTestId(/^waterfall-run-/).map((bar) => bar.dataset.testid)).toEqual(['waterfall-run-a', 'waterfall-run-b']);
    expect(fall).not.toHaveTextContent('SAMPLE');
    expect(fall).toHaveTextContent('events a minute are not known');
    expect(fall.querySelectorAll('[title^="cmd-"][data-on]')).toHaveLength(0);
  });

  it('keeps the live rows under a tool filter and says why', async () => {
    openLive([run('a', 'running', 10, null)]);
    await screen.findByTestId('ledger-run-a');
    fireEvent.click(screen.getByTestId('hero-tool-codex'));
    expect(screen.getByTestId('ledger-run-a')).toBeInTheDocument();
    expect(screen.getByTestId('overview-waterfall')).toHaveTextContent('The ledger does not say which tool ran, so Codex cannot be picked out here.');
  });
});
