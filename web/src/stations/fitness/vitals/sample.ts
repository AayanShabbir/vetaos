import { SIGNAL_IDS, UNITS, type DayValue, type SignalId } from './contract';
import { DAYS_NEEDED, PARTS_NEEDED, TREND_DAYS, USUAL_DAYS, addDays, dayNumber, weekday } from './model';

/**
 * Made-up health data for the lab page and the tests. Nobody was measured, and the same numbers come out
 * every time. The shape, the sums and the sentences follow the importer (rust/veta-health), so that what
 * fits here also fits the real thing.
 */

const TO = '2026-12-24';
const DAYS = 365;

function randomFrom(seed: number) {
  let s = seed;
  const next = () => {
    s = (s * 48271) % 2147483647;
    return s / 2147483647;
  };
  /** Roughly normal, middle 0, spread 1. */
  return { next, bell: () => (next() + next() + next() + next() - 2) * 1.73 };
}

interface Plan {
  label: string;
  /** The unit inside a sentence. */
  said: string;
  middle: number;
  spread: number;
  digits: number;
  /** The usual range is never narrower than this on either side. */
  least: number;
  /** A total of the day. The day of the export is not over, so it has none. */
  total?: boolean;
  /** Slow change over the year. */
  drift?: number;
  weekend?: number;
  /** Added in the last days, oldest first. */
  tail?: number[];
  /** Is there a reading `ago` days before the end? */
  has?: (ago: number, chance: number) => boolean;
}

const notWorn = (ago: number) => ago >= 38 && ago <= 46;

const PLANS: Record<SignalId, Plan> = {
  resting_hr: { label: 'Resting heart rate', said: ' bpm', middle: 55, spread: 1.7, digits: 0, least: 2, drift: -3, tail: [6, 5.5, 6] },
  hrv_sdnn: { label: 'Heart rate variability', said: ' ms', middle: 58, spread: 6, digits: 0, least: 4, drift: 5, tail: [2, 1, 1] },
  sleep_hours: { label: 'Sleep', said: ' h', middle: 7.3, spread: 0.5, digits: 1, least: 0.5, weekend: 0.4, tail: [0.2, -0.4, -1.1] },
  // Not measured in the last nights, so the score has to do without it.
  respiratory_rate: { label: 'Respiratory rate', said: ' breaths a minute', middle: 14.4, spread: 0.45, digits: 1, least: 0.6, has: (ago) => ago > 2 },
  spo2: { label: 'Oxygen saturation', said: '%', middle: 97, spread: 0.8, digits: 1, least: 1, has: () => false },
  wrist_temp: { label: 'Wrist temperature asleep', said: ' °C', middle: 35.8, spread: 0.16, digits: 2, least: 0.2 },
  vo2max: { label: 'VO2max', said: ' ml/kg/min', middle: 43.6, spread: 0.35, digits: 1, least: 1, drift: 2.4, has: (ago) => ago % 6 === 2 },
  steps: { label: 'Step count', said: '', middle: 8600, spread: 2100, digits: 0, least: 500, total: true, weekend: -1200 },
  active_energy: { label: 'Active energy', said: ' kcal', middle: 560, spread: 120, digits: 0, least: 50, total: true, weekend: -60 },
  exercise_minutes: { label: 'Exercise time', said: ' min', middle: 9, spread: 5, digits: 0, least: 10, total: true },
  weight: { label: 'Weight', said: ' kg', middle: 72.6, spread: 0.35, digits: 1, least: 0.5, drift: -1.8, has: (ago, chance) => ago === 1 || chance < 0.62 },
};

const round = (value: number, digits: number) => Number(value.toFixed(digits));

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)]! + sorted[Math.ceil((sorted.length - 1) / 2)]!) / 2;
}

function makeSeries(id: SignalId): DayValue[] {
  const { middle, spread, digits, total, drift = 0, weekend = 0, tail = [], has } = PLANS[id];
  const { next, bell } = randomFrom(101 + SIGNAL_IDS.indexOf(id) * 7919);
  const out: DayValue[] = [];
  for (let ago = DAYS - 1; ago >= 0; ago -= 1) {
    const day = addDays(TO, -ago);
    const raw =
      middle +
      drift * (0.5 - ago / DAYS) +
      (weekday(day) > 4 ? weekend : 0) +
      bell() * spread * (ago < tail.length ? 0.2 : 1) +
      (ago < tail.length ? tail[tail.length - 1 - ago]! : 0);
    const chance = next();
    if ((total && ago === 0) || (notWorn(ago) && id !== 'weight')) continue;
    if (has ? !has(ago, chance) : chance < 0.02 && ago > 3) continue;
    out.push({ day, value: round(Math.max(0, raw), digits) });
  }
  return out;
}

/** The importer's sums: median and spread of the 28 days before the last value, and the middle one of all slopes. */
function judge(id: SignalId, series: DayValue[]) {
  const { label, said, digits, least } = PLANS[id];
  const base = { id, unit: UNITS[id], latest: series.at(-1) ?? null, series };
  const { latest } = base;
  if (!latest) {
    return { ...base, baseline: null, state: 'unknown', trend_28d: null, why: `${label}: no full day with data in this range.` };
  }
  const ago = (p: DayValue) => dayNumber(latest.day) - dayNumber(p.day);
  const before = series.filter((p) => ago(p) > 0 && ago(p) <= USUAL_DAYS).map((p) => p.value);
  const recent = series.filter((p) => ago(p) < TREND_DAYS);
  const slopes = recent.flatMap((a, i) => recent.slice(i + 1).map((b) => (b.value - a.value) / (ago(a) - ago(b))));
  const trend_28d = recent.length < DAYS_NEEDED ? null : round(median(slopes) * TREND_DAYS, digits + 1);
  const text = `${label} was ${latest.value}${said} on ${latest.day}`;
  if (before.length < DAYS_NEEDED) {
    const why = `${text}, and your usual is not known yet: ${before.length} days of data in the 28 before, 14 are needed.`;
    return { ...base, baseline: null, state: 'unknown', trend_28d, why };
  }
  const middle = median(before);
  const half = Math.max(least, 2 * 1.4826 * median(before.map((v) => Math.abs(v - middle))));
  const [low, high] = [round(middle - half, digits), round(middle + half, digits)];
  const state = latest.value > high ? 'above' : latest.value < low ? 'below' : 'usual';
  return {
    ...base,
    baseline: { median: round(middle, digits), low, high, days: before.length },
    state,
    trend_28d,
    why: `${text}, ${state === 'usual' ? 'inside' : state} your usual range of ${low} to ${high}${said}.`,
  };
}

type Judged = ReturnType<typeof judge>;

const PARTS: { id: SignalId; max: number; better: 'higher' | 'lower' }[] = [
  { id: 'hrv_sdnn', max: 35, better: 'higher' },
  { id: 'resting_hr', max: 25, better: 'lower' },
  { id: 'sleep_hours', max: 25, better: 'higher' },
  { id: 'respiratory_rate', max: 15, better: 'lower' },
];

/** The usual value gives 80 % of the points, and each spread away from it 20 % less or more. */
function makeReadiness(signals: readonly Judged[]) {
  const parts = PARTS.flatMap(({ id, max, better }) => {
    const { latest, baseline } = signals.find((s) => s.id === id)!;
    if (!latest || !baseline || latest.day < addDays(TO, -1)) return [];
    const { label, said, digits } = PLANS[id];
    const off = latest.value - baseline.median;
    const good = (better === 'higher' ? off : -off) / ((baseline.high - baseline.low) / 4);
    const points = Math.round(max * Math.min(1, Math.max(0, 0.8 + 0.2 * good)));
    const place = off ? `${round(Math.abs(off), digits)} ${off < 0 ? 'below' : 'above'} your usual ${baseline.median}` : 'at your usual value';
    return [{ id, points, max, why: `${label} is ${latest.value}${said}, ${place}; ${better} gives more points.` }];
  });
  const sum = (key: 'points' | 'max') => parts.reduce((all, p) => all + p[key], 0);
  return {
    score: parts.length < PARTS_NEEDED ? null : Math.round((sum('points') / sum('max')) * 100),
    parts,
    missing: PARTS.map((p) => p.id).filter((id) => !parts.some((p) => p.id === id)),
  };
}

/** For a signal of the body that left the usual range, and how many days in a row. */
function makeNotes(signals: readonly Judged[]) {
  return signals.slice(0, 6).flatMap(({ id, latest, baseline, state, series }) => {
    if (!latest || !baseline || state === 'usual' || latest.day < addDays(TO, -1)) return [];
    const inside = [...series].reverse().findIndex((p) => (state === 'above' ? p.value <= baseline.high : p.value >= baseline.low));
    const off = round(Math.abs(latest.value - baseline.median), PLANS[id].digits);
    const days = inside === 1 ? `on ${latest.day}` : `for ${inside} days`;
    const level = inside >= 3 ? 'watch' : 'info';
    return [{ level, say: `${PLANS[id].label} is ${off}${PLANS[id].said} ${state} your usual ${days}.`, signals: [id] }];
  });
}

function makeWorkouts() {
  const { next } = randomFrom(4242);
  const plan = [
    { kind: 'traditional strength training', minutes: 52, burn: 6.4, hr: 118 },
    { kind: 'running', minutes: 34, burn: 11.2, hr: 152 },
    { kind: 'cycling', minutes: 61, burn: 8.6, hr: 138 },
    { kind: 'walking', minutes: 38, burn: 4.6, hr: 101 },
  ];
  const out = [];
  for (let ago = DAYS - 1; ago >= 1; ago -= 1) {
    const day = addDays(TO, -ago);
    const chance = next();
    const size = 0.6 + next() * 0.8;
    const pick = plan[Math.floor(next() * plan.length)]!;
    if (ago > 1 && (notWorn(ago) || chance > (weekday(day) % 2 === 0 ? 0.68 : 0.3))) continue;
    const minutes = Math.round(pick.minutes * size);
    const worn = ago === 1 || next() > 0.08;
    out.push({
      day,
      kind: pick.kind,
      minutes,
      kcal: worn ? Math.round(minutes * pick.burn) : null,
      avg_hr: worn ? Math.round(pick.hr + (size - 1) * 12) : null,
    });
    if (chance < 0.06) out.push({ day, kind: 'walking', minutes: 22, kcal: 98, avg_hr: 99 });
  }
  return out;
}

function makeFile(from: string) {
  const workouts = makeWorkouts().filter((w) => w.day >= from);
  const signals = SIGNAL_IDS.map((id) => {
    const series = makeSeries(id).filter((p) => p.day >= from);
    // Exercise is the workouts of the day and a little walking about, so the two panels agree.
    if (id === 'exercise_minutes') {
      for (const p of series) for (const w of workouts) if (w.day === p.day) p.value += w.minutes;
    }
    return judge(id, series);
  });
  return {
    version: 1,
    generated_at: `${TO}T12:20:00Z`,
    range: { from, to: TO },
    source: { state: 'sample', as_of: `${TO}T12:04:00Z`, reason: 'Made-up numbers. No person was measured.' },
    signals,
    readiness: makeReadiness(signals),
    workouts,
    notes: makeNotes(signals),
  };
}

export const sampleVitals = () => makeFile(addDays(TO, 1 - DAYS));

/** The first days with a watch: numbers exist, a usual range and a score do not. */
export function sampleFewNights() {
  const file = makeFile(addDays(TO, -5));
  const say = `Readiness needs two of its four parts, and ${file.readiness.parts.length} can be judged now.`;
  return { ...file, notes: [{ level: 'info', say, signals: file.readiness.missing }] };
}

/** Ten days after the last export. The importer then gives no score. */
export function sampleStale() {
  const missing = PARTS.map((p) => p.id);
  return {
    ...sampleVitals(),
    source: { state: 'stale', as_of: `${TO}T12:04:00Z`, reason: 'The newest export is 10 days old.' },
    readiness: { score: null, parts: [], missing },
    notes: [{ level: 'info', say: 'The newest export is 10 days old, so no readiness is given.', signals: missing }],
  };
}

/** The same file with some pieces broken on the way: the rest must stay readable. */
export function sampleBroken(): unknown {
  const full = sampleVitals();
  return {
    ...full,
    source: { state: 'fresh' },
    signals: full.signals.map((s) => {
      if (s.id === 'hrv_sdnn') return { ...s, unit: 's' };
      if (s.id === 'steps') return { ...s, latest: { value: 'many', day: TO } };
      if (s.id === 'sleep_hours') return { ...s, series: 'none', latest: 7, baseline: [] };
      return s;
    }),
    readiness: { score: 'good' },
    workouts: null,
  };
}
