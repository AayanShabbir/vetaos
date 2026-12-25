import { binLanes } from '../../components/deck/waterfallBins';
import { createClient } from '../../wasm';
import type { Ask } from '../../wasm/engine';
import { localClient, localWorker, valueOf } from '../../wasm/__tests__/local';
import { measure, toGraphic, type Report } from './measure';
import { MANY, manyEvents } from './samples';

it('every event of the module is in the cells of the chart', async () => {
  const held = localClient().client.holdEvents();
  await held.add(manyEvents());
  const answer = await valueOf(held.waterfall({ width: 240 }));
  const { lanes, from, to, step } = toGraphic(answer)!;
  const bins = binLanes(lanes, from, to, step, 240);
  expect(bins.slots).toBe(answer.lanes[0]!.heat.length);
  // One step for each cell, so the highest reading of a cell is its only one.
  expect(bins.steps).toBe(1);
  const drawn = bins.lanes
    .flatMap((lane) => [...lane.high])
    .filter((count) => !Number.isNaN(count));
  expect(drawn.reduce((sum, count) => sum + count, 0)).toBe(MANY);
  expect(bins.lanes.map((lane) => [...lane.high].map((n) => (Number.isNaN(n) ? null : n)))).toEqual(
    answer.lanes.map((lane) => lane.heat),
  );
});

it('no step is lost or made by rounding, whatever its length', () => {
  const heat = (columns: number) => Array.from({ length: columns }, (_, i) => i + 1);
  for (let span = 1000; span < 12_000_000; span = Math.floor(span * 1.9) + 1) {
    for (let columns = 1; columns <= 400; columns += 13) {
      const lane = {
        run_id: 'a',
        heat: heat(columns),
        bad: [],
        first_bin: 0,
        last_bin: columns - 1,
      };
      const answer = {
        from: '2026-12-24T09:00:00.123456Z',
        to: null,
        bin_ms: span / columns,
        max: columns,
        lanes: [lane],
        not_drawn: 0,
      };
      const { lanes, from, to, step } = toGraphic(answer)!;
      expect(
        [...binLanes(lanes, from, to, step, 1000).lanes[0]!.high],
        `${span} ms in ${columns}`,
      ).toEqual(lane.heat);
    }
  }
});

describe('the clock of the page', () => {
  const ports: MessagePort[] = [];
  const Real = MessageChannel;
  beforeEach(() => {
    ports.length = 0;
    vi.stubGlobal(
      'MessageChannel',
      class extends Real {
        constructor() {
          super();
          vi.spyOn(this.port1, 'close');
          ports.push(this.port1);
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('ends when one of the many events is never answered and the page goes', async () => {
    const { worker } = localWorker();
    const post = worker.postMessage.bind(worker);
    let many = 0;
    // The second list is the one with 100,000 events.
    worker.postMessage = (ask: Ask) =>
      void ((ask.call === 'add' && ask.list === 2 && (many += 1) === 50) || post(ask));
    const maths = createClient({ connect: () => worker });
    let here = true;
    let last: Report | null = null;
    const work = measure(
      maths,
      'full',
      (report) => (last = report),
      () => here,
    );
    await vi.waitFor(() => expect(many).toBe(MANY / 500), 20_000);
    here = false;
    maths.stop();
    await work;
    expect(last!.finished).toBe(false);
    for (const port of ports) expect(port.close).toHaveBeenCalled();
  }, 30_000);

  it('ends also when the sending throws', async () => {
    const { client } = localClient();
    const holdEvents = () => {
      const held = client.holdEvents();
      const add: typeof held.add = (events) => {
        if (events.length < MANY) return held.add(events);
        throw new Error('broken');
      };
      return { ...held, add };
    };
    await expect(
      measure(
        { ...client, holdEvents },
        'full',
        () => {},
        () => true,
      ),
    ).rejects.toThrow('broken');
    for (const port of ports) expect(port.close).toHaveBeenCalled();
  }, 30_000);
});
