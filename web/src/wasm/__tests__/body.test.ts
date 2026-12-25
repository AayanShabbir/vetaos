import { REGION_IDS, type RegionId, type Source } from '../../body/bodyTypes';
import { SAMPLE_AT, SAMPLE_LOG } from '../../stations/fitness/fit/sampleLog';
import { FIT_REASONS, toBodyState, toFitLog } from '../adapters';
import type { FitLog, FitSet, FitWeek } from '../types';
import { localClient, valueOf } from './local';

/** What is read here of the copy of the maths in the Fitness screen. Named here, because that copy will go. */
interface Row {
  set: FitSet;
}
interface Ledger {
  recovery: (region: RegionId, end: number) => unknown;
  window: (end: number, length: number) => Row[];
}
interface Script {
  Ledger: new (log: FitLog) => Ledger;
  day: (log: FitLog, at: string) => unknown;
  history: (log: FitLog, at: string, weeks: number) => FitWeek[];
  loadOf: (row: Row, region: RegionId) => unknown;
  preview: (log: FitLog, plan: readonly FitSet[]) => unknown;
}
interface Facts {
  regionFacts: (
    ledger: Ledger,
    region: RegionId,
    end: number,
  ) => {
    sets: number;
    setsUsual: number | null;
    lifts: Array<{ id: string; week: number; usual: number | null }>;
    best: { weeks: Array<number | null> } | null;
    clearAt: number | null;
    felt: Array<{ row: Row; size: number; hours: number; age: number; felt: number }>;
  };
}
const found = import.meta.glob('../../stations/fitness/fit/{fit,facts}.ts');
const load = async <T>(name: string) =>
  (await found[`../../stations/fitness/fit/${name}.ts`]?.()) as Partial<T> | undefined;
const script = (await load<Script>('fit')) as Script | undefined;
const facts = (await load<Facts>('facts')) as Facts | undefined;
// Once the screen asks the module, there is nothing left to compare with.
const hasScript = ['Ledger', 'day', 'history', 'loadOf', 'preview'].every(
  (name) => name in (script ?? {}),
);
const hasFacts = hasScript && facts?.regionFacts?.length === 3;

const DAY = 86_400_000;
const AT = '2026-03-30T18:00:00Z';
const LIVE: Source = { state: 'live', asOf: AT };
const ago = (days: number) => new Date(Date.parse(AT) - days * DAY).toISOString();
const set = (part: Partial<FitSet> = {}): FitSet => ({
  exercise: 'back_squat',
  weight_g: 100_000,
  reps: 10,
  effort: 7,
  time: ago(1),
  ...part,
});
const log = (sets: FitSet[], more: Partial<FitLog> = {}): FitLog => ({
  sets,
  body_weight_g: null,
  injuries: {},
  ...more,
});

/** The worked example in rust/veta-fit/README.md. */
const EXAMPLE = log([
  ...[30, 22, 15, 8, 4].flatMap((days) => [set({ time: ago(days) }), set({ time: ago(days) })]),
  set({ reps: 8, effort: 10 }),
]);

const { client } = localClient();

/** Equal but for the last digits: Rust and the browser add in a different order. */
function expectClose(got: unknown, want: unknown, path = ''): void {
  if (typeof want === 'number') expect(got, path).toBeCloseTo(want, 6);
  else if (want && typeof want === 'object') {
    expect(Object.keys(got as object).sort(), path).toEqual(Object.keys(want).sort());
    for (const [key, item] of Object.entries(want))
      expectClose((got as Record<string, unknown>)[key], item, `${path}.${key}`);
  } else if (typeof want === 'string' && Number.isFinite(Date.parse(want)))
    expect(Date.parse(got as string), path).toBe(Date.parse(want));
  else expect(got, path).toEqual(want);
}

describe('the body', () => {
  it('has the numbers of the worked example', async () => {
    const { quads } = (await valueOf(client.bodyDay(EXAMPLE, AT))).regions;
    expect(quads.load_7d).toBeCloseTo(1260, 6);
    expect(quads.load_28d_weekly).toBeCloseTo(990, 6);
    expect(quads.strain).toBeCloseTo(0.636, 3);
    expect(quads.recovery).toBeCloseTo(0.727, 3);
  });

  it.runIf(hasScript)(
    'agrees with the script of the Fitness screen on its sample log',
    async () => {
      const { day, history, preview } = script!;
      // The sleds are left out: see the next test.
      const same = {
        ...SAMPLE_LOG,
        sets: SAMPLE_LOG.sets.filter((item) => item.exercise !== 'leg_press'),
      };
      expect(same.sets.length).toBeGreaterThan(1000);
      const plan = [
        set({ time: SAMPLE_AT }),
        set({ exercise: 'pull_up', weight_g: 0, time: SAMPLE_AT }),
      ];
      expectClose(await valueOf(client.bodyDay(same, SAMPLE_AT)), day(same, SAMPLE_AT));
      expectClose(
        await valueOf(client.bodyHistory(same, SAMPLE_AT, 12)),
        history(same, SAMPLE_AT, 12),
      );
      expectClose(await valueOf(client.bodyPreview(same, plan)), preview(same, plan));
    },
  );

  it.runIf(hasScript)('is the script in a sled and in a set without an effort', async () => {
    const { day } = script!;
    const press = log([30, 1].map((days) => set({ exercise: 'leg_press', time: ago(days) })));
    const open = log(EXAMPLE.sets.map((item) => ({ ...item, effort: null })));
    for (const given of [press, open])
      expectClose(await valueOf(client.bodyDay(given, AT)), day(given, AT));
    expect((await valueOf(client.bodyDay(press, AT))).regions.quads.load_7d).toBeCloseTo(
      100 * 0.7 * 10 * 0.6,
      6,
    );
    expect((await valueOf(client.bodyDay(open, AT))).regions.quads.effort_missing).toBe(true);
  });

  it.runIf(hasFacts)('has from close by what the script worked out for the screens', async () => {
    const end = Date.parse(SAMPLE_AT);
    const ledger = new script!.Ledger(SAMPLE_LOG);
    const orNull = (value: unknown) => (typeof value === 'number' ? value : null);
    for (const region of ['quads', 'lats', 'delt_side', 'neck'] as const) {
      const { detail, weeks, recent } = await valueOf(
        client.bodyOverview(SAMPLE_LOG, SAMPLE_AT, region),
      );
      const want = facts!.regionFacts(ledger, region, end);
      expect(detail.sets).toBe(want.sets);
      expectClose(detail.sets_usual, want.setsUsual);
      expectClose(
        detail.lifts,
        want.lifts.map(({ id, week, usual }) => ({ exercise: id, week, usual })),
      );
      expectClose(detail.best?.weeks_g, want.best?.weeks);
      expectClose(detail.clear_at && Date.parse(detail.clear_at), want.clearAt);
      expectClose(
        detail.felt.map(({ index, size, hours, age_hours, left }) => [
          SAMPLE_LOG.sets[index]!.time,
          size,
          hours,
          age_hours,
          left,
        ]),
        want.felt.map(({ row, size, hours, age, felt }) => [row.set.time, size, hours, age, felt]),
      );
      const curve = detail.curve.recovery.map((_, i) =>
        orNull(ledger.recovery(region, end - 28 * DAY + (i * DAY) / 6)),
      );
      expectClose(detail.curve.recovery, curve);
      for (const { to, load } of detail.days) {
        const rows = ledger.window(Date.parse(to), DAY);
        const sum = rows.reduce((all, row) => all + Number(script!.loadOf(row, region)), 0);
        expect(load, to).toBeCloseTo(sum, 6);
      }
      expectClose(
        weeks.map((week) => week.strain[region]),
        script!.history(SAMPLE_LOG, SAMPLE_AT, 12).map((week) => week.regions[region].strain),
      );
      expectClose(
        recent[region],
        Array.from({ length: 14 }, (_, i) => orNull(ledger.recovery(region, end - (13 - i) * DAY))),
      );
    }
  });

  it('gives the hologram its state', async () => {
    const hurt = { ...EXAMPLE, injuries: { quads: 2, neck: 0 } };
    const body = await client.bodyState(hurt, AT, LIVE);
    expect(Object.keys(body.regions).sort()).toEqual([...REGION_IDS].sort());
    expect(body.source).toEqual(LIVE);
    expect(body.regions.quads.injured).toBe(true);
    expect(body.regions.quads.recovery).toBeLessThanOrEqual(0.5);
    expect(Date.parse(body.regions.quads.lastTrained!)).toBe(Date.parse(ago(1)));
    // Never trained, but known: a real 0 and no date.
    expect(body.regions.neck).toEqual({ strain: 0, recovery: 1, lastTrained: null });
    expect(body.overall.strain).toBeCloseTo(0.636, 3);
    // No range for a usual day comes from the crate.
    expect(body.overall.usual).toBeNull();
  });

  it('has recovery and injury from the same log, whatever happens to the log on the way', async () => {
    const injuries: FitLog['injuries'] = { quads: 3 };
    const source: Source = { ...LIVE };
    const body = client.bodyState({ ...EXAMPLE, injuries }, AT, source);
    delete injuries.quads;
    source.state = 'stale';
    const { quads } = (await body).regions;
    expect(quads.recovery).toBeLessThanOrEqual(0.25);
    expect(quads.injured).toBe(true);
    expect((await body).source.state).toBe('live');
  });

  it('keeps unknown unknown and says why', async () => {
    const young = await client.bodyState(log([set({ time: ago(3) })]), AT, LIVE);
    expect(young.regions.quads).toEqual({
      strain: null,
      recovery: null,
      lastTrained: expect.any(String),
    });
    expect(young.overall).toEqual({ recovered: null, strain: null, usual: null });
    expect(young.source).toEqual({ ...LIVE, reason: FIT_REASONS.short_history });

    const pullUps = log(
      [30, 1].map((days) => set({ exercise: 'pull_up', weight_g: 0, time: ago(days) })),
    );
    const reading = await valueOf(client.bodyDay(pullUps, AT));
    expect(reading.regions.lats).toMatchObject({ recovery: null, reason: 'no_body_weight' });

    // The script leaves such a set out of the sum. The crate says that the sum is not known.
    const odd = log([...EXAMPLE.sets, set({ exercise: 'farmer_carry' })]);
    const overall = (await valueOf(client.bodyDay(odd, AT))).overall;
    expect(overall).toMatchObject({ load_7d: null, strain: null, reason: 'unknown_exercise' });
    expect((await client.bodyState(odd, AT, LIVE)).source.reason).toBe(
      FIT_REASONS.unknown_exercise,
    );

    const noWeight = await valueOf(
      client.bodyDay(log([set({ time: ago(30) }), set({ weight_g: null })]), AT),
    );
    expect(noWeight.regions.quads).toMatchObject({ strain: null, reason: 'no_weight' });
  });

  it('is unknown as a whole when there is no answer', () => {
    const body = toBodyState(
      { state: 'unavailable', reason: 'gone' },
      { injuries: { quads: 3 } },
      LIVE,
    );
    expect(body.source).toEqual({ state: 'unknown', asOf: null, reason: 'gone' });
    expect(
      Object.values(body.regions).every(
        (region) => region.strain === null && region.recovery === null,
      ),
    ).toBe(true);
  });

  it('has the crate refuse what it cannot use, in words', async () => {
    expect(await client.bodyDay(log([set(), set({ reps: 0 })]), AT)).toEqual({
      state: 'refused',
      reason: 'logged set 1 (from 0): reps must be 1 to 1000',
    });
    expect(await client.bodyPreview(EXAMPLE, [])).toEqual({
      state: 'refused',
      reason: 'the plan has no sets',
    });
    expect(await client.bodyHistory(EXAMPLE, AT, 0)).toMatchObject({ state: 'refused' });
    expect(await client.bodyDay(log([set({ time: 'yesterday' })]), AT)).toMatchObject({
      state: 'refused',
    });
  });
});

describe('a logged set', () => {
  it('has only the keys and the times that the crate takes', () => {
    const sets = [
      { ...set({ time: '2026-03-29T18:00' }), note: 'mine' },
      set({ time: '2026-03-29T18:00:00-04:00' }),
    ];
    const sent = toFitLog(log(sets, { body_weight_g: 72_600.4, injuries: { quads: 2, neck: 0 } }));
    expect(sent.sets[0]).toEqual(set({ time: new Date('2026-03-29T18:00').toISOString() }));
    expect(sent.sets[1]!.time).toBe('2026-03-29T18:00:00-04:00');
    expect(sent.body_weight_g).toBe(72_600);
    expect(sent.injuries).toEqual({ quads: 2 });
    expect(toFitLog(log([set({ weight_g: null, effort: null })])).sets[0]).toMatchObject({
      weight_g: null,
      effort: null,
    });
    expect(toFitLog(log([])).body_weight_g).toBeNull();
  });
});
