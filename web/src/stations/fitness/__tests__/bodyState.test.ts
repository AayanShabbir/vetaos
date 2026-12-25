import { describe, expect, it } from 'vitest';
import { bodyStateFrom, usualStrain } from '../fit/bodyState';
import { DAY, Ledger } from '../fit/fit';
import { REGIONS } from '../fit/regions';
import { SAMPLE_AT, SAMPLE_LOG } from '../fit/sampleLog';
import { EMPTY_LOG } from '../fit/typedLog';

const NOW = Date.parse('2027-03-04T05:06:07.000Z');
const END = Date.parse(SAMPLE_AT);
const ledger = new Ledger(SAMPLE_LOG);
const day = ledger.day(SAMPLE_AT);

describe('the load model as the body hologram reads it', () => {
  it('passes the numbers of every region and of the whole body on as they are', () => {
    const state = bodyStateFrom(day, ledger, { state: 'sample', asOf: SAMPLE_AT }, NOW);
    expect(Object.keys(state.regions).sort()).toEqual([...REGIONS].sort());
    for (const id of REGIONS) {
      expect(state.regions[id].strain).toBe(day.regions[id].strain);
      expect(state.regions[id].recovery).toBe(day.regions[id].recovery);
    }
    expect(state.overall).toMatchObject({ recovered: day.overall.recovery, strain: day.overall.strain });
    expect(state.estimate).toBe(true);
  });

  it("keeps a sample's ages, and never moves the time of the owner's own sets", () => {
    const trained = Date.parse(day.regions.quads.last_trained!);
    const at = (state: 'sample' | 'live') =>
      Date.parse(bodyStateFrom(day, ledger, { state, asOf: SAMPLE_AT }, NOW).regions.quads.lastTrained!);
    expect(NOW - at('sample')).toBe(END - trained);
    expect(at('live')).toBe(trained);
  });

  it('says null, never 0, for what is not known', () => {
    const empty = new Ledger(EMPTY_LOG);
    const state = bodyStateFrom(empty.day(SAMPLE_AT), empty, { state: 'unknown', asOf: null }, NOW);
    for (const id of REGIONS) {
      expect(state.regions[id]).toEqual({ strain: null, recovery: null, lastTrained: null });
    }
    expect(state.overall).toEqual({ recovered: null, strain: null, usual: null });
  });

  it('names a usual strain only with enough weeks behind it', () => {
    const [low, high] = usualStrain(ledger, END)!;
    expect(low).toBeLessThanOrEqual(high);
    const from = END - 28 * DAY;
    const short = new Ledger({ ...SAMPLE_LOG, sets: SAMPLE_LOG.sets.filter((set) => Date.parse(set.time) > from) });
    expect(usualStrain(short, END)).toBeNull();
  });
});
