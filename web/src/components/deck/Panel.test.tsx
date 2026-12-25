import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BigNumber } from './BigNumber';
import { Panel } from './Panel';

const live = { state: 'live', asOf: null } as const;

describe('Panel', () => {
  it('is a region named by its title, with its truth in the title line', () => {
    render(
      <Panel title="Queue" source={live}>
        body
      </Panel>,
    );
    const region = screen.getByRole('region', { name: 'Queue' });
    expect(region.querySelector('header')).toHaveTextContent('QueueLIVE');
  });

  it('writes the reason in the body of a panel that is not live', () => {
    render(<Panel title="Queue" source={{ state: 'unknown', asOf: null }} />);
    expect(screen.getAllByText('reason not given')).toHaveLength(2); // the badge hides its copy in a panel
  });

  it('marks hero, focus and pointing only when asked, and says in words that Veta points', () => {
    const { rerender } = render(<Panel title="Queue" source={live} />);
    const region = screen.getByRole('region');
    for (const mark of ['hero', 'pointed', 'focused'])
      expect(region).not.toHaveAttribute(`data-${mark}`);
    expect(screen.queryByText(/Veta points here/)).toBeNull();
    rerender(<Panel title="Queue" source={live} hero pointed focused />);
    for (const mark of ['hero', 'pointed', 'focused'])
      expect(region).toHaveAttribute(`data-${mark}`);
    expect(screen.getByText(/Veta points here/)).toBeInTheDocument();
  });

  it('keeps the brackets hidden outside those cases', () => {
    // The test runner empties CSS modules, so the rule is read from disk.
    const css = readFileSync('src/components/deck/Panel.module.css', 'utf8');
    expect(/\.brackets \{[^}]*display: none/.test(css)).toBe(true);
  });

  it('does not write the name of a part twice', () => {
    render(
      <Panel title="Queue" source={live}>
        <BigNumber label="Queue" value={3} />
        <BigNumber label="Workers" value={4} />
      </Panel>,
    );
    expect(screen.getAllByText('Queue')).toHaveLength(1);
    expect(screen.getByText('Workers')).toBeInTheDocument();
    expect(screen.getByRole('figure', { name: 'Queue' })).toBeInTheDocument();
  });
});
