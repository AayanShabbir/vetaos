import type { Reading } from './types';

export interface HeatDay {
  /** "2026-12-24" */
  date: string;
  value: Reading;
}

export interface HeatModel {
  rows: string[];
  columns: string[];
  /** By row. Undefined is outside the calendar; null is a gap. */
  cells: Array<Array<Reading | undefined>>;
  /** The name of a cell in the readout. */
  name: (row: number, column: number) => string;
}

const DAY = 86_400_000;
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// Days have no time zone, so they are counted in UTC.
const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY);
const weekdayOf = (day: number) => (((day + 3) % 7) + 7) % 7;

/** Weeks from left to right, Monday at the top. A day that was not given inside the span is a gap. */
export function calendarModel(days: readonly HeatDay[]): HeatModel {
  const values = new Map<number, Reading>();
  let first = Infinity;
  let last = -Infinity;
  for (const { date, value } of days) {
    const day = dayNumber(date);
    if (Number.isNaN(day)) continue;
    values.set(day, value);
    first = Math.min(first, day);
    last = Math.max(last, day);
  }
  if (first > last)
    return { rows: WEEKDAYS, columns: [], cells: WEEKDAYS.map(() => []), name: () => '' };
  const monday = first - weekdayOf(first);
  const weeks = Math.floor((last - monday) / 7) + 1;
  const dateAt = (row: number, column: number) => new Date((monday + column * 7 + row) * DAY);
  let labelled = -1;
  const columns = Array.from({ length: weeks }, (_, week) => {
    // The month is named above the week that has its first day, and above the first week of all.
    const month = dateAt(6, week).getUTCMonth();
    if (month === labelled) return '';
    labelled = month;
    return MONTHS[month]!;
  });
  return {
    rows: WEEKDAYS,
    columns,
    cells: WEEKDAYS.map((_, row) =>
      Array.from({ length: weeks }, (_unused, week) => {
        const day = monday + week * 7 + row;
        return day < first || day > last ? undefined : (values.get(day) ?? null);
      }),
    ),
    name: (row, column) => {
      const date = dateAt(row, column);
      return `${WEEKDAYS[row]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
    },
  };
}

export function matrixModel(
  rows: readonly string[],
  columns: readonly string[],
  values: ReadonlyArray<readonly Reading[]>,
): HeatModel {
  return {
    rows: [...rows],
    columns: [...columns],
    cells: rows.map((_, row) => columns.map((_name, column) => values[row]?.[column] ?? null)),
    name: (row, column) => `${rows[row]}, ${columns[column]}`,
  };
}
