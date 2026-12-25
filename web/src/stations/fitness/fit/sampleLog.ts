import type { FitLog, FitSet } from './fit';

/** A made-up training log for this screen, in the shape of rust/veta-fit. Nobody lifted this. */
export const SAMPLE_AT = '2026-12-24T23:00:00Z';
const WEEKS = 26;
const DAY_MS = 86_400_000;

type Plan = readonly [exercise: string, sets: number, reps: number, kg: number, gainPerWeek: number, effort: number];

/** By weekday, Sunday is 0. Weights are those of the last week. */
const SESSIONS: Record<number, readonly Plan[]> = {
  1: [
    ['bench_press', 4, 8, 80, 0.7, 8],
    ['incline_dumbbell_press', 3, 10, 52, 0.4, 8],
    ['overhead_press', 3, 8, 46, 0.4, 8.5],
    ['lateral_raise', 3, 15, 18, 0.15, 7],
    ['triceps_pushdown', 3, 12, 32, 0.3, 7],
  ],
  2: [
    ['pull_up', 4, 8, 10, 0.5, 8.5],
    ['barbell_row', 3, 10, 70, 0.6, 8],
    ['face_pull', 3, 15, 24, 0.2, 6],
    ['barbell_curl', 3, 10, 34, 0.25, 8],
  ],
  3: [
    ['back_squat', 5, 6, 112, 1.2, 9],
    ['romanian_deadlift', 3, 8, 96, 0.9, 8],
    ['leg_press', 3, 12, 170, 1.6, 8],
    ['standing_calf_raise', 4, 12, 90, 0.6, 7],
    ['hanging_leg_raise', 3, 12, 0, 0, 7],
  ],
  5: [
    ['dumbbell_bench_press', 3, 10, 60, 0.5, 7.5],
    ['seated_cable_row', 3, 10, 66, 0.5, 7.5],
    ['lat_pulldown', 3, 12, 60, 0.5, 7],
    ['dumbbell_shoulder_press', 3, 10, 40, 0.3, 7.5],
    ['cable_crunch', 3, 15, 40, 0.3, 7],
  ],
  6: [
    ['deadlift', 3, 5, 130, 1.4, 8],
    ['bulgarian_split_squat', 3, 10, 36, 0.4, 8],
    ['lying_leg_curl', 3, 12, 42, 0.3, 7.5],
    ['hip_adduction', 2, 15, 50, 0.3, 6],
    ['russian_twist', 3, 20, 10, 0.1, 6],
  ],
};

function makeSets(): FitSet[] {
  let seed = 20_261;
  const next = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647;
  const end = Date.parse(SAMPLE_AT);
  const sets: FitSet[] = [];
  for (let ago = WEEKS * 7; ago >= 0; ago -= 1) {
    const start = end - ago * DAY_MS - DAY_MS / 24;
    const weeks = ago / 7;
    // Some sessions are missed, and every sixth week is a light one.
    const missed = next() < 0.12 && ago > 6;
    const light = Math.floor(weeks) % 6 === 4 ? 0.8 : 1;
    if (missed) continue;
    const session = SESSIONS[new Date(start).getUTCDay()] ?? [];
    session.forEach(([exercise, count, reps, kg, gain, effort], place) => {
      const weight = Math.round(((kg - gain * weeks) * light * (0.98 + next() * 0.04)) / 2.5) * 2.5;
      for (let i = 0; i < count; i += 1) {
        sets.push({
          exercise,
          weight_g: Math.max(0, weight) * 1000,
          reps: Math.max(1, reps - (i === count - 1 && next() < 0.4 ? 1 : 0)),
          effort: light < 1 ? 6 : effort,
          time: new Date(start + (place * 11 + i * 3) * 60_000).toISOString(),
        });
      }
    });
  }
  return sets.filter((set) => Date.parse(set.time) <= end);
}

export const SAMPLE_LOG: FitLog = { sets: makeSets(), body_weight_g: 72_600, injuries: {} };
