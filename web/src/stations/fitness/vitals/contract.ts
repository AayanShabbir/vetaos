import { NAMES } from './model';

/**
 * The health file the importer writes, read by hand. Anything in a wrong shape becomes "unknown"
 * and is counted in `problems`; it never throws and never turns into 0.
 */

export const SIGNAL_IDS = [
  'resting_hr',
  'hrv_sdnn',
  'sleep_hours',
  'respiratory_rate',
  'spo2',
  'wrist_temp',
  'vo2max',
  'steps',
  'active_energy',
  'exercise_minutes',
  'weight',
] as const;

export type SignalId = (typeof SIGNAL_IDS)[number];
export type SignalState = 'usual' | 'above' | 'below' | 'unknown';
export type SourceState = 'live' | 'stale' | 'sample' | 'unknown';

/** The one unit each signal may arrive in. Another unit would draw a wrong number, so it is refused. */
export const UNITS: Record<SignalId, string> = {
  resting_hr: 'bpm',
  hrv_sdnn: 'ms',
  sleep_hours: 'h',
  respiratory_rate: 'br/min',
  spo2: '%',
  wrist_temp: 'degC',
  vo2max: 'ml/kg/min',
  steps: 'count',
  active_energy: 'kcal',
  exercise_minutes: 'min',
  weight: 'kg',
};

export interface DayValue {
  day: string;
  value: number;
}

export interface Baseline {
  median: number;
  low: number;
  high: number;
  days: number;
}

export interface Signal {
  id: SignalId;
  latest: DayValue | null;
  baseline: Baseline | null;
  state: SignalState;
  trend: number | null;
  /** One value a day, oldest first. */
  series: DayValue[];
  why: string;
  /** True when the file had something here that could not be read. That is not the same as "none". */
  broken: boolean;
}

export interface ReadinessPart {
  id: SignalId;
  points: number;
  max: number;
  why: string;
}

export interface Readiness {
  score: number | null;
  parts: ReadinessPart[];
  missing: SignalId[];
  /** False when the block itself had a wrong shape. */
  readable: boolean;
}

export interface Workout {
  day: string;
  /** With a capital: the importer writes "traditional strength training". */
  kind: string;
  minutes: number;
  kcal: number | null;
  avgHr: number | null;
}

export interface Note {
  level: 'info' | 'watch';
  say: string;
  signals: SignalId[];
}

export interface Source {
  state: SourceState;
  asOf: string | null;
  reason: string | null;
}

export interface Vitals {
  generatedAt: string;
  range: { from: string; to: string };
  source: Source;
  /** Always all eleven, in the order of SIGNAL_IDS. */
  signals: Signal[];
  readiness: Readiness;
  /** Null when the list could not be read, which is not the same as "no workouts". */
  workouts: Workout[] | null;
  notes: Note[];
  problems: string[];
}

export type ParsedVitals = { ok: true; vitals: Vitals } | { ok: false; reason: string };

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const isSignalId = (v: unknown): v is SignalId => (SIGNAL_IDS as readonly unknown[]).includes(v);

export function isDay(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const time = Date.parse(`${v}T00:00:00Z`);
  // 2026-02-30 is a wrong day, not 2 March.
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === v;
}

function isInstant(v: unknown): v is string {
  return (
    typeof v === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/i.test(v) &&
    !Number.isNaN(Date.parse(v))
  );
}

/** Only wrist temperature may be below zero: some exports give it as a difference from usual. */
function fits(id: SignalId, value: unknown): value is number {
  if (!isNum(value)) return false;
  if (id === 'wrist_temp') return true;
  return value >= 0 && (id !== 'spo2' || value <= 100);
}

const unknownSignal = (id: SignalId, why: string, broken: boolean): Signal => ({
  id,
  latest: null,
  baseline: null,
  state: 'unknown',
  trend: null,
  series: [],
  why,
  broken,
});

function readBaseline(id: SignalId, raw: unknown): Baseline | null {
  if (!isObj(raw)) return null;
  const { median, low, high, days } = raw;
  if (!fits(id, median) || !isNum(low) || !isNum(high)) return null;
  if (!isNum(days) || days < 1 || low > median || median > high) return null;
  // The importer takes the same distance to both sides of the middle, so on a signal that swings a lot
  // the low end can fall under 0. No value can be there: the range starts at 0.
  return {
    median,
    low: id === 'wrist_temp' ? low : Math.max(0, low),
    high: id === 'spo2' ? Math.min(100, high) : high,
    days,
  };
}

function readSignal(id: SignalId, raw: Obj, to: string, problems: string[]): Signal {
  if (raw.unit !== UNITS[id]) {
    problems.push(`${NAMES[id]}: the unit is not ${UNITS[id]}, so its numbers are not shown.`);
    return unknownSignal(id, 'The unit cannot be read here.', true);
  }
  const goodDay = (day: unknown): day is string => isDay(day) && day <= to;

  let bad = 0;
  const byDay = new Map<string, number>();
  if (Array.isArray(raw.series)) {
    for (const point of raw.series as unknown[]) {
      if (isObj(point) && goodDay(point.day) && fits(id, point.value) && !byDay.has(point.day)) {
        byDay.set(point.day, point.value);
      } else bad += 1;
    }
  } else problems.push(`${NAMES[id]}: the list of days could not be read.`);
  if (bad) problems.push(`${NAMES[id]}: ${bad} ${bad === 1 ? 'day' : 'days'} could not be read.`);
  const series = [...byDay]
    .map(([day, value]) => ({ day, value }))
    .sort((a, b) => (a.day < b.day ? -1 : 1));

  const rawLatest = raw.latest;
  const latest =
    isObj(rawLatest) && goodDay(rawLatest.day) && fits(id, rawLatest.value)
      ? { day: rawLatest.day, value: rawLatest.value }
      : null;
  if (!latest && rawLatest !== null) problems.push(`${NAMES[id]}: the last value could not be read.`);

  const baseline = readBaseline(id, raw.baseline);
  if (!baseline && raw.baseline !== null) problems.push(`${NAMES[id]}: the usual range could not be read.`);

  if (raw.trend_28d !== null && !isNum(raw.trend_28d)) {
    problems.push(`${NAMES[id]}: the 28-day trend could not be read.`);
  }

  const word = raw.state;
  const known = word === 'usual' || word === 'above' || word === 'below';
  if (!known && word !== 'unknown') problems.push(`${NAMES[id]}: the state could not be read.`);
  // "Usual" says nothing without both a value and a usual range to hold it against.
  const state: SignalState = known && latest && baseline ? word : 'unknown';

  const lostValue = !latest && rawLatest !== null;
  const lostUsual = !baseline && raw.baseline !== null;
  return {
    id,
    latest,
    baseline,
    state,
    trend: isNum(raw.trend_28d) ? raw.trend_28d : null,
    series,
    // The importer's sentence talks about its own numbers. Without them it would say more than is known.
    why: lostValue
      ? 'The last value could not be read.'
      : lostUsual
        ? 'The usual range could not be read.'
        : isText(raw.why)
          ? raw.why
          : 'No reason was given.',
    broken: lostValue || lostUsual || bad > 0 || !Array.isArray(raw.series),
  };
}

function readSignals(raw: unknown, to: string, problems: string[]): Signal[] {
  const found = new Map<SignalId, Signal>();
  if (!Array.isArray(raw)) problems.push('The list of signals could not be read.');
  else {
    let strange = 0;
    for (const item of raw as unknown[]) {
      if (!isObj(item) || !isSignalId(item.id) || found.has(item.id)) strange += 1;
      else found.set(item.id, readSignal(item.id, item, to, problems));
    }
    if (strange) {
      problems.push(`${strange} ${strange === 1 ? 'signal' : 'signals'} not known here or sent twice.`);
    }
  }
  return SIGNAL_IDS.map((id) => found.get(id) ?? unknownSignal(id, 'This signal is not in the file.', false));
}

function readReadiness(raw: unknown, problems: string[]): Readiness {
  const block = isObj(raw) ? raw : null;
  const score = block?.score;
  const goodScore = isNum(score) && score >= 0 && score <= 100;
  if (!block || (score !== null && !goodScore)) {
    problems.push('The readiness score could not be read.');
    return { score: null, parts: [], missing: [], readable: false };
  }
  const parts: ReadinessPart[] = [];
  const rawParts = Array.isArray(block.parts) ? (block.parts as unknown[]) : [null];
  for (const part of rawParts) {
    if (
      isObj(part) &&
      isSignalId(part.id) &&
      !parts.some((p) => p.id === part.id) &&
      isNum(part.points) &&
      isNum(part.max) &&
      part.points >= 0 &&
      part.max > 0 &&
      part.points <= part.max
    ) {
      parts.push({
        id: part.id,
        points: part.points,
        max: part.max,
        why: isText(part.why) ? part.why : 'No reason was given.',
      });
    } else problems.push('A part of the readiness score could not be read.');
  }
  const missing = Array.isArray(block.missing) ? (block.missing as unknown[]).filter(isSignalId) : [];
  if (!Array.isArray(block.missing) || missing.length !== block.missing.length) {
    problems.push('The list of missing signals could not be fully read.');
  }
  return { score: goodScore ? score : null, parts, missing: [...new Set(missing)], readable: true };
}

function readWorkouts(raw: unknown, to: string, problems: string[]): Workout[] | null {
  if (!Array.isArray(raw)) {
    problems.push('The list of workouts could not be read.');
    return null;
  }
  const amount = (v: unknown) => (isNum(v) && v >= 0 ? v : null);
  const out: Workout[] = [];
  let bad = 0;
  for (const item of raw as unknown[]) {
    if (isObj(item) && isDay(item.day) && item.day <= to && amount(item.minutes) !== null) {
      if (isText(item.kind) && [item.kcal, item.avg_hr].every((v) => v === null || amount(v) !== null)) {
        out.push({
          day: item.day,
          kind: item.kind.charAt(0).toUpperCase() + item.kind.slice(1),
          minutes: item.minutes as number,
          kcal: amount(item.kcal),
          avgHr: amount(item.avg_hr),
        });
        continue;
      }
    }
    bad += 1;
  }
  if (bad) problems.push(`${bad} ${bad === 1 ? 'workout' : 'workouts'} could not be read.`);
  return out.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

function readNotes(raw: unknown, problems: string[]): Note[] {
  if (!Array.isArray(raw)) {
    problems.push('The notes could not be read.');
    return [];
  }
  return (raw as unknown[]).flatMap((item) => {
    if (!isObj(item) || !isText(item.say) || (item.level !== 'info' && item.level !== 'watch')) {
      problems.push('A note could not be read.');
      return [];
    }
    const signals = Array.isArray(item.signals) ? (item.signals as unknown[]).filter(isSignalId) : [];
    return [{ level: item.level, say: item.say, signals: [...new Set(signals)] }];
  });
}

function readSource(raw: unknown, problems: string[]): Source {
  const states: readonly unknown[] = ['live', 'stale', 'sample', 'unknown'];
  if (!isObj(raw) || !states.includes(raw.state)) {
    problems.push('The state of the source could not be read.');
    return { state: 'unknown', asOf: null, reason: 'The file does not say how fresh it is.' };
  }
  return {
    state: raw.state as SourceState,
    asOf: isInstant(raw.as_of) ? raw.as_of : null,
    reason: isText(raw.reason) ? raw.reason : null,
  };
}

export function parseVitals(input: unknown): ParsedVitals {
  if (!isObj(input)) return { ok: false, reason: 'The health file is not in a shape this screen can read.' };
  if (input.version !== 1) {
    return { ok: false, reason: 'The health file has a version this screen does not know. It reads version 1.' };
  }
  const { range } = input;
  if (!isObj(range) || !isDay(range.from) || !isDay(range.to) || range.from > range.to) {
    return { ok: false, reason: 'The health file does not say which days it covers.' };
  }
  if (!isInstant(input.generated_at)) {
    return { ok: false, reason: 'The health file does not say when it was made.' };
  }
  const problems: string[] = [];
  return {
    ok: true,
    vitals: {
      generatedAt: input.generated_at,
      range: { from: range.from, to: range.to },
      source: readSource(input.source, problems),
      signals: readSignals(input.signals, range.to, problems),
      readiness: readReadiness(input.readiness, problems),
      workouts: readWorkouts(input.workouts, range.to, problems),
      notes: readNotes(input.notes, problems),
      problems,
    },
  };
}

/** A file that says "live" stays on disk. After two days without a new reading it is an old copy. */
export const LIVE_FOR_MS = 48 * 3_600_000;

export function sourceNow(source: Source, now: number): Source {
  if (source.state !== 'live') return source;
  if (!source.asOf) {
    return { ...source, state: 'unknown', reason: 'The file does not say when the last reading was made.' };
  }
  const age = now - Date.parse(source.asOf);
  if (age <= LIVE_FOR_MS) return source;
  return { ...source, state: 'stale', reason: `The last reading is ${Math.floor(age / 86_400_000)} days old.` };
}

/** True when the file is fine but holds nothing to look at. */
export const isBare = (v: Vitals): boolean =>
  v.readiness.score === null &&
  !v.workouts?.length &&
  v.signals.every((s) => !s.latest && !s.series.length);
