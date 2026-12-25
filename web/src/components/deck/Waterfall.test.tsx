import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Waterfall } from './Waterfall';
import { binLanes, stepsIn, timeTicks, type WaterfallLane } from './waterfallBins';

const lane = (values: Array<number | null | undefined>, id = 'a'): WaterfallLane => ({
  id,
  label: id,
  readings: values.flatMap((value, t) => (value === undefined ? [] : [{ t, value }])),
});

describe('binLanes', () => {
  it('keeps a gap apart from a measured 0', () => {
    const bins = binLanes([lane([0, undefined, null, 4])], 0, 4, 1, 100);
    expect([...bins.lanes[0]!.high]).toEqual([0, NaN, NaN, 4]);
    expect(bins.lanes[0]).toMatchObject({ readings: 2, missing: 2, low: 0, top: 4 });
  });

  it('makes cells of whole steps and shows the highest reading', () => {
    const bins = binLanes([lane([1, 9, 2, undefined, undefined, undefined, 5])], 0, 7, 1, 3);
    expect(bins).toMatchObject({ columns: 3, steps: 3 });
    expect([...bins.lanes[0]!.high]).toEqual([9, NaN, 5]);
    expect([...bins.lanes[0]!.filled]).toEqual([3, 0, 1]);
    expect(stepsIn(bins, 2)).toBe(1);
  });

  it('leaves out what is outside the time shown and takes readings in any order', () => {
    const readings = [3, -1, 1, 9].map((t) => ({ t, value: t }));
    const bins = binLanes([{ id: 'a', label: 'a', readings }], 0, 4, 1, 100);
    expect(bins.lanes[0]).toMatchObject({ readings: 2, last: { t: 3, value: 3 } });
  });

  it('has no gap from rounding when every step is read, at any width', () => {
    const full = [lane(Array.from({ length: 997 }, () => 1))];
    for (let room = 1; room < 1100; room += 7) {
      const { lanes, columns } = binLanes(full, 0, 997, 1, room);
      expect(columns).toBeLessThanOrEqual(room);
      expect(lanes[0]!.high.includes(NaN)).toBe(false);
    }
  });

  it('gives nothing for a time without length or a step of 0', () => {
    expect(binLanes([lane([1])], 5, 5, 1, 100).columns).toBe(0);
    expect(binLanes([lane([1])], 0, 5, 0, 100).columns).toBe(0);
  });
});

describe('timeTicks', () => {
  it('stands on round times and leaves room for the words', () => {
    const hour = 3_600_000;
    const { step, ticks } = timeTicks(hour / 2, 8.5 * hour, 500, 96);
    expect(step).toBe(2 * hour);
    expect(ticks).toEqual([2, 4, 6, 8].map((h) => h * hour));
  });
});

describe('Waterfall', () => {
  afterEach(() => vi.restoreAllMocks());

  const lanes = [lane([1, 2, undefined, 4], 'planner'), lane([0, 0, 0, 0], 'builder')];
  const props = { label: 'Calls', from: 0, to: 4, step: 1, unit: 'calls', timeZone: 'UTC' };

  it('has a table with one line for each lane', () => {
    render(<Waterfall {...props} lanes={lanes} />);
    const rows = within(screen.getByRole('table')).getAllByRole('row');
    const cells = (row: HTMLElement) => [...row.children].map((cell) => cell.textContent);
    expect(cells(rows[1]!)).toEqual(['planner', '1 calls', '4 calls', '4 calls', '3', '1']);
    expect(cells(rows[2]!)).toEqual(['builder', '0 calls', '0 calls', '0 calls', '4', '0']);
  });

  it('moves its cursor with the keys, and reads a gap as a gap', () => {
    render(<Waterfall {...props} lanes={lanes} />);
    const field = screen.getByRole('slider', { name: 'Calls, cursor' });
    fireEvent.focus(field);
    expect(field).toHaveAttribute('aria-valuetext', expect.stringMatching(/^planner .*: 4 calls$/));
    fireEvent.keyDown(field, { key: 'ArrowLeft' });
    expect(field).toHaveAttribute(
      'aria-valuetext',
      expect.stringMatching(/^planner .*: no reading$/),
    );
    fireEvent.keyDown(field, { key: 'ArrowDown' });
    expect(field).toHaveAttribute('aria-valuetext', expect.stringMatching(/^builder .*: 0 calls$/));
    fireEvent.keyDown(field, { key: 'Home' });
    expect(field).toHaveAttribute('aria-valuenow', '4');
  });

  it('does not draw again when only the cursor moves', () => {
    const canvas = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    render(<Waterfall {...props} lanes={lanes} />);
    const field = screen.getByRole('slider');
    const before = canvas.mock.calls.length;
    expect(before).toBeGreaterThan(0);
    fireEvent.focus(field);
    for (const key of ['ArrowLeft', 'ArrowDown', 'Home']) fireEvent.keyDown(field, { key });
    expect(canvas.mock.calls.length).toBe(before);
  });

  it('draws in the colours of the CSS variables, at device pixels, and leaves a gap bare', () => {
    const boxes: Array<{ color: string; box: number[] }> = [];
    const context = {
      fillStyle: '',
      setTransform: vi.fn(),
      clearRect: vi.fn(),
      fillRect(...box: number[]) {
        boxes.push({ color: this.fillStyle, box });
      },
    };
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as never);
    vi.stubGlobal('devicePixelRatio', 2);
    const root = document.documentElement.style;
    root.setProperty('--hv-panel-elevated', '#101010');
    root.setProperty('--border-hairline-strong', '#505050');
    root.setProperty('--text-primary', '#f0f0f0');
    const { container } = render(
      <Waterfall {...props} max={4} lanes={[lane([0, 4, undefined, 4])]} />,
    );
    root.cssText = '';
    vi.unstubAllGlobals();

    // 640px less the 104px for the names, in four cells.
    expect(container.querySelector('canvas')).toHaveProperty('width', 1072);
    const cells = boxes.filter(({ box }) => box[3] === 16);
    expect(cells).toEqual([
      { color: 'rgb(16 16 16)', box: [0, 0, 133, 16] },
      { color: 'rgb(240 240 240)', box: [134, 0, 133, 16] },
      { color: 'rgb(240 240 240)', box: [402, 0, 133, 16] },
    ]);
    expect(context.clearRect).toHaveBeenCalledWith(268, 0, 133, 16);
  });

  it('says not known when nothing was read, and has no top of scale', () => {
    render(<Waterfall {...props} lanes={[{ id: 'a', label: 'a', readings: [] }]} />);
    const figure = screen.getByRole('figure');
    expect(figure).toHaveTextContent('not known');
    expect(figure).not.toHaveTextContent('0 calls');
  });

  it('reads each of 50,000 readings once, whatever the width', () => {
    // Counts work, not time, so a busy machine cannot make it fail.
    let reads = 0;
    const many = Array.from({ length: 8 }, (_, index) => ({
      id: String(index),
      label: String(index),
      readings: Array.from({ length: 6250 }, (_v, t) => ({
        get t() {
          return t;
        },
        get value() {
          reads += 1;
          return (t * 7 + index) % 50;
        },
      })),
    }));
    for (const room of [60, 1600, 6250]) {
      reads = 0;
      const bins = binLanes(many, 0, 6250, 1, room);
      expect(reads).toBe(50_000);
      expect(bins.columns).toBeLessThanOrEqual(room);
      expect(bins.lanes.reduce((sum, item) => sum + item.readings, 0)).toBe(50_000);
    }
  });
});
