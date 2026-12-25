import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { BigNumber } from './BigNumber';
import { Panel, type PanelProps } from './Panel';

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

  it('shows the brackets for a hero, focus and pointing, and at no other time', () => {
    // The test runner does not apply CSS modules, so the real file is put on the page as it is.
    const style = document.head.appendChild(document.createElement('style'));
    style.textContent = readFileSync(join(import.meta.dirname, 'Panel.module.css'), 'utf8');
    const shown = (props: Partial<PanelProps>) => {
      const { container, unmount } = render(<Panel title="Queue" source={live} {...props} />);
      container.querySelector('section')!.className = 'panel';
      const brackets = container.querySelector('[data-part="brackets"]')!;
      brackets.className = 'brackets';
      const { display } = getComputedStyle(brackets);
      unmount();
      return display;
    };
    expect(shown({})).toBe('none');
    expect(shown({ source: { state: 'stale', asOf: null } })).toBe('none');
    expect(shown({ hero: true })).toBe('block');
    expect(shown({ pointed: true })).toBe('block');
    expect(shown({ focused: true })).toBe('block');
    style.remove();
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
