import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PartsPage from './index';
import { makeSamples, makeSets, STATES } from './samples';

const open = (state: string) =>
  render(
    <MemoryRouter initialEntries={[`/lab/parts?state=${state}`]}>
      <PartsPage />
    </MemoryRouter>,
  );

describe('/lab/parts', () => {
  // jsdom has no canvas and says so at each call.
  beforeEach(() => void vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null));
  afterEach(() => vi.restoreAllMocks());

  it.each(STATES)('shows every part at three widths, state %s', (state) => {
    open(state);
    const rows = screen.getByRole('region', { name: 'Each part at three widths' });
    expect(rows.querySelectorAll('section')).toHaveLength(39);
    expect(screen.getByText(/^Example data/)).toBeInTheDocument();
  });

  it('has one hero', () => {
    const { container } = open('live');
    expect(container.querySelectorAll('[data-hero]')).toHaveLength(1);
  });

  it('has no failure mark while all is well', () => {
    const { container } = open('live');
    const red = '[style*="--hv-status-offline"], [fill*="--hv-status-offline"], [data-tone="fail"]';
    expect(container.querySelectorAll(red)).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Live with faults' }));
    expect(container.querySelectorAll(red).length).toBeGreaterThan(0);
  });

  it('changes state in place', () => {
    open('live');
    fireEvent.click(screen.getByRole('button', { name: 'Unknown' }));
    expect(screen.getAllByText('never connected').length).toBeGreaterThan(30);
  });

  it('gives no number at all when the source is unknown', () => {
    const { spend, queue, load, latency, ladder, days, lanes } = makeSamples(
      'unknown',
      0,
      makeSets('unknown'),
    );
    const values = [
      spend.value,
      queue.value,
      load.value,
      ...latency,
      ...ladder.map((row) => row.value),
      ...days.map((day) => day.value),
    ];
    expect(values.every((value) => value === null)).toBe(true);
    expect(lanes.every((lane) => lane.readings.length === 0)).toBe(true);
  });
});
