import { REGION_IDS, REGION_NAMES, type RegionId } from '../../../body/bodyTypes';

/** The 24 regions of rust/veta-fit, in its order. The body hologram has their names, so every screen says the same. */
export { REGION_NAMES, type RegionId };
export const REGIONS: readonly RegionId[] = REGION_IDS;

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
