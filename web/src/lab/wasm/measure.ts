import type { WaterfallLane } from '../../components/deck';
import type { Answer, EventWaterfall, Failure, RustMaths } from '../../wasm';
import {
  callsFor,
  eventsFor,
  MANY_RUN,
  manyEvents,
  type LabCall,
  type SampleKind,
} from './samples';

/** One call, with the time in Rust and the time from the question to the answer. */
export interface Timed {
  answer: Answer<unknown>;
  wall: number;
}

export interface Step {
  name: string;
  rust: number | null;
  wall: number;
}

export interface Graphic {
  lanes: WaterfallLane[];
  from: number;
  to: number;
  step: number;
}

export interface Report {
  done: Record<string, Timed>;
  loads: Step[];
  many: Step[];
  held: number | null;
  /** The longest time in which the page could do nothing else while the events were sent. */
  still: number | null;
  graphic: Graphic | null;
  problem: string | null;
  finished: boolean;
}

export const NOTHING: Report = {
  done: {},
  loads: [],
  many: [],
  held: null,
  still: null,
  graphic: null,
  problem: null,
  finished: false,
};

const COLUMNS = 240;
const ROUNDS = 5;

async function timed<T>(
  ask: () => Promise<Answer<T>>,
): Promise<{ answer: Answer<T>; wall: number }> {
  const from = performance.now();
  const answer = await ask();
  return { answer, wall: performance.now() - from };
}

/** Knocks on the page all the time and keeps the longest wait for an answer. */
function watchStill() {
  const { port1, port2 } = new MessageChannel();
  let longest = 0;
  let last = performance.now();
  port1.onmessage = () => {
    const now = performance.now();
    longest = Math.max(longest, now - last);
    last = now;
    port2.postMessage(null);
  };
  port2.postMessage(null);
  return () => {
    port1.close();
    return Math.max(longest, performance.now() - last);
  };
}

/** The cells of the crate as readings of the deck's waterfall. A gap stays a gap. */
export function toGraphic({ from, bin_ms: step, lanes }: EventWaterfall): Graphic | null {
  if (from === null || step === null) return null;
  const start = Date.parse(from);
  const columns = lanes[0]?.heat.length ?? 0;
  return {
    from: start,
    // Readings are in the middle of their step and the end is after the last one, but short of the next step:
    // a step can be a part of a millisecond, and rounding must not lose a column or make one more.
    to: start + (columns - 0.25) * step,
    step,
    lanes: lanes.map(({ run_id, heat }) => ({
      id: run_id,
      label: run_id,
      readings: heat.map((value, i) => ({ t: start + (i + 0.5) * step, value })),
    })),
  };
}

/** Asks every function once, then holds 100,000 events. `show` gets the report after each step. */
export async function measure(
  maths: RustMaths,
  kind: SampleKind,
  show: (report: Report) => void,
  alive: () => boolean,
): Promise<void> {
  let report = NOTHING;
  const add = (part: Partial<Report>) => {
    report = { ...report, ...part };
    if (alive()) show(report);
  };
  const give = (failure: Failure) => add({ problem: failure.reason, finished: true });

  // The first question to a module also loads it.
  const first: Array<[string, () => Promise<Answer<unknown>>]> = [
    ['Start the worker, load veta-analyze', () => maths.criticalPath([])],
    [
      'Load veta-fit',
      () => maths.bodyDay({ sets: [], body_weight_g: null, injuries: {} }, '2026-12-24T00:00:00Z'),
    ],
  ];
  let failure: Failure | null = null;
  for (const [name, ask] of first) {
    const { answer, wall } = await timed(ask);
    if (!alive()) return;
    if (answer.state === 'ok') add({ loads: [...report.loads, { name, rust: null, wall }] });
    else failure = answer;
  }

  const few = maths.holdEvents();
  await few.add(eventsFor(kind));
  for (const call of callsFor(kind)) {
    if (!alive()) return;
    add({ done: { ...report.done, [call.name]: await timed(() => call.ask(maths, few)) } });
  }
  few.close();
  if (!alive()) return;
  if (failure) return give(failure);

  const events = manyEvents();
  const held = maths.holdEvents();
  const watch = watchStill();
  let sent: Awaited<ReturnType<typeof timed<number>>>;
  let still: number;
  try {
    sent = await timed(() => held.add(events));
  } finally {
    still = watch();
  }
  if (!alive()) return;
  if (sent.answer.state !== 'ok') return give(sent.answer);
  add({
    held: sent.answer.value,
    still,
    many: [{ name: 'Send and read them, once', rust: sent.answer.ms, wall: sent.wall }],
  });

  const questions: Array<[string, () => Promise<Answer<unknown>>]> = [
    ['Waterfall', () => held.waterfall({ width: COLUMNS })],
    ['Since', () => held.since(null)],
    ['Autopsy', () => held.autopsy(MANY_RUN)],
  ];
  for (const [name, ask] of questions) {
    const rounds: Array<{ rust: number; wall: number }> = [];
    for (let i = 0; i < ROUNDS; i += 1) {
      const { answer, wall } = await timed(ask);
      if (!alive()) return;
      if (answer.state !== 'ok') return give(answer);
      rounds.push({ rust: answer.ms, wall });
      if (name === 'Waterfall' && i === 0)
        add({ graphic: toGraphic(answer.value as EventWaterfall) });
    }
    rounds.sort((a, b) => a.wall - b.wall);
    const middle = rounds[Math.floor(ROUNDS / 2)]!;
    add({ many: [...report.many, { name, ...middle }] });
  }
  held.close();
  add({ finished: true });
}

export type { LabCall };
