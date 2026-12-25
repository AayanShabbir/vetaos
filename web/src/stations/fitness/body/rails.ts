import type { RegionId } from '../fit/regions';

/** Where a region is seen best. */
export type Side = 'front' | 'back';

/** The names beside the body, from head to foot, so that the lines to them do not cross. */
export const RAILS: Record<Side, readonly RegionId[]> = {
  front: [
    'neck',
    'chest_upper',
    'delt_front',
    'delt_side',
    'chest_lower',
    'biceps',
    'obliques',
    'abs_upper',
    'abs_lower',
    'forearms',
    'adductors',
    'quads',
    'tibialis',
  ],
  back: [
    'traps_upper',
    'delt_rear',
    'rhomboids',
    'traps_mid',
    'triceps',
    'lats',
    'erector_lower',
    'glute_med',
    'glute_max',
    'hamstrings',
    'calves',
  ],
};

/** Half the width of the body where a region is met, in percent of the stage's height: the line from a rail ends here. */
export const REACH: Record<RegionId, number> = {
  neck: 3,
  traps_upper: 5,
  chest_upper: 8,
  delt_rear: 13,
  delt_front: 13,
  delt_side: 14,
  chest_lower: 8,
  rhomboids: 6,
  traps_mid: 4,
  triceps: 14,
  biceps: 14,
  obliques: 7,
  lats: 8,
  abs_upper: 4,
  abs_lower: 4,
  erector_lower: 4,
  forearms: 15,
  glute_med: 7,
  glute_max: 6,
  adductors: 3,
  quads: 7,
  hamstrings: 6,
  calves: 6,
  tibialis: 5,
};

/** The middle of each region on a standing body, in percent from the top of the head to the floor. */
export const LEVEL: Record<RegionId, number> = {
  neck: 16,
  traps_upper: 19,
  chest_upper: 20,
  delt_rear: 21,
  delt_front: 22,
  delt_side: 23,
  chest_lower: 25,
  rhomboids: 25,
  traps_mid: 27,
  triceps: 30,
  biceps: 31,
  obliques: 32,
  lats: 32,
  abs_upper: 33,
  abs_lower: 40,
  erector_lower: 40,
  forearms: 41,
  glute_med: 44,
  glute_max: 49,
  adductors: 56,
  quads: 59,
  hamstrings: 62,
  calves: 79,
  tibialis: 83,
};
