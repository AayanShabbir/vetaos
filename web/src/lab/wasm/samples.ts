import { overallText } from '../../body/bodyFacts';
import { REGION_NAMES, type BodyState } from '../../body/bodyTypes';
import { decimals, NOT_KNOWN, whole } from '../../components/deck';
import { say } from '../../components/deck/format';
import type { RequestEvent, RequestRow, RequestRun } from '../../requests/requestContract';
import { SAMPLE_AT, SAMPLE_LOG } from '../../stations/fitness/fit/sampleLog';
import {
  FIT_REASONS,
  toBodyState,
  type Answer,
  type Autopsy,
  type BlastInput,
  type ChangeFacts,
  type FitLog,
  type FitSet,
  type ForecastInput,
  type HeldEvents,
  type PathTask,
  type RustMaths,
} from '../../wasm';

/** SAMPLE. Everything here is made up: nobody lifted this and no such run was started. */
export type SampleKind = 'full' | 'gaps' | 'refused';

interface Inputs {
  log: FitLog;
  at: string;
  plan: FitSet[];
  weeks: number;
  events: RequestEvent[];
  run: RequestRun;
  requests: RequestRow[] | null;
  lastSeen: string | null;
  lanes: string[];
  width: number;
  autopsy: Autopsy | null;
  tasks: PathTask[];
  forecast: ForecastInput;
  facts: ChangeFacts;
  blast: BlastInput;
}

export interface LabCall {
  name: string;
  crate: 'veta-fit' | 'veta-analyze';
  input: unknown;
  ask: (maths: RustMaths, events: HeldEvents) => Promise<Answer<unknown>>;
  /** The answer in a few words. */
  words: (value: never) => string;
}

const at = (minute: number) => new Date(Date.UTC(2026, 11, 24, 10, minute)).toISOString();
const hour = (hours: number) => new Date(Date.UTC(2026, 11, 24, hours)).toISOString();

const event = (
  run: string,
  seq: number,
  minute: number,
  part: Partial<RequestEvent> = {},
): RequestEvent => ({
  run_id: run,
  seq,
  type: 'stdout',
  state: null,
  at: at(minute),
  payload: null,
  ...part,
});
const claimed = { type: 'claimed', state: 'running' };
const ended = (state: string, code: string | null, exit_code: number) => ({
  type: 'finished',
  state,
  payload: { outcome: state, code, exit_code },
});

const EVENTS: RequestEvent[] = [
  event('run-lead', 1, 0, claimed),
  event('run-build', 1, 2, claimed),
  event('run-build', 2, 3, { type: 'container_started', payload: { data: 'sample' } }),
  event('run-build', 3, 6, { payload: { data: 'read 12 files' } }),
  event('run-lead', 2, 7, { payload: { data: 'waits for the build' } }),
  event('run-build', 4, 11, {
    payload: { data: '{"type":"error","message":"You hit your usage limit"}' },
  }),
  event('run-build', 5, 12, { type: 'container_exited', payload: { data: '1' } }),
  event('run-build', 6, 12, ended('failed', 'harness_exit', 1)),
  event('run-check', 1, 13, claimed),
  event('run-check', 2, 18, ended('succeeded', null, 0)),
];

const RUN: RequestRun = {
  run_id: 'run-build',
  parent_run_id: 'run-lead',
  harness: 'codex',
  kind: 'core',
  state: 'failed',
  retry_of: null,
  usage: {
    tokens_in: null,
    tokens_out: null,
    tokens_cached: null,
    cost_usd: null,
    cost_source: null,
  },
};

const REQUEST: RequestRow = {
  request_id: 'req-sample',
  state: 'needs_owner',
  reason: 'repair_limit',
  checked: false,
  kind: 'change',
  goal: 'A made-up request',
  repo: 'example',
  lead_harness: 'codex',
  harnesses: ['codex'],
  runs_used: 3,
  max_runs: 6,
  created_at: at(0),
  deadline_at: null,
  run_states: ['running'],
};

const squat = (part: Partial<FitSet> = {}): FitSet => ({
  exercise: 'back_squat',
  weight_g: 110_000,
  reps: 6,
  effort: 8,
  time: SAMPLE_AT,
  ...part,
});

const FULL: Inputs = {
  log: SAMPLE_LOG,
  at: SAMPLE_AT,
  plan: [squat(), squat(), squat()],
  weeks: 12,
  events: EVENTS,
  run: RUN,
  requests: [REQUEST],
  lastSeen: at(5),
  lanes: [],
  width: 24,
  autopsy: null,
  tasks: [
    { task_key: 'plan', predecessors: [], minutes: 10 },
    { task_key: 'build', predecessors: ['plan'], minutes: 60 },
    { task_key: 'docs', predecessors: ['plan'], minutes: 20 },
    { task_key: 'review', predecessors: ['build', 'docs'], minutes: 15 },
  ],
  forecast: {
    samples: [12, 17, 25, 29, 37, 41, 48].map((used, i) => ({ at: hour(2 + i), used })),
    limit: 80,
    reset: hour(20),
  },
  facts: {
    changed_files: ['web/src/wasm/client.ts', '.github/workflows/ci.yml'],
    protected: ['modules/repos/'],
    changed_lines: 640,
    reviews: [
      { reviewer: 'first', verdict: 'PASS' },
      { reviewer: 'second', verdict: 'FAIL' },
    ],
    new_dependencies: [],
    test_touched: true,
  },
  blast: {
    edges: [
      { caller: 'screen', callee: 'client', caller_is_test: false },
      { caller: 'client', callee: 'adapter', caller_is_test: false },
      { caller: 'client.test', callee: 'client', caller_is_test: true },
      { caller: 'report', callee: 'adapter', caller_is_test: false },
    ],
    changed: ['adapter'],
  },
};

/** The same questions with a hole in each input. */
const GAPS: Inputs = {
  ...FULL,
  log: { ...SAMPLE_LOG, body_weight_g: null },
  plan: [squat({ weight_g: null })],
  // The run is there, but its events were not read.
  events: EVENTS.filter((item) => item.run_id === 'run-lead'),
  requests: null,
  lastSeen: null,
  lanes: ['run-lead', 'run-build'],
  tasks: FULL.tasks.map((task) => (task.task_key === 'docs' ? { ...task, minutes: null } : task)),
  forecast: { ...FULL.forecast, limit: null },
  facts: { ...FULL.facts, changed_files: null, reviews: null },
  blast: {
    ...FULL.blast,
    edges: FULL.blast.edges.map((edge) => ({ ...edge, caller_is_test: null })),
  },
};

/** Inputs that no screen should send. */
const REFUSED: Inputs = {
  ...FULL,
  log: { ...SAMPLE_LOG, sets: [squat({ reps: 0 })] },
  weeks: 0,
  events: [event('run-lead', 1, 0, { at: 'noon' })],
  autopsy: { run_id: 'run-build', state: 'exploded' } as unknown as Autopsy,
  tasks: [...FULL.tasks, ...FULL.tasks],
  forecast: { ...FULL.forecast, reset: 'tomorrow' },
  facts: { ...FULL.facts, changed_lines: -1 },
  blast: { ...FULL.blast, changed: 'adapter' as unknown as string[] },
};

const INPUTS: Record<SampleKind, Inputs> = { full: FULL, gaps: GAPS, refused: REFUSED };

const percent = (value: number | null) =>
  value === null ? NOT_KNOWN : `${Math.round(value * 100)}%`;
const number = (value: number | null) => (value === null ? NOT_KNOWN : whole(value));
const plain = (word: string) => word.replaceAll('_', ' ');
type Given<Name extends keyof RustMaths> = RustMaths[Name] extends (
  ...args: never[]
) => Promise<Answer<infer T>>
  ? T
  : never;
type Asked<Name extends keyof HeldEvents> = HeldEvents[Name] extends (
  ...args: never[]
) => Promise<Answer<infer T>>
  ? T
  : never;

/** Every function with its input. The order is the order of the page. */
export function callsFor(kind: SampleKind): LabCall[] {
  const given = INPUTS[kind];
  // The fingerprint is made from the autopsy of the call before it.
  let last: Autopsy | null = given.autopsy;
  const call = <T>(
    name: string,
    crate: LabCall['crate'],
    input: unknown,
    ask: LabCall['ask'],
    words: (value: T) => string,
  ): LabCall => ({ name, crate, input, ask, words });

  return [
    call(
      'Body state',
      'veta-fit',
      { log: given.log, at: given.at },
      async (maths) => {
        const day = await maths.bodyDay(given.log, given.at);
        if (day.state !== 'ok') return day;
        return { ...day, value: toBodyState(day, given.log, { state: 'sample', asOf: given.at }) };
      },
      (body: BodyState) => overallText(body),
    ),
    call(
      'Preview',
      'veta-fit',
      { log: given.log, plan: given.plan },
      (maths) => maths.bodyPreview(given.log, given.plan),
      ({ regions: { quads } }: Given<'bodyPreview'>) =>
        quads.reason
          ? `${REGION_NAMES.quads}: ${NOT_KNOWN}. ${FIT_REASONS[quads.reason]}`
          : `${REGION_NAMES.quads}: recovery ${percent(quads.recovery_before)} to ${percent(quads.recovery_after)}`,
    ),
    call(
      'History',
      'veta-fit',
      { log: given.log, at: given.at, weeks: given.weeks },
      (maths) => maths.bodyHistory(given.log, given.at, given.weeks),
      (weeks: Given<'bodyHistory'>) =>
        `${weeks.length} weeks. Load of the last one: ${say(weeks.at(-1)?.overall.load, 'kg x reps')}`,
    ),
    call(
      'Overview',
      'veta-fit',
      { log: given.log, at: given.at, region: 'quads', plan: given.plan },
      (maths) => maths.bodyOverview(given.log, given.at, 'quads', given.plan),
      ({ detail }: Given<'bodyOverview'>) =>
        `${REGION_NAMES[detail.region]}: ${number(detail.sets)} sets in 7 days, ${detail.felt.filter((set) => set.left > 0).length} still felt`,
    ),
    call(
      'Autopsy',
      'veta-analyze',
      { events: given.events, run: given.run, request: REQUEST },
      async (_, events) => {
        const answer = await events.autopsy(given.run, REQUEST);
        if (answer.state === 'ok') last = answer.value;
        return answer;
      },
      ({ cause, certainty, first_bad }: Asked<'autopsy'>) =>
        cause === null || cause === 'unknown'
          ? `Cause ${NOT_KNOWN}`
          : `Cause: ${plain(cause)}, ${certainty ?? NOT_KNOWN}. First bad event: ${first_bad?.seq ?? NOT_KNOWN}`,
    ),
    call(
      'Fingerprint',
      'veta-analyze',
      { autopsy: given.autopsy ?? 'the answer of Autopsy' },
      async (maths) =>
        last
          ? maths.fingerprint(last)
          : { state: 'unavailable', reason: 'There is no autopsy to make it from.' },
      (key: Given<'fingerprint'>) => key ?? 'Nothing broke',
    ),
    call(
      'Critical path',
      'veta-analyze',
      { tasks: given.tasks },
      (maths) => maths.criticalPath(given.tasks),
      ({ minutes, at_least_minutes, chain }: Given<'criticalPath'>) =>
        minutes === null
          ? `Length ${NOT_KNOWN}, at least ${number(at_least_minutes)} min`
          : `${number(minutes)} min: ${chain.join(', ')}`,
    ),
    call(
      'Forecast',
      'veta-analyze',
      given.forecast,
      (maths) => maths.forecast(given.forecast),
      (value: Given<'forecast'>) =>
        value === null
          ? 'Too few samples'
          : `Limit ${value.outlook === 'unknown' ? NOT_KNOWN : plain(value.outlook)}, ${decimals(1)(value.burn_per_hour.likely)} an hour`,
    ),
    call(
      'Since',
      'veta-analyze',
      { events: given.events, last_seen: given.lastSeen, requests: given.requests },
      (_, events) => events.since(given.lastSeen, given.requests),
      ({ finished, broke, waits, needs_owner }: Asked<'since'>) =>
        `${finished.length} finished, ${broke.length} broke, ${waits.length} without an end. For the owner: ${needs_owner?.length ?? NOT_KNOWN}`,
    ),
    call(
      'Risk',
      'veta-analyze',
      given.facts,
      (maths) => maths.risk(given.facts),
      ({ score, at_least, at_most, reasons }: Given<'risk'>) =>
        score === null
          ? `${at_least} to ${at_most} of 100`
          : `${score} of 100, ${reasons.length} reasons`,
    ),
    call(
      'Blast',
      'veta-analyze',
      given.blast,
      (maths) => maths.blast(given.blast),
      ({ reached, tests, untested, unknown }: Given<'blast'>) =>
        `Reaches ${reached.length}: ${untested} untested, ${unknown} ${NOT_KNOWN}. Tests to run: ${tests.length}`,
    ),
    call(
      'Waterfall',
      'veta-analyze',
      { events: given.events, lanes: given.lanes, width: given.width },
      (_, events) => events.waterfall({ width: given.width, lanes: given.lanes }),
      ({ lanes, max }: Asked<'waterfall'>) =>
        `${lanes.length} lanes, ${lanes.filter((lane) => lane.first_bin === null).length} without an event, fullest cell ${number(max)}`,
    ),
  ];
}

export const eventsFor = (kind: SampleKind) => INPUTS[kind].events;

export const MANY = 100_000;
const RUNS = 16;

/** 100,000 events of 16 made-up runs over three hours, in the order of their time. The same ones every time. */
export function manyEvents(): RequestEvent[] {
  let seed = 7;
  const next = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
  const start = Date.UTC(2026, 11, 24, 9);
  const step = (3 * 3_600_000) / MANY;
  const runs = Array.from({ length: RUNS }, (_, i) => {
    const from = (i / RUNS) * 0.6 * next();
    const to = Math.min(1, from + 0.35 + next() * 0.7);
    const pause = from + (to - from) * (0.3 + next() * 0.4);
    return {
      id: `run-${String(i + 1).padStart(2, '0')}`,
      from,
      to,
      pause,
      beat: 20 + next() * 60,
      seq: 0,
      last: -1,
    };
  });
  // Somebody works at any time, so that no event is without a run.
  Object.assign(runs[0]!, { from: 0, to: 1.01, pause: 2 });
  const events: RequestEvent[] = [];
  for (let i = 0; i < MANY; i += 1) {
    const place = i / MANY;
    const weights = runs.map((run) =>
      place < run.from || place >= run.to || (place >= run.pause && place < run.pause + 0.04)
        ? 0
        : 0.1 + Math.sin(place * run.beat) ** 4,
    );
    let pick = next() * weights.reduce((sum, weight) => sum + weight, 0);
    const chosen = runs.find((_, r) => (pick -= weights[r]!) < 0) ?? runs[0]!;
    chosen.seq += 1;
    chosen.last = i;
    events.push({
      run_id: chosen.id,
      seq: chosen.seq,
      type: 'stdout',
      state: null,
      at: new Date(start + i * step).toISOString(),
      payload: {
        data: '{"type":"item.completed","item":{"type":"agent_message","text":"read 40 lines"}}',
      },
    });
  }
  runs.forEach((run, i) => {
    const end = events[run.last];
    if (!end || run.to >= 1) return;
    const good = i % 4 !== 2;
    Object.assign(
      end,
      ended(good ? 'succeeded' : 'failed', good ? null : 'harness_exit', good ? 0 : 1),
    );
  });
  return events;
}

/** A run of those that failed. */
export const MANY_RUN: RequestRun = { ...RUN, run_id: 'run-03', parent_run_id: null };
