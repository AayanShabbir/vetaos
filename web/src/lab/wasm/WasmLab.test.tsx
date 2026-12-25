import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WasmLab from '.';
import { toGraphic } from './measure';
import { lines } from './text';

describe('/lab/wasm', () => {
  // jsdom has no canvas and says so at each call.
  beforeEach(() => void vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null));
  afterEach(() => vi.restoreAllMocks());

  it('says "not available" for every function in a browser without workers, and gives no answer', async () => {
    const { container } = render(
      <MemoryRouter initialEntries={['/lab/wasm']}>
        <WasmLab />
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getAllByText('not available')).toHaveLength(11));
    expect(screen.getByText('Functions, 0 of 11 answered')).toBeInTheDocument();
    expect(screen.queryByText('LIVE')).toBeNull();
    expect(screen.queryByLabelText(/^Answer of/)).toBeNull();
    // Nothing is broken here, so nothing is red.
    expect(container.querySelectorAll('[data-tone="fail"]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-hero]')).toHaveLength(1);
  });
});

describe('the waterfall of the lab', () => {
  const answer = {
    from: '2026-12-24T09:00:00Z',
    to: '2026-12-24T09:02:00Z',
    bin_ms: 60_000,
    max: 4,
    lanes: [{ run_id: 'run-01', events: 4, heat: [4, null] }],
  } as unknown as Parameters<typeof toGraphic>[0];

  it('keeps a gap as a gap', () => {
    expect(toGraphic(answer)?.lanes[0]!.readings.map(({ value }) => value)).toEqual([4, null]);
  });

  it('is not drawn without a time', () => {
    expect(toGraphic({ ...answer, from: null })).toBeNull();
  });
});

describe('a value as text', () => {
  it('writes null as null and says how much it leaves out', () => {
    expect(lines({ usage: null, open: [] })).toBe('{\n  usage: null\n  open: []\n}');
    expect(lines(Array.from({ length: 9 }, (_, seq) => ({ seq })))).toContain('… 3 more');
  });
});
