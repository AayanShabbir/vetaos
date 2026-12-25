import { DEMO_SNAPSHOT } from '../../data/savant';
import { buildAgents } from '../../stations/engine/map/mapModel';
import { tokensFor } from '../../stations/engine/overview/overviewSample';
import { reactorStateFrom } from '../../stations/engine/reactor/reactorStateFrom';
import type {
  ReactorState,
  ReactorTool,
  ReactorToolState,
} from '../../stations/engine/reactor/types';

const AS_OF = '2026-12-25T14:32:00Z';
const NAMES = [
  'Claude',
  'Codex',
  'Perplexity',
  'AGY',
  'DeepSeek',
  'Grok',
  'OpenCode',
  'Hermes',
  'Planner',
  'Reviewer',
  'Indexer',
  'Archivist',
] as const;

type Row = [
  share: number,
  active: number,
  rate: number,
  left: number | null,
  state?: ReactorToolState,
];
const ROWS: Row[] = [
  [0.27, 4, 18, 0.26],
  [0.18, 2, 7, 0.3],
  [0.05, 1, 1.5, 0.36],
  [0.13, 2, 5, 0.68],
  [0.16, 3, 11, 0.36],
  [0.04, 0, 0, null, 'idle'],
  [0.06, 0, 0, 0.9, 'idle'],
  [0.11, 1, 3, 0.19],
];
const minutesAgo = (n: number) => new Date(Date.parse(AS_OF) - n * 60_000).toISOString();

const tool = (row: Row, i: number): ReactorTool => {
  const [share, active, eventsPerSecond, limitLeft, state = 'running'] = row;
  const name = NAMES[i]!;
  return {
    id: name.toLowerCase(),
    name,
    share,
    active,
    eventsPerSecond,
    limitLeft,
    state,
    lastEventAt: minutesAgo(active ? i % 3 : 40 + i * 7),
  };
};
const base = ROWS.map(tool);
const change = (name: string, to: Partial<ReactorTool>) => (item: ReactorTool) =>
  item.name === name ? { ...item, ...to } : item;
const aliveOf = (tools: readonly ReactorTool[]) =>
  tools.reduce((sum, item) => sum + item.active, 0);
const sample = (tools: ReactorTool[], stages: ReactorState['stages']): ReactorState => ({
  source: { state: 'sample', asOf: AS_OF },
  tools,
  stages,
  alive: aliveOf(tools),
});
const nothing: Partial<ReactorTool> = {
  share: null,
  active: Number.NaN,
  eventsPerSecond: Number.NaN,
  state: 'unknown',
  lastEventAt: null,
  limitLeft: null,
};

const waiting = base.map(change('Codex', { state: 'waiting', eventsPerSecond: 0 }));
const failed = base.map(change('DeepSeek', { state: 'failed', active: 1, eventsPerSecond: 0 }));
const signedOut = base.map(
  change('AGY', { state: 'signed-out', active: 0, eventsPerSecond: 0, limitLeft: null }),
);
const twelve: Row[] = [
  [0.21, 4, 18, 0.26],
  [0.14, 2, 7, 0.3],
  [0.05, 1, 1.5, 0.36],
  [0.1, 2, 5, 0.68],
  [0.12, 3, 11, 0.36],
  [0.03, 0, 0, null, 'idle'],
  [0, 0, 0, null, 'signed-out'],
  [0.09, 1, 3, 0.19, 'waiting'],
  [0.08, 1, 2, 0.5],
  [0.06, 0, 0, 0.4, 'failed'],
  [0.09, 8, 22, 0.8],
  [0.03, 1, 0.4, 0.9],
];

export const STATES = {
  running: sample(base, { waiting: 6, running: 9, checking: 4, needsYou: 0, doneToday: 47 }),
  idle: sample(
    base.map((item) => ({
      ...item,
      active: 0,
      eventsPerSecond: 0,
      state: 'idle' as const,
      lastEventAt: minutesAgo(95),
    })),
    { waiting: 0, running: 0, checking: 0, needsYou: 0, doneToday: 62 },
  ),
  waiting: sample(waiting, { waiting: 6, running: 7, checking: 4, needsYou: 2, doneToday: 47 }),
  failed: sample(failed, { waiting: 9, running: 7, checking: 4, needsYou: 0, doneToday: 47 }),
  'signed-out': sample(signedOut, {
    waiting: 8,
    running: 7,
    checking: 4,
    needsYou: 0,
    doneToday: 47,
  }),
  stale: {
    ...sample(base, { waiting: 6, running: 9, checking: 4, needsYou: 0, doneToday: 47 }),
    source: { state: 'stale', asOf: AS_OF, reason: 'Sample of a reading that is too old.' },
  },
  unknown: {
    source: { state: 'unknown', asOf: null, reason: 'Sample of a source that did not answer.' },
    tools: base.map((item) => ({ ...item, ...nothing })),
    stages: null,
    alive: null,
  },
  twelve: sample(twelve.map(tool), {
    waiting: 12,
    running: 19,
    checking: 8,
    needsYou: 3,
    doneToday: 88,
  }),
} satisfies Record<string, ReactorState>;

/** What the Overview's own sample stores give today, through the same function the Overview will use. */
export const fromStores = (): ReactorState =>
  reactorStateFrom({
    agents: buildAgents(),
    tasks: DEMO_SNAPSHOT.tasks,
    tasksAsOf: DEMO_SNAPSHOT.fetched_at,
    workToday: (id) => tokensFor(id).at(-1) ?? null,
    dayStart: Date.parse(DEMO_SNAPSHOT.fetched_at) - 86_400_000,
    ledger: null,
  });
