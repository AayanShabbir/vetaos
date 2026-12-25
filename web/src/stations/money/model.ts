import type { BudgetRow, Position } from './sample';

export interface Fall {
  /** How far below the highest close so far, in percent. 0 at a new high, else negative. */
  depth: number[];
  peak: number[];
  /** Index of the deepest point, and of the high it fell from. */
  deepest: number;
  from: number;
}

export function drawdown(values: readonly number[]): Fall {
  const peak: number[] = [];
  const depth: number[] = [];
  let deepest = 0;
  values.forEach((value, index) => {
    const high = Math.max(peak[index - 1] ?? value, value);
    peak.push(high);
    depth.push(high > 0 ? (value / high - 1) * 100 : 0);
    if (depth[index]! < depth[deepest]!) deepest = index;
  });
  const from = values.length ? values.indexOf(peak[deepest]!) : 0;
  return { depth, peak, deepest, from };
}

/** What a move of `percent` since the close was worth, for a holding that is worth `value` now. */
export function moved({ value, today }: Pick<Position, 'value' | 'today'>): number {
  return value - value / (1 + today / 100);
}

export interface MonthEnd {
  spent: number;
  limit: number;
  /** Flexible spending for each day so far. */
  daily: number;
  /** Where the month ends when flexible spending goes on like this and fixed bills count once. */
  end: number;
}

export function monthEnd(rows: readonly BudgetRow[], day: number, days: number): MonthEnd | null {
  if (!(day > 0) || days < day) return null;
  const sum = (list: readonly BudgetRow[], key: 'spent' | 'limit') =>
    list.reduce((total, row) => total + row[key], 0);
  const spent = sum(rows, 'spent');
  const daily =
    sum(
      rows.filter((row) => !row.once),
      'spent',
    ) / day;
  return { spent, limit: sum(rows, 'limit'), daily, end: spent + daily * (days - day) };
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Squarified treemap: areas follow the values, and tiles stay as square as they can. Largest first. */
export function treemap(values: readonly number[], width: number, height: number): Box[] {
  const total = values.reduce((sum, value) => sum + value, 0);
  if (!(total > 0) || width <= 0 || height <= 0)
    return values.map(() => ({ x: 0, y: 0, width: 0, height: 0 }));
  const areas = values.map((value) => (value / total) * width * height);
  const boxes: Box[] = [];
  let [x, y, w, h] = [0, 0, width, height];
  const worst = (row: readonly number[], side: number) => {
    const sum = row.reduce((a, b) => a + b, 0);
    return Math.max(
      ...row.map((area) =>
        Math.max((side * side * area) / (sum * sum), (sum * sum) / (side * side * area)),
      ),
    );
  };
  let at = 0;
  while (at < areas.length) {
    const side = Math.min(w, h);
    let row = [areas[at]!];
    while (at + row.length < areas.length) {
      const next = [...row, areas[at + row.length]!];
      if (worst(next, side) > worst(row, side)) break;
      row = next;
    }
    const sum = row.reduce((a, b) => a + b, 0);
    const thick = sum / side;
    let along = 0;
    for (const area of row) {
      const long = area / thick;
      boxes.push(
        w >= h
          ? { x, y: y + along, width: thick, height: long }
          : { x: x + along, y, width: long, height: thick },
      );
      along += long;
    }
    if (w >= h) [x, w] = [x + thick, w - thick];
    else [y, h] = [y + thick, h - thick];
    at += row.length;
  }
  return boxes;
}

/** Round numbers that cover a range, for the lines of a scale. */
export function scaleLines(low: number, high: number, about = 4): number[] {
  const span = high - low;
  if (!(span > 0)) return [low];
  const raw = span / about;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((s) => s * power).find((s) => s >= raw) ?? 10 * power;
  const lines: number[] = [];
  for (let at = Math.ceil(low / step) * step; at <= high + step * 1e-6; at += step)
    lines.push(Number(at.toPrecision(8)));
  return lines;
}

export type Heat = { way: 'up' | 'down' | 'flat'; step: 0 | 1 | 2 | 3 | 4 };

/** The shade of a move: a quarter of a percent is flat, then one step at 1, 2 and 3 percent. */
export function heatOf(percent: number): Heat {
  const size = Math.abs(percent);
  if (size < 0.25) return { way: 'flat', step: 0 };
  const step = size < 1 ? 1 : size < 2 ? 2 : size < 3 ? 3 : 4;
  return { way: percent > 0 ? 'up' : 'down', step };
}
