import type {
  Change,
  HeatDay,
  LadderRow,
  RadialItem,
  Range,
  Reading,
  Signal,
  Source,
  StripMoment,
  WaterfallLane,
  WireEdge,
  WireNode,
} from '../../components/deck';

export const STATES = ['live', 'fault', 'stale', 'sample', 'unknown'] as const;
export type LabState = (typeof STATES)[number];

const MINUTE = 60_000;
const DAY = 86_400_000;
export const STEP = 5000;
export const READINGS = 6250;
export const END = Date.UTC(2026, 11, 24, 20);
export const START = END - READINGS * STEP;

/** The same numbers on every visit, so that two pictures can be compared. */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

export function sourceFor(state: LabState, opened: number): Source {
  const before = (ms: number) => new Date(opened - ms).toISOString();
  switch (state) {
    case 'live':
    case 'fault':
      return { state: 'live', asOf: before(2000) };
    case 'stale':
      return { state: 'stale', asOf: before(47 * MINUTE), reason: 'the runner stopped sending' };
    case 'sample':
      return { state: 'sample', asOf: null };
    case 'unknown':
      return { state: 'unknown', asOf: null, reason: 'never connected' };
  }
}

const LANES = [
  'planner',
  'builder',
  'reviewer',
  'tester',
  'reader',
  'scheduler',
  'memory',
  'voice',
];

function makeLanes(state: LabState): WaterfallLane[] {
  if (state === 'unknown') return LANES.map((label) => ({ id: label, label, readings: [] }));
  return LANES.map((label, lane) => {
    const next = random(lane * 977 + 11);
    const readings: WaterfallLane['readings'][number][] = [];
    const pace = 0.0021 + lane * 0.00037;
    let burst = 0;
    for (let i = 0; i < READINGS; i += 1) {
      const t = START + i * STEP;
      if (next() < 0.0016) burst = 14 + next() * 26;
      burst *= 0.985;
      const swell = Math.max(0, Math.sin(i * pace + lane * 1.7)) ** 2 * 12;
      const quiet = Math.sin(i * 0.0011 + lane * 2.3) < -0.55;
      const off =
        (lane === 4 && i > 2900 && i < 3350) || (state === 'fault' && lane === 1 && i > 5100);
      if (off) continue;
      readings.push({ t, value: quiet ? 0 : Math.round(swell * (0.6 + next() * 0.6) + burst) });
    }
    return { id: label, label, readings };
  });
}

function makeDays(state: LabState): HeatDay[] {
  const next = random(41);
  const last = Date.UTC(2026, 11, 24);
  return Array.from({ length: 365 }, (_, index) => {
    const time = last - (364 - index) * DAY;
    const weekend = [0, 6].includes(new Date(time).getUTCDay());
    const season = 0.5 + 0.5 * Math.sin(index / 27);
    const count = next() < 0.16 ? 0 : Math.round(next() * (weekend ? 7 : 18) * (0.35 + season));
    const lost = (index > 201 && index < 211) || (state === 'fault' && index > 355);
    return {
      date: new Date(time).toISOString().slice(0, 10),
      value: state === 'unknown' || lost ? null : count,
    };
  });
}

const HOURS = Array.from({ length: 12 }, (_, index) => String(index * 2).padStart(2, '0'));

const NODES: ReadonlyArray<readonly [string, Signal]> = [
  ['planner', { tone: 'ok', word: 'done' }],
  ['builder', { tone: 'run', word: 'running' }],
  ['tester', { tone: 'ok', word: 'healthy' }],
  ['reader', { tone: 'ok', word: 'healthy' }],
  ['reviewer', { tone: 'idle', word: 'not started' }],
  ['release gate', { tone: 'idle', word: 'not started' }],
];
const LINKS = [
  ['planner', 'builder'],
  ['planner', 'reader'],
  ['builder', 'reviewer'],
  ['builder', 'tester'],
  ['reader', 'reviewer'],
  ['tester', 'reviewer'],
  ['reviewer', 'release gate'],
  ['planner', 'release gate'],
] as const;

const CREW = [
  'intake',
  'planner',
  'librarian',
  'web reader',
  'file reader',
  'architect',
  'builder a',
  'builder b',
  'builder c',
  'tester',
  'linter',
  'reviewer',
  'fixer',
  'writer',
  'packager',
  'release gate',
];
const CREW_LINKS = [
  [0, 1],
  [1, 2],
  [1, 3],
  [1, 4],
  [2, 5],
  [3, 5],
  [4, 5],
  [5, 6],
  [5, 7],
  [5, 8],
  [6, 9],
  [7, 9],
  [8, 9],
  [6, 10],
  [7, 10],
  [8, 10],
  [9, 11],
  [10, 11],
  [11, 12],
  [12, 9],
  [11, 13],
  [11, 14],
  [13, 14],
  [14, 15],
  [1, 13],
] as const;

/** A graph as dense as a real screen gets: sixteen nodes, twenty-five links and one loop. */
export const crew = {
  nodes: CREW.map((id): WireNode => ({ id, label: id, note: 'idle' })),
  edges: CREW_LINKS.map(([a, b]): WireEdge => {
    const [from, to] = [CREW[a]!, CREW[b]!];
    return { id: `${from}-${to}`, from, to };
  }),
};

export interface Samples {
  spend: { value: Reading; change: Change };
  queue: { value: Reading; change: Change; signal?: Signal };
  load: { value: Reading; target: Reading; usual: Range | null; trend: Change; signal?: Signal };
  latency: Reading[];
  usual: Range | null;
  strip: StripMoment[];
  ladder: LadderRow[];
  lanes: WaterfallLane[];
  days: HeatDay[];
  hours: { rows: string[]; columns: string[]; values: Reading[][] };
  nodes: WireNode[];
  edges: WireEdge[];
  actions: RadialItem[];
}

/** The big sets do not depend on the turn, so a new reading does not draw them again. */
export function makeSets(state: LabState) {
  const next = random(7);
  const nodes = NODES.map(([id, signal]): WireNode => {
    if (state === 'unknown') return { id, label: id, signal: { tone: 'idle', word: 'not known' } };
    if (state === 'fault' && id === 'tester')
      return { id, label: id, signal: { tone: 'fail', word: 'failed' } };
    if (state === 'fault' && id === 'release gate') {
      return { id, label: id, signal: { tone: 'wait', word: 'your turn' } };
    }
    return { id, label: id, signal };
  });
  const edges = LINKS.map(([from, to]): WireEdge => {
    const id = `${from}-${to}`;
    if (state === 'unknown') return { id, from, to, signal: { tone: 'idle', word: 'not known' } };
    if (state === 'fault' && from === 'builder' && to === 'tester') {
      return { id, from, to, signal: { tone: 'fail', word: 'link broken' } };
    }
    return { id, from, to };
  });
  return {
    lanes: makeLanes(state),
    days: makeDays(state),
    hours: {
      rows: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      columns: HOURS,
      values: Array.from({ length: 5 }, (_, day) =>
        HOURS.map((_hour, hour) => {
          const value = Math.round(
            next() * 34 * Math.max(0, Math.sin(((hour - 2) / 10) * Math.PI)),
          );
          const lost = (day === 2 && hour > 7) || (state === 'fault' && day === 4 && hour > 4);
          return state === 'unknown' || lost ? null : value;
        }),
      ),
    },
    nodes,
    edges,
    actions: [
      { name: 'run.pause', label: 'Pause run' },
      { name: 'run.retry', label: 'Retry step' },
      { name: 'run.log', label: 'Open log' },
      { name: 'run.assign', label: 'Assign agent' },
      { name: 'run.approve', label: 'Approve', blocked: 'the tests have not passed' },
      { name: 'run.note', label: 'Add note' },
      { name: 'run.pin', label: 'Pin to deck' },
      { name: 'run.stop', label: 'Stop run' },
    ] satisfies RadialItem[],
  };
}

export function makeSamples(
  state: LabState,
  turn: number,
  sets: ReturnType<typeof makeSets>,
): Samples {
  const gone = state === 'unknown';
  const fault = state === 'fault';
  const next = random(turn * 131 + 5);
  const wave = (index: number) =>
    Math.round(212 + 46 * Math.sin((index + turn) / 5) + 38 * Math.sin((index + turn) / 1.9 + 2));
  const moment = (index: number): StripMoment['tone'] => {
    if (gone) return null;
    if (index === 21 || index === 22) return null;
    if (fault && index > 44) return 'fail';
    if (fault && index > 40) return 'wait';
    if (index > 43) return 'run';
    return index % 17 < 3 ? 'idle' : index % 11 < 4 ? 'run' : 'ok';
  };
  const row = (
    label: string,
    value: number,
    pair: number,
    extra: Partial<LadderRow> = {},
  ): LadderRow => ({
    id: label,
    label,
    value: gone ? null : value,
    pair: gone ? null : pair,
    target: 60,
    usual: gone ? null : [28, 52],
    ...extra,
  });
  return {
    ...sets,
    spend: {
      value: gone || fault ? null : 1284 + turn * 37,
      change: { by: gone || fault ? null : 37, over: 'in 1 h' },
    },
    queue: {
      value: gone ? null : fault ? 41 : 12 + (turn % 5),
      change: { by: gone ? null : fault ? 29 : -3, over: 'in 1 h' },
      signal: fault ? { tone: 'wait', word: 'waits for you' } : undefined,
    },
    load: {
      value: gone ? null : fault ? 108 : 58 + Math.round(next() * 14),
      target: 80,
      usual: gone ? null : [40, 70],
      trend: { by: gone ? null : fault ? 44 : 6, over: 'in 1 h' },
      signal: fault ? { tone: 'fail', word: 'over the limit' } : undefined,
    },
    latency: Array.from({ length: 72 }, (_, index) => {
      if (gone || (index > 30 && index < 36) || (fault && index > 66)) return null;
      return wave(index) + (fault && index > 52 ? (index - 52) * 14 : 0);
    }),
    usual: gone ? null : [160, 260],
    strip: Array.from({ length: 48 }, (_, index) => ({
      at: `${String(Math.floor(index / 2)).padStart(2, '0')}:${index % 2 ? '30' : '00'}`,
      tone: moment(index),
    })),
    ladder: [
      row('builder', 46 + (turn % 4) * 3, 38),
      row('reviewer', 31, 44),
      row(
        'tester',
        fault ? 88 : 22,
        19,
        fault ? { signal: { tone: 'fail', word: 'over the limit' } } : {},
      ),
      row('reader', fault ? 0 : 51, 47, fault ? { value: null } : {}),
      row('scheduler', 0, 6),
    ],
  };
}
