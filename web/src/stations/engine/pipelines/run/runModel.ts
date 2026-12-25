import type { SavantTask } from '../../../../data/savant';
import {
  buildTimeline,
  parseClock,
  type TimelineModel,
  type TimelineRow,
} from '../parts/runTimelineModel';

/** What a task is doing at one moment. */
export type Phase =
  | 'waiting' // its prerequisites are not finished
  | 'queued' // it could start, nobody has picked it up
  | 'running'
  | 'approval' // it waits for the owner
  | 'ready' // it finished its work, the gate is not checked
  | 'done'
  | 'blocked'
  | 'failed'
  | 'unknown'; // it has no clock, so its past is not known

export type EventTone = 'step' | 'done' | 'approval' | 'warn' | 'fail';

export interface RunEvent {
  id: string;
  /** Seconds of the day. Null when the line carries no clock. */
  at: number | null;
  clock: string;
  taskId: string;
  tag: string;
  text: string;
  tone: EventTone;
  /** Written after the recorded run: shown at the latest moment only. */
  late: boolean;
  /** The event that led to this one, when the record says so. */
  causeId: string | null;
}

export interface Run {
  tasks: readonly SavantTask[];
  timeline: TimelineModel;
  rows: ReadonlyMap<string, TimelineRow>;
  /** In time order; lines without a usable clock come last. */
  events: readonly RunEvent[];
  hasTime: boolean;
  start: number;
  end: number;
}

export type Handover =
  | { state: 'idle' }
  | { state: 'held' } // the source waits for the owner
  | { state: 'broken' } // the source failed
  | { state: 'moving'; share: number; waited: number }
  | { state: 'parked'; waited: number } // handed over, not picked up in this record
  | { state: 'delivered'; waited: number | null };

const LINE = /^(\d{1,2}:\d{2}:\d{2})?\s*(?:\[([^\]]+)\]\s*)?(.*)$/;
const FAILED = new Set(['failed', 'failure', 'error']);
const DONE = new Set(['done', 'completed', 'closed']);
const RUNNING = new Set(['in-progress', 'in_progress', 'active', 'running']);

/** The causes a record names: the id of an event, and the id of the event before it. */
export type Causes = Readonly<Record<string, string>>;

function toneOf(tag: string, text: string): EventTone {
  if (tag === 'fail' || tag === 'error') return 'fail';
  if (tag === 'warn') return 'warn';
  if (/waiting for your approval/i.test(text)) return 'approval';
  if (tag === 'done') return 'done';
  return 'step';
}

export const eventId = (taskId: string, clock: string) => `${taskId}@${clock}`;

export function buildRun(tasks: readonly SavantTask[], causes: Causes = {}): Run {
  const timeline = buildTimeline(tasks);
  const events: RunEvent[] = [];
  for (const task of tasks) {
    const taskId = String(task.task_id);
    let before = -Infinity;
    (Array.isArray(task.stepLog) ? task.stepLog : []).forEach((line, index) => {
      const [, clock = '', tag = '', text = ''] = LINE.exec(String(line)) ?? [];
      const at = parseClock(`${clock} `);
      const late = at === null || at < before || !timeline.hasTime || at > timeline.maxEnd;
      if (!late) before = at;
      const id = clock ? eventId(taskId, clock) : `${taskId}#${index}`;
      events.push({
        id: events.some((event) => event.id === id) ? `${id}#${index}` : id,
        at,
        clock,
        taskId,
        tag,
        text,
        tone: toneOf(tag, text),
        late,
        causeId: causes[id] ?? null,
      });
    });
  }
  const key = (event: RunEvent) => (event.late || event.at === null ? Infinity : event.at);
  events.sort((a, b) => (key(a) === key(b) ? 0 : key(a) - key(b)));
  return {
    tasks,
    timeline,
    rows: new Map(timeline.rows.map((row) => [String(row.task.task_id), row])),
    events,
    hasTime: timeline.hasTime,
    start: timeline.minStart,
    end: timeline.maxEnd,
  };
}

/** What the record says about a task now. */
export function finalPhase(task: SavantTask): Phase {
  const status = String(task.status ?? '')
    .trim()
    .toLowerCase();
  if (FAILED.has(status)) return 'failed';
  if (DONE.has(status)) return 'done';
  if (RUNNING.has(status)) {
    return String(task.gateState ?? '').toUpperCase() === 'AWAITING APPROVAL'
      ? 'approval'
      : 'running';
  }
  if (status === 'ready') return 'ready';
  if (['blocked', 'hold', 'on-hold'].includes(status)) return 'blocked';
  return 'waiting';
}

/** The state of a task at a moment. `at` null is the latest state in the record. */
export function phaseAt(run: Run, taskId: string, at: number | null): Phase {
  const row = run.rows.get(taskId);
  if (!row) return 'unknown';
  const last = finalPhase(row.task);
  if (at === null) return last;
  if (row.start === null || row.end === null) {
    // A finished task without a clock did finish, but nobody knows when.
    if (last === 'done' || last === 'failed') return 'unknown';
    return ready(run, row, at) ? 'queued' : 'waiting';
  }
  if (at < row.start) return ready(run, row, at) ? 'queued' : 'waiting';
  if (at >= row.end) return last;
  let shown: Phase = 'running';
  for (const event of run.events) {
    if (event.taskId !== taskId || event.late || event.at === null || event.at > at) continue;
    shown = event.tone === 'approval' ? 'approval' : 'running';
  }
  return shown;
}

function ready(run: Run, row: TimelineRow, at: number): boolean {
  return (row.task.depends_on ?? []).every((id) => {
    const source = run.rows.get(String(id));
    if (!source) return true;
    return source.end !== null && at >= source.end && finalPhase(source.task) === 'done';
  });
}

/** Seconds the task had worked at a moment. Null when the record holds no times for it. */
export function spentAt(run: Run, taskId: string, at: number | null): number | null {
  const row = run.rows.get(taskId);
  if (!row || row.start === null || row.end === null) return null;
  if (at !== null && at < row.start) return null;
  return Math.min(row.end, at ?? row.end) - row.start;
}

/** A handover is real: it leaves when the source is finished and lands when the target starts. */
export function handoverAt(
  run: Run,
  sourceId: string,
  targetId: string,
  at: number | null,
): Handover {
  const source = run.rows.get(sourceId);
  const target = run.rows.get(targetId);
  const phase = phaseAt(run, sourceId, at);
  if (phase === 'failed') return { state: 'broken' };
  if (!source || !target) return { state: 'idle' };
  const now = at ?? run.end;
  if (target.start !== null && now >= target.start) {
    const waited = source.end === null ? null : target.start - source.end;
    return { state: 'delivered', waited: waited !== null && waited >= 0 ? waited : null };
  }
  if (phase === 'approval') return { state: 'held' };
  if (phase !== 'done' || source.end === null) return { state: 'idle' };
  const waited = Math.max(0, now - source.end);
  if (target.start === null) return { state: 'parked', waited };
  return { state: 'moving', waited, share: waited / Math.max(1, target.start - source.end) };
}

/** The lines written up to a moment, and how many come after it. */
export function eventsUntil(run: Run, at: number | null): { shown: RunEvent[]; later: number } {
  if (at === null) return { shown: [...run.events], later: 0 };
  const shown = run.events.filter((event) => !event.late && event.at !== null && event.at <= at);
  return { shown, later: run.events.length - shown.length };
}

export interface CriticalPath {
  /** From the first task to the last. */
  ids: readonly string[];
  work: number;
  waited: number;
  longestWait: { taskId: string; seconds: number } | null;
}

export function criticalPath(run: Run): CriticalPath {
  const ids = [...run.timeline.criticalIds].reverse();
  const path: CriticalPath = { ids, work: 0, waited: 0, longestWait: null };
  for (const id of ids) {
    const row = run.rows.get(id);
    if (!row) continue;
    path.work += row.duration;
    if (!row.wait) continue;
    path.waited += row.wait.seconds;
    if (row.wait.seconds > (path.longestWait?.seconds ?? 0)) {
      path.longestWait = { taskId: id, seconds: row.wait.seconds };
    }
  }
  return path;
}

export function isCriticalEdge(path: CriticalPath, sourceId: string, targetId: string): boolean {
  const index = path.ids.indexOf(sourceId);
  return index >= 0 && path.ids[index + 1] === targetId;
}

const two = (value: number) => String(value).padStart(2, '0');

/** 35 050 seconds is "09:44:10". */
export function clockText(seconds: number): string {
  const whole = Math.floor(seconds);
  return `${two(Math.floor(whole / 3600) % 24)}:${two(Math.floor(whole / 60) % 60)}:${two(whole % 60)}`;
}
