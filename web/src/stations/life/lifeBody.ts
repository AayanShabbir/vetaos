import type { BodyState, Source } from '../../body/bodyTypes';
import { bodyStateFrom } from '../fitness/fit/bodyState';
import { DAY, lastRow, Ledger, type FitLog } from '../fitness/fit/fit';
import { TIRED } from '../fitness/fit/facts';
import { liftName, shareOf } from '../fitness/fit/lifts';
import { REGION_NAMES, REGIONS, type RegionId } from '../fitness/fit/regions';
import { SAMPLE_AT, SAMPLE_LOG } from '../fitness/fit/sampleLog';
import { readTypedLog, typedSource } from '../fitness/fit/typedLog';

/** Under this the region is spared, not trained. Fitness calls the same regions tired. */
export const BODY_READY = TIRED * 100;
const HISTORY = 14;

export interface LifeBodyRegion {
  id: RegionId;
  label: string;
  /** Percent, or null when it is not known. */
  recovered: number | null;
  /** Load of the last week against twice a usual week, in percent. */
  strain: number | null;
  restDays: number | null;
  /** The last lift that loaded it. */
  last: string | null;
  /** Recovery on the last 14 days, oldest first. The last one is `recovered`. */
  history: readonly (number | null)[];
}

export interface LifeBodyModel {
  state: BodyState;
  source: Source;
  regions: readonly LifeBodyRegion[];
}

const percent = (value: number | string | null) => (typeof value === 'number' ? Math.round(value * 100) : null);

/** What the model says at one moment. The sample stands still, so it is worked out once for all visits. */
function modelAt(log: FitLog, at: string) {
  const end = Date.parse(at);
  const ledger = new Ledger(log);
  const day = ledger.day(at);
  const regions = REGIONS.map((id): LifeBodyRegion => {
    const { recovery, strain } = day.regions[id];
    const last = lastRow(ledger.rows, (row) => row.at <= end && Boolean(row.lift && shareOf(row.lift, id)));
    return {
      id,
      label: REGION_NAMES[id],
      recovered: percent(recovery),
      strain: percent(strain),
      restDays: last && Math.floor((end - last.at) / DAY),
      last: last && liftName(last.set.exercise),
      history: Array.from({ length: HISTORY }, (_, i) => {
        const when = end - (HISTORY - 1 - i) * DAY;
        return typeof ledger.strain(id, when) === 'number' ? percent(ledger.recovery(id, when)) : null;
      }),
    };
  });
  return { day, ledger, regions };
}
let sampleModel: ReturnType<typeof modelAt> | null = null;

/** The body on Life: the same log, model and rule as on Fitness. The owner's own sets, or the sample without any. */
export function readLifeBody(now: number): LifeBodyModel {
  const typed = readTypedLog();
  const own = typed.log.sets.length > 0;
  const { day, ledger, regions } = own
    ? modelAt(typed.log, new Date(now).toISOString())
    : (sampleModel ??= modelAt(SAMPLE_LOG, SAMPLE_AT));
  const source: Source = own ? typedSource(typed.log, typed.problem, now) : { state: 'sample', asOf: SAMPLE_AT };
  return { source, regions, state: bodyStateFrom(day, ledger, source, now) };
}

export interface BodyVerdict {
  /** All regions, large ones count for more. The model's own number, as on Fitness. */
  recovered: number | null;
  strain: number | null;
  read: number;
  spare: LifeBodyRegion | null;
  headline: string;
}

export function bodyVerdict({ regions, state }: Pick<LifeBodyModel, 'regions' | 'state'>): BodyVerdict {
  const read = regions.filter((region) => region.recovered !== null);
  const lowest = [...read].sort((a, b) => a.recovered! - b.recovered!)[0] ?? null;
  const spare = lowest && lowest.recovered! < BODY_READY ? lowest : null;
  return {
    recovered: percent(state.overall.recovered),
    strain: percent(state.overall.strain),
    read: read.length,
    spare,
    headline: !lowest
      ? 'Not known'
      : spare
        ? `Ready. Spare the ${spare.label.toLowerCase()}.`
        : 'Ready for a full session.',
  };
}
