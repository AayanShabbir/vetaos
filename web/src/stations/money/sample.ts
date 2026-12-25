/**
 * Sample figures for the Money graphics. Everything here is made up: round numbers, category names in
 * place of symbols, and session counts in place of dates. The screen shows it only under SAMPLE.
 */

export const UNIT = 'USD';

export interface Position {
  id: string;
  label: string;
  about: string;
  value: number;
  /** Move since the last close, in percent. */
  today: number;
  /** Move since it was bought, in percent. */
  since: number;
}

export interface BudgetRow {
  id: string;
  label: string;
  spent: number;
  limit: number;
  /** Paid once a month, so it has no pace. */
  once?: boolean;
}

export interface Subscription {
  id: string;
  label: string;
  /** Days until it renews. */
  due: number;
  monthly: number;
  trial?: boolean;
}

export const POSITIONS: readonly Position[] = [
  {
    id: 'broad',
    label: 'BROAD',
    about: 'Sample broad index',
    value: 24_000,
    today: 0.62,
    since: 8.4,
  },
  {
    id: 'tech',
    label: 'TECH',
    about: 'Sample technology',
    value: 17_000,
    today: 2.35,
    since: 14.2,
  },
  { id: 'health', label: 'HEALTH', about: 'Sample health', value: 12_000, today: -1.1, since: 3.1 },
  {
    id: 'bonds',
    label: 'BONDS',
    about: 'Sample short bonds',
    value: 10_000,
    today: 0.05,
    since: 1.2,
  },
  { id: 'energy', label: 'ENERGY', about: 'Sample energy', value: 9_000, today: -2.6, since: -5.8 },
  { id: 'income', label: 'INCOME', about: 'Sample income', value: 7_000, today: 0.4, since: 2.2 },
  {
    id: 'small',
    label: 'SMALL',
    about: 'Sample small companies',
    value: 6_000,
    today: 1.45,
    since: -2.4,
  },
];

export const CASH = 15_000;

export const MONTH = { day: 21, days: 30 } as const;

export const BUDGET: readonly BudgetRow[] = [
  { id: 'fixed', label: 'Fixed bills', spent: 600, limit: 600, once: true },
  { id: 'food', label: 'Food', spent: 270, limit: 400 },
  { id: 'travel', label: 'Travel', spent: 130, limit: 150 },
  { id: 'tools', label: 'Tools', spent: 60, limit: 150 },
  { id: 'home', label: 'Home', spent: 115, limit: 200 },
  { id: 'fun', label: 'Fun', spent: 140, limit: 200 },
];

/** What was spent on each day of the month up to today. It adds up to the budget rows. */
export const SPENT_BY_DAY: readonly number[] = [
  600, 20, 45, 0, 60, 35, 10, 0, 85, 30, 25, 55, 0, 40, 95, 20, 15, 0, 70, 65, 45,
];

export const SUBSCRIPTIONS: readonly Subscription[] = [
  { id: 'video', label: 'Video trial', due: 3, monthly: 14, trial: true },
  { id: 'storage', label: 'Storage', due: 6, monthly: 3 },
  { id: 'music', label: 'Music', due: 11, monthly: 10 },
  { id: 'news', label: 'News', due: 16, monthly: 8 },
  { id: 'code', label: 'Code host', due: 22, monthly: 20 },
  { id: 'fonts', label: 'Fonts', due: 27, monthly: 5 },
];

/** How many sessions the equity sample holds. */
const SESSIONS = 120;

/**
 * Equity at each close, oldest first. The last step is today's move of the positions, so that the line,
 * the treemap and the list of moves tell the same story.
 */
export function sampleEquity(yesterday: number, now: number): number[] {
  const shape = Array.from({ length: SESSIONS - 1 }, (_, index) => {
    const t = index / (SESSIONS - 2);
    const dip =
      Math.exp(-(((t - 0.55) / 0.07) ** 2)) * 0.075 + Math.exp(-(((t - 0.86) / 0.035) ** 2)) * 0.03;
    const grain =
      Math.sin(index * 1.7) * 0.0032 +
      Math.sin(index * 0.61 + 2) * 0.0055 +
      Math.sin(index * 2.9 + 1) * 0.0026;
    return 0.925 + 0.082 * t ** 0.8 - dip + grain;
  });
  const end = shape[shape.length - 1]!;
  return [...shape.map((value) => Math.round((value / end) * yesterday)), now];
}
