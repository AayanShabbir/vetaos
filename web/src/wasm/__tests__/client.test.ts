import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { RequestEvent, RequestRow, RequestRun } from '../../requests/requestContract';
import { toEvent, toRun, toText } from '../adapters';
import { createClient, moduleAddress, PATIENCE, type HeldEvents, type WorkerLike } from '../client';
import type { Ask, Reply } from '../engine';
import { fromDisk, localClient, localWorker, valueOf } from './local';

const event = (part: Partial<RequestEvent> = {}): RequestEvent => ({
  run_id: 'run-1',
  seq: 1,
  type: 'stdout',
  state: null,
  at: '2026-12-24T10:00:00.000Z',
  payload: { data: 'hi' },
  ...part,
});
const events = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    event({ seq: i + 1, at: new Date(Date.UTC(2026, 11, 24) + i * 1000).toISOString() }),
  );
const RUN: RequestRun = {
  run_id: 'run-1',
  parent_run_id: null,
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
const ROW: RequestRow = {
  request_id: 'req-1',
  state: 'needs_owner',
  reason: 'repair_limit',
  checked: false,
  kind: 'change',
  goal: 'a private goal',
  repo: 'vetaos',
  lead_harness: 'codex',
  harnesses: ['codex'],
  runs_used: 1,
  max_runs: 6,
  created_at: '2026-12-24T09:00:00.000Z',
  deadline_at: null,
  run_states: [],
};
const PATH = [{ task_key: 'a', predecessors: [], minutes: 5 }];

describe('the adapters of a request', () => {
  it('send only what the crate reads', () => {
    const sent = toEvent(
      event({
        payload: { data: 'x', code: null, exit_code: 1, prompt: 'private', runner_id: 'r' },
      }),
    );
    expect(JSON.parse(toText(sent)).payload).toEqual({ data: 'x', code: null, exit_code: 1 });
    expect(toEvent(event({ payload: null })).payload).toBeNull();
    expect(toRun(RUN)).toEqual({
      run_id: 'run-1',
      parent_run_id: null,
      harness: 'codex',
      kind: 'core',
      state: 'failed',
      retry_of: null,
      request_state: null,
    });
    expect(toRun({ ...RUN, state: 'paused' }, ROW)).toMatchObject({
      state: 'unknown',
      request_state: 'needs_owner',
    });
  });

  it('replace half a character, which Rust cannot hold, and nothing else', async () => {
    const data = 'cut \ud83d here, \\ud83d as text, \u{1f600} whole';
    expect(JSON.parse(toText({ data }))).toEqual({
      data: 'cut \uFFFD here, \\ud83d as text, \u{1f600} whole',
    });
    const held = localClient().client.holdEvents();
    expect(await held.add([event({ payload: { data } })])).toMatchObject({ state: 'ok', value: 1 });
  });
});

describe('held events', () => {
  it('travel once, in pieces, and every question after that is small', async () => {
    const { client, asked } = localClient();
    const held = client.holdEvents();
    // The questions are asked at once: they wait for the events before them.
    const added = held.add(events(1201));
    const since = held.since(null, [ROW]);
    const waterfall = held.waterfall({ width: 10 });
    expect(await valueOf(added)).toBe(1201);
    expect((await valueOf(since)).facts[3]).toMatch(/^New: 1201 events from 1 run,/);
    expect((await valueOf(since)).needs_owner).toEqual([
      { request_id: 'req-1', reason: 'repair_limit' },
    ]);
    const lanes = (await valueOf(waterfall)).lanes;
    expect(lanes[0]!.heat.reduce<number>((sum, count) => sum + (count ?? 0), 0)).toBe(1201);
    expect(asked.map((ask) => ask.call)).toEqual(['add', 'add', 'add', 'ask', 'ask']);
    for (const ask of asked.slice(3)) expect(JSON.stringify(ask).length).toBeLessThan(400);
    expect(JSON.stringify(asked)).not.toContain('private');
  });

  it('take a longer copy of the same list without counting twice, and never change a list that is on its way', async () => {
    const held = localClient().client.holdEvents();
    const list = events(700);
    const first = held.add(list);
    list.length = 0;
    expect(await valueOf(first)).toBe(700);
    expect(await valueOf(held.add(events(703)))).toBe(703);
    expect(await valueOf(held.add([]))).toBe(703);
    expect((await valueOf(held.waterfall({ width: 1 }))).lanes[0]!.heat).toEqual([703]);
  });

  it('are asked about the input as it was at that moment', async () => {
    const held = localClient().client.holdEvents();
    const added = held.add(events(2));
    const requests = [{ ...ROW }];
    const since = held.since(null, requests);
    requests[0]!.state = 'done';
    requests.length = 0;
    await added;
    expect((await valueOf(since)).needs_owner).toEqual([
      { request_id: 'req-1', reason: 'repair_limit' },
    ]);
  });

  it('are kept apart, and are gone after close', async () => {
    const { client, asked } = localClient();
    const [one, two] = [client.holdEvents(), client.holdEvents()];
    await one.add(events(3));
    await two.add(events(5));
    expect((await valueOf(one.since(null))).facts[3]).toMatch(/^New: 3 events/);
    // Without a list of requests, nobody knows what waits for the owner.
    expect((await valueOf(one.since(null))).needs_owner).toBeNull();
    one.close();
    one.close();
    expect(await one.since(null)).toEqual({
      state: 'refused',
      reason: 'This list of events is closed.',
    });
    expect((await valueOf(two.since(null))).facts[3]).toMatch(/^New: 5 events/);
    expect(asked.filter((ask) => ask.call === 'free')).toHaveLength(1);
  });

  it('give no answer at all when a piece is missing', async () => {
    const held = localClient().client.holdEvents();
    const list = [...events(600), event({ seq: 601, at: 'noon' })];
    expect(await held.add(list)).toMatchObject({ state: 'refused' });
    // 500 of them did arrive. An answer from those would be wrong.
    expect(await held.since(null)).toMatchObject({ state: 'refused' });
    expect(await held.add(events(1))).toMatchObject({ state: 'refused' });
  });

  it('say so when the module stopped', async () => {
    const { worker } = localWorker();
    const post = worker.postMessage.bind(worker);
    worker.postMessage = (message: Ask) => {
      if (message.call !== 'answer') return post(message);
      const data: Reply = { id: message.id, state: 'crashed', reason: 'The module stopped.' };
      worker.onmessage?.({ data } as MessageEvent<Reply>);
    };
    const workers = [worker, localWorker().worker];
    const client = createClient({ connect: () => workers.shift()! });
    const held = client.holdEvents();
    await valueOf(held.add(events(2)));
    expect(await client.criticalPath(PATH)).toEqual({
      state: 'unavailable',
      reason: 'The module stopped.',
    });
    expect(worker.ended).toBe(true);
    expect(await held.since(null)).toMatchObject({
      state: 'unavailable',
      reason: expect.stringContaining('gone'),
    });
    // The next question gets a new worker.
    expect((await valueOf(client.criticalPath(PATH))).minutes).toBe(5);
    expect(await valueOf(client.holdEvents().add(events(2)))).toBe(2);
  });
});

describe('stop', () => {
  /** Counts the workers, so that one that starts after the end is seen. */
  const counted = () => {
    let started = 0;
    const client = createClient({
      connect: () => {
        started += 1;
        return localWorker().worker;
      },
    });
    return { client, started: () => started };
  };

  it.each([
    ['add', (held: HeldEvents) => held.add(events(3))],
    ['since', (held: HeldEvents) => held.since(null)],
  ])('ends an %s that was asked just before it, and starts no new worker', async (_, first) => {
    const { client, started } = counted();
    const held = client.holdEvents();
    const answer = first(held);
    client.stop();
    expect(await answer).toMatchObject({ state: 'unavailable' });
    expect(await held.since(null)).toMatchObject({ state: 'unavailable' });
    expect(started()).toBe(0);
    // A list that is opened after it works.
    expect(await valueOf(client.holdEvents().add(events(3)))).toBe(3);
    expect(started()).toBe(1);
  });

  it('a list that is closed before anything was sent starts no worker', async () => {
    const { client, started } = counted();
    const held = client.holdEvents();
    const answer = held.add(events(3));
    held.close();
    expect(await answer).toMatchObject({ state: 'refused' });
    await new Promise((resolve) => setTimeout(resolve));
    expect(started()).toBe(0);
  });
});

describe('a worker that says nothing', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** Loses the messages that `lost` picks, as a worker does that hangs in them. */
  const deaf = (lost: (ask: Ask) => boolean) => {
    const { worker } = localWorker();
    const post = worker.postMessage.bind(worker);
    worker.postMessage = (ask: Ask) => void (lost(ask) || post(ask));
    return worker;
  };

  it('is ended after a while, and the next question gets a new one', async () => {
    const first = deaf(() => true);
    const workers = [first, localWorker().worker];
    const client = createClient({ connect: () => workers.shift()! });
    const answer = client.criticalPath(PATH);
    await vi.advanceTimersByTimeAsync(PATIENCE * 2);
    expect(await answer).toEqual({ state: 'unavailable', reason: 'The worker gave no answer.' });
    expect(first.ended).toBe(true);
    expect(await client.criticalPath(PATH)).toMatchObject({ state: 'ok' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('is found out by one lost message, also while later ones are answered', async () => {
    const client = createClient({ connect: () => deaf((ask) => ask.id === 2) });
    await client.criticalPath(PATH);
    let lost: unknown = null;
    void client.criticalPath(PATH).then((answer) => (lost = answer));
    for (let time = 0; time < PATIENCE * 2; time += PATIENCE / 10) {
      void client.criticalPath(PATH);
      await vi.advanceTimersByTimeAsync(PATIENCE / 10);
    }
    expect(lost).toMatchObject({ state: 'unavailable' });
  });

  it('is not given up while it works through a long queue', async () => {
    const { worker } = localWorker();
    const post = worker.postMessage.bind(worker);
    let turn = 0;
    // Each answer takes half of the patience, one after the other.
    worker.postMessage = (ask: Ask) =>
      void setTimeout(() => post(ask), ((turn += 1) * PATIENCE) / 2);
    const client = createClient({ connect: () => worker });
    const answers = Promise.all(Array.from({ length: 8 }, () => client.criticalPath(PATH)));
    await vi.advanceTimersByTimeAsync(PATIENCE * 5);
    expect((await answers).map((answer) => answer.state)).toEqual(Array(8).fill('ok'));
  });
});

describe('without a module', () => {
  it('there is no answer and no error when the browser has no worker', async () => {
    // jsdom has none, so this is the client as the app has it.
    expect(typeof Worker).toBe('undefined');
    const client = createClient();
    expect(await client.criticalPath(PATH)).toEqual({
      state: 'unavailable',
      reason: 'This browser did not start the worker.',
    });
    expect(await client.holdEvents().since(null)).toMatchObject({ state: 'unavailable' });
  });

  it('everything that waits is told when the worker does not start', async () => {
    const silent: WorkerLike = {
      onmessage: null,
      onerror: null,
      onmessageerror: null,
      terminate() {},
      postMessage() {},
    };
    const client = createClient({ connect: () => silent });
    const answers = Promise.all([
      client.criticalPath(PATH),
      client.blast({ edges: [], changed: [] }),
    ]);
    silent.onerror?.(new Event('error') as ErrorEvent);
    const failed = { state: 'unavailable', reason: 'The worker could not be started.' };
    expect(await answers).toEqual([failed, failed]);
  });

  it('a load that failed is tried again, and a module that is not needed is never loaded', async () => {
    const loaded: string[] = [];
    let broken = true;
    const { worker } = localWorker(async (url) => {
      loaded.push(url);
      if (broken) throw new Error('The module could not be loaded: HTTP 404.');
      return fromDisk(url);
    });
    const client = createClient({ connect: () => worker });
    expect(await client.criticalPath(PATH)).toEqual({
      state: 'unavailable',
      reason: 'The module could not be loaded: HTTP 404.',
    });
    broken = false;
    expect(await client.criticalPath(PATH)).toMatchObject({ state: 'ok' });
    await client.criticalPath(PATH);
    expect(loaded).toEqual([moduleAddress('analyze'), moduleAddress('analyze')]);
  });

  it('an input that is no JSON is refused', async () => {
    const circle: Array<{ task_key: string; predecessors: never[]; minutes: number }> = [];
    circle.push(circle as never);
    expect(await localClient().client.criticalPath(circle)).toMatchObject({ state: 'refused' });
  });
});

it('the addresses lead to files that are there', () => {
  for (const name of ['fit', 'analyze'] as const) {
    const url = moduleAddress(name);
    expect(url).toMatch(/^\/wasm\/veta_\w+\.wasm\?v=[0-9a-f]{12}$/);
    expect(existsSync(join(process.cwd(), 'public', url.split('?')[0]!))).toBe(true);
  }
});
