import type {
  CoreAnswer, CoreBridge, CoreLink, CoreReads, CoreWrites, Frame, Problem, Snapshot, SourceState, Topic, TopicItems,
} from './contract';

export interface TopicView<T extends Topic = Topic> {
  /** `null`: not known. An empty map: known to be empty. */
  items: ReadonlyMap<string, TopicItems[T]> | null;
  source: SourceState;
  seq: number | null;
}

const OFF: CoreLink = { state: 'off', say: null, since: null };
const unknown = (reason: string): SourceState => ({ state: 'unknown', as_of: null, reason });
const NOTHING: TopicView = { items: null, source: unknown('Not read yet.'), seq: null };
const NO_CORE: Problem = { code: 'no_core', say: 'The gateway is not connected.', retry_after_s: null };

export const coreBridge = (): CoreBridge | null =>
  typeof window === 'undefined' ? null : window.vetaosDesktop?.core ?? null;

async function call<T>(run: (bridge: CoreBridge) => Promise<CoreAnswer<T>>): Promise<CoreAnswer<T>> {
  const bridge = coreBridge();
  if (!bridge) return { ok: false, problem: NO_CORE };
  try {
    return await run(bridge);
  } catch {
    return { ok: false, problem: { ...NO_CORE, code: 'bridge_failed', say: 'The desktop app did not answer.' } };
  }
}

export const coreRead = <K extends keyof CoreReads>(name: K, args: CoreReads[K][0]) =>
  call<CoreReads[K][1]>((bridge) => bridge.read(name, args));
export const coreWrite = <K extends keyof CoreWrites>(name: K, args: CoreWrites[K][0]) =>
  call<CoreWrites[K][1]>((bridge) => bridge.write(name, args));

const idOf = (topic: Topic, item: TopicItems[Topic]): string => {
  const key = { runs: 'run_id', tools: 'harness', machines: 'machine_id', health: 'import_id', veta: 'ask_id' }[topic];
  return String((item as unknown as Record<string, unknown>)[key]);
};

const fromSnapshot = (snapshot: Snapshot): TopicView => ({
  items: snapshot.items && new Map(snapshot.items.map((item) => [idOf(snapshot.topic, item), item])),
  source: { state: snapshot.state, as_of: snapshot.as_of, ...(snapshot.reason ? { reason: snapshot.reason } : {}) },
  seq: snapshot.seq,
});

/** One frame on top of a view. Pure. */
export function applyFrame(view: TopicView, { seq, body }: Frame): TopicView {
  switch (body.op) {
    case 'put':
      return { ...view, seq, items: new Map(view.items ?? []).set(body.id, body.item) };
    case 'remove': {
      if (!view.items) return { ...view, seq };
      const items = new Map(view.items);
      items.delete(body.id);
      return { ...view, seq, items };
    }
    case 'state': {
      const { state, as_of, reason } = body;
      const items = state === 'unknown' ? null : view.items ?? new Map();
      return { seq, items, source: { state, as_of, ...(reason ? { reason } : {}) } };
    }
    default:
      return { ...view, seq };
  }
}

/** Keeps the topics that somebody looks at. One per page; tests make their own. */
export function createCoreStore() {
  const views = new Map<Topic, TopicView>();
  const watching = new Map<Topic, Set<() => void>>();
  const frameListeners = new Set<(frame: Frame) => void>();
  const linkListeners = new Set<() => void>();
  /** Frames that came while a snapshot is on its way. */
  const waiting = new Map<Topic, Frame[]>();
  let link = OFF;
  let stop: (() => void) | null = null;

  const set = (topic: Topic, view: TopicView) => {
    views.set(topic, view);
    watching.get(topic)?.forEach((tell) => tell());
  };

  async function readAll(topic: Topic) {
    if (waiting.has(topic)) return;
    const mine: Frame[] = [];
    waiting.set(topic, mine);
    const answer = await coreRead('snapshot', { topic });
    if (waiting.get(topic) !== mine) return;
    waiting.delete(topic);
    if (!answer.ok) return set(topic, { ...NOTHING, source: unknown(answer.problem.say) });
    set(topic, fromSnapshot(answer.value));
    for (const frame of mine) if (frame.seq > answer.value.seq) take(frame);
  }

  function take(frame: Frame) {
    const { topic, seq, body } = frame;
    if (!watching.has(topic)) return;
    const queue = waiting.get(topic);
    if (queue) return void queue.push(frame);
    const view = views.get(topic) ?? NOTHING;
    // A gateway that started again counts from the beginning, so a resync is never "old".
    if (body.op === 'resync' || view.seq === null) return void readAll(topic);
    if (seq <= view.seq) return;
    if (seq !== view.seq + 1) return void readAll(topic);
    set(topic, applyFrame(view, frame));
  }

  function setLink(next: CoreLink) {
    const was = link.state;
    link = next;
    linkListeners.forEach((tell) => tell());
    if (next.state === was) return;
    for (const topic of watching.keys()) {
      if (next.state === 'up') void readAll(topic);
      else {
        // What was read stays readable, but it is no longer live.
        waiting.delete(topic);
        const view = views.get(topic) ?? NOTHING;
        const reason = next.say ?? 'The gateway is not connected.';
        set(topic, view.items
          ? { ...view, source: { state: view.source.state === 'sample' ? 'sample' : 'stale', as_of: view.source.as_of, reason } }
          : { ...NOTHING, source: unknown(reason) });
      }
    }
  }

  function start() {
    const bridge = coreBridge();
    if (stop || !bridge) return;
    let told = false;
    const offFrame = bridge.onFrame((frame) => {
      take(frame);
      frameListeners.forEach((listen) => listen(frame));
    });
    const offLink = bridge.onLink((next) => {
      told = true;
      setLink(next);
    });
    stop = () => {
      offFrame();
      offLink();
    };
    bridge.link().then((next) => told || setLink(next), () => told || setLink({ ...OFF, state: 'down', say: 'The desktop app did not answer.' }));
  }

  return {
    link: () => link,
    view: <T extends Topic>(topic: T) => (views.get(topic) ?? NOTHING) as TopicView<T>,
    watchLink(tell: () => void) {
      start();
      linkListeners.add(tell);
      return () => void linkListeners.delete(tell);
    },
    watchTopic(topic: Topic, tell: () => void) {
      start();
      const set = watching.get(topic) ?? new Set();
      const first = set.size === 0;
      watching.set(topic, set.add(tell));
      if (first && link.state === 'up') void readAll(topic);
      return () => {
        set.delete(tell);
        if (set.size > 0) return;
        // Nobody follows it any more, so the next one starts with a new snapshot.
        watching.delete(topic);
        waiting.delete(topic);
        views.delete(topic);
      };
    },
    /** Every frame, for lines that no item keeps: `event`, `delta` and `offer`. */
    onFrame(listen: (frame: Frame) => void) {
      start();
      frameListeners.add(listen);
      return () => void frameListeners.delete(listen);
    },
    close() {
      stop?.();
      stop = null;
      link = OFF;
      waiting.clear();
      views.clear();
    },
  };
}

export type CoreStore = ReturnType<typeof createCoreStore>;
export const coreStore = createCoreStore();
