import { drawdown, heatOf, monthEnd, moved, scaleLines, treemap } from '../model';
import { BUDGET, CASH, MONTH, POSITIONS, SPENT_BY_DAY, sampleEquity } from '../sample';

describe('Money model', () => {
  it('measures the fall from the highest close so far, not from the first', () => {
    const fall = drawdown([100, 120, 90, 110, 130]);
    expect(fall.peak).toEqual([100, 120, 120, 120, 130]);
    expect(fall.depth.map((value) => Number(value.toFixed(2)))).toEqual([0, 0, -25, -8.33, 0]);
    expect(fall.deepest).toBe(2);
    expect(fall.from).toBe(1);
  });

  it('has nothing to say about an empty line', () => {
    expect(drawdown([])).toEqual({ depth: [], peak: [], deepest: 0, from: 0 });
  });

  it('works today’s move back from the value now', () => {
    expect(moved({ value: 110, today: 10 })).toBeCloseTo(10);
    expect(moved({ value: 90, today: -10 })).toBeCloseTo(-10);
  });

  it('carries flexible spending to the end of the month and counts fixed bills once', () => {
    const rows = [
      { id: 'a', label: 'A', spent: 600, limit: 600, once: true },
      { id: 'b', label: 'B', spent: 100, limit: 400 },
    ];
    expect(monthEnd(rows, 10, 30)).toEqual({ spent: 700, limit: 1000, daily: 10, end: 900 });
    expect(monthEnd(rows, 30, 30)?.end).toBe(700);
  });

  it('gives no month end before the first day', () => {
    expect(monthEnd(BUDGET, 0, 30)).toBeNull();
    expect(monthEnd(BUDGET, 31, 30)).toBeNull();
  });

  it('fills the map: areas follow the values and no tile leaves the frame', () => {
    const values = [24, 17, 15, 12, 10, 9, 7, 6];
    const boxes = treemap(values, 400, 200);
    boxes.forEach((box, index) => {
      expect(box.width * box.height).toBeCloseTo((values[index]! / 100) * 80_000, 3);
      expect(box.x).toBeGreaterThanOrEqual(-1e-6);
      expect(box.y).toBeGreaterThanOrEqual(-1e-6);
      expect(box.x + box.width).toBeLessThanOrEqual(400 + 1e-6);
      expect(box.y + box.height).toBeLessThanOrEqual(200 + 1e-6);
    });
    expect(treemap([0, 0], 400, 200).every((box) => box.width === 0)).toBe(true);
  });

  it('tells direction apart from size', () => {
    expect(heatOf(0.1)).toEqual({ way: 'flat', step: 0 });
    expect(heatOf(1.5)).toEqual({ way: 'up', step: 2 });
    expect(heatOf(-3.2)).toEqual({ way: 'down', step: 4 });
  });

  it('draws a scale on round numbers', () => {
    expect(scaleLines(89_000, 101_000)).toEqual([90_000, 95_000, 100_000]);
  });
});

describe('Money sample', () => {
  it('tells one story: the days add up to the budget, and the line ends at what is held', () => {
    expect(SPENT_BY_DAY).toHaveLength(MONTH.day);
    expect(SPENT_BY_DAY.reduce((a, b) => a + b, 0)).toBe(BUDGET.reduce((sum, row) => sum + row.spent, 0));
    const held = POSITIONS.reduce((sum, item) => sum + item.value, CASH);
    const line = sampleEquity(held - 283, held);
    expect(line[line.length - 1]).toBe(held);
    expect(line[line.length - 2]).toBe(held - 283);
  });
});
