/** The plan behind the School screen: what is due, which hours are free, and what does not fit. */

export type SchoolRowProvenance = 'example' | 'local';

export interface SchoolBoardRow {
  id: string;
  course: string;
  meta: string;
  title: string;
  dueLabel: string;
  provenance: SchoolRowProvenance;
  /** Midnight of the due day. Missing or null when no date is known. */
  dueDay?: number | null;
  done?: boolean;
}

export interface SchoolClass {
  course: string;
  kind: string;
  room: string;
  /** Minutes of the day. */
  start: number;
  end: number;
}

/** Classes by weekday name: "Mon" to "Fri". */
export type SchoolWeek = Readonly<Record<string, readonly SchoolClass[]>>;

/** What a task needs that the store does not hold. */
export interface TaskFacts {
  /** "17:00" */
  time: string;
  /** Percent of the course. */
  weight: number;
  hours: number;
  exam?: boolean;
}

export interface SchoolExam {
  taskId: string;
  topics: ReadonlyArray<{ name: string; covered: boolean }>;
}

export interface CoursePiece {
  title: string;
  weight: number;
  /** Days from today. */
  offset: number;
  done: boolean;
  /** The board row it belongs to. The store then decides whether it is done. */
  taskId?: string;
  /** Hours of work, for a piece that is not on the board yet. */
  hours?: number;
}

export interface SchoolCourse {
  id: string;
  name: string;
  pieces: readonly CoursePiece[];
}

export interface PlanRules {
  /** The hours in which study is allowed, in minutes of the day. */
  from: number;
  to: number;
  /** The most study in one day, in hours. */
  dayCap: number;
  /** Hours for one piece of ungraded practice. */
  practiceHours: number;
  /** Fixed hours of each day that are not class. */
  busy: ReadonlyArray<{ name: string; start: number; end: number }>;
}

/** Everything the screen draws that no store of the app holds. The host passes it, marked as sample. */
export interface SchoolSample {
  facts: Readonly<Record<string, TaskFacts>>;
  exams: readonly SchoolExam[];
  courses: readonly SchoolCourse[];
  rules: PlanRules;
}

export interface SchoolTask {
  id: string;
  course: string;
  title: string;
  meta: string;
  dueLabel: string;
  provenance: SchoolRowProvenance;
  /** The moment it lands. Without a known time this is the end of the day. */
  due: number | null;
  timeKnown: boolean;
  weight: number | null;
  hours: number | null;
  exam: boolean;
  practice: boolean;
}

export interface Span {
  start: number;
  end: number;
}

export interface StudyBlock extends Span {
  taskId: string;
}

export interface PlanDay {
  /** Midnight. */
  at: number;
  classes: ReadonlyArray<Span & { course: string; kind: string; room: string }>;
  busy: ReadonlyArray<Span & { name: string }>;
  /** Hours that can be studied: free time, up to the day's cap. */
  usable: number;
  planned: number;
  /** Hours of the tasks landing on this day that found no room before it. */
  short: number;
}

export interface Crunch {
  from: number;
  to: number;
  need: number;
  free: number;
  short: number;
}

export interface SchoolPlan {
  days: PlanDay[];
  blocks: StudyBlock[];
  /** Hours without room, by task. */
  short: Record<string, number>;
  /** Hours left to do, by task. */
  left: Record<string, number>;
  crunch: Crunch | null;
  /** Usable hours that stay empty. */
  spare: number;
}

const MINUTE = 60_000;
const HOUR = 3_600_000;
export const HORIZON = 28;

const SITTING = 120;
const SHORTEST = 30;
const BREAK = 15;

export function dayStart(at: number): number {
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** Through the calendar, not by 24 hours, so a clock change does not move a day. */
export function addDays(at: number, days: number): number {
  const date = new Date(at);
  date.setDate(date.getDate() + days);
  return date.getTime();
}

function atMinute(day: number, minute: number): number {
  const date = new Date(day);
  date.setHours(0, minute, 0, 0);
  return date.getTime();
}

/** Days since `origin`, with the time of day as the fraction. */
export function dayPosition(at: number, origin: number): number {
  const date = new Date(at);
  const whole = Math.round((dayStart(at) - origin) / (24 * HOUR));
  return whole + (date.getHours() * 60 + date.getMinutes()) / 1440;
}

export function toTask(
  row: SchoolBoardRow,
  sample: SchoolSample | null,
  practice = false,
): SchoolTask {
  // Sample facts belong to the shipped example rows only, never to a row the owner added.
  const example = row.provenance === 'example' && sample !== null;
  const facts = example ? sample.facts[row.id] : undefined;
  const day = row.dueDay ?? null;
  const [hour, minute] = (facts?.time ?? (example && practice ? '21:00' : '23:59'))
    .split(':')
    .map(Number) as [number, number];
  return {
    id: row.id,
    course: row.course,
    title: row.title,
    meta: row.meta,
    dueLabel: row.dueLabel,
    provenance: row.provenance,
    due: day === null ? null : atMinute(day, hour * 60 + minute),
    timeKnown: facts !== undefined,
    weight: facts?.weight ?? null,
    hours: facts?.hours ?? (example && practice ? sample.rules.practiceHours : null),
    exam: facts?.exam ?? false,
    practice,
  };
}

/** Graded pieces of the course plan that come after the board's rows. */
export function laterTasks(courses: readonly SchoolCourse[], now: number): SchoolTask[] {
  const today = dayStart(now);
  return courses.flatMap((course) =>
    course.pieces.flatMap((piece): SchoolTask[] => {
      if (piece.done || piece.taskId || piece.hours === undefined) return [];
      return [
        {
          id: `later-${course.id}-${piece.offset}`,
          course: course.id,
          title: piece.title,
          meta: course.id,
          dueLabel: dayName(addDays(today, piece.offset)),
          provenance: 'example',
          due: atMinute(addDays(today, piece.offset), 17 * 60),
          timeKnown: true,
          weight: piece.weight,
          hours: piece.hours,
          exam: false,
          practice: false,
        },
      ];
    }),
  ).sort((a, b) => a.due! - b.due!);
}

/** Bigger work starts earlier: about 90 minutes a day, six days at most. */
export function leadDays(hours: number): number {
  return Math.min(6, Math.max(1, Math.ceil(hours / 1.5)));
}

function subtract(free: Span[], busy: Span): Span[] {
  return free.flatMap((span) => {
    if (busy.end <= span.start || busy.start >= span.end) return [span];
    const parts: Span[] = [];
    if (busy.start > span.start) parts.push({ start: span.start, end: busy.start });
    if (busy.end < span.end) parts.push({ start: busy.end, end: span.end });
    return parts;
  });
}

const minutesOf = (span: Span) => (span.end - span.start) / MINUTE;
const quarterUp = (at: number) => Math.ceil(at / (15 * MINUTE)) * 15 * MINUTE;

/**
 * Fits the work into the free hours, the first landing first. The same input gives the same plan.
 * Practice has no weight, so it only gets hours that graded work leaves over, and it is never short.
 * `skipped` are hours the owner said no to; `worked` are minutes already done, by task.
 */
export function makePlan(
  tasks: readonly SchoolTask[],
  week: SchoolWeek,
  rules: PlanRules,
  now: number,
  skipped: readonly Span[] = [],
  worked: Readonly<Record<string, number>> = {},
): SchoolPlan {
  const today = dayStart(now);
  const free: Span[][] = [];
  const cap: number[] = [];
  const days: PlanDay[] = Array.from({ length: HORIZON }, (_, index) => {
    const at = addDays(today, index);
    const weekday = new Date(at).toLocaleDateString('en-US', { weekday: 'short' });
    const classes = (week[weekday] ?? []).map((item) => ({
      course: item.course,
      kind: item.kind,
      room: item.room,
      start: atMinute(at, item.start),
      end: atMinute(at, item.end),
    }));
    const busy = rules.busy.map((item) => ({
      name: item.name,
      start: atMinute(at, item.start),
      end: atMinute(at, item.end),
    }));
    let open: Span[] = [
      { start: Math.max(atMinute(at, rules.from), quarterUp(now)), end: atMinute(at, rules.to) },
    ].filter((span) => span.end > span.start);
    for (const item of [...classes, ...busy, ...skipped]) open = subtract(open, item);
    open = open.filter((span) => minutesOf(span) >= SHORTEST);
    free.push(open);
    const minutes = Math.min(rules.dayCap * 60, open.reduce((sum, span) => sum + minutesOf(span), 0));
    cap.push(minutes);
    return { at, classes, busy, usable: minutes / 60, planned: 0, short: 0 };
  });

  const blocks: StudyBlock[] = [];
  const short: Record<string, number> = {};
  const left: Record<string, number> = {};
  // Late work gets two days, and does not push out what still lands on time today.
  const limitOf = (task: SchoolTask) => (task.due! <= now ? addDays(today, 2) : task.due!);
  const queue = tasks
    .filter((task) => task.due !== null && task.hours !== null)
    .sort((a, b) => Number(a.practice) - Number(b.practice) || limitOf(a) - limitOf(b));

  for (const task of queue) {
    let rest = Math.max(0, Math.round(task.hours! * 60 - (worked[task.id] ?? 0)));
    left[task.id] = rest / 60;
    const late = task.due! <= now;
    const limit = limitOf(task);
    const release = late ? today : addDays(dayStart(task.due!), -leadDays(task.hours!));
    const place = (from: number, index: number) => {
      const day = days[index]!;
      if (day.at < from || day.at >= limit) return;
      const spans = free[index]!;
      for (let at = 0; at < spans.length && rest > 0; ) {
        const span = spans[at]!;
        const room = (Math.min(span.end, limit) - span.start) / MINUTE;
        const take = Math.floor(Math.min(rest, room, cap[index]!, SITTING));
        if (take < Math.min(SHORTEST, rest)) {
          at += 1;
          continue;
        }
        const end = span.start + take * MINUTE;
        blocks.push({ taskId: task.id, start: span.start, end });
        rest -= take;
        cap[index]! -= take;
        day.planned += take / 60;
        const next = end + BREAK * MINUTE;
        if (span.end - next >= SHORTEST * MINUTE) spans[at] = { start: next, end: span.end };
        else spans.splice(at, 1);
      }
    };
    days.forEach((_, index) => place(release, index));
    // What finds no room in its own days may start earlier, before it is called short.
    if (rest > 0 && !task.practice) days.forEach((_, index) => place(today, index));
    if (rest > 0 && !task.practice) {
      short[task.id] = rest / 60;
      const day = days.find((item) => item.at === dayStart(limit));
      if (day) day.short += rest / 60;
    }
  }
  blocks.sort((a, b) => a.start - b.start);
  return {
    days,
    blocks,
    short,
    left,
    crunch: findCrunch(days),
    spare: cap.reduce((sum, minutes) => sum + minutes, 0) / 60,
  };
}

/** A day is full when work fills it. A day with little free time and no work in it is not. */
export function isFull(day: PlanDay): boolean {
  return day.planned > 0 && day.planned >= day.usable - 0.5;
}

/** Days in a row that are full. It is a crunch when work is left over, or when it lasts three days. */
function findCrunch(days: readonly PlanDay[]): Crunch | null {
  let best: Crunch | null = null;
  let run: PlanDay[] = [];
  const close = () => {
    const blocked = (day: PlanDay) => day.usable === 0 && day.short === 0;
    // A day without a free hour joins two full days. Before the first or after the last it counts for nothing.
    while (run.length && blocked(run[0]!)) run.shift();
    while (run.length && blocked(run[run.length - 1]!)) run.pop();
    if (!run.length) return;
    const sum = (pick: (day: PlanDay) => number) => run.reduce((total, day) => total + pick(day), 0);
    const short = sum((day) => day.short);
    const found: Crunch = {
      from: run[0]!.at,
      to: run[run.length - 1]!.at,
      need: sum((day) => day.planned) + short,
      free: sum((day) => day.usable),
      short,
    };
    if ((short > 0 || run.length >= 3) && (!best || short > best.short)) best = found;
    run = [];
  };
  for (const day of days) {
    if (isFull(day) || day.usable === 0 || day.short > 0) run.push(day);
    else close();
  }
  close();
  return best;
}

/** Dated tasks whose hours nobody gave. The plan cannot count them, so no answer may leave them out. */
export function uncounted(tasks: readonly SchoolTask[]): number {
  return tasks.filter((task) => task.due !== null && task.hours === null).length;
}

/** The first exam ahead. Its topics are sample data, so they never go with a row of the owner. */
export function nextExam(exams: readonly SchoolExam[], tasks: readonly SchoolTask[], now: number) {
  return exams
    .flatMap((exam) => {
      const task = tasks.find((item) => item.id === exam.taskId && item.provenance === 'example');
      return task && task.due !== null && task.due > now ? [{ exam, task, due: task.due }] : [];
    })
    .sort((a, b) => a.due - b.due)[0] ?? null;
}

/** Hours planned in a span of time against the hours each task still needs, the most first. */
export function hoursByTask(plan: SchoolPlan, from: number, to: number) {
  const planned = new Map<string, number>();
  for (const block of plan.blocks) {
    if (block.start < from || block.start >= to) continue;
    planned.set(block.taskId, (planned.get(block.taskId) ?? 0) + (block.end - block.start) / HOUR);
  }
  return [...planned]
    .map(([id, hours]) => ({ id, planned: hours, left: plan.left[id] ?? hours, short: plan.short[id] ?? 0 }))
    .sort((a, b) => b.planned - a.planned);
}

/** The next block of each task, the soonest first. */
export function nextBlocks(plan: SchoolPlan, tasks: readonly SchoolTask[], count = 3) {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const seen = new Set<string>();
  const next: Array<{ task: SchoolTask; block: StudyBlock }> = [];
  for (const block of plan.blocks) {
    const task = byId.get(block.taskId);
    if (!task || seen.has(task.id)) continue;
    seen.add(task.id);
    next.push({ task, block });
    if (next.length === count) break;
  }
  return next;
}

/** Hours left at each turn of the planned descent, from the first moment the work can start. */
export function descent(task: SchoolTask, plan: SchoolPlan): Array<{ at: number; hours: number }> {
  if (task.due === null || task.hours === null) return [];
  let hours = plan.left[task.id] ?? 0;
  const points: Array<{ at: number; hours: number }> = [];
  for (const block of plan.blocks) {
    if (block.taskId !== task.id) continue;
    points.push({ at: block.start, hours });
    hours = Math.max(0, hours - (block.end - block.start) / HOUR);
    points.push({ at: block.end, hours });
  }
  return points;
}

const two = (value: number) => String(value).padStart(2, '0');

export function clock(at: number): string {
  const date = new Date(at);
  return `${two(date.getHours())}:${two(date.getMinutes())}`;
}

export function dayName(at: number): string {
  const date = new Date(at);
  const part = (options: Intl.DateTimeFormatOptions) => date.toLocaleDateString('en-US', options);
  return `${part({ weekday: 'short' })} ${date.getDate()} ${part({ month: 'short' })}`;
}

export function whenText(at: number, now: number): string {
  const days = Math.round((dayStart(at) - dayStart(now)) / (24 * HOUR));
  if (days === 0) return `Today ${clock(at)}`;
  if (days === 1) return `Tomorrow ${clock(at)}`;
  return `${dayName(at)} ${clock(at)}`;
}

/** "5 d 3 h", "3 h 20 min", "20 min". */
export function untilText(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / MINUTE));
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  if (days) return `${days} d ${hours} h`;
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

/** "1.5 h", "2 h". */
export function hoursText(hours: number): string {
  return `${Number(hours.toFixed(1))} h`;
}

/** The width of one letter of a label, in pixels. Text has the same size on every screen. */
export const LETTER = 7.25;

/** A name that fits: whole, or the part before its colon, or as many whole words as there is room for. */
export function shortName(title: string, letters: number): string {
  if (title.length <= letters) return title;
  const head = title.split(':')[0]!;
  if (head.length < title.length && head.length <= letters) return head;
  const room = Math.max(1, letters - 1);
  const space = title.lastIndexOf(' ', room);
  return `${title.slice(0, space > 0 ? space : room)}…`;
}

/** A name on two lines when one is too short for it. */
export function wrapName(title: string, letters: number): string[] {
  if (title.length <= letters) return [title];
  const space = title.lastIndexOf(' ', letters);
  return space > 0
    ? [title.slice(0, space), shortName(title.slice(space + 1), letters)]
    : [shortName(title, letters)];
}
