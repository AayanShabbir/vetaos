import type { DayValue, Signal, SignalId, SignalState } from './contract';

/** Every day axis on the screen shows the same days, so one cursor can run through all of them. */
export const WINDOW_DAYS = 90;
export const TREND_DAYS = 28;

const DAY_MS = 86_400_000;

export const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
export const dayFrom = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);
export const addDays = (day: string, n: number) => dayFrom(dayNumber(day) + n);
/** Monday is 0. */
export const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const monthOf = (day: string) => MONTHS[Number(day.slice(5, 7)) - 1]!;
export const shortDay = (day: string) => `${Number(day.slice(8))} ${monthOf(day)}`;
export const dayAndYear = (day: string) => `${shortDay(day)} ${day.slice(0, 4)}`;
export const longDay = (day: string) => `${WEEKDAYS[weekday(day)]} ${dayAndYear(day)}`;

export const NAMES: Record<SignalId, string> = {
  resting_hr: 'Resting heart rate',
  hrv_sdnn: 'Heart rate variability',
  sleep_hours: 'Sleep',
  respiratory_rate: 'Breathing rate',
  spo2: 'Blood oxygen',
  wrist_temp: 'Wrist temperature',
  vo2max: 'VO2 max',
  steps: 'Steps',
  active_energy: 'Active energy',
  exercise_minutes: 'Exercise',
  weight: 'Weight',
};

const SHOW: Record<SignalId, { unit: string; digits: number }> = {
  resting_hr: { unit: 'bpm', digits: 0 },
  hrv_sdnn: { unit: 'ms', digits: 0 },
  sleep_hours: { unit: 'h', digits: 1 },
  respiratory_rate: { unit: 'br/min', digits: 1 },
  spo2: { unit: '%', digits: 0 },
  wrist_temp: { unit: '°C', digits: 1 },
  vo2max: { unit: 'ml/kg/min', digits: 1 },
  steps: { unit: 'steps', digits: 0 },
  active_energy: { unit: 'kcal', digits: 0 },
  exercise_minutes: { unit: 'min', digits: 0 },
  weight: { unit: 'kg', digits: 1 },
};

const grouped = (value: number, digits: number) =>
  value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });

function clock(hours: number): string {
  const minutes = Math.round(hours * 60);
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`;
}

export const say = (id: SignalId, value: number) =>
  id === 'sleep_hours' ? clock(value) : `${grouped(value, SHOW[id].digits)} ${SHOW[id].unit}`;

export const sayRange = (id: SignalId, low: number, high: number) =>
  id === 'sleep_hours'
    ? `${clock(low)} to ${clock(high)}`
    : `${grouped(low, SHOW[id].digits)} to ${grouped(high, SHOW[id].digits)} ${SHOW[id].unit}`;

/** A change keeps one more digit than the value, so a slow drift does not read as nothing. */
export function sayChange(id: SignalId, change: number): string {
  const unit = SHOW[id].unit;
  const digits = id === 'steps' || id === 'active_energy' ? 0 : id === 'sleep_hours' ? 0 : SHOW[id].digits + 1;
  const size = id === 'sleep_hours' ? Math.abs(change) * 60 : Math.abs(change);
  const text = grouped(size, digits);
  const sign = Number(text.replaceAll(',', '')) === 0 ? '' : change > 0 ? '+' : '−';
  return `${sign}${text} ${id === 'sleep_hours' ? 'min' : unit}`;
}

export function against(value: number, signal: Signal): SignalState {
  if (!signal.baseline) return 'unknown';
  return value > signal.baseline.high ? 'above' : value < signal.baseline.low ? 'below' : 'usual';
}

export const STATE_WORD: Record<SignalState, string> = {
  usual: 'usual',
  above: 'above',
  below: 'below',
  unknown: 'unknown',
};

/** The window as one slot a day; null where no reading exists. */
export function slots(series: readonly DayValue[], end: string): (number | null)[] {
  const first = dayNumber(end) - WINDOW_DAYS + 1;
  const out = Array.from({ length: WINDOW_DAYS }, (): number | null => null);
  for (const { day, value } of series) {
    const index = dayNumber(day) - first;
    if (index >= 0 && index < WINDOW_DAYS) out[index] = value;
  }
  return out;
}

export const windowIndex = (day: string, end: string) => dayNumber(day) - dayNumber(end) + WINDOW_DAYS - 1;
/** The middle of a day's slot, in percent of the axis. */
export const slotX = (index: number) => ((index + 0.5) / WINDOW_DAYS) * 100;

/** Empty runs long enough to name. A signal measured once a week is not "missing" for six days. */
export function gaps(values: readonly (number | null)[]): { from: number; length: number }[] {
  const at = values.flatMap((v, i) => (v === null ? [] : [i]));
  if (!at.length) return [{ from: 0, length: values.length }];
  const steps = at.slice(1).map((i, n) => i - at[n]!).sort((a, b) => a - b);
  const shortest = Math.max(3, 2 * (steps[Math.floor(steps.length / 2)] ?? 1));
  const edges = [-1, ...at, values.length];
  return edges.slice(1).flatMap((next, n) => {
    const from = edges[n]! + 1;
    return next - from >= shortest ? [{ from, length: next - from }] : [];
  });
}

export interface Scale {
  low: number;
  high: number;
  /** Percent from the top. */
  y: (value: number) => number;
}

export function scaleFor(signal: Signal, values: readonly (number | null)[]): Scale {
  const all = values.filter((v) => v !== null);
  if (signal.baseline) all.push(signal.baseline.low, signal.baseline.high);
  const min = all.length ? Math.min(...all) : 0;
  const max = all.length ? Math.max(...all) : 1;
  const pad = (max - min || Math.abs(max) * 0.1 || 1) * 0.12;
  const low = min >= 0 ? Math.max(0, min - pad) : min - pad;
  const high = max + pad;
  return { low, high, y: (value) => ((high - value) / (high - low)) * 100 };
}

/** Round values for the side of a chart. */
export function ticks(low: number, high: number, about = 4): number[] {
  const rough = (high - low) / about;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough)!;
  const out: number[] = [];
  for (let n = Math.ceil(low / step); n * step <= high; n += 1) out.push(Number((n * step).toPrecision(12)));
  return out;
}

/** Joined only between neighbouring days. A day on its own is left to `dotPath`. */
export function linePath(values: readonly (number | null)[], y: (v: number) => number): string {
  let path = '';
  values.forEach((value, i) => {
    if (value === null) return;
    const point = `${i + 0.5} ${y(value).toFixed(2)}`;
    path += (values[i - 1] ?? null) !== null ? `L${point}` : (values[i + 1] ?? null) !== null ? `M${point}` : '';
  });
  return path;
}

/** Days with no reading on either side. Drawn thicker than the line, or they would vanish. */
export const dotPath = (values: readonly (number | null)[], y: (v: number) => number): string =>
  values
    .map((value, i) =>
      value === null || (values[i - 1] ?? null) !== null || (values[i + 1] ?? null) !== null
        ? ''
        : `M${i + 0.5} ${y(value).toFixed(2)}h0.01`,
    )
    .join('');

/** The trend as a line over the last 28 days, through the middle of what was measured there. */
export function trendLine(signal: Signal, values: readonly (number | null)[]) {
  const recent = values.slice(-TREND_DAYS).filter((v) => v !== null);
  if (signal.trend === null || recent.length < 2) return null;
  const mean = recent.reduce((a, b) => a + b, 0) / recent.length;
  return { from: mean - signal.trend / 2, to: mean + signal.trend / 2 };
}
