import type { DeckTone, Range, Reading, Signal, Source } from '../../../components/deck';
import type { MachineId } from './systemData';

/**
 * Example readings for the recorder. Nothing measures services, disk, memory or load yet, so the panel that
 * shows them always says SAMPLE. Delete this file when a health reader is wired.
 */
export const STEPS = 96;
const STEP_MINUTES = 15;

/** What a service was doing in one quarter of an hour. Null when nothing was read. */
export type Moment = DeckTone | null;

export interface ServiceLane {
  id: string;
  name: string;
  moments: readonly Moment[];
  /** What happened, in words, for the last time it was not healthy. */
  why?: string;
}

export interface Gauge {
  values: readonly Reading[];
  usual: Range | null;
  /** The word for a reading that is not critical. */
  well?: string;
  /** From this percentage on the reading is critical. */
  critical?: number;
}

export interface MachineRecord {
  source: Source;
  lanes: readonly ServiceLane[];
  disk: Gauge;
  memory: Gauge;
  load: Gauge;
}

type Stretch = readonly [from: number, to: number, moment: Moment];

/** Healthy all day, except for the stretches. Both ends are steps, the end not included. */
const day = (...stretches: readonly Stretch[]): Moment[] => {
  const moments: Moment[] = Array.from({ length: STEPS }, () => 'ok');
  for (const [from, to, moment] of stretches) moments.fill(moment, from, to);
  return moments;
};

/** The same noise on every visit, so that two pictures can be compared. */
const noise = (step: number, seed: number) => {
  const wave = Math.abs(Math.sin(step * 12.9898 + seed) * 43758.5453);
  return wave - Math.floor(wave);
};

/** A percentage that moves from level to level, `[step, level]` each. */
const trace = (seed: number, jitter: number, levels: readonly (readonly [number, number])[]): number[] => {
  let value = levels[0]?.[1] ?? 0;
  return Array.from({ length: STEPS }, (_, step) => {
    const level = [...levels].reverse().find(([from]) => from <= step)?.[1] ?? value;
    value += (level - value) * 0.55;
    return Math.round(Math.min(100, Math.max(0, value + (noise(step, seed) - 0.5) * jitter)));
  });
};

const EXAMPLE: Source = {
  state: 'sample',
  asOf: null,
  reason: 'An example day. The real health is not checked: no reader asks this machine.',
};

const RIG: MachineRecord = {
  source: EXAMPLE,
  lanes: [
    { id: 'engine', name: 'Engine API', moments: day() },
    { id: 'postgres', name: 'Postgres', moments: day() },
    {
      id: 'runner',
      name: 'Runner',
      moments: day([8, 15, 'run'], [24, 37, 'run'], [44, 50, 'run'], [50, 57, 'wait'], [57, 66, 'run'], [78, 92, 'run']),
      why: 'the STOP file was left in place',
    },
    {
      id: 'proxy',
      name: 'Run proxy',
      moments: day([0, 8, 'idle'], [15, 24, 'idle'], [37, 44, 'idle'], [50, 57, 'idle'], [66, 78, 'idle'], [92, 96, 'idle']),
    },
    { id: 'chamber', name: 'Chamber', moments: day() },
    { id: 'bridge', name: 'REST bridge', moments: day([19, 22, null]) },
    { id: 'broker', name: 'Broker', moments: day() },
  ],
  disk: { values: trace(3, 0.6, [[0, 61], [30, 62], [84, 63]]), usual: [40, 80], well: 'room left', critical: 95 },
  memory: {
    values: trace(5, 4, [[0, 34], [8, 52], [15, 36], [24, 64], [37, 38], [44, 58], [50, 31], [57, 61], [66, 37], [78, 66], [92, 47]]),
    usual: [30, 75],
    critical: 95,
  },
  load: {
    values: trace(7, 18, [[0, 9], [8, 58], [15, 11], [24, 76], [37, 13], [44, 71], [50, 5], [57, 64], [66, 12], [78, 79], [92, 22]]),
    usual: [5, 85],
  },
};

/** A day that ends badly, so the screen can show what trouble looks like. */
const MAC: MachineRecord = {
  source: EXAMPLE,
  lanes: [
    { id: 'desktop', name: 'Desktop app', moments: day([0, 26, 'idle']) },
    { id: 'ledger', name: 'Ledger read', moments: day([0, 26, 'idle']) },
    { id: 'workspace', name: 'Workspace read', moments: day([0, 26, 'idle']) },
    {
      id: 'model',
      name: 'Model server',
      moments: day([30, 41, 'run'], [52, 60, 'run'], [71, 88, 'run'], [88, 96, 'fail']),
      why: 'memory ran out',
    },
    { id: 'knowledge', name: 'Knowledge API', moments: day() },
    { id: 'gateway', name: 'Gateway', moments: day([89, 96, 'wait']), why: 'restart the model server' },
  ],
  disk: { values: trace(11, 0.6, [[0, 77], [40, 79], [80, 81]]), usual: [50, 85], well: 'room left', critical: 95 },
  memory: {
    values: trace(13, 3, [[0, 41], [26, 55], [30, 70], [41, 58], [52, 74], [60, 62], [71, 80], [78, 88], [84, 97]]),
    usual: [35, 85],
    critical: 95,
  },
  load: {
    values: trace(17, 14, [[0, 4], [26, 22], [30, 54], [41, 24], [52, 60], [60, 21], [71, 68], [88, 31]]),
    usual: [5, 80],
  },
};

const NO_READING = Array.from({ length: STEPS }, () => null);
const NONE: Gauge = { values: NO_READING, usual: null };

const CLOUD: MachineRecord = {
  source: {
    state: 'unknown',
    asOf: null,
    reason: 'The providers run these machines. No reader asks them.',
  },
  lanes: [
    { id: 'perplexity', name: 'Perplexity', moments: NO_READING },
    { id: 'grok', name: 'Grok', moments: NO_READING },
  ],
  disk: NONE,
  memory: NONE,
  load: NONE,
};

export const MACHINE_RECORDS: Record<MachineId, MachineRecord> = { mac: MAC, rig: RIG, cloud: CLOUD };

export const MOMENT_WORDS: Record<DeckTone, string> = {
  ok: 'healthy',
  run: 'working',
  wait: 'needs you',
  fail: 'failed',
  idle: 'resting',
};

export const momentWord = (moment: Moment | undefined) => (moment ? MOMENT_WORDS[moment] : 'no reading');

/** "45 min", "6 h 15 min" for a number of steps. */
function lengthText(steps: number): string {
  const minutes = steps * STEP_MINUTES;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return [hours ? `${hours} h` : '', rest ? `${rest} min` : ''].filter(Boolean).join(' ');
}

/** "now" or "6 h 15 min ago" for a step of the day. */
export const agoText = (step: number) => (step >= STEPS - 1 ? 'now' : `${lengthText(STEPS - 1 - step)} ago`);

export interface Episode {
  lane: ServiceLane;
  tone: 'wait' | 'fail';
  from: number;
  /** The first step after it, or STEPS when it goes on now. */
  to: number;
}

/** Every stretch in which something failed or waited for the owner, the newest first. */
export function episodes(lanes: readonly ServiceLane[]): Episode[] {
  const found: Episode[] = [];
  for (const lane of lanes) {
    lane.moments.forEach((moment, step) => {
      if (moment !== 'wait' && moment !== 'fail') return;
      const last = found[found.length - 1];
      if (last?.lane === lane && last.tone === moment && last.to === step) last.to = step + 1;
      else found.push({ lane, tone: moment, from: step, to: step + 1 });
    });
  }
  return found.sort((a, b) => b.to - a.to || a.from - b.from);
}

export function episodeText({ lane, tone, from, to }: Episode): string {
  const what = tone === 'fail' ? 'failed' : to >= STEPS ? 'waits for you' : 'waited for you';
  const when = to >= STEPS ? `for ${lengthText(to - from)}` : `${agoText(from)}, for ${lengthText(to - from)}`;
  return `${lane.name} ${what} ${when}${lane.why ? `: ${lane.why}` : ''}`;
}

/** "5 to 87%" for the range of a gauge in the day, or null when nothing was read. */
export function rangeText(values: readonly Reading[]): string | null {
  const known = values.filter((value) => value !== null);
  return known.length ? `${Math.min(...known)}–${Math.max(...known)}%` : null;
}

/** What a gauge says at one step. It follows the reading, so an old reading is judged like the newest. */
export function signalOf(gauge: Gauge, step: number): Signal | undefined {
  const value = gauge.values[step] ?? null;
  if (value === null) return undefined;
  if (gauge.critical !== undefined && value >= gauge.critical) return { tone: 'fail', word: 'critical' };
  return { tone: 'ok', word: gauge.well ?? 'healthy' };
}

export interface Verdict {
  signal: Signal;
  /** The count behind the word. */
  fact: string;
}

/** The answer to "is the machine sound?", from the newest reading of every service and gauge. */
export function verdictOf({ lanes, disk, memory, load }: MachineRecord): Verdict {
  const now = lanes.map((lane) => lane.moments[lane.moments.length - 1] ?? null);
  const count = (moment: Moment) => now.filter((item) => item === moment).length;
  const [failed, waiting, unread] = [count('fail'), count('wait'), count(null)];
  const gauges = Object.entries({ load, memory, disk }).map(([name, gauge]) => ({
    name,
    tone: signalOf(gauge, gauge.values.length - 1)?.tone,
  }));
  const critical = gauges.filter((gauge) => gauge.tone === 'fail').map((gauge) => gauge.name);
  const blind = gauges.filter((gauge) => gauge.tone === undefined).map((gauge) => gauge.name);
  // Every reason for the word stands in the sentence, so the two can never disagree.
  const fact = [
    `${lanes.length - failed - waiting - unread} of ${lanes.length} services well`,
    failed && `${failed} failed`,
    critical.length && `${critical.join(', ')} critical`,
    waiting && `${waiting} waiting`,
    unread && `${unread} not read`,
    blind.length && `${blind.join(', ')} not read`,
  ]
    .filter(Boolean)
    .join(' · ');
  if (failed || critical.length) return { signal: { tone: 'fail', word: 'Not sound' }, fact };
  if (waiting) return { signal: { tone: 'wait', word: 'Needs you' }, fact };
  if (unread === lanes.length && blind.length === gauges.length)
    return { signal: { tone: 'idle', word: 'Not known' }, fact: 'No service is read' };
  if (unread || blind.length) return { signal: { tone: 'idle', word: 'Not known' }, fact };
  return { signal: { tone: 'ok', word: 'Sound' }, fact };
}
