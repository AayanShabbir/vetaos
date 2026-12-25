/** The 24 regions of rust/veta-fit, in its order. */
export const REGION_NAMES = {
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
  erector_lower: 'Lower erectors',
  abs_upper: 'Upper abs',
  abs_lower: 'Lower abs',
  obliques: 'Obliques',
  glute_max: 'Glute max',
  glute_med: 'Glute med',
  quads: 'Quads',
  hamstrings: 'Hamstrings',
  adductors: 'Adductors',
  calves: 'Calves',
  tibialis: 'Tibialis',
} as const;

export type RegionId = keyof typeof REGION_NAMES;
export const REGIONS = Object.keys(REGION_NAMES) as RegionId[];

const LARGE: readonly RegionId[] = ['glute_max', 'quads', 'hamstrings', 'lats', 'erector_lower'];
const MEDIUM: readonly RegionId[] = [
  'chest_upper',
  'chest_lower',
  'traps_upper',
  'traps_mid',
  'triceps',
  'adductors',
  'glute_med',
];

/** Hours until an easy set is no longer felt, by muscle size. */
export const hoursOf = (region: RegionId): number =>
  LARGE.includes(region) ? 80 : MEDIUM.includes(region) ? 64 : 48;

/** One value for each region. */
export const forRegions = <T>(make: (region: RegionId) => T) =>
  Object.fromEntries(REGIONS.map((region) => [region, make(region)])) as Record<RegionId, T>;
