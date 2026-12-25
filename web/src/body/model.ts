export const names = {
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

export type RegionId = keyof typeof names;
export const regions = Object.keys(names) as RegionId[];
export type Source = {
  state: 'live' | 'stale' | 'sample' | 'unknown';
  asOf: string | null;
  reason?: string;
};
export type BodyState = {
  source: Source;
  estimate: true;
  regions: Record<
    RegionId,
    {
      strain: number | null;
      recovery: number | null;
      lastTrained: string | null;
      injured?: boolean;
    }
  >;
  heart?: { bpm: number; at: string };
  overall: { recovered: number | null; strain: number | null; usual: [number, number] | null };
};

export const percent = (n: number | null) => (n == null ? 'Unknown' : Math.round(n * 100) + '%');
export const emptyBody: BodyState = {
  source: { state: 'unknown', asOf: null },
  estimate: true,
  regions: Object.fromEntries(
    regions.map((id) => [id, { strain: null, recovery: null, lastTrained: null }]),
  ) as BodyState['regions'],
  overall: { recovered: null, strain: null, usual: null },
};

export const views = { Front: 0, Side: 90, Back: 180 };
export type View = keyof typeof views;
export function viewOf(id: RegionId): View {
  if (id === 'delt_side' || id === 'obliques') return 'Side';
  return [
    'traps_upper',
    'traps_mid',
    'rhomboids',
    'delt_rear',
    'triceps',
    'lats',
    'erector_lower',
    'glute_max',
    'glute_med',
    'hamstrings',
    'calves',
  ].includes(id)
    ? 'Back'
    : 'Front';
}
