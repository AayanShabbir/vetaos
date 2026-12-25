import type { Source } from '../../../body/bodyTypes';
import { checkSet, DAY, type FitLog, type FitSet } from './fit';

/** Sets typed in by the owner, in the JSON shape of rust/veta-fit. They stay in this browser. */
const LOG_KEY = 'vetaos.fitness.log';
const UNIT_KEY = 'vetaos.fitness.unit';

export type WeightUnit = 'kg' | 'lb';
const GRAMS: Record<WeightUnit, number> = { kg: 1000, lb: 453.59237 };

export const toGrams = (value: number, unit: WeightUnit) => Math.round(value * GRAMS[unit]);

export function sayWeight(grams: number, unit: WeightUnit): string {
  const value = Math.round((grams / GRAMS[unit]) * 10) / 10;
  return `${value.toLocaleString('en-US').replace('-', '−')} ${unit}`;
}

/** The number alone, as it is typed. */
export const bareWeight = (grams: number, unit: WeightUnit) => String(Math.round((grams / GRAMS[unit]) * 10) / 10);

export const EMPTY_LOG: FitLog = { sets: [], body_weight_g: null, injuries: {} };

export interface TypedLog {
  log: FitLog;
  /** What went wrong with the storage, in words. */
  problem: string | null;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function readSet(value: unknown): FitSet | null {
  if (!isObject(value)) return null;
  const { exercise, weight_g = null, reps, effort = null, time } = value;
  if (typeof exercise !== 'string' || typeof reps !== 'number' || typeof time !== 'string') return null;
  if (weight_g !== null && typeof weight_g !== 'number') return null;
  if (effort !== null && typeof effort !== 'number') return null;
  const set: FitSet = { exercise, weight_g, reps, effort, time };
  return checkSet(set) === null ? set : null;
}

/** Entries that cannot be read are left out and counted. Never throws. */
export function readTypedLog(): TypedLog {
  try {
    const raw = window.localStorage.getItem(LOG_KEY);
    if (raw === null) return { log: EMPTY_LOG, problem: null };
    const value: unknown = JSON.parse(raw);
    if (!isObject(value) || !Array.isArray(value.sets)) throw new Error('shape');
    const sets = value.sets.map(readSet);
    const good = sets.filter((set) => set !== null);
    const body = value.body_weight_g;
    const bad = sets.length - good.length;
    return {
      log: {
        sets: good,
        body_weight_g: typeof body === 'number' && body >= 10_000 && body <= 500_000 ? body : null,
        injuries: {},
      },
      problem: bad ? `${bad} saved ${bad === 1 ? 'set' : 'sets'} could not be read and are left out.` : null,
    };
  } catch {
    return { log: EMPTY_LOG, problem: 'The saved sets could not be read.' };
  }
}

/** Null when it worked, or why not. */
export function saveTypedLog(log: FitLog): string | null {
  try {
    window.localStorage.setItem(LOG_KEY, JSON.stringify(log));
    return null;
  } catch {
    return 'This browser did not save the change. It is lost when the page closes.';
  }
}

export function readUnit(): WeightUnit {
  try {
    return window.localStorage.getItem(UNIT_KEY) === 'lb' ? 'lb' : 'kg';
  } catch {
    return 'kg';
  }
}

export function saveUnit(unit: WeightUnit): void {
  try {
    window.localStorage.setItem(UNIT_KEY, unit);
  } catch {
    // Kept until the page closes.
  }
}

/** Where the owner's own numbers come from: known while the last set is at most a week old. */
export function typedSource(log: FitLog, problem: string | null, now: number): Source {
  if (!log.sets.length) {
    return { state: 'unknown', asOf: null, reason: problem ?? 'No sets typed in yet.' };
  }
  const last = Math.max(...log.sets.map((set) => Date.parse(set.time)));
  return {
    state: now - last > 7 * DAY ? 'stale' : 'live',
    asOf: new Date(last).toISOString(),
    ...(problem ? { reason: problem } : {}),
  };
}
