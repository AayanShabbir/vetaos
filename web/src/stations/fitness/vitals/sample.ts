import { SIGNAL_IDS, UNITS, type DayValue, type SignalId } from './contract';
import { NAMES, TREND_DAYS, addDays, against, say, sayRange, weekday } from './model';

/**
 * Made-up health data for the lab page and the tests, in the importer's shape. Nobody was measured.
 * The same numbers come out every time. Readiness weights here are invented too.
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
  middle: number;
  spread: number;
  digits: number;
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
  resting_hr: { middle: 55, spread: 1.7, digits: 0, drift: -3, tail: [2, 4, 6] },
  hrv_sdnn: { middle: 58, spread: 7, digits: 0, drift: 5, tail: [-6, -12, -17] },
  sleep_hours: { middle: 7.3, spread: 0.6, digits: 2, weekend: 0.7, tail: [-0.5, -1.1, -1.7] },
  respiratory_rate: { middle: 14.4, spread: 0.45, digits: 1 },
  spo2: { middle: 97, spread: 0.8, digits: 0, has: () => false },
  wrist_temp: { middle: 35.8, spread: 0.16, digits: 2 },
  vo2max: { middle: 43.6, spread: 0.35, digits: 1, drift: 2.4, has: (ago) => ago % 6 === 2 },
  steps: { middle: 8600, spread: 2100, digits: 0, weekend: -1200 },
  active_energy: { middle: 560, spread: 120, digits: 0, weekend: -60 },
  exercise_minutes: { middle: 14, spread: 5, digits: 0 },
  weight: { middle: 72.6, spread: 0.35, digits: 1, drift: -1.8, has: (ago, chance) => ago === 1 || chance < 0.42 },
};

function makeSeries(id: SignalId): DayValue[] {
  const { middle, spread, digits, drift = 0, weekend = 0, tail = [], has } = PLANS[id];
  const { next, bell } = randomFrom(101 + SIGNAL_IDS.indexOf(id) * 7919);
  const out: DayValue[] = [];
  for (let ago = DAYS - 1; ago >= 0; ago -= 1) {
    const day = addDays(TO, -ago);
    const raw =
      middle +
      drift * (0.5 - ago / DAYS) +
      (weekday(day) > 4 ? weekend : 0) +
      bell() * spread +
      (ago < tail.length ? tail[tail.length - 1 - ago]! : 0);
    const chance = next();
    if (notWorn(ago) && id !== 'weight') continue;
    if (has ? !has(ago, chance) : chance < 0.02 && ago > 3) continue;
    out.push({ day, value: Number(Math.max(0, raw).toFixed(digits)) });
  }
  return out;
}

const at = (sorted: readonly number[], share: number) => sorted[Math.round((sorted.length - 1) * share)]!;

function makeSignal(id: SignalId, workouts: ReturnType<typeof makeWorkouts>) {
  const series = makeSeries(id);
  // Exercise is the workouts of the day and a little walking about, so the two panels agree.
  if (id === 'exercise_minutes') {
    for (const point of series) {
      for (const w of workouts) if (w.day === point.day) point.value += w.minutes;
    }
  }
  const latest = series.at(-1) ?? null;
  const base = { id, unit: UNITS[id], latest, series };
  if (!latest) {
    return { ...base, baseline: null, state: 'unknown', trend_28d: null, why: 'The export holds no readings of this kind.' };
  }
  const before = series.slice(0, -1).slice(-60).map((p) => p.value).sort((a, b) => a - b);
  const baseline = { median: at(before, 0.5), low: at(before, 0.1), high: at(before, 0.9), days: before.length };
  const recent = series.filter((p) => p.day > addDays(TO, -TREND_DAYS)).map((p) => p.value);
  const middle = (recent.length - 1) / 2;
  const mean = recent.reduce((a, b) => a + b, 0) / recent.length;
  const slope =
    recent.reduce((sum, v, i) => sum + (i - middle) * (v - mean), 0) /
    Math.max(1, recent.reduce((sum, _, i) => sum + (i - middle) ** 2, 0));
  const state = against(latest.value, { baseline } as Parameters<typeof against>[1]);
  const usual = sayRange(id, baseline.low, baseline.high);
  return {
    ...base,
    baseline,
    state,
    trend_28d: Number((slope * (recent.length - 1)).toFixed(3)),
    why:
      state === 'usual'
        ? `Inside your usual ${usual}.`
        : `${say(id, latest.value)} is ${state} your usual ${usual}.`,
  };
}

function makeWorkouts() {
  const { next } = randomFrom(4242);
  const plan = [
    { kind: 'Strength', minutes: 52, burn: 6.4, hr: 118 },
    { kind: 'Running', minutes: 34, burn: 11.2, hr: 152 },
    { kind: 'Cycling', minutes: 61, burn: 8.6, hr: 138 },
    { kind: 'Walking', minutes: 38, burn: 4.6, hr: 101 },
  ];
  const out = [];
  for (let ago = DAYS - 1; ago >= 0; ago -= 1) {
    const day = addDays(TO, -ago);
    const chance = next();
    const size = ago > 2 ? 0.6 + next() * 0.8 : 1.4;
    const pick = plan[ago > 2 ? Math.floor(next() * plan.length) : ago]!;
    if (ago > 2 && (notWorn(ago) || chance > (weekday(day) % 2 === 0 ? 0.68 : 0.3))) continue;
    const minutes = Math.round(pick.minutes * size);
    const worn = next() > 0.08;
    out.push({
      day,
      kind: pick.kind,
      minutes,
      kcal: worn ? Math.round(minutes * pick.burn) : null,
      avg_hr: worn ? Math.round(pick.hr + (size - 1) * 12) : null,
    });
    if (chance < 0.06) out.push({ day, kind: 'Walking', minutes: 22, kcal: 98, avg_hr: 99 });
  }
  return out;
}

const PARTS: { id: SignalId; max: number; points: number }[] = [
  { id: 'sleep_hours', max: 30, points: 14 },
  { id: 'hrv_sdnn', max: 25, points: 11 },
  { id: 'resting_hr', max: 25, points: 13 },
  { id: 'respiratory_rate', max: 10, points: 9 },
  { id: 'wrist_temp', max: 10, points: 10 },
];

export function sampleVitals() {
  const workouts = makeWorkouts();
  const signals = SIGNAL_IDS.map((id) => makeSignal(id, workouts));
  const partWhy = (id: SignalId) => {
    const { state } = signals.find((s) => s.id === id)!;
    return state === 'usual' ? 'Last night was inside your usual.' : `Last night was ${state} your usual.`;
  };
  return {
    version: 1,
    generated_at: `${TO}T12:20:00Z`,
    range: { from: addDays(TO, 1 - DAYS), to: TO },
    source: { state: 'sample', as_of: `${TO}T12:04:00Z`, reason: 'Made-up numbers. No person was measured.' },
    signals,
    readiness: {
      score: PARTS.reduce((sum, p) => sum + p.points, 0),
      parts: PARTS.map((p) => ({ ...p, why: partWhy(p.id) })),
      missing: ['spo2'],
    },
    workouts,
    notes: [
      {
        level: 'watch',
        say: 'Resting heart rate went up while sleep and heart rate variability went down, three nights in a row.',
        signals: ['resting_hr', 'hrv_sdnn', 'sleep_hours'],
      },
      { level: 'info', say: `${NAMES.exercise_minutes} was above usual on 24 December.`, signals: ['exercise_minutes'] },
      { level: 'info', say: 'No readings from 8 to 16 November. The watch was not worn.', signals: [] },
    ],
  };
}

/** The first days with a watch: numbers exist, a usual range and a score do not. */
export function sampleFewNights() {
  const full = sampleVitals();
  const from = addDays(TO, -4);
  return {
    ...full,
    range: { from, to: TO },
    signals: full.signals.map((s) => ({
      ...s,
      series: s.series.filter((p) => p.day >= from),
      latest: s.latest && s.latest.day >= from ? s.latest : null,
      baseline: null,
      state: 'unknown',
      trend_28d: null,
      why: s.latest ? 'Too few days to know your usual.' : s.why,
    })),
    readiness: { score: null, parts: [], missing: PARTS.map((p) => p.id) },
    workouts: full.workouts.filter((w) => w.day >= from),
    notes: [{ level: 'info', say: 'Wear the watch at night. Each night brings the score closer.', signals: ['sleep_hours'] }],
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
