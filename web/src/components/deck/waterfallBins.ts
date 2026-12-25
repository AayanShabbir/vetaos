import { isKnown } from './format';
import type { Reading } from './types';

export interface WaterfallReading {
  /** Start of the step it covers, in milliseconds since 1970. */
  t: number;
  value: Reading;
}

export interface WaterfallLane {
  id: string;
  label: string;
  /** In any order, at most one for each step. */
  readings: readonly WaterfallReading[];
}

export interface LaneBins {
  /** Highest reading in each cell. NaN is a gap. */
  high: Float64Array;
  /** How many steps of the cell have a reading. */
  filled: Uint32Array;
  readings: number;
  missing: number;
  low: Reading;
  top: Reading;
  last: { t: number; value: number } | null;
}

export interface Bins {
  columns: number;
  /** Steps in one cell. The last cell can hold fewer. */
  steps: number;
  slots: number;
  lanes: LaneBins[];
  top: number;
}

export const NO_BINS: Bins = { columns: 0, steps: 1, slots: 0, lanes: [], top: 0 };

/** Puts every reading in a cell that is a whole number of steps, so that no gap comes from rounding. */
export function binLanes(
  lanes: readonly WaterfallLane[],
  from: number,
  to: number,
  step: number,
  room: number,
): Bins {
  const slots = Math.ceil((to - from) / step);
  if (!(step > 0) || !(slots > 0) || !Number.isFinite(slots) || room < 1) return NO_BINS;
  const steps = Math.ceil(slots / Math.floor(room));
  const columns = Math.ceil(slots / steps);
  let top = 0;
  const binned = lanes.map((lane): LaneBins => {
    const high = new Float64Array(columns).fill(NaN);
    const filled = new Uint32Array(columns);
    let low = Infinity;
    let peak = -Infinity;
    let readings = 0;
    let last: LaneBins['last'] = null;
    for (const { t, value } of lane.readings) {
      if (!isKnown(value) || t < from || t >= to) continue;
      const column = Math.floor(Math.floor((t - from) / step) / steps);
      const before = high[column]!;
      if (!(before >= value)) high[column] = value;
      filled[column]! += 1;
      readings += 1;
      if (value < low) low = value;
      if (value > peak) peak = value;
      if (!last || t >= last.t) last = { t, value };
    }
    if (peak > top) top = peak;
    return {
      high,
      filled,
      readings,
      missing: Math.max(0, slots - readings),
      low: readings ? low : null,
      top: readings ? peak : null,
      last,
    };
  });
  return { columns, steps, slots, lanes: binned, top };
}

export function stepsIn(bins: Bins, column: number): number {
  return Math.min(bins.steps, bins.slots - column * bins.steps);
}

const TICK_STEPS = [
  1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10_800, 21_600, 43_200, 86_400,
  172_800, 604_800, 1_209_600, 2_419_200, 7_257_600, 31_536_000,
].map((seconds) => seconds * 1000);

/** Round times for the axis, at most one for each `spacing` pixels. */
export function timeTicks(from: number, to: number, width: number, spacing: number) {
  const fit = Math.max(1, Math.floor(width / spacing));
  const step = TICK_STEPS.find((size) => (to - from) / size <= fit) ?? to - from;
  const ticks: number[] = [];
  if (!(step > 0)) return { step, ticks };
  for (let t = Math.ceil(from / step) * step; t <= to; t += step) ticks.push(t);
  return { step, ticks };
}
