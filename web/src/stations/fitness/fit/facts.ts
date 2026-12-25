import { DAY, effortFactor, HOUR, loadOf, type FitSet, type Ledger, type Preview, type Reason, type Row } from './fit';
import { liftName, shareOf } from './lifts';
import { hoursOf, REGIONS, type RegionId } from './regions';

/** This screen's own limits, not the model's. They are written on the screen. */
export const TIRED = 0.5;
export const FRESH = 0.85;

export type Rest = 'tired' | 'resting' | 'fresh' | 'unknown';
export const restOf = (recovery: number | null): Rest =>
  recovery === null ? 'unknown' : recovery < TIRED ? 'tired' : recovery < FRESH ? 'resting' : 'fresh';

export const REST_WORD: Record<Rest, string> = {
  tired: 'tired',
  resting: 'recovering',
  fresh: 'fresh',
  unknown: 'not known',
};

export const REASON_WORDS: Record<Reason, string> = {
  short_history: 'The log is younger than 14 days. An estimate needs 14.',
  no_body_weight: 'A body-weight lift counts here and your body weight is not typed in.',
  no_weight: 'A set that counts here has no weight.',
  unknown_exercise: 'A lift in the log is not in the table.',
};

/** The regions that a plan loads. A load that is not known is still a load; only 0 is none. */
export const hitBy = (planned: Preview): RegionId[] => REGIONS.filter((id) => planned.regions[id].added !== 0);

const known = (value: number | Reason) => (typeof value === 'number' ? value : null);
const counts = (row: Row, region: RegionId) => Boolean(row.lift && shareOf(row.lift, region));

export interface LiftLoad {
  id: string;
  name: string;
  week: number;
  usual: number | null;
}

export interface FeltSet {
  row: Row;
  /** Load of the set against the usual week at that time. */
  size: number;
  hours: number;
  age: number;
  felt: number;
}

export interface RegionFacts {
  sets: number;
  setsUsual: number | null;
  /** The lifts that load the region most, the largest first. */
  lifts: LiftLoad[];
  /** Heaviest set of the top lift in each of the last 8 weeks, in grams moved. Null: not done. */
  best: { name: string; weeks: (number | null)[]; bodyWeight: boolean } | null;
  lastLift: string | null;
  /** When nothing is felt any more, if nothing else is done. Null when that is now, or not known. */
  clearAt: number | null;
  felt: FeltSet[];
}

export function regionFacts(ledger: Ledger, region: RegionId, end: number): RegionFacts {
  const month = ledger.window(end, 28 * DAY).filter((row) => counts(row, region));
  const week = month.filter((row) => row.at > end - 7 * DAY);
  const days = Math.min(28, (ledger.span(end) ?? 0) / DAY);
  const perWeek = days >= 14 ? 7 / days : null;

  const byLift = new Map<string, { month: number; week: number }>();
  for (const row of month) {
    const load = known(loadOf(row, region)) ?? 0;
    const sum = byLift.get(row.set.exercise) ?? { month: 0, week: 0 };
    sum.month += load;
    if (row.at > end - 7 * DAY) sum.week += load;
    byLift.set(row.set.exercise, sum);
  }
  const lifts = [...byLift]
    .sort((a, b) => b[1].month - a[1].month)
    .map(([id, sum]) => ({ id, name: liftName(id), week: sum.week, usual: perWeek && sum.month * perWeek }));

  const top = lifts[0];
  const best = top && {
    name: top.name,
    bodyWeight: month.some((row) => row.set.exercise === top.id && Boolean(row.lift?.body)),
    weeks: Array.from({ length: 8 }, (_, i) =>
      ledger
        .window(end - (7 - i) * 7 * DAY, 7 * DAY)
        .filter((row) => row.set.exercise === top.id)
        .reduce<number | null>((high, row) => {
          // On a sled the plates are what the owner knows, not the part of them that pushes back.
          const moved = row.lift?.body ? known(row.moved) : row.set.weight_g;
          const grams = moved === null ? null : row.lift?.body ? moved / 100 : moved;
          return grams === null ? high : Math.max(high ?? 0, grams);
        }, null),
    ),
  };

  const recent = ledger.window(end, 96 * HOUR).filter((row) => counts(row, region));
  const felt = recent.flatMap((row): FeltSet[] => {
    const load = known(loadOf(row, region));
    const usual = known(ledger.usual(region, row.at));
    // A set without load leaves nothing to feel, as in the model.
    if (!load || !usual) return [];
    const hours = hoursOf(region) * effortFactor(row.set.effort);
    const age = (end - row.at) / HOUR;
    return [{ row, size: load / usual, hours, age, felt: (load / usual) * Math.max(0, 1 - age / hours) }];
  });
  const clearAt = felt.reduce((late, item) => Math.max(late, item.row.at + item.hours * HOUR), 0);

  return {
    sets: week.length,
    setsUsual: perWeek && month.length * perWeek,
    lifts,
    best: best ?? null,
    lastLift: month.at(-1) ? liftName(month.at(-1)!.set.exercise) : null,
    clearAt: perWeek !== null && clearAt > end ? clearAt : null,
    felt,
  };
}

/** The sets of one lift with one weight in one session, as one line. `at` are their places in the log. */
export interface SetGroup {
  set: FitSet;
  reps: number[];
  at: number[];
}

export function groupSets(sets: readonly FitSet[]): SetGroup[] {
  const groups = new Map<string, SetGroup>();
  sets.forEach((set, index) => {
    const key = [set.time.slice(0, 13), set.exercise, set.weight_g, set.effort].join('|');
    const group = groups.get(key);
    if (group) {
      group.reps.push(set.reps);
      group.at.push(index);
    } else groups.set(key, { set, reps: [set.reps], at: [index] });
  });
  return [...groups.values()].sort((a, b) => Date.parse(b.set.time) - Date.parse(a.set.time));
}

const text = (options: Intl.DateTimeFormatOptions) => {
  const format = new Intl.DateTimeFormat('en-GB', options);
  return (time: number) => format.format(time).replace(',', '');
};
export const sayDay = text({ weekday: 'short', day: 'numeric', month: 'short' });
export const sayTime = text({ weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function sayAgo(ms: number): string {
  const hours = Math.floor(ms / HOUR);
  if (hours < 1) return 'less than 1 h ago';
  if (hours < 48) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} days ago`;
}
