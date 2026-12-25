import type { Source } from '../../components/deck';
import { ageText } from '../../components/deck/format';
import { INITIAL_PRIMAL_CHECKLIST } from '../../data/fitness';
import {
  INITIAL_LIFE_TASKS,
  INITIAL_ROUTINE_ANCHORS,
  LIFE_AREAS,
  LIFE_WEEK_REAL,
  type LifeAreaId,
  type LifeBodyRegion,
  type LifeLongGoal,
  type LifeWeekDay,
} from '../../data/life';
import { schoolCompareDue, schoolDueDate, type SchoolDueItem } from '../../data/school';
import type { StationId } from '../../data/shell';
import type { LedgerReadResult } from '../../ledger/ledgerContract';
import { buildAgents, summarizePlace } from '../engine/map/mapModel';

export interface SchoolHomeSummary {
  headline: string;
  why: string;
  stationMeta: string;
  /** The same in a few words. */
  stationShort: string;
  stationRight: string;
}

function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function summarizeSchoolHome(items: readonly SchoolDueItem[], now: Date): SchoolHomeSummary {
  const open = items.filter((item) => !item.done);
  let overdue = 0;
  let dueToday = 0;
  for (const item of open) {
    const due = schoolDueDate(item, now);
    if (!due) {
      continue;
    } else if (isSameLocalDay(due, now)) {
      dueToday += 1;
    } else if (
      due.getTime() < new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    ) {
      overdue += 1;
    }
  }

  const headline = open.length > 0 ? 'School: open the board' : 'School: nothing due today';
  const readOnly = 'Opening the board reads only; nothing submits.';
  let why: string;
  if (dueToday > 0 && overdue > 0) {
    why = `${dueToday} due today, ${overdue} overdue. ${readOnly}`;
  } else if (dueToday > 0) {
    why = `${dueToday} due today. ${readOnly}`;
  } else if (overdue > 0) {
    why = `${overdue} overdue. ${readOnly}`;
  } else if (open.length > 0) {
    const noun = open.length === 1 ? 'item' : 'items';
    why = `${open.length} open ${noun} not due today. ${readOnly}`;
  } else if (items.length === 0) {
    why = `There is no School list to read. ${readOnly}`;
  } else {
    why = `No open School items. ${readOnly}`;
  }

  let stationMeta: string;
  if (dueToday > 0 && overdue > 0) stationMeta = `${dueToday} due today, ${overdue} overdue.`;
  else if (dueToday > 0) stationMeta = `${dueToday} due today.`;
  else if (overdue > 0) stationMeta = `${overdue} overdue.`;
  else if (open.length > 0) stationMeta = `${open.length} open.`;
  else stationMeta = items.length === 0 ? 'No list to read.' : 'No open items.';

  return {
    headline,
    why,
    stationMeta,
    stationShort:
      [dueToday && `${dueToday} today`, overdue && `${overdue} late`].filter(Boolean).join(' · ') ||
      (items.length === 0 ? 'No list' : `${open.length} open`),
    stationRight: stateWord(schoolSource(items)),
  };
}

export type LifeLedgerStatus = 'idle' | 'loading' | 'live' | 'cached' | 'unavailable' | 'denied';

export interface LifeStationEntry {
  id: StationId;
  number: string;
  label: string;
  meta: string;
  /** The same in a few words, for a narrow row. */
  short: string;
  right: string;
}

function engineStation(
  status: LifeLedgerStatus,
  result: LedgerReadResult | null,
  now: Date,
): Pick<LifeStationEntry, 'meta' | 'short' | 'right'> {
  if (
    (status === 'live' || status === 'cached') &&
    result &&
    (result.state === 'live' || result.state === 'cached')
  ) {
    const active = result.runs.filter((run) => run.state === 'running').length;
    const queued = result.runs.filter((run) => run.state === 'queued').length;
    return {
      meta: `${active} active run${active === 1 ? '' : 's'}. Queue ${queued}.`,
      short: `${active} run${active === 1 ? '' : 's'} · queue ${queued}`,
      right:
        result.state === 'live'
          ? 'Live'
          : `Stale ${ageText(result.fetched_at, now.getTime()) ?? 'age not known'}`,
    };
  }
  if (status === 'idle')
    return { meta: 'Not probed. No run status.', short: 'Not probed', right: 'Unprobed' };
  if (status === 'loading')
    return { meta: 'Ledger checking. No run status.', short: 'Reading', right: 'Checking' };
  if (status === 'denied')
    return { meta: 'Ledger denied. No run status.', short: 'Ledger denied', right: 'Denied' };
  return { meta: 'Ledger unavailable. No run status.', short: 'No ledger', right: 'Unavailable' };
}

export function buildLifeStations({
  school,
  ledgerStatus,
  ledgerResult,
  now,
}: {
  school: SchoolHomeSummary;
  ledgerStatus: LifeLedgerStatus;
  ledgerResult: LedgerReadResult | null;
  now: Date;
}): LifeStationEntry[] {
  const engine = engineStation(ledgerStatus, ledgerResult, now);
  return [
    {
      id: 'school',
      number: '01',
      label: 'School',
      meta: school.stationMeta,
      short: school.stationShort,
      right: school.stationRight,
    },
    {
      id: 'fitness',
      number: '02',
      label: 'Fitness',
      meta: 'Demo data only. No live sync.',
      short: 'No live sync',
      right: 'Sample',
    },
    {
      id: 'money',
      number: '03',
      label: 'Money',
      meta: 'Paper account only. No order path.',
      short: 'No order path',
      right: 'Paper',
    },
    {
      id: 'knowledge',
      number: '04',
      label: 'Knowledge',
      meta: 'Unavailable. Never shown as live.',
      short: 'No link yet',
      right: 'Unknown',
    },
    {
      id: 'engine',
      number: '05',
      label: 'Engine',
      meta: engine.meta,
      short: engine.short,
      right: engine.right,
    },
  ];
}

export function formatSavedClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'unknown time';
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** The number of agents that wait for the owner. The Engine map counts with the same function, so the two agree. */
export function engineNeeds(): { needs: number; source: Source } {
  return { needs: summarizePlace(buildAgents()).needs, source: { state: 'sample', asOf: null } };
}

export const SAMPLE: Source = { state: 'sample', asOf: null };

/** The word of a source at the end of a row. */
export const stateWord = (source: Source): string =>
  source.state[0]!.toUpperCase() + source.state.slice(1);

/** Shipped rows are samples. Other rows are the owner's own, but nothing records when they were written. */
function rowsSource(total: number, shipped: number): Source {
  if (total === 0) return { state: 'unknown', asOf: null, reason: 'no list to read' };
  if (shipped === total) return SAMPLE;
  if (shipped > 0) return { ...SAMPLE, reason: 'samples and your own rows' };
  return { state: 'stale', asOf: null, reason: 'your own rows' };
}

export const schoolSource = (items: readonly SchoolDueItem[]): Source =>
  rowsSource(items.length, items.filter((item) => item.origin === 'fixture').length);

const SHIPPED: ReadonlySet<string> = new Set(
  [...INITIAL_LIFE_TASKS, ...INITIAL_ROUTINE_ANCHORS, ...INITIAL_PRIMAL_CHECKLIST].map(
    (item) => `${item.id} ${item.text}`,
  ),
);

/** These lists carry no origin, so a row counts as shipped only while its id and its words are the shipped ones. */
export const listSource = (items: readonly { id: string; text: string }[]): Source =>
  rowsSource(items.length, items.filter((item) => SHIPPED.has(`${item.id} ${item.text}`)).length);

/** A panel that counts from several lists is a sample as long as one of them is, and says what else is in it. */
export function mixedSource(...sources: readonly Source[]): Source {
  const states = new Set(sources.map((source) => source.state));
  if (states.size === 1) return sources[0]!;
  if (!states.has('sample'))
    return sources.find((source) => source.state === 'stale') ?? sources[0]!;
  if (states.has('stale') || sources.some((source) => source.state === 'sample' && source.reason)) {
    return { ...SAMPLE, reason: 'samples and your own rows' };
  }
  return SAMPLE;
}

/** The day line shows the sample timetable, and what is due today from the School list. */
export const dayLineSource = (items: readonly SchoolDueItem[]): Source =>
  mixedSource(SAMPLE, schoolSource(items));

export const bodySource = (regions: readonly LifeBodyRegion[]): Source =>
  regions.some((region) => region.recovered !== null || region.strain !== null)
    ? SAMPLE
    : { state: 'unknown', asOf: null, reason: 'no region has a reading' };

const DAY_MS = 86_400_000;
const dayStart = (date: Date) =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** Whole days from today. Below 0 is late, null has no date. */
export function daysUntil(item: SchoolDueItem, now: Date): number | null {
  const due = schoolDueDate(item, now);
  return due ? Math.round((dayStart(due) - dayStart(now)) / DAY_MS) : null;
}

export interface DueRow {
  item: SchoolDueItem;
  days: number | null;
}

export function dueRows(
  items: readonly SchoolDueItem[],
  now: Date,
): { rows: DueRow[]; late: number; today: number } {
  const rows = items
    .filter((item) => !item.done)
    .sort((a, b) => schoolCompareDue(a, b, now))
    .map((item) => ({ item, days: daysUntil(item, now) }));
  return {
    rows,
    late: rows.filter((row) => row.days !== null && row.days < 0).length,
    today: rows.filter((row) => row.days === 0).length,
  };
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`;

/** The one thing to do now, and why in one line. */
export function nextAction(
  items: readonly SchoolDueItem[],
  now: Date,
): { title: string; why: string } {
  const { rows, late } = dueRows(items, now);
  const first = rows[0];
  if (items.length === 0)
    return { title: 'Nothing to do yet', why: 'Add your first item in School.' };
  if (!first) return { title: 'Nothing is due', why: 'No open School items.' };
  const title = first.item.text;
  if (first.days === null)
    return { title, why: `${first.item.course} · no due date, nothing is dated before it.` };
  if (first.days < 0) {
    const rest = late > 1 ? `, oldest of ${late}` : '';
    return { title, why: `${first.item.course} · ${plural(-first.days, 'day')} late${rest}` };
  }
  if (first.days === 0) return { title, why: `${first.item.course} · due today.` };
  return {
    title,
    why: `${first.item.course} · due in ${plural(first.days, 'day')}. Nothing is late.`,
  };
}

/** Under this the region is spared, not trained. */
export const BODY_READY = 60;

export interface BodyVerdict {
  /** Mean of the regions that were read. */
  recovered: number | null;
  strain: number | null;
  read: number;
  spare: LifeBodyRegion | null;
  headline: string;
}

const mean = (values: readonly (number | null)[]): number | null => {
  const known = values.filter((value) => value !== null);
  return known.length ? known.reduce((sum, value) => sum + value, 0) / known.length : null;
};

export function bodyVerdict(regions: readonly LifeBodyRegion[]): BodyVerdict {
  const read = regions.filter((region) => region.recovered !== null);
  const lowest = [...read].sort((a, b) => a.recovered! - b.recovered!)[0] ?? null;
  const spare = lowest && lowest.recovered! < BODY_READY ? lowest : null;
  return {
    recovered: mean(regions.map((region) => region.recovered)),
    strain: mean(regions.map((region) => region.strain)),
    read: read.length,
    spare,
    headline: !lowest
      ? 'No reading of your body.'
      : spare
        ? `Ready. Spare the ${spare.label.toLowerCase()}.`
        : 'Ready for a full session.',
  };
}

const weekIndex = (now: Date) => (now.getDay() + 6) % 7;

export interface WeekCell {
  plan: number;
  /** Null when it was not recorded, or when the day has not come. */
  real: number | null;
  when: 'past' | 'today' | 'ahead';
}

export interface WeekModel {
  today: number;
  /** By area, then by day. */
  cells: Record<LifeAreaId, WeekCell[]>;
  /** Finished days only, and only the hours that were recorded on both sides. */
  areas: { id: LifeAreaId; label: string; plan: number; real: number; missing: number }[];
  plan: number;
  real: number;
  missing: number;
}

/** Plan against real. A day still running is shown, but it does not count as behind. */
export function weekModel(days: readonly LifeWeekDay[], now: Date): WeekModel {
  const today = weekIndex(now);
  const cells = Object.fromEntries(
    LIFE_AREAS.map(({ id }) => [
      id,
      days.map((day, index): WeekCell => ({
        plan: day[id],
        real: index > today ? null : LIFE_WEEK_REAL[day.id][id],
        when: index < today ? 'past' : index === today ? 'today' : 'ahead',
      })),
    ]),
  ) as Record<LifeAreaId, WeekCell[]>;
  const areas = LIFE_AREAS.map(({ id, label }) => {
    const past = cells[id].filter((cell) => cell.when === 'past');
    const read = past.filter((cell) => cell.real !== null);
    return {
      id,
      label,
      plan: read.reduce((sum, cell) => sum + cell.plan, 0),
      real: read.reduce((sum, cell) => sum + cell.real!, 0),
      missing: past.length - read.length,
    };
  });
  const total = (key: 'plan' | 'real' | 'missing') =>
    areas.reduce((sum, area) => sum + area[key], 0);
  return {
    today,
    cells,
    areas,
    plan: total('plan'),
    real: total('real'),
    missing: total('missing'),
  };
}

export function weekHeadline(week: WeekModel): string {
  if (week.today === 0) return 'The week starts today. Nothing to compare yet.';
  if (week.areas.every((area) => area.missing === week.today))
    return 'No finished day has been read yet.';
  const gap = week.real - week.plan;
  const worst = [...week.areas].sort((a, b) => a.real - a.plan - (b.real - b.plan))[0]!;
  if (gap >= -0.05) return gap > 0.05 ? `${gap.toFixed(1)} h ahead of plan.` : 'On plan.';
  return `${Math.abs(gap).toFixed(1)} h behind plan, most of it ${worst.label}.`;
}

export interface Pace {
  value: number;
  target: number;
  /** Where it should be now. */
  pace: number;
  basis: string;
  /** Whole steps behind the pace; 0 or less is on pace. */
  behind: number;
}

const paceOf = (value: number, target: number, pace: number, basis: string): Pace => ({
  value,
  target,
  pace,
  basis,
  behind: Math.max(0, Math.floor(pace + 1e-9) - value),
});

const DAY_FROM = 7;
const DAY_TO = 22;

/** A daily list should be done in step with the day. */
export function dayPace(value: number, target: number, now: Date): Pace {
  const hour = now.getHours() + now.getMinutes() / 60;
  const part = Math.min(1, Math.max(0, (hour - DAY_FROM) / (DAY_TO - DAY_FROM)));
  return paceOf(value, target, target * part, 'by the clock, 07 to 22');
}

/** Dated work should be done by its date. Finished work counts wherever its date is. */
export function duePace(items: readonly SchoolDueItem[], now: Date): Pace {
  const due = items.filter((item) => {
    const days = daysUntil(item, now);
    return days !== null && days <= 0;
  }).length;
  return paceOf(
    items.filter((item) => item.done).length,
    items.length,
    due,
    'by due date, with today',
  );
}

export function longPace(goal: LifeLongGoal): Pace {
  return paceOf(
    goal.value,
    goal.target,
    (goal.target * goal.day) / goal.days,
    `day ${goal.day} of ${goal.days}`,
  );
}

/** Three lines at most: the body, the work, the week. Each one is counted from the same data as its panel. */
export function lifeBrief(
  items: readonly SchoolDueItem[],
  body: BodyVerdict,
  week: WeekModel,
  now: Date,
): string[] {
  const { rows, late } = dueRows(items, now);
  const work =
    items.length === 0
      ? 'I have no school list to read.'
      : rows.length === 0
        ? 'No school items are open.'
        : `${rows.length} school ${rows.length === 1 ? 'item is' : 'items are'} open.${late ? ` ${late} ${late === 1 ? 'is' : 'are'} late: start there.` : ' None is late.'}`;
  const rest = body.spare
    ? `${body.spare.label} is at ${body.spare.recovered}%. Keep it out of today’s training.`
    : body.recovered === null
      ? 'I have no reading of your body.'
      : 'Every region that was read can train.';
  return [work, rest, weekHeadline(week)];
}
