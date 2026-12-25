import { whole } from '../../components/deck/format';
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
  /**
   * Where the month ends when flexible spending goes on like this, and what is still open on the fixed
   * bills is paid once.
   */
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
  const open = rows.reduce(
    (total, row) => total + (row.once ? Math.max(0, row.limit - row.spent) : 0),
    0,
  );
  return { spent, limit: sum(rows, 'limit'), daily, end: spent + open + daily * (days - day) };
}

export interface Verdict {
  tone: 'ok' | 'wait';
  word: string;
}

/** The month end against the limit, in whole units: under a half it is on the limit, not "0 under". */
export function limitVerdict({ end, limit }: Pick<MonthEnd, 'end' | 'limit'>): Verdict {
  const by = Math.round(end - limit);
  if (by === 0) return { tone: 'ok', word: 'on the limit' };
  return by > 0
    ? { tone: 'wait', word: `${whole(by)} over the limit` }
    : { tone: 'ok', word: `${whole(-by)} under the limit` };
}

/** One category against today's pace, in words, and short for a narrow panel. */
export function paceVerdict(row: BudgetRow, pace: number): Verdict & { short: string } {
  if (row.spent > row.limit) {
    const over = whole(row.spent - row.limit);
    return { tone: 'wait', word: `${over} over the limit`, short: `${over} over` };
  }
  if (row.once) {
    if (row.spent === row.limit) return { tone: 'ok', word: 'paid, once a month', short: 'paid' };
    if (row.spent === 0) return { tone: 'wait', word: 'not paid yet', short: 'not paid' };
    const open = whole(row.limit - row.spent);
    return { tone: 'wait', word: `${open} still to pay`, short: `${open} to pay` };
  }
  const by = Math.round(row.spent - row.limit * pace);
  if (by === 0) return { tone: 'ok', word: 'on pace', short: 'on pace' };
  return by > 0
    ? { tone: 'wait', word: `${whole(by)} ahead of pace`, short: `${whole(by)} ahead` }
    : { tone: 'ok', word: `${whole(-by)} behind pace`, short: `${whole(-by)} behind` };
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

/**
 * How far a value went from its start, in percent. Null when the start gives no percentage: nothing can be
 * divided by zero, and against a debt the sign would come out the wrong way round.
 */
export function gainOf(start: number, end: number): number | null {
  const gain = (end / start - 1) * 100;
  return start > 0 && Number.isFinite(gain) ? gain : null;
}

export type Way = 'up' | 'down' | 'flat';

/** Which way a number went. No move is flat, never up. */
export const wayOf = (value: number): Way => (value > 0 ? 'up' : value < 0 ? 'down' : 'flat');

export const WAY_MARK: Record<Way, string> = { up: '▲', down: '▼', flat: '=' };

/** A whole amount with its sign. A move too small to round up to 1 says so, and is not shown as 0. */
export function signed(value: number): string {
  const size = Math.abs(value);
  const sign = value > 0 ? '+' : value < 0 ? '−' : '';
  return `${sign}${size > 0 && size < 0.5 ? '<1' : whole(size)}`;
}

export type Heat = { way: Way; step: 0 | 1 | 2 | 3 | 4 };

/** The shade of a move: under a quarter of a percent it has none, then one step at 1, 2 and 3 percent. */
export function heatOf(percent: number): Heat {
  const size = Math.abs(percent);
  if (size < 0.25) return { way: 'flat', step: 0 };
  const step = size < 1 ? 1 : size < 2 ? 2 : size < 3 ? 3 : 4;
  return { way: percent > 0 ? 'up' : 'down', step };
}
