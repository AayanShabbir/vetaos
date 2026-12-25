/**
 * Example readings for the rack: nothing records runs by tool yet. Every panel that draws them says SAMPLE.
 * Limits, sign-in and last errors are not here: they come from the Engine sample that other screens share.
 */
export interface DayRuns {
  accepted: number;
  /** Finished, but the change was not taken. */
  returned: number;
}

export interface RackSample {
  /** Oldest first, ending on the example "today". Null for a day without a run. */
  days: readonly (DayRuns | null)[];
  medianSeconds: number | null;
  /** US dollars for each change that was accepted. */
  costPerAccepted: number | null;
  /** How much of the limit window has passed, in days. Null when the provider gives no window. */
  windowDaysPassed: number | null;
}

export const RACK_DAYS = 14;
export const RACK_DAYS_LABEL = '10 to 23 Dec';
export const LIMIT_WINDOW_DAYS = 7;
/** The most runs one day can show: the height of the strip. */
export const MOST_RUNS_A_DAY = 12;

const DAY_MS = 86_400_000;
const LAST_DAY = Date.UTC(2026, 11, 23);

export function rackDay(index: number): string {
  const date = new Date(LAST_DAY - (RACK_DAYS - 1 - index) * DAY_MS);
  return `${date.getUTCDate()} ${date.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })}`;
}

const _ = null;
const days = (accepted: readonly (number | null)[], returned: readonly number[]) =>
  accepted.map((count, day) => (count === null ? null : { accepted: count, returned: returned[day] ?? 0 }));

export const RACK_SAMPLE: Record<string, RackSample> = {
  claude: {
    days: days([8, 9, 6, 3, 10, 9, 11, 7, 8, 4, 2, 10, 11, 9], [1, 0, 1, 0, 1, 2, 0, 1, 0, 0, 1, 1, 0, 1]),
    medianSeconds: 400,
    costPerAccepted: 0.84,
    windowDaysPassed: 4.2,
  },
  codex: {
    days: days([5, 6, 7, 2, _, 6, 8, 7, 6, 5, 1, 7, 8, 6], [0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0]),
    medianSeconds: 490,
    costPerAccepted: 0.61,
    windowDaysPassed: 5,
  },
  perplexity: {
    days: days([3, 4, 2, _, _, 5, 3, 4, 6, 2, _, 4, 3, 5], [0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0]),
    medianSeconds: 80,
    costPerAccepted: 0.19,
    windowDaysPassed: 5,
  },
  antigravity: {
    days: days([4, 5, 3, 6, 2, 4, 7, 5, 6, 3, 4, 6, 5, 7], [1, 2, 0, 1, 1, 2, 1, 0, 2, 1, 0, 2, 1, 1]),
    medianSeconds: 245,
    costPerAccepted: 0.12,
    windowDaysPassed: 3,
  },
  deepseek: {
    days: days([6, 5, 7, 4, 5, 6, 3, 7, 8, 5, 4, 6, 5, 2], [2, 1, 3, 2, 1, 2, 2, 1, 3, 2, 1, 2, 3, 1]),
    medianSeconds: 570,
    costPerAccepted: 0.07,
    windowDaysPassed: 5.5,
  },
  grok: {
    days: days([2, 1, 3, _, 2, 3, 2, 4, _, 1, 2, 3, 2, 2], [1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1, 0]),
    medianSeconds: 185,
    costPerAccepted: null,
    windowDaysPassed: null,
  },
  opencode: {
    days: days([_, _, _, _, _, _, _, _, _, _, _, _, _, _], []),
    medianSeconds: null,
    costPerAccepted: null,
    windowDaysPassed: null,
  },
  hermes: {
    days: days([5, 6, 4, 7, 8, 6, 5, 7, 9, 8, 7, 6, 8, 7], [1, 0, 1, 1, 2, 0, 1, 1, 1, 2, 0, 1, 1, 2]),
    medianSeconds: 660,
    costPerAccepted: 0.22,
    windowDaysPassed: 4.9,
  },
};
