import type { RegionId } from './regions';

/**
 * The lift table of rust/veta-fit/src/lifts.rs: percent of the body weight that moves too, then the
 * percent each region carries. Every number is an estimate. A test reads the Rust file and compares.
 */
const TABLE: Record<string, readonly (readonly [id: string, body: number, shares: string])[]> = {
  'Chest': [
    ['bench_press', 0, 'chest_lower:40 chest_upper:20 triceps:25 delt_front:15'],
    ['incline_bench_press', 0, 'chest_upper:45 chest_lower:10 delt_front:25 triceps:20'],
    ['decline_bench_press', 0, 'chest_lower:60 chest_upper:5 triceps:25 delt_front:10'],
    ['close_grip_bench_press', 0, 'triceps:50 chest_lower:25 chest_upper:10 delt_front:15'],
    ['dumbbell_bench_press', 0, 'chest_lower:45 chest_upper:20 triceps:20 delt_front:15'],
    ['incline_dumbbell_press', 0, 'chest_upper:50 chest_lower:10 delt_front:25 triceps:15'],
    ['machine_chest_press', 0, 'chest_lower:45 chest_upper:20 triceps:20 delt_front:15'],
    ['dumbbell_fly', 0, 'chest_lower:60 chest_upper:25 delt_front:15'],
    ['cable_fly', 0, 'chest_lower:55 chest_upper:30 delt_front:15'],
    ['pec_deck', 0, 'chest_lower:60 chest_upper:30 delt_front:10'],
    ['push_up', 65, 'chest_lower:40 chest_upper:15 triceps:25 delt_front:15 abs_upper:5'],
    ['dip', 100, 'triceps:45 chest_lower:40 delt_front:15'],
  ],
  'Shoulders': [
    ['overhead_press', 0, 'delt_front:45 delt_side:15 triceps:25 traps_upper:10 chest_upper:5'],
    ['dumbbell_shoulder_press', 0, 'delt_front:45 delt_side:20 triceps:25 traps_upper:10'],
    ['arnold_press', 0, 'delt_front:50 delt_side:25 triceps:20 traps_upper:5'],
    ['push_press', 0, 'delt_front:35 delt_side:10 triceps:25 quads:20 glute_max:10'],
    ['lateral_raise', 0, 'delt_side:80 delt_front:10 traps_upper:10'],
    ['cable_lateral_raise', 0, 'delt_side:85 delt_front:5 traps_upper:10'],
    ['front_raise', 0, 'delt_front:80 delt_side:10 chest_upper:10'],
    ['rear_delt_fly', 0, 'delt_rear:65 rhomboids:20 traps_mid:15'],
    ['reverse_pec_deck', 0, 'delt_rear:70 rhomboids:15 traps_mid:15'],
    ['face_pull', 0, 'delt_rear:45 traps_mid:25 rhomboids:20 biceps:10'],
    ['upright_row', 0, 'delt_side:45 traps_upper:35 biceps:10 forearms:10'],
    ['barbell_shrug', 0, 'traps_upper:80 traps_mid:10 forearms:10'],
    ['dumbbell_shrug', 0, 'traps_upper:85 traps_mid:5 forearms:10'],
  ],
  'Back': [
    ['pull_up', 100, 'lats:50 biceps:20 rhomboids:10 traps_mid:10 forearms:10'],
    ['chin_up', 100, 'lats:45 biceps:30 rhomboids:10 traps_mid:5 forearms:10'],
    ['lat_pulldown', 0, 'lats:55 biceps:20 rhomboids:10 traps_mid:10 forearms:5'],
    ['straight_arm_pulldown', 0, 'lats:80 triceps:10 abs_upper:10'],
    ['barbell_row', 0, 'lats:35 rhomboids:15 traps_mid:15 delt_rear:10 biceps:10 erector_lower:15'],
    ['dumbbell_row', 0, 'lats:45 rhomboids:15 traps_mid:15 delt_rear:10 biceps:15'],
    ['seated_cable_row', 0, 'lats:40 rhomboids:20 traps_mid:15 delt_rear:10 biceps:15'],
    ['t_bar_row', 0, 'lats:40 rhomboids:15 traps_mid:20 delt_rear:10 biceps:10 erector_lower:5'],
    ['chest_supported_row', 0, 'lats:35 rhomboids:20 traps_mid:20 delt_rear:10 biceps:15'],
    ['inverted_row', 60, 'lats:35 rhomboids:20 traps_mid:15 delt_rear:10 biceps:15 abs_upper:5'],
    ['dumbbell_pullover', 0, 'lats:50 chest_lower:30 triceps:20'],
  ],
  'Arms': [
    ['barbell_curl', 0, 'biceps:80 forearms:20'],
    ['dumbbell_curl', 0, 'biceps:80 forearms:20'],
    ['incline_dumbbell_curl', 0, 'biceps:85 forearms:15'],
    ['hammer_curl', 0, 'biceps:60 forearms:40'],
    ['preacher_curl', 0, 'biceps:85 forearms:15'],
    ['cable_curl', 0, 'biceps:80 forearms:20'],
    ['reverse_curl', 0, 'forearms:65 biceps:35'],
    ['wrist_curl', 0, 'forearms:100'],
    ['triceps_pushdown', 0, 'triceps:95 abs_upper:5'],
    ['overhead_triceps_extension', 0, 'triceps:100'],
    ['skull_crusher', 0, 'triceps:100'],
    ['triceps_kickback', 0, 'triceps:90 delt_rear:10'],
  ],
  'Legs and hips': [
    ['back_squat', 0, 'quads:45 glute_max:25 adductors:15 hamstrings:5 erector_lower:10'],
    ['front_squat', 0, 'quads:55 glute_max:20 adductors:10 erector_lower:10 abs_upper:5'],
    ['goblet_squat', 0, 'quads:50 glute_max:25 adductors:15 abs_upper:5 forearms:5'],
    ['body_weight_squat', 70, 'quads:55 glute_max:30 adductors:15'],
    ['hack_squat', 0, 'quads:65 glute_max:25 adductors:10'],
    ['leg_press', 0, 'quads:60 glute_max:25 adductors:15'],
    ['leg_extension', 0, 'quads:100'],
    ['bulgarian_split_squat', 0, 'quads:40 glute_max:30 glute_med:15 adductors:10 hamstrings:5'],
    ['lunge', 0, 'quads:40 glute_max:30 glute_med:15 adductors:10 hamstrings:5'],
    ['step_up', 0, 'quads:45 glute_max:30 glute_med:15 hamstrings:5 calves:5'],
    ['deadlift', 0, 'glute_max:30 hamstrings:20 erector_lower:20 quads:10 traps_upper:5 traps_mid:5 lats:5 forearms:5'],
    ['sumo_deadlift', 0, 'glute_max:30 quads:20 adductors:20 hamstrings:10 erector_lower:10 traps_upper:5 forearms:5'],
    ['trap_bar_deadlift', 0, 'quads:30 glute_max:30 hamstrings:15 erector_lower:10 traps_upper:10 forearms:5'],
    ['romanian_deadlift', 0, 'hamstrings:45 glute_max:30 erector_lower:20 forearms:5'],
    ['good_morning', 0, 'hamstrings:45 erector_lower:30 glute_max:25'],
    ['kettlebell_swing', 0, 'glute_max:45 hamstrings:30 erector_lower:15 forearms:10'],
    ['hip_thrust', 0, 'glute_max:75 hamstrings:15 quads:10'],
    ['glute_kickback', 0, 'glute_max:85 hamstrings:15'],
    ['back_extension', 50, 'erector_lower:45 glute_max:30 hamstrings:25'],
    ['lying_leg_curl', 0, 'hamstrings:90 calves:10'],
    ['seated_leg_curl', 0, 'hamstrings:95 calves:5'],
    ['hip_adduction', 0, 'adductors:100'],
    ['hip_abduction', 0, 'glute_med:80 glute_max:20'],
    ['standing_calf_raise', 0, 'calves:100'],
    ['seated_calf_raise', 0, 'calves:100'],
    ['tibialis_raise', 0, 'tibialis:100'],
  ],
  'Middle and neck': [
    ['crunch', 30, 'abs_upper:80 abs_lower:20'],
    ['cable_crunch', 0, 'abs_upper:65 abs_lower:20 obliques:15'],
    ['hanging_leg_raise', 35, 'abs_lower:60 abs_upper:20 obliques:10 forearms:10'],
    ['russian_twist', 0, 'obliques:65 abs_upper:20 abs_lower:15'],
    ['neck_curl', 0, 'neck:100'],
    ['neck_extension', 0, 'neck:90 traps_upper:10'],
  ],};

export interface Lift {
  id: string;
  name: string;
  group: string;
  body: number;
  /** Percent of the logged weight that counts. Below 100 on a slope. */
  counts: number;
  shares: ReadonlyArray<readonly [RegionId, number]>;
}

const HYPHENS: Record<string, string> = {
  push_up: 'Push-up',
  pull_up: 'Pull-up',
  chin_up: 'Chin-up',
  step_up: 'Step-up',
  t_bar_row: 'T-bar row',
};

export function liftName(id: string): string {
  const words = HYPHENS[id] ?? id.replaceAll('_', ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A sled on rails at 45 degrees: about 70 percent of its weight pushes back. */
const SLEDS: readonly string[] = ['hack_squat', 'leg_press'];

export const LIFTS: readonly Lift[] = Object.entries(TABLE).flatMap(([group, rows]) =>
  rows.map(([id, body, shares]) => ({
    id,
    name: liftName(id),
    group,
    body,
    counts: SLEDS.includes(id) ? 70 : 100,
    shares: shares.split(' ').map((part) => {
      const [region, percent] = part.split(':');
      return [region as RegionId, Number(percent)] as const;
    }),
  })),
);

export const LIFT_GROUPS = Object.keys(TABLE);

const BY_ID = new Map(LIFTS.map((lift) => [lift.id, lift]));
export const findLift = (id: string) => BY_ID.get(id);

/** Percent of a lift that a region carries. */
export const shareOf = (lift: Lift, region: RegionId) =>
  lift.shares.find(([id]) => id === region)?.[1] ?? 0;

/** The lifts that a region carries at least a fifth of, the largest share first. */
export const liftsFor = (region: RegionId) =>
  LIFTS.filter((lift) => shareOf(lift, region) >= 20)
    .sort((a, b) => shareOf(b, region) - shareOf(a, region))
    .slice(0, 8);
