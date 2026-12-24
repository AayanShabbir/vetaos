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

export const LIFE_WEEK_DAYS: readonly LifeWeekDay[] = [
  {
    id: 'Mon',
    label: 'Mon',
    school: 4.5,
    code: 2.5,
    fitness: 1.5,
    money: 0.8,
    focus: 'CHEM-107 lecture + lab · Upper Push · Muay Thai rounds',
  },
  {
    id: 'Tue',
    label: 'Tue',
    school: 3.8,
    code: 3.2,
    fitness: 1.2,
    money: 1.0,
    focus: 'PHYS-131 ACT + lecture · VetaOS design work · Papertrade scan',
  },
  {
    id: 'Wed',
    label: 'Wed',
    school: 4.2,
    code: 2.8,
    fitness: 1.6,
    money: 0.7,
    focus: 'CHEM · MATH · PHYS DIS · Upper Pull & clinch',
  },
  {
    id: 'Thu',
    label: 'Thu',
    school: 4.6,
    code: 2.4,
    fitness: 1.4,
    money: 0.9,
    focus: 'PHYS-131 · PHIL-150 · CHEM evening · Wrestling shots',
  },
  {
    id: 'Fri',
    label: 'Fri',
    school: 4.0,
    code: 3.1,
    fitness: 1.8,
    money: 1.1,
    focus: 'CHEM · MATH · PHYS · Lower Power · 45m conditioning',
  },
  {
    id: 'Sat',
    label: 'Sat',
    school: 2.2,
    code: 4.2,
    fitness: 2.0,
    money: 0.6,
    focus: 'FRESH WAX build · Savant KG sync · Combat sparring',
  },
  {
    id: 'Sun',
    label: 'Sun',
    school: 3.4,
    code: 3.5,
    fitness: 1.0,
    money: 0.8,
    focus: 'Exam sheet review · CNS recovery · Weekly ledger',
  },
];

export const HEATMAP_DAYS: readonly LifeHeatmapDay[] = [
  { date: 'Oct 23', lvl: 2, summary: 'Study + Primal · PHYS-131 vectors + 3.5L electrolytes' },
  { date: 'Oct 24', lvl: 3, summary: 'Study + Gym + Code · CHEM-107 lab + Upper Push' },
  { date: 'Oct 25', lvl: 4, summary: 'All 4 Pillars · Full study, Muay Thai, Primal, VetaOS' },
  { date: 'Oct 26', lvl: 3, summary: 'Study + Gym + Primal · PHYS-131 + Wrestling sprawls' },
  { date: 'Oct 27', lvl: 4, summary: 'All 4 Pillars · Exam prep, Lower Power, Papertrade' },
  { date: 'Oct 28', lvl: 2, summary: 'Code + Primal · FRESH WAX playtest + clean fuel' },
  { date: 'Oct 29', lvl: 3, summary: 'Study + Code + Primal · Weekly review + Savant sync' },

  { date: 'Oct 30', lvl: 3, summary: 'Study + Gym + Primal · CHEM-107 CQ9 + Pull-ups' },
  { date: 'Oct 31', lvl: 4, summary: 'All 4 Pillars · PHYS-131 HW07 + Muay Thai + Code' },
  { date: 'Nov 01', lvl: 2, summary: 'Study + Primal · MATH-224/225 sequence + recovery' },
  { date: 'Nov 02', lvl: 4, summary: 'All 4 Pillars · Lab report + 45m conditioning + HUD' },
  { date: 'Nov 03', lvl: 3, summary: 'Study + Gym + Code · CHEM/PHYS triple + Alpaca scan' },
  { date: 'Nov 04', lvl: 1, summary: 'Primal + Recovery · 8h sleep + CNS reset' },
  { date: 'Nov 05', lvl: 3, summary: 'Study + Code + Primal · VetaVault index + Exam sheet' },

  { date: 'Nov 06', lvl: 4, summary: 'All 4 Pillars · Brightspace triage + Upper Push' },
  { date: 'Nov 07', lvl: 3, summary: 'Study + Gym + Primal · PHIL-150 brief + clinch' },
  { date: 'Nov 08', lvl: 4, summary: 'All 4 Pillars · WebAssign HW08 + Pull + Code' },
  { date: 'Nov 09', lvl: 2, summary: 'Study + Primal · CHEM lab prep + hydration lock' },
  { date: 'Nov 10', lvl: 4, summary: 'All 4 Pillars · Lower Power + Papertrade + Calculus' },
  { date: 'Nov 11', lvl: 3, summary: 'Code + Gym + Primal · FRESH WAX + Heavy bag' },
  { date: 'Nov 12', lvl: 2, summary: 'Study + Primal · Sunday syllabus sync + rest' },

  { date: 'Nov 13', lvl: 3, summary: 'Study + Gym + Primal · CHEM-107 + Incline press' },
  { date: 'Nov 14', lvl: 4, summary: 'All 4 Pillars · PHYS-131 ACT + Wrestling + HUD' },
  { date: 'Nov 15', lvl: 3, summary: 'Study + Code + Primal · MATH-224/225 + $5 cap check' },
  { date: 'Nov 16', lvl: 4, summary: 'All 4 Pillars · Full combat block + Lab writeup' },
  { date: 'Nov 17', lvl: 4, summary: 'All 4 Pillars · MetricBridge baseline Day 1 + Study' },
  { date: 'Nov 18', lvl: 2, summary: 'Code + Primal · Mac + rig fleet sync' },
  { date: 'Nov 19', lvl: 3, summary: 'Study + Code + Primal · Exam 1 kinematics drill' },

  { date: 'Nov 20', lvl: 4, summary: 'All 4 Pillars · MetricBridge Day 2 + Upper Push' },
  { date: 'Nov 21', lvl: 3, summary: 'Study + Gym + Primal · PHYS-131 + Core guard' },
  { date: 'Nov 22', lvl: 4, summary: 'All 4 Pillars · CHEM-107 + Muay Thai + Papertrade' },
  { date: 'Nov 23', lvl: 3, summary: 'Study + Code + Primal · Gradescope error log' },
  { date: 'Nov 24', lvl: 4, summary: 'All 4 Pillars · Lower Power + WebAssign + Fleet' },
  { date: 'Nov 25', lvl: 3, summary: 'Code + Gym + Primal · FRESH WAX + 6x3m rounds' },
  { date: 'Nov 26', lvl: 4, summary: 'Today · 91% Readiness · Active single-spine focus' },
];

export const INITIAL_LIFE_TASKS: readonly LifeChecklistItem[] = [
  { id: 'life-1', text: 'PHYS-131 Exam 1 review & Kinematics check', meta: 'School · High', done: false },
  { id: 'life-2', text: 'CHEM-107 Partial Lab Report Methods', meta: 'School · Due 23:59', done: false },
  { id: 'life-3', text: 'Upper body push/pull + 45m hitting conditioning', meta: 'Fitness · Daily', done: false },
  { id: 'life-4', text: 'Paper account open positions & screener review', meta: 'Money · Market', done: false },
  { id: 'life-5', text: 'FRESH WAX Roblox playtest build check', meta: 'Projects · Dev', done: false },
];

export const INITIAL_ROUTINE_ANCHORS: readonly LifeChecklistItem[] = [
  { id: 'routine-1', text: 'Evening workspace reset and plan tomorrow', meta: 'Routine · Daily', done: false },
  { id: 'routine-2', text: 'Mac + Windows rig sync', meta: 'Fleet · Local continuity', done: true },
  { id: 'routine-3', text: 'Morning primal protein + 3.5L electrolytes', meta: 'Primal · 140 lbs · 10% BF', done: true },
  { id: 'routine-4', text: '$5/day OpenRouter spend check', meta: 'Guardrail · Zero silent burn', done: false },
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
  return `${start.toLocaleDateString([], { month: 'short', day: 'numeric' })} – ${end.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  })}`;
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
    footLabel: match ? 'Today' : DAY_NAMES[day.day] ?? day.day,
  };
}

export function splitScheduleStart(time: string): string {
  const [startT = '', endT = ''] = time.split('–');
  return /[ap]$/.test(startT) ? startT : `${startT}${endT.slice(-1) || ''}`;
}
