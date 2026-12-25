/** What the body hologram reads. It never calls a service: the screen that shows it passes this in. */
export const REGION_IDS = [
  'neck',
  'traps_upper',
  'traps_mid',
  'rhomboids',
  'delt_front',
  'delt_side',
  'delt_rear',
  'chest_upper',
  'chest_lower',
  'biceps',
  'triceps',
  'forearms',
  'lats',
  'erector_lower',
  'abs_upper',
  'abs_lower',
  'obliques',
  'glute_max',
  'glute_med',
  'quads',
  'hamstrings',
  'adductors',
  'calves',
  'tibialis',
] as const;

export type RegionId = (typeof REGION_IDS)[number];
/** For names that come from outside, like the address bar. */
export const isRegion = (name: unknown): name is RegionId => REGION_IDS.includes(name as RegionId);

export type BodyView = 'front' | 'side' | 'back';

export type Source = { state: 'live' | 'stale' | 'sample' | 'unknown'; asOf: string | null; reason?: string };

export type RegionState = {
  /** 0..1, or null when it is not known. Null is never shown as 0. */
  strain: number | null;
  recovery: number | null;
  lastTrained: string | null;
  injured?: boolean;
};

export type BodyState = {
  source: Source;
  estimate: true;
  regions: Record<RegionId, RegionState>;
  heart?: { bpm: number; at: string };
  overall: { recovered: number | null; strain: number | null; usual: [number, number] | null };
};

export const REGION_NAMES: Record<RegionId, string> = {
  neck: 'Neck',
  traps_upper: 'Upper traps',
  traps_mid: 'Middle traps',
  rhomboids: 'Rhomboids',
  delt_front: 'Front delts',
  delt_side: 'Side delts',
  delt_rear: 'Rear delts',
  chest_upper: 'Upper chest',
  chest_lower: 'Lower chest',
  biceps: 'Biceps',
  triceps: 'Triceps',
  forearms: 'Forearms',
  lats: 'Lats',
  erector_lower: 'Lower back',
  abs_upper: 'Upper abs',
  abs_lower: 'Lower abs',
  obliques: 'Obliques',
  glute_max: 'Glutes',
  glute_med: 'Side glutes',
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  adductors: 'Inner thighs',
  calves: 'Calves',
  tibialis: 'Shins',
};

/** What to pass while no training record can be read. */
export function unknownBody(reason: string): BodyState {
  const none: RegionState = { strain: null, recovery: null, lastTrained: null };
  return {
    source: { state: 'unknown', asOf: null, reason },
    estimate: true,
    regions: Object.fromEntries(REGION_IDS.map((id) => [id, none])) as BodyState['regions'],
    overall: { recovered: null, strain: null, usual: null },
  };
}
