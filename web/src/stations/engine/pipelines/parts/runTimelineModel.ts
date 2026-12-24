import type { SavantTask } from '../../../../data/savant';

export interface TimelineWait {
  from: number;
  to: number;
  seconds: number;
}

export interface TimelineRow {
  task: SavantTask;
  start: number | null;
  end: number | null;
  duration: number;
  queued: boolean;
  wait: TimelineWait | null;
  critical: boolean;
}

export interface TimelineModel {
  rows: TimelineRow[];
  hasTime: boolean;
  minStart: number;
  maxEnd: number;
  snapshot: number | null;
  criticalIds: string[];
}

const two = (n: number) => String(n).padStart(2, '0');

export const parseClock = (line: string): number | null => {
  const m = /^(\d{1,2}):(\d{2}):(\d{2})(?:\s|$)/.exec(line);
  if (!m) return null;
  const h = Number(m[1] ?? -1);
  const min = Number(m[2] ?? -1);
  const s = Number(m[3] ?? -1);
  if (h < 0 || h > 23 || min < 0 || min > 59 || s < 0 || s > 59) return null;
  return h * 3600 + min * 60 + s;
};

export const firstClock = (task: SavantTask): number | null => {
  const log: unknown = task.stepLog;
  if (!Array.isArray(log)) return null;
  for (const line of log) {
    if (typeof line !== 'string') continue;
    const t = parseClock(line);
    if (t !== null) return t;
  }
  return null;
};

// "14m 20s" -> 860 seconds. Unparsable or empty values are zero.
export const parseElapsed = (raw: string): number => {
  const m = /^(?:(\d+)\s*h\s*)?(?:(\d+)\s*m\s*)?(?:(\d+)\s*s\s*)?$/.exec(String(raw ?? '').trim());
  if (!m) return 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
};

export const fmtClock = (sec: number) =>
  `${two(Math.floor(sec / 3600) % 24)}:${two(Math.floor((sec % 3600) / 60))}`;

export const fmtDuration = (sec: number): string => {
  const total = Math.max(0, Math.round(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}h ${two(m)}m`;
  if (m > 0) return `${m}m ${two(s)}s`;
  return `${s}s`;
};

/**
 * Only tasks with a real elapsed span set the time domain, so queued or future
 * clock lines cannot stretch the axis. Waits run from the latest finished
 * dependency to the task start. The critical chain is the heaviest weighted path.
 */
export function buildTimeline(tasks: readonly SavantTask[]): TimelineModel {
  const sorted = [...tasks].sort((a, b) => a.seq - b.seq);
  const base = sorted.map((task) => {
    const first = firstClock(task);
    const duration = parseElapsed(task.elapsed);
    const timed = first !== null && duration > 0;
    return {
      task,
      start: timed ? first : null,
      end: timed ? first + duration : null,
      duration: timed ? duration : 0,
      queued: !timed && first !== null,
    };
  });

  let minStart = Infinity;
  let maxEnd = -Infinity;
  for (const row of base) {
    if (row.start === null || row.end === null) continue;
    minStart = Math.min(minStart, row.start);
    maxEnd = Math.max(maxEnd, row.end);
  }
  const hasTime = Number.isFinite(minStart);

  const timedById = new Map<string, (typeof base)[number]>();
  for (const row of base) {
    if (row.start !== null && row.end !== null) timedById.set(String(row.task.task_id), row);
  }

  const memo = new Map<string, number>();
  const chain = (id: string, stack: Set<string>): number => {
    const known = memo.get(id);
    if (known !== undefined) return known;
    const row = timedById.get(id);
    if (!row || stack.has(id)) return 0;
    stack.add(id);
    let best = 0;
    for (const dep of row.task.depends_on ?? []) {
      best = Math.max(best, chain(String(dep), stack));
    }
    stack.delete(id);
    const total = row.duration + best;
    memo.set(id, total);
    return total;
  };

  const criticalIds = new Set<string>();
  let chainEnd: string | null = null;
  let chainTotal = -1;
  for (const row of base) {
    const id = String(row.task.task_id);
    if (!timedById.has(id)) continue;
    const total = chain(id, new Set());
    if (total > chainTotal) {
      chainTotal = total;
      chainEnd = id;
    }
  }
  while (chainEnd && !criticalIds.has(chainEnd)) {
    criticalIds.add(chainEnd);
    const row = timedById.get(chainEnd);
    let next: string | null = null;
    let nextTotal = -1;
    for (const dep of row?.task.depends_on ?? []) {
      const depId = String(dep);
      if (!timedById.has(depId)) continue;
      const depTotal = chain(depId, new Set());
      if (depTotal > nextTotal) {
        nextTotal = depTotal;
        next = depId;
      }
    }
    chainEnd = next;
  }

  const rows: TimelineRow[] = base.map((row) => {
    let readyAt: number | null = null;
    for (const dep of row.task.depends_on ?? []) {
      const depRow = timedById.get(String(dep));
      if (depRow?.end == null) continue;
      readyAt = readyAt === null ? depRow.end : Math.max(readyAt, depRow.end);
    }
    const wait =
      row.start !== null && readyAt !== null && row.start > readyAt
        ? { from: readyAt, to: row.start, seconds: row.start - readyAt }
        : null;
    return { ...row, wait, critical: criticalIds.has(String(row.task.task_id)) };
  });

  return {
    rows,
    hasTime,
    minStart: hasTime ? minStart : 0,
    maxEnd: hasTime ? maxEnd : 0,
    snapshot: hasTime ? maxEnd : null,
    criticalIds: [...criticalIds],
  };
}
