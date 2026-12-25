import type { BodyState, Source } from '../../../body/bodyTypes';
import { DAY, type Day, type Ledger } from './fit';
import { forRegions } from './regions';

const WEEKS_BACK = 12;
const FEWEST_WEEKS = 4;

/** Strain in the middle half of the last weeks before this one: what is usual for this body. Null with too few. */
export function usualStrain(ledger: Ledger, end: number): [number, number] | null {
  const past = Array.from({ length: WEEKS_BACK }, (_, i) => ledger.strain(null, end - (i + 1) * 7 * DAY))
    .filter((value) => typeof value === 'number')
    .sort((a, b) => a - b);
  if (past.length < FEWEST_WEEKS) return null;
  const at = (part: number) => past[Math.round((past.length - 1) * part)]!;
  return [at(0.25), at(0.75)];
}

/**
 * The load model's day as the body hologram reads it. Nothing is worked out here a second time, so the picture and
 * the numbers beside it cannot differ. `now`: the hologram counts ages from this clock, and a sample stands still at
 * its own moment, so its times are moved by the same distance.
 */
export function bodyStateFrom(day: Day, ledger: Ledger, source: Source, now: number): BodyState {
  const end = Date.parse(day.at);
  const shift = source.state === 'sample' ? now - end : 0;
  return {
    source,
    estimate: true,
    regions: forRegions((id) => {
      const { strain, recovery, last_trained } = day.regions[id];
      return {
        strain,
        recovery,
        lastTrained: last_trained && new Date(Date.parse(last_trained) + shift).toISOString(),
      };
    }),
    overall: {
      recovered: day.overall.recovery,
      strain: day.overall.strain,
      usual: usualStrain(ledger, end),
    },
  };
}
