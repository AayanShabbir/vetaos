import { REGION_IDS, unknownBody, type BodyState, type RegionId, type RegionState } from './bodyTypes';

/** Invented numbers for the lab page. Everything made here says SAMPLE. */
const HOUR = 3_600_000;

const LOADS: Record<RegionId, readonly [strain: number, recovery: number, hours: number]> = {
  neck: [0.12, 0.92, 120],
  traps_upper: [0.38, 0.7, 40],
  traps_mid: [0.55, 0.52, 40],
  rhomboids: [0.6, 0.48, 40],
  delt_front: [0.82, 0.3, 18],
  delt_side: [0.66, 0.42, 18],
  delt_rear: [0.42, 0.66, 40],
  chest_upper: [0.78, 0.34, 18],
  chest_lower: [0.93, 0.22, 18],
  biceps: [0.3, 0.74, 40],
  triceps: [0.86, 0.28, 18],
  forearms: [0.22, 0.84, 40],
  lats: [0.7, 0.4, 40],
  erector_lower: [0.34, 0.72, 64],
  abs_upper: [0.18, 0.88, 88],
  abs_lower: [0.14, 0.9, 88],
  obliques: [0.1, 0.94, 88],
  glute_max: [0.46, 0.6, 64],
  glute_med: [0.28, 0.76, 64],
  quads: [0.58, 0.5, 64],
  hamstrings: [0.36, 0.7, 64],
  adductors: [0.24, 0.8, 64],
  calves: [0.16, 0.9, 64],
  tibialis: [0.06, 0.96, 160],
};

const regions = (make: (id: RegionId) => RegionState) =>
  Object.fromEntries(REGION_IDS.map((id) => [id, make(id)])) as Record<RegionId, RegionState>;

export type SampleKind = 'push' | 'legs' | 'rested' | 'partial' | 'unknown' | 'injured';

export function sampleBody(kind: SampleKind, now: number): BodyState {
  const at = (hours: number) => new Date(now - hours * HOUR).toISOString();
  const none: RegionState = { strain: null, recovery: null, lastTrained: null };
  const base: BodyState = {
    source: { state: 'sample', asOf: at(0), reason: 'Invented numbers for this lab page' },
    estimate: true,
    regions: regions((id) => {
      const [strain, recovery, hours] = LOADS[id];
      return { strain, recovery, lastTrained: at(hours) };
    }),
    heart: { bpm: 58, at: at(0.01) },
    overall: { recovered: 0.61, strain: 0.54, usual: [0.38, 0.62] },
  };
  if (kind === 'rested') {
    return {
      ...base,
      regions: regions((id) => ({
        strain: LOADS[id][0] * 0.14,
        recovery: 0.9 + LOADS[id][1] * 0.08,
        lastTrained: at(96),
      })),
      overall: { recovered: 0.94, strain: 0.08, usual: [0.38, 0.62] },
    };
  }
  if (kind === 'legs') {
    const legs: Partial<Record<RegionId, number>> = {
      quads: 0.95,
      glute_max: 0.84,
      hamstrings: 0.72,
      adductors: 0.62,
      calves: 0.5,
      glute_med: 0.56,
      erector_lower: 0.5,
      tibialis: 0.24,
    };
    return {
      ...base,
      regions: regions((id) => {
        const strain = legs[id] ?? LOADS[id][0] * 0.35;
        return { strain, recovery: 1 - strain * 0.8, lastTrained: at(legs[id] ? 9 : 72) };
      }),
      overall: { recovered: 0.42, strain: 0.76, usual: [0.38, 0.62] },
    };
  }
  if (kind === 'partial') {
    const lost = new Set<RegionId>(['chest_lower', 'chest_upper', 'quads', 'lats', 'forearms', 'calves']);
    return { ...base, regions: regions((id) => (lost.has(id) ? none : base.regions[id])), heart: undefined };
  }
  if (kind === 'unknown') return unknownBody('No training record was read');
  if (kind === 'injured') {
    return {
      ...base,
      regions: {
        ...base.regions,
        hamstrings: { ...base.regions.hamstrings, injured: true },
        delt_front: { ...base.regions.delt_front, injured: true },
      },
    };
  }
  return base;
}
