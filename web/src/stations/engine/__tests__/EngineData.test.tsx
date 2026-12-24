import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { FleetTools } from '../fleet/parts/FleetTools';
import { TokenHeatmap } from '../overview/parts/TokenHeatmap';

const desktop = (usage: unknown, tools: unknown) => {
  window.vetaosDesktop = {
    dispatch: { usage: async () => usage, tools: async () => tools },
  } as unknown as typeof window.vetaosDesktop;
};
const total = (known: number | null, unknown_runs = 0) => ({ known, unknown_runs });
const usageReply = (tokensIn: number | null) => ({
  state: 'live',
  fetched_at: new Date().toISOString(),
  days: 368,
  from: '2025-12-22',
  to: '2026-12-24',
  longest_run_seconds: 125,
  totals: [
    {
      day: '2026-12-24',
      harness: 'codex',
      model: null,
      runs: 2,
      tokens_in: total(tokensIn, tokensIn === null ? 2 : 0),
      tokens_out: total(tokensIn === null ? null : 500, tokensIn === null ? 2 : 0),
      tokens_cached: total(null, 2),
      cost_usd: total(null, 2),
      cost_sources: [],
    },
  ],
});
const refused = { state: 'unavailable' };

afterEach(() => {
  cleanup();
  delete window.vetaosDesktop;
});

describe('Engine numbers on screen', () => {
  it('shows the Engine totals, not the sample', async () => {
    desktop(usageReply(1500), refused);
    render(<TokenHeatmap />);
    const panel = await screen.findByText('From the Engine');
    expect(panel.closest('section')).toHaveTextContent('2KTokens, 368 days');
    expect(panel.closest('section')).toHaveTextContent('2m 5sLongest run');
    expect(panel.closest('section')).not.toHaveTextContent('104.3M');
  });

  it('says not known where no run reported a count', async () => {
    desktop(usageReply(null), refused);
    render(<TokenHeatmap />);
    const panel = await screen.findByText('From the Engine · 2 runs without a count');
    expect(panel.closest('section')).toHaveTextContent('Not knownTokens, 368 days');
  });

  it('shows no sample number when the Engine cannot be read', async () => {
    desktop(refused, refused);
    render(<TokenHeatmap />);
    expect(await screen.findByText('The Engine is not available.')).toBeInTheDocument();
    expect(screen.queryByText('Lifetime tokens')).toBeNull();
  });

  it('lists tools in the desktop app only', async () => {
    const { container } = render(<FleetTools />);
    expect(container).toBeEmptyDOMElement();
    cleanup();
    desktop(refused, {
      state: 'live',
      fetched_at: new Date().toISOString(),
      tools: [
        {
          harness: 'codex',
          enabled: true,
          version: null,
          queued: 1,
          last_run_at: null,
          last_run_ok: false,
          last_error: 'sign-in expired',
        },
      ],
    });
    render(<FleetTools />);
    const list = await screen.findByRole('list', { name: 'Tools on the Rig' });
    expect(list).toHaveTextContent('version not known · 1 queued · no run yet · sign-in expired');
    expect(list).toHaveTextContent('Last run failed');
  });
});
