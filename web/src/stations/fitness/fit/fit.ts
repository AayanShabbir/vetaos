/**
 * The load model of rust/veta-fit in script. The screens draw their first frame with numbers, and the module in
 * web/src/wasm answers only after that: it is loaded and asked through a worker. It also gives sums only, not the
 * single sets behind them, which the formula and the tape show. web/src/wasm/__tests__/body.test.ts holds the two
 * equal. Same formulas, names and JSON shape; the README of the crate has them in plain words. No clock in here.
 * What is not known is null, with a reason. It is never 0. The crate also reads `weigh_ins` and own `lifts`;
 * nothing on this screen writes them yet, so they are not in here.
 */
import { findLift, shareOf, type Lift } from './lifts';
import { forRegions, hoursOf, REGIONS, type RegionId } from './regions';

export interface FitSet {
  exercise: string;
  /** All that was moved, both dumbbells together. For a body-weight lift: what was added. */
  weight_g: number | null;
  reps: number;
  /** 1 to 10. */
  effort: number | null;
  time: string;
}

export interface FitLog {
  sets: readonly FitSet[];
  body_weight_g: number | null;
  /** Hurt regions: 1 a little, 2 clearly, 3 badly. */
  injuries: Partial<Record<RegionId, number>>;
}

/** `unknown_exercise` is only for all regions together: nobody can say which of them the lift trained. */
export type Reason = 'short_history' | 'no_body_weight' | 'no_weight' | 'unknown_exercise';

export interface Reading {
  load_7d: number | null;
  load_28d_weekly: number | null;
  strain: number | null;
  recovery: number | null;
  /** A set without an effort counts as the hardest: `recovery` may be too low. */
  effort_missing: boolean;
  last_trained: string | null;
  reason: Reason | null;
}

export interface Day {
  at: string;
  regions: Record<RegionId, Reading>;
  overall: Reading;
  unknown_exercises: string[];
}

export interface WeekReading {
  load: number | null;
  strain: number | null;
  reason: Reason | null;
}

export interface Week {
  to: string;
  regions: Record<RegionId, WeekReading>;
  overall: WeekReading;
  unknown_exercises: string[];
}

export interface Change {
  added: number | null;
  strain_before: number | null;
  strain_after: number | null;
  recovery_before: number | null;
  recovery_after: number | null;
  reason: Reason | null;
}

export interface Preview {
  at: string;
  regions: Record<RegionId, Change>;
  overall: Change;
  injured: RegionId[];
  unknown_exercises: string[];
}

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;
const WEEK = 7 * DAY;
const MONTH = 28 * DAY;
const MIN_HISTORY = 14 * DAY;
const LONGEST_RECOVERY = 96 * HOUR;
const UNITS_PER_KG = 1000 * 100 * 100;

/** A value, or why there is none. */
type Maybe = number | Reason;
type Part = RegionId | null;
const isReason = (value: Maybe): value is Reason => typeof value === 'string';
const orNull = (value: Maybe) => (isReason(value) ? null : value);
const why = (...values: Maybe[]) => values.find(isReason) ?? null;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export interface Row {
  set: FitSet;
  at: number;
  lift: Lift | undefined;
  /** For the whole lift, in gram x percent. */
  moved: Maybe;
}

/** Why a set cannot count, or null when it can. */
export function checkSet(set: FitSet): string | null {
  const year = new Date(set.time).getUTCFullYear();
  if (!(year >= 1970 && year <= 9998)) return 'the year must be 1970 to 9998';
  if (!Number.isInteger(set.reps) || set.reps < 1 || set.reps > 1000) return 'reps must be 1 to 1000';
  if (set.effort !== null && !(set.effort >= 1 && set.effort <= 10)) return 'effort must be 1 to 10, or empty';
  if (set.weight_g !== null) {
    if (!Number.isInteger(set.weight_g) || Math.abs(set.weight_g) > 1_000_000) return 'weight must be at most 1000 kg';
    if (set.weight_g < 0 && findLift(set.exercise)?.body === 0) return 'weight can be below 0 only for a body-weight lift';
  }
  return null;
}

function makeRow(set: FitSet, body: number | null): Row {
  const lift = findLift(set.exercise);
  const percent = lift?.body ?? 0;
  let moved: Maybe;
  if (!lift) moved = 'unknown_exercise';
  else if (percent && body === null) moved = 'no_body_weight';
  else if (set.weight_g === null) moved = 'no_weight';
  else moved = Math.max(0, (body ?? 0) * percent + set.weight_g * lift.counts);
  return { set, at: Date.parse(set.time), lift, moved };
}

const shareIn = (row: Row, part: Part) => (part === null ? 100 : row.lift ? shareOf(row.lift, part) : 0);

/** Load of one set for a region, or for the whole lift, in kilogram x reps. */
export function loadOf(row: Row, part: Part): Maybe {
  const share = shareIn(row, part);
  if (!share) return 0;
  return isReason(row.moved) ? row.moved : (row.moved * row.set.reps * share) / UNITS_PER_KG;
}

/** 1 up to effort 5, then in a straight line to 1.2 at effort 10. Not known counts as 10. */
export const effortFactor = (effort: number | null) => 1 + 0.2 * Math.max(0, ((effort ?? 10) - 5) / 5);

function sum(rows: readonly Row[], part: Part): Maybe {
  // In whole units, so that adding is exact.
  let units = 0;
  for (const row of rows) {
    const share = shareIn(row, part);
    if (!share) continue;
    if (isReason(row.moved)) return row.moved;
    units += row.moved * row.set.reps * share;
  }
  return units / UNITS_PER_KG;
}

/** The newest row that fits. The rows are oldest first. */
export function lastRow(rows: readonly Row[], fits: (row: Row) => boolean): Row | null {
  for (let i = rows.length - 1; i >= 0; i -= 1) if (fits(rows[i]!)) return rows[i]!;
  return null;
}

const unknownIn = (rows: readonly Row[]) =>
  [...new Set(rows.filter((row) => !row.lift).map((row) => row.set.exercise))].sort();

export class Ledger {
  /** Oldest first. */
  readonly rows: readonly Row[];
  private readonly first: number | null;
  private readonly log: FitLog;
  /** The rows never change, so a usual week is added up once for each region and moment. */
  private readonly usuals = new Map<string, Maybe>();

  constructor(log: FitLog, planned: readonly FitSet[] = []) {
    const make = (set: FitSet) => makeRow(set, log.body_weight_g);
    const logged = log.sets.map(make);
    this.log = log;
    this.first = logged.length ? logged.reduce((low, row) => Math.min(low, row.at), Infinity) : null;
    // A plan is not history, so `first` stays as the log has it.
    this.rows = [...logged, ...planned.map(make)].sort((a, b) => a.at - b.at);
  }

  /** How many rows are not later than `time`. Halves the list, so a long log costs no more. */
  private countUntil(time: number) {
    let low = 0;
    let high = this.rows.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (this.rows[middle]!.at <= time) low = middle + 1;
      else high = middle;
    }
    return low;
  }

  /** The rows in the `length` up to and including `end`. */
  window(end: number, length: number): Row[] {
    return this.rows.slice(this.countUntil(end - length), this.countUntil(end));
  }

  /** How long the log reaches back before `end`. Null without a log. */
  span(end: number) {
    return this.first === null ? null : end - this.first;
  }

  private isShort(end: number) {
    const span = this.span(end);
    return span === null || span < MIN_HISTORY;
  }

  /** The mean week of the 28 days before `end`, or of the log if that is shorter. */
  usual(part: Part, end: number): Maybe {
    const key = `${part}@${end}`;
    let value = this.usuals.get(key);
    if (value === undefined) this.usuals.set(key, (value = this.meanWeek(part, end)));
    return value;
  }

  private meanWeek(part: Part, end: number): Maybe {
    const span = Math.min(this.span(end) ?? 0, MONTH);
    if (span <= 0) return 'short_history';
    const load = sum(this.window(end, MONTH), part);
    return isReason(load) ? load : (load * WEEK) / span;
  }

  strain(part: Part, end: number): Maybe {
    if (this.isShort(end)) return 'short_history';
    const usual = this.usual(part, end);
    if (isReason(usual)) return usual;
    const load = sum(this.window(end, WEEK), part);
    if (isReason(load)) return load;
    return usual === 0 ? 0 : Math.min(1, load / usual / 2);
  }

  recovery(region: RegionId, end: number): Maybe {
    let felt = 0;
    for (const row of this.window(end, LONGEST_RECOVERY)) {
      const load = sum([row], region);
      if (isReason(load)) return load;
      if (!load) continue;
      const usual = this.usual(region, row.at);
      if (isReason(usual)) return usual;
      const hours = hoursOf(region) * effortFactor(row.set.effort);
      felt += (load / usual) * Math.max(0, 1 - (end - row.at) / HOUR / hours);
    }
    return clamp(1 - felt, 0, 1 - 0.25 * (this.log.injuries[region] ?? 0));
  }

  private reading(part: Part, end: number, recovery: Maybe): Reading {
    const strain = this.strain(part, end);
    const known = (value: Maybe): Maybe => (strain === 'short_history' ? 'short_history' : value);
    const rested = known(recovery);
    const trained = (row: Row) => shareIn(row, part) > 0;
    return {
      load_7d: orNull(known(sum(this.window(end, WEEK), part))),
      load_28d_weekly: orNull(known(this.usual(part, end))),
      strain: orNull(strain),
      recovery: orNull(rested),
      effort_missing:
        !isReason(rested) &&
        this.window(end, LONGEST_RECOVERY).some((row) => trained(row) && row.set.effort === null),
      last_trained: lastRow(this.rows, (row) => row.at <= end && trained(row))?.set.time ?? null,
      reason: why(strain, rested),
    };
  }

  day(at: string): Day {
    const end = Date.parse(at);
    // Large regions count for more, by the same hours that recovery uses.
    let total: Maybe = 0;
    let hours = 0;
    const regions = forRegions((region) => {
      const recovery = this.recovery(region, end);
      if (!isReason(total)) total = isReason(recovery) ? recovery : total + recovery * hoursOf(region);
      hours += hoursOf(region);
      return this.reading(region, end, recovery);
    });
    // A set of an unknown lift could be felt anywhere.
    const felt = sum(this.window(end, LONGEST_RECOVERY), null);
    const mean = isReason(total as Maybe) || !isReason(felt) ? (total as Maybe) : felt;
    return {
      at,
      regions,
      overall: this.reading(null, end, isReason(mean) ? mean : mean / hours),
      unknown_exercises: unknownIn(this.window(end, MONTH)),
    };
  }

  week(end: number): Week {
    const reading = (part: Part): WeekReading => {
      const span = this.span(end);
      const load = span === null || span < WEEK ? 'short_history' : sum(this.window(end, WEEK), part);
      const strain = this.strain(part, end);
      return { load: orNull(load), strain: orNull(strain), reason: why(load, strain) };
    };
    return {
      to: new Date(end).toISOString(),
      regions: forRegions(reading),
      overall: reading(null),
      unknown_exercises: unknownIn(this.window(end, WEEK)),
    };
  }
}

export const day = (log: FitLog, at: string): Day => new Ledger(log).day(at);

/** 7-day blocks, oldest first. The last one ends at `at`. */
export function history(log: FitLog, at: string, weeks: number): Week[] {
  const ledger = new Ledger(log);
  return Array.from({ length: weeks }, (_, i) => ledger.week(Date.parse(at) - (weeks - 1 - i) * WEEK));
}

/** What the planned sets would add, read at the time of the last one. Null for an empty plan. */
export function preview(log: FitLog, plan: readonly FitSet[]): Preview | null {
  const last = plan.reduce<FitSet | null>(
    (late, set) => (!late || Date.parse(set.time) > Date.parse(late.time) ? set : late),
    null,
  );
  if (!last) return null;
  const before = new Ledger(log).day(last.time);
  const after = new Ledger(log, plan).day(last.time);
  const added = new Ledger({ ...log, sets: plan }).rows;
  const change = (part: Part, was: Reading, is: Reading): Change => {
    const load = sum(added, part);
    return {
      added: orNull(load),
      strain_before: was.strain,
      strain_after: is.strain,
      recovery_before: was.recovery,
      recovery_after: is.recovery,
      reason: why(load) ?? is.reason,
    };
  };
  return {
    at: last.time,
    regions: forRegions((r) => change(r, before.regions[r], after.regions[r])),
    overall: change(null, before.overall, after.overall),
    injured: REGIONS.filter((r) => log.injuries[r] && added.some((row) => shareIn(row, r) > 0)),
    unknown_exercises: unknownIn(added),
  };
}
