import { DAY_NAMES, SCHOOL_TIMETABLE, type SchoolDaySchedule } from './school';

export type LifePaneId = 'today' | 'week' | 'goals';

export interface LifeWeekDay {
  id: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';
  label: 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';
  school: number;
  code: number;
  fitness: number;
  money: number;
  focus: string;
  /** What the first name in `focus` counts as. The second one is always the training. */
  block: 'Build' | 'School' | 'Routine';
}

export interface LifeHeatmapDay {
  date: string;
  lvl: 1 | 2 | 3 | 4;
  summary: string;
}

export interface LifeChecklistItem {
  id: string;
  text: string;
  meta: string;
  done: boolean;
  priority?: 'normal' | 'high';
  promotedFrom?: string;
}

export const LIFE_TABS: readonly { id: LifePaneId; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'Week' },
  { id: 'goals', label: 'Goals' },
] as const;

/* Everything below is made up. No name, place, course, account or habit here belongs to a real person. */

/** The hours planned for each day, by area, and what they are for. */
export const LIFE_WEEK_DAYS: readonly LifeWeekDay[] = [
  {
    id: 'Mon',
    label: 'Mon',
    school: 4.5,
    code: 2.5,
    fitness: 1.5,
    money: 0.8,
    focus: 'Garden planner sketch · Upper body',
    block: 'Build',
  },
  {
    id: 'Tue',
    label: 'Tue',
    school: 3.8,
    code: 3.2,
    fitness: 1.2,
    money: 1.0,
    focus: 'Garden planner build · Easy row',
    block: 'Build',
  },
  {
    id: 'Wed',
    label: 'Wed',
    school: 4.2,
    code: 2.8,
    fitness: 1.6,
    money: 0.7,
    focus: 'Reading block · Lower body',
    block: 'School',
  },
  {
    id: 'Thu',
    label: 'Thu',
    school: 4.6,
    code: 2.4,
    fitness: 1.4,
    money: 0.9,
    focus: 'Quiz practice · Mobility',
    block: 'School',
  },
  {
    id: 'Fri',
    label: 'Fri',
    school: 4.0,
    code: 3.1,
    fitness: 1.8,
    money: 1.1,
    focus: 'Weekly notes · Long row',
    block: 'School',
  },
  {
    id: 'Sat',
    label: 'Sat',
    school: 2.2,
    code: 4.2,
    fitness: 2.0,
    money: 0.6,
    focus: 'Garden planner tests · Hill walk',
    block: 'Build',
  },
  {
    id: 'Sun',
    label: 'Sun',
    school: 3.4,
    code: 3.5,
    fitness: 1.0,
    money: 0.8,
    focus: 'Plan next week · Easy walk',
    block: 'Routine',
  },
];

export type LifeAreaId = 'school' | 'code' | 'fitness' | 'money';

export const LIFE_AREAS: readonly { id: LifeAreaId; label: string }[] = [
  { id: 'school', label: 'School' },
  { id: 'code', label: 'Build' },
  { id: 'fitness', label: 'Training' },
  { id: 'money', label: 'Money' },
];

/** The hours that were spent. Null was not recorded; it is never 0. A day that has not come yet is not read from here. */
export const LIFE_WEEK_REAL: Readonly<
  Record<LifeWeekDay['id'], Readonly<Record<LifeAreaId, number | null>>>
> = {
  Mon: { school: 3.6, code: 2.9, fitness: 1.5, money: null },
  Tue: { school: 2.1, code: 1.4, fitness: 0, money: 0.5 },
  Wed: { school: 4.4, code: 2.0, fitness: 1.7, money: 0.7 },
  Thu: { school: 3.9, code: 2.6, fitness: null, money: 0.6 },
  Fri: { school: 3.2, code: 3.4, fitness: 1.2, money: 1.1 },
  Sat: { school: 1.5, code: 4.8, fitness: 2.2, money: 0.3 },
  Sun: { school: 2.8, code: 2.2, fitness: 1.0, money: 0.8 },
};

export interface LifeBodyRegion {
  id: string;
  label: string;
  /** Height on the figure, in percent from the top of the head to the floor. */
  level: number;
  /** Percent, or null when it was not read. */
  recovered: number | null;
  /** Load of the last week, 0 to 10. */
  strain: number | null;
  restDays: number | null;
  last: string;
  /** Recovery on the last 14 days, oldest first. The last one is `recovered`. */
  history: readonly (number | null)[];
}

/** From head to foot. */
export const LIFE_BODY_REGIONS: readonly LifeBodyRegion[] = [
  {
    id: 'neck',
    label: 'Neck',
    level: 15,
    recovered: 93,
    strain: 1.8,
    restDays: 5,
    last: 'Mobility, 10 min',
    history: [88, 90, 91, 86, 88, 90, 92, 93, 90, 91, 92, 92, 93, 93],
  },
  {
    id: 'shoulders',
    label: 'Shoulders',
    level: 20,
    recovered: 88,
    strain: 4.6,
    restDays: 3,
    last: 'Press, 4 sets',
    history: [92, 60, 68, 76, 85, 90, 58, 66, 75, 84, 62, 71, 80, 88],
  },
  {
    id: 'chest',
    label: 'Chest',
    level: 27,
    recovered: 84,
    strain: 4.9,
    restDays: 3,
    last: 'Press, 4 sets',
    history: [90, 58, 66, 74, 82, 88, 55, 63, 72, 81, 59, 67, 76, 84],
  },
  {
    id: 'arms',
    label: 'Arms',
    level: 35,
    recovered: 81,
    strain: 5.2,
    restDays: 2,
    last: 'Row, 20 min',
    history: [86, 64, 70, 78, 84, 60, 68, 77, 84, 88, 62, 58, 70, 81],
  },
  {
    id: 'core',
    label: 'Core',
    level: 41,
    recovered: 76,
    strain: 5.0,
    restDays: 1,
    last: 'Plank, 3 sets',
    history: [80, 82, 70, 74, 79, 83, 72, 76, 80, 84, 71, 78, 68, 76],
  },
  {
    id: 'lower-back',
    label: 'Lower back',
    level: 46,
    recovered: 52,
    strain: 8.1,
    restDays: 2,
    last: 'Hinge, 5 sets',
    history: [78, 82, 85, 70, 74, 79, 83, 86, 72, 77, 81, 34, 43, 52],
  },
  {
    id: 'hips',
    label: 'Hips',
    level: 52,
    recovered: 64,
    strain: 7.2,
    restDays: 2,
    last: 'Hinge, 5 sets',
    history: [80, 84, 87, 68, 73, 79, 84, 88, 70, 76, 82, 44, 54, 64],
  },
  {
    id: 'thighs',
    label: 'Thighs',
    level: 65,
    recovered: 71,
    strain: 6.4,
    restDays: 2,
    last: 'Squat, 4 sets',
    history: [82, 86, 89, 62, 69, 77, 84, 88, 66, 73, 80, 52, 62, 71],
  },
  {
    id: 'calves',
    label: 'Calves',
    level: 84,
    recovered: null,
    strain: null,
    restDays: null,
    last: 'Not read',
    history: [90, 91, 84, 86, 88, 90, 92, 85, 87, null, null, null, null, null],
  },
];

export interface LifePlanItem {
  id: string;
  title: string;
  note: string;
  /** Minutes of the day. */
  start: number;
  end: number;
}

/** What the day holds apart from the timetable. */
const DAY_PLAN: readonly LifePlanItem[] = [
  {
    id: 'plan-walk',
    title: 'Walk and breakfast',
    note: 'Routine',
    start: 7 * 60 + 30,
    end: 8 * 60 + 30,
  },
  {
    id: 'plan-focus',
    title: 'Late school work',
    note: 'Focus block',
    start: 11 * 60,
    end: 12 * 60 + 30,
  },
  { id: 'plan-block', title: 'Afternoon block', note: 'Build', start: 14 * 60 + 30, end: 16 * 60 },
  { id: 'plan-train', title: 'Upper body', note: 'Training', start: 19 * 60, end: 20 * 60 },
  { id: 'plan-reset', title: 'Reset the desk', note: 'Routine', start: 21 * 60, end: 21 * 60 + 30 },
];

/** The plan of one day. The afternoon block and the training take name and kind from the week's list, so the views agree. */
export function lifeDayPlan(now: Date): LifePlanItem[] {
  const day = LIFE_WEEK_DAYS[(now.getDay() + 6) % 7]!;
  const [block, training] = day.focus.split(' · ');
  return DAY_PLAN.map((item) => {
    if (item.id === 'plan-block') return { ...item, title: block ?? item.title, note: day.block };
    if (item.id === 'plan-train') return { ...item, title: training ?? item.title };
    return item;
  });
}

export interface LifeLongGoal {
  id: string;
  label: string;
  unit: string;
  value: number;
  target: number;
  /** Days since it started, and its whole length. */
  day: number;
  days: number;
}

export const LIFE_LONG_GOALS: readonly LifeLongGoal[] = [
  {
    id: 'long-read',
    label: 'Read 12 books',
    unit: 'books',
    value: 9,
    target: 12,
    day: 61,
    days: 90,
  },
  { id: 'long-row', label: 'Row 100 km', unit: 'km', value: 58, target: 100, day: 40, days: 56 },
  {
    id: 'long-build',
    label: 'Garden planner 1.0',
    unit: 'steps',
    value: 5,
    target: 10,
    day: 24,
    days: 45,
  },
];

const HEAT_LEVELS = [
  2, 3, 4, 3, 4, 2, 3, 3, 4, 2, 4, 3, 1, 3, 4, 3, 4, 2, 4, 3, 2, 3, 4, 3, 4, 4, 2, 3, 4, 3, 4, 3, 4,
  3, 4,
] as const;
const HEAT_WORDS = {
  1: 'Rest day',
  2: 'Two areas on plan',
  3: 'Three areas on plan',
  4: 'All four areas on plan',
} as const;

/** 35 days, oldest first: how many of the four areas went to plan. */
export const HEATMAP_DAYS: readonly LifeHeatmapDay[] = HEAT_LEVELS.map((lvl, index) => ({
  date: `Day ${index + 1}`,
  lvl,
  summary: HEAT_WORDS[lvl],
}));

export const INITIAL_LIFE_TASKS: readonly LifeChecklistItem[] = [
  { id: 'life-1', text: 'Sort the reading notes', meta: 'School · High', done: false },
  { id: 'life-2', text: 'Write the summary page', meta: 'School · Today', done: false },
  { id: 'life-3', text: 'Training, 45 min', meta: 'Fitness · Daily', done: false },
  { id: 'life-4', text: 'Look over the paper account', meta: 'Money · Market', done: false },
  { id: 'life-5', text: 'Test the garden planner', meta: 'Projects · Build', done: false },
];

export const INITIAL_ROUTINE_ANCHORS: readonly LifeChecklistItem[] = [
  {
    id: 'routine-1',
    text: 'Reset the desk and plan tomorrow',
    meta: 'Routine · Evening',
    done: false,
  },
  { id: 'routine-2', text: 'Back up the notes', meta: 'Routine · Daily', done: true },
  { id: 'routine-3', text: 'Water and breakfast', meta: 'Routine · Morning', done: true },
  { id: 'routine-4', text: 'Check the daily spend limit', meta: 'Routine · Daily', done: false },
];

export function computeFocusWeekHours(days: readonly LifeWeekDay[] = LIFE_WEEK_DAYS): number {
  return days.reduce((sum, d) => sum + d.school + d.code, 0);
}

export function formatLifeClockTime(now: Date): string {
  return now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function formatLifeClockDate(now: Date): string {
  return now.toLocaleDateString([], {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatLifeWeekRange(now: Date): string {
  const start = new Date(now);
  start.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return `${start.toLocaleDateString([], { month: 'short', day: 'numeric' })} – ${end.toLocaleDateString(
    [],
    {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    },
  )}`;
}

export function getTodaySchedule(
  now: Date,
  timetable: readonly SchoolDaySchedule[] = SCHOOL_TIMETABLE,
): { day: SchoolDaySchedule; isToday: boolean; footLabel: string } {
  const todayKey = now.toLocaleDateString('en-US', { weekday: 'short' });
  const match = timetable.find((d) => d.day === todayKey);
  const day = match ?? timetable[0]!;
  return {
    day,
    isToday: Boolean(match),
    footLabel: match ? 'Today' : (DAY_NAMES[day.day] ?? day.day),
  };
}

export function splitScheduleStart(time: string): string {
  const [startT = '', endT = ''] = time.split('–');
  return /[ap]$/.test(startT) ? startT : `${startT}${endT.slice(-1) || ''}`;
}
