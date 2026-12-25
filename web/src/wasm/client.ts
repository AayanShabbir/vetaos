import type { BodyState, RegionId, Source } from '../body/bodyTypes';
import { publicUrl } from '../publicPath';
import type { RequestEvent, RequestRow, RequestRun } from '../requests/requestContract';
import { toBodyState, toEvent, toFitLog, toFitSet, toRequest, toRun, toText } from './adapters';
import { FILES } from './glue/files';
import type {
  Answer,
  Autopsy,
  Blast,
  BlastInput,
  ChangeFacts,
  CriticalPath,
  EventWaterfall,
  Failure,
  FitDay,
  FitLog,
  FitOverview,
  FitPreview,
  FitSet,
  FitWeek,
  Forecast,
  ForecastInput,
  PathTask,
  Risk,
  Since,
} from './types';
// The worker is not imported, only started. This import of its types also lets check:src find the file.
import type { Ask, ModuleName, Question, Reply } from './worker';

/** The part of a Worker that is used here. */
export interface WorkerLike {
  postMessage: (message: Ask) => void;
  terminate: () => void;
  onmessage: ((event: MessageEvent<Reply>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: (() => void) | null;
}

export interface ClientOptions {
  connect?: () => WorkerLike;
  address?: (name: ModuleName) => string;
  /** See PATIENCE. */
  patience?: number;
}

/** A question that is first in the queue for this long has a worker that hangs. In milliseconds. */
export const PATIENCE = 30_000;

/** Events in one message. 500 of the longest lines that a runner stores stay below the 32 MB of the module. */
const PIECE = 500;
/** The page gets a turn after this many milliseconds of writing JSON. */
const TURN = 8;

const openWorker = () =>
  new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as WorkerLike;
export const moduleAddress = (name: ModuleName) => publicUrl(`/wasm/${FILES[name]}`);

const moduleOf = ({ call }: Question): ModuleName =>
  call === 'day' || call === 'history' || call === 'preview' || call === 'overview'
    ? 'fit'
    : 'analyze';

const unavailable = (reason: string): Failure => ({ state: 'unavailable', reason });
const NO_JSON: Failure = { state: 'refused', reason: 'The input cannot be written as JSON.' };
const LOST = unavailable('The module stopped and its events are gone. Hold the events again.');
const CLOSED: Failure = { state: 'refused', reason: 'This list of events is closed.' };

/** Lets the page draw and react. Unlike a timer it is not slowed down in a tab that is not shown. */
const nextTurn = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

/** Events that the worker keeps. They travel once; every question after that is small. */
export interface HeldEvents {
  /** Adds new events and gives how many are held. An event that is already there is not counted twice. */
  add: (events: readonly RequestEvent[]) => Promise<Answer<number>>;
  autopsy: (
    run: RequestRun,
    request?: Pick<RequestRow, 'state'> | null,
  ) => Promise<Answer<Autopsy>>;
  /** `lastSeen` is a UTC time, the `after` of a request stream, or null for never. */
  since: (
    lastSeen: string | null,
    requests?: readonly RequestRow[] | null,
  ) => Promise<Answer<Since>>;
  /** `lanes` are run ids from top to bottom. None means every run. */
  waterfall: (options: {
    width: number;
    lanes?: readonly string[];
  }) => Promise<Answer<EventWaterfall>>;
  /** Gives the memory back. Call it when the screen goes away. */
  close: () => void;
}

export function createClient({
  connect = openWorker,
  address = moduleAddress,
  patience = PATIENCE,
}: ClientOptions = {}) {
  let worker: WorkerLike | null = null;
  /** Goes up when a worker is lost, because everything that it held is lost with it. */
  let generation = 0;
  let lastId = 0;
  let lastList = 0;
  const waiting = new Map<number, (reply: Reply) => void>();

  /**
   * Looks a few times whether the first question in the queue is still the same one, and gives the worker up
   * then. A timer that only counts its turns cannot take the sleep of a laptop for a worker that hangs.
   */
  let watch: ReturnType<typeof setInterval> | undefined;
  let first: number | undefined;
  let turns = 0;
  const LOOKS = 6;
  function look() {
    const [now] = waiting.keys();
    turns = now === first ? turns + 1 : 0;
    first = now;
    if (turns >= LOOKS) drop('The worker gave no answer.');
  }
  function startWatch() {
    if (watch !== undefined) return;
    [first] = waiting.keys();
    turns = 0;
    watch = setInterval(look, patience / LOOKS);
  }
  function endWatch() {
    clearInterval(watch);
    watch = undefined;
  }

  function drop(reason: string) {
    endWatch();
    worker?.terminate();
    worker = null;
    generation += 1;
    const open = [...waiting];
    waiting.clear();
    for (const [id, resolve] of open) resolve({ id, state: 'unavailable', reason });
  }

  function start(): WorkerLike {
    const next = connect();
    next.onmessage = ({ data }) => {
      waiting.get(data.id)?.(data);
      waiting.delete(data.id);
      if (!waiting.size) endWatch();
      if (data.state === 'crashed') drop(data.reason);
    };
    next.onerror = (event) => {
      event.preventDefault();
      drop('The worker could not be started.');
    };
    next.onmessageerror = () => drop('An answer of the worker could not be read.');
    return next;
  }

  /** `make` writes the texts. What it throws is a fault of the input, not of the page. */
  async function ask<T>(make: () => Question): Promise<Answer<T>> {
    let question: Question;
    try {
      question = make();
    } catch {
      return NO_JSON;
    }
    const id = (lastId += 1);
    let reply: Reply;
    try {
      const to = (worker ??= start());
      reply = await new Promise((resolve) => {
        waiting.set(id, resolve);
        startWatch();
        const module = moduleOf(question);
        to.postMessage({ ...question, id, module, url: address(module) } satisfies Ask);
      });
    } catch {
      waiting.delete(id);
      if (!waiting.size) endWatch();
      return unavailable('This browser did not start the worker.');
    }
    if (reply.state === 'ok')
      return { state: 'ok', value: JSON.parse(reply.text) as T, ms: reply.ms };
    return reply.state === 'refused'
      ? { state: 'refused', reason: reply.reason }
      : unavailable(reply.reason);
  }

  const command = <T>(name: string, input: unknown) =>
    ask<T>(() => ({ call: 'answer', command: name, input: toText(input) }));

  const bodyDay = (log: FitLog, at: string) =>
    ask<FitDay>(() => ({ call: 'day', log: toText(toFitLog(log)), at }));

  function holdEvents(): HeldEvents {
    const list = (lastList += 1);
    /** The worker of the first call. It is taken when the call is made, not when its turn comes. */
    let born: number | null = null;
    let sent = false;
    let failed: Failure | null = null;
    let closed = false;
    let held = 0;
    /** Questions wait for the events that were added before them. */
    let added: Promise<unknown> = Promise.resolve();

    const problem = (): Failure | null => {
      if (closed) return CLOSED;
      if (born !== null && born !== generation) failed ??= LOST;
      return failed;
    };

    async function send<T>(make: () => Question): Promise<Answer<T>> {
      const before = problem();
      if (before) return before;
      sent = true;
      return ask<T>(make);
    }

    async function addAll(events: readonly RequestEvent[]): Promise<Answer<number>> {
      const pieces: Array<Promise<Answer<number>>> = [];
      let turn = performance.now();
      for (let from = 0; from < events.length; from += PIECE) {
        if (performance.now() - turn > TURN) {
          await nextTurn();
          turn = performance.now();
        }
        const piece = events.slice(from, from + PIECE);
        pieces.push(send(() => ({ call: 'add', list, events: toText(piece.map(toEvent)) })));
      }
      let ms = 0;
      for (const answer of await Promise.all(pieces)) {
        // A list with a hole would give wrong answers, so from here on it gives none.
        if (answer.state !== 'ok') return problem() ?? (failed = answer);
        ms += answer.ms;
        held = Math.max(held, answer.value);
      }
      return problem() ?? { state: 'ok', value: held, ms };
    }

    async function question<T>(name: string, make: () => unknown): Promise<Answer<T>> {
      born ??= generation;
      let input: string;
      try {
        // Written now: the caller may change its lists while the events before this are on their way.
        input = toText(make());
      } catch {
        return NO_JSON;
      }
      await added;
      return send<T>(() => ({ call: 'ask', list, command: name, input }));
    }

    return {
      add(events) {
        born ??= generation;
        // The caller may go on filling its own array while the pieces are on their way.
        const own = [...events];
        const work = added.then(() => addAll(own));
        added = work;
        return work;
      },
      autopsy: (run, request) => question('autopsy', () => ({ run: toRun(run, request) })),
      since: (lastSeen, requests = null) =>
        question('since', () => ({
          last_seen: lastSeen,
          requests: requests && requests.map(toRequest),
        })),
      waterfall: ({ width, lanes = [] }) => question('waterfall', () => ({ width, lanes })),
      close() {
        if (closed) return;
        closed = true;
        void added.then(() => {
          if (sent && born === generation) void ask(() => ({ call: 'free', list }));
        });
      },
    };
  }

  return {
    /** Load, strain and recovery of every region at the time `at`. */
    bodyDay,
    /** The same for the body hologram. Without an answer every region is unknown, with the reason. */
    bodyState: async (log: FitLog, at: string, source: Source): Promise<BodyState> => {
      // The log can change before the answer is there. What the answer does not have is taken now.
      const [injuries, from] = [{ ...log.injuries }, { ...source }];
      return toBodyState(await bodyDay(log, at), { injuries }, from);
    },
    /** What the planned sets would add, read at the time of the last one. */
    bodyPreview: (log: FitLog, plan: readonly FitSet[]) =>
      ask<FitPreview>(() => ({
        call: 'preview',
        log: toText(toFitLog(log)),
        plan: toText(plan.map(toFitSet)),
      })),
    /** 7-day blocks, oldest first. The last one ends at `at`. */
    bodyHistory: (log: FitLog, at: string, weeks: number) =>
      ask<FitWeek[]>(() => ({ call: 'history', log: toText(toFitLog(log)), at, weeks })),
    /** Day, weeks, plan and one region from close by in one answer. An empty plan has no preview. */
    bodyOverview: (log: FitLog, at: string, region: RegionId, plan: readonly FitSet[] = []) =>
      ask<FitOverview>(() => ({
        call: 'overview',
        log: toText(toFitLog(log)),
        at,
        region,
        plan: toText(plan.map(toFitSet)),
      })),
    holdEvents,
    /** The same key for the same failure. Null when nothing broke. */
    fingerprint: (autopsy: Autopsy) => command<string | null>('fingerprint', autopsy),
    criticalPath: (tasks: readonly PathTask[]) => command<CriticalPath>('critical-path', { tasks }),
    /** Null when there are fewer than four samples since the last reset. */
    forecast: (input: ForecastInput) => command<Forecast | null>('forecast', input),
    risk: (facts: ChangeFacts) => command<Risk>('risk', facts),
    blast: (input: BlastInput) => command<Blast>('blast', input),
    /** Ends the worker. The next call starts a new one. */
    stop: () => drop('The worker was ended.'),
  };
}

export type RustMaths = ReturnType<typeof createClient>;
