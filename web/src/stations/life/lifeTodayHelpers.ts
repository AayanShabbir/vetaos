import type { HoloStatus } from '../../data/harnesses';
import { lifeDayPlan } from '../../data/life';
import type { WeekModel } from './lifeHomeModel';
import { clockText } from './LifeWeekTimeline';

export interface ParsedPriority {
  course: string | null;
  rest: string;
}

export function parseLeadingCourseCode(text: string): ParsedPriority {
  const match = /^([A-Z]{2,6}-\d{2,4}(?:\/\d{2,4})?)\b(.*)$/.exec(text);
  if (!match) {
    return { course: null, rest: text };
  }
  return { course: match[1]!, rest: match[2] ?? '' };
}

export type CoursePillTone = 'blue' | 'teal';

export function coursePillTone(course: string | null | undefined): CoursePillTone {
  const prefix = /^([A-Za-z]+)/.exec(course ?? '')?.[1]?.toUpperCase() ?? '';
  if (prefix === 'CHEM' || prefix === 'BIO') return 'teal';
  return 'blue';
}

export interface HarnessTally {
  running: number;
  idle: number;
  error: number;
  offline: number;
  summary: string;
  ariaLabel: string;
}

export function countHarnessStatuses(specs: readonly { holoStatus: HoloStatus }[]): HarnessTally {
  let running = 0;
  let idle = 0;
  let error = 0;
  let offline = 0;
  for (const spec of specs) {
    if (spec.holoStatus === 'working') running += 1;
    else if (spec.holoStatus === 'attention') error += 1;
    else if (spec.holoStatus === 'offline') offline += 1;
    else idle += 1;
  }
  return {
    running,
    idle,
    error,
    offline,
    summary: `${running} running · ${idle} idle · ${error} error · ${offline} offline`,
    ariaLabel: `${running} running, ${idle} idle, ${error} error, ${offline} offline`,
  };
}

export type DueUrgencyTone = 'overdue' | 'today' | 'tomorrow' | 'neutral';

export interface DueUrgency {
  tone: DueUrgencyTone;
  badge: string;
  month: string;
  day: string;
}

function startOfLocalDayMs(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function computeDueUrgency(due: Date | null, now: Date): DueUrgency {
  if (!due) {
    return { tone: 'neutral', badge: '—', month: '—', day: '—' };
  }
  const month = due.toLocaleDateString('en-US', { month: 'short' });
  const day = String(due.getDate());
  const diffDays = Math.round((startOfLocalDayMs(due) - startOfLocalDayMs(now)) / 86_400_000);
  if (diffDays < 0) {
    return { tone: 'overdue', badge: `${Math.abs(diffDays)}d overdue`, month, day };
  }
  if (diffDays === 0) {
    return { tone: 'today', badge: 'Today', month, day };
  }
  if (diffDays === 1) {
    return { tone: 'tomorrow', badge: 'Tomorrow', month, day };
  }
  return { tone: 'neutral', badge: `${month} ${day}`, month, day };
}

const span = (minutes: number) =>
  [
    Math.floor(minutes / 60) && `${Math.floor(minutes / 60)} h`,
    minutes % 60 && `${minutes % 60} min`,
  ]
    .filter(Boolean)
    .join(' ');

/** What speaks for school work now: how the week stands, and when its focus block is. */
export function nextReasons(week: WeekModel, now: Date): [string, string][] {
  const school = week.areas.find((area) => area.id === 'school')!;
  const gap = school.real - school.plan;
  const standing =
    week.today === 0
      ? 'School starts today'
      : school.missing === week.today
        ? 'School hours not read'
        : Math.abs(gap) <= 0.05
          ? 'School on plan'
          : `School ${Math.abs(gap).toFixed(1)} h ${gap < 0 ? 'behind' : 'ahead of'} plan`;
  const focus = lifeDayPlan(now).find((item) => item.id === 'plan-focus')!;
  const minute = now.getHours() * 60 + now.getMinutes();
  const block =
    minute < focus.start
      ? `${clockText(focus.start)}, in ${span(focus.start - minute)}`
      : minute < focus.end
        ? `now, until ${clockText(focus.end)}`
        : `tomorrow, ${clockText(focus.start)}`;
  return [
    ['This week', standing],
    ['Focus block', block],
  ];
}
