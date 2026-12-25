export interface ActivityRingItem {
  label: string;
  value: number;
  goal: number;
  unit: string;
}

export interface FitnessWeekDay {
  label: string;
  kcal: number;
}

export interface FitnessHistoryItem {
  title: string;
  meta: string;
}

export interface PrimalChecklistItem {
  id: string;
  text: string;
  meta: string;
  done: boolean;
}

export const DEMO_ACTIVITY: readonly ActivityRingItem[] = [
  { label: 'Move', value: 420, goal: 600, unit: 'kcal' },
  { label: 'Exercise', value: 24, goal: 30, unit: 'min' },
  { label: 'Stand', value: 9, goal: 12, unit: 'h' },
];

export const DEMO_FITNESS_WEEK: readonly FitnessWeekDay[] = [
  { label: 'Mon', kcal: 380 },
  { label: 'Tue', kcal: 510 },
  { label: 'Wed', kcal: 640 },
  { label: 'Thu', kcal: 470 },
  { label: 'Fri', kcal: 420 },
  { label: 'Sat', kcal: 260 },
  { label: 'Sun', kcal: 180 },
];

export const DEMO_FITNESS_MOVE_GOAL = 600;

export const DEMO_FITNESS_HISTORY: readonly FitnessHistoryItem[] = [
  { title: 'Muay Thai clinch rounds', meta: 'Yesterday · 45 min · 520 kcal' },
  { title: 'Pull day B', meta: 'Tue · 48 min · 410 kcal' },
  { title: 'Fitdays weigh-in', meta: 'Tue · 140.2 lb' },
  { title: 'MyFitnessPal log', meta: 'Today · 182g protein' },
  { title: 'Night Run', meta: 'Mon · 32 min · 420 kcal' },
  { title: 'Upper Push', meta: 'Sat · 40 min · 360 kcal' },
];

export const INITIAL_PRIMAL_CHECKLIST: readonly PrimalChecklistItem[] = [
  {
    id: 'diet-1',
    text: 'Cook two meals at home',
    meta: 'Food · Daily',
    done: true,
  },
  {
    id: 'diet-2',
    text: 'Vegetables with lunch',
    meta: 'Food · Daily',
    done: true,
  },
  {
    id: 'diet-3',
    text: 'Drink water with each meal',
    meta: 'Water · Daily',
    done: false,
  },
  {
    id: 'diet-4',
    text: 'In bed by 23:00',
    meta: 'Sleep · Evening',
    done: false,
  },
];

export type FitnessPaneId = 'summary' | 'workouts' | 'trends';
export const FITNESS_PANES: readonly FitnessPaneId[] = ['summary', 'workouts', 'trends'] as const;

export type FitnessWeightRange = '1W' | '1M' | '3M';
export const FITNESS_WEIGHT_RANGES: readonly FitnessWeightRange[] = ['1W', '1M', '3M'] as const;

export const DEMO_FITNESS_TODAY = {
  steps: 8420,
  distanceKm: 6.4,
  flights: 12,
  restingHr: 54,
} as const;

export interface FitnessWorkout {
  id: 'run' | 'strength' | 'yoga';
  title: string;
  minutes: number;
  kcal: number;
  image: string;
}

export const DEMO_FITNESS_WORKOUTS: readonly FitnessWorkout[] = [
  { id: 'run', title: 'Night Run', minutes: 32, kcal: 420, image: '/assets/generated/workout-run.webp' },
  { id: 'strength', title: 'Strength', minutes: 45, kcal: 380, image: '/assets/generated/workout-strength.webp' },
  { id: 'yoga', title: 'Evening Yoga', minutes: 20, kcal: 140, image: '/assets/generated/workout-yoga.webp' },
];

export interface FitdaysMetrics {
  weightLbs: number;
  bodyFatPct: number;
  smmLbs: number;
  visceralFat: number;
}

export const INITIAL_FITDAYS_METRICS: FitdaysMetrics = {
  weightLbs: 140.2,
  bodyFatPct: 10.1,
  smmLbs: 59.8,
  visceralFat: 2,
};

export function fitnessTodayIndex(now: Date = new Date()): number {
  return (now.getDay() + 6) % 7;
}

export function fitnessWeightPoints(
  range: FitnessWeightRange,
  now: Date = new Date(),
  endLb: number = INITIAL_FITDAYS_METRICS.weightLbs,
): Array<{ lb: number; label: string }> {
  const days: number = range === '1W' ? 7 : range === '3M' ? 90 : 30;
  const start = new Date(now);
  start.setHours(12, 0, 0, 0);
  start.setDate(start.getDate() - (days - 1));
  const points: Array<{ lb: number; label: string }> = [];
  for (let i = 0; i < days; i += 1) {
    const t = days === 1 ? 1 : i / (days - 1);
    const wave = Math.sin(i / 4.5) * 0.55 + Math.sin(i / 9.5) * 0.3;
    const date = new Date(start);
    date.setDate(start.getDate() + i);
    points.push({
      lb: i === days - 1 ? endLb : Math.round((endLb + (1 - t) * 2.2 + wave) * 10) / 10,
      label: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    });
  }
  return points;
}
