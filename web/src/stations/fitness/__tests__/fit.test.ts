import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { groupSets, regionFacts } from '../fit/facts';
import { DAY, Ledger, preview, type FitLog, type FitSet } from '../fit/fit';
import { LIFTS } from '../fit/lifts';
import { hoursOf, REGIONS } from '../fit/regions';
import { SAMPLE_AT, SAMPLE_LOG } from '../fit/sampleLog';
import { EMPTY_LOG, readTypedLog, saveTypedLog, sayWeight, toGrams } from '../fit/typedLog';

const AT = '2026-03-30T18:00:00Z';
const ago = (days: number) => new Date(Date.parse(AT) - days * DAY).toISOString();
const set = (part: Partial<FitSet> = {}): FitSet => ({
  exercise: 'back_squat',
  weight_g: 100_000,
  reps: 10,
  effort: 7,
  time: ago(1),
  ...part,
});
const log = (sets: FitSet[], body: number | null = null): FitLog => ({ sets, body_weight_g: body, injuries: {} });

/** The worked example in rust/veta-fit/README.md. */
const EXAMPLE = log([
  ...[30, 22, 15, 8, 4].flatMap((days) => [set({ time: ago(days) }), set({ time: ago(days) })]),
  set({ reps: 8, effort: 10 }),
]);

describe('the load model', () => {
  it('has the lift table of the Rust crate, row for row', () => {
    const rust = readFileSync(join(process.cwd(), '../rust/veta-fit/src/lifts.rs'), 'utf8');
    const snake = (name: string) => name.replace(/(?<!^)([A-Z])/g, '_$1').toLowerCase();
    // In the crate a region is written ChestLower; its id is made from that.
    const rows = [...rust.matchAll(/^\s*lift\("(\w+)", (\d+), "\w+", &\[([^\]]*)\]\)(\.sled\(\))?,/gm)].map((row) => ({
      id: row[1],
      body: Number(row[2]),
      counts: row[4] ? 70 : 100,
      shares: [...row[3]!.matchAll(/\((\w+), (\d+)\)/g)].map((share) => [snake(share[1]!), Number(share[2])]),
    }));
    expect(rows).toHaveLength(80);
    expect(LIFTS.map(({ id, body, counts, shares }) => ({ id, body, counts, shares }))).toEqual(rows);
    for (const lift of LIFTS) expect(lift.shares.reduce((sum, share) => sum + share[1], 0), lift.id).toBe(100);
  });

  it('gives the numbers of the worked example', () => {
    const quads = new Ledger(EXAMPLE).day(AT).regions.quads;
    expect(quads.load_7d).toBeCloseTo(1260, 6);
    expect(quads.load_28d_weekly).toBeCloseTo(990, 6);
    expect(quads.strain).toBeCloseTo(0.636, 3);
    expect(quads.recovery).toBeCloseTo(0.727, 3);
    expect(quads.reason).toBeNull();
  });

  it('fades over 48 to 96 hours by muscle size and effort', () => {
    const hours = REGIONS.map(hoursOf);
    expect(Math.min(...hours)).toBe(48);
    expect(Math.max(...hours) * 1.2).toBe(96);
  });

  it('says why a value is missing, and never puts 0 there', () => {
    const young = new Ledger(log([set({ time: ago(3) })])).day(AT).regions.quads;
    expect([young.load_7d, young.strain, young.recovery, young.reason]).toEqual([null, null, null, 'short_history']);
    const pullUps = [30, 1].map((days) => set({ exercise: 'pull_up', weight_g: 0, time: ago(days) }));
    expect(new Ledger(log(pullUps)).day(AT).regions.lats).toMatchObject({ recovery: null, reason: 'no_body_weight' });
    expect(new Ledger(log(pullUps, 70_000)).day(AT).regions.lats).toMatchObject({ reason: null, strain: 1 });
    expect(new Ledger(EMPTY_LOG).day(AT).overall.recovery).toBeNull();
  });

  it('previews a plan without changing the log', () => {
    const before = JSON.stringify(EXAMPLE);
    const change = preview(EXAMPLE, [set({ time: AT })])!.regions;
    expect(change.quads.added).toBeCloseTo(450, 6);
    expect(change.quads.recovery_after!).toBeLessThan(change.quads.recovery_before!);
    expect(change.neck.added).toBe(0);
    expect(JSON.stringify(EXAMPLE)).toBe(before);
  });

  it('has the same sum by lift as the model has for the region', () => {
    const ledger = new Ledger(SAMPLE_LOG);
    const day = ledger.day(SAMPLE_AT);
    for (const region of REGIONS) {
      const facts = regionFacts(ledger, region, Date.parse(SAMPLE_AT));
      expect(facts.lifts.reduce((sum, lift) => sum + lift.week, 0), region).toBeCloseTo(day.regions[region].load_7d!, 6);
      expect(1 - facts.felt.reduce((sum, item) => sum + item.felt, 0), region).toBeLessThanOrEqual(
        day.regions[region].recovery! + 1e-9,
      );
    }
  });
});

describe('the typed log', () => {
  beforeEach(() => localStorage.clear());

  it('comes back as it was saved, in the JSON shape of the crate', () => {
    const saved = log([set(), set({ effort: null })], 71_000);
    expect(saveTypedLog(saved)).toBeNull();
    expect(readTypedLog()).toEqual({ log: saved, problem: null });
    expect(JSON.parse(localStorage.getItem('vetaos.fitness.log')!)).toEqual(saved);
  });

  it('leaves out what cannot be read and says so', () => {
    localStorage.setItem('vetaos.fitness.log', JSON.stringify({ sets: [set(), { exercise: 'x' }, set({ reps: 0 })] }));
    expect(readTypedLog().log.sets).toEqual([set()]);
    expect(readTypedLog().problem).toMatch(/^2 saved sets could not be read/);
    localStorage.setItem('vetaos.fitness.log', '{');
    expect(readTypedLog()).toEqual({ log: EMPTY_LOG, problem: 'The saved sets could not be read.' });
  });

  it('keeps grams and says kilograms or pounds', () => {
    expect(toGrams(82.5, 'kg')).toBe(82_500);
    expect(sayWeight(toGrams(185, 'lb'), 'lb')).toBe('185 lb');
  });

  it('puts the sets of one lift and session on one line', () => {
    const groups = groupSets([set({ reps: 8 }), set({ reps: 7 }), set({ time: ago(0) })]);
    expect(groups.map((group) => [group.reps, group.at])).toEqual([[[10], [2]], [[8, 7], [0, 1]]]);
  });
});
