import type { LedgerRun, LedgerRunState } from '../../../ledger/ledgerContract';
import type { Signal } from '../../../components/deck';

/** One run as the Overview draws it, from the ledger or from the sample. Times are milliseconds since 1970. */
export interface DeckRun {
  id: string;
  title: string;
  /** Harness id. Null when the source does not say which tool ran. */
  tool: string | null;
  state: LedgerRunState;
  start: number;
  end: number | null;
  /** Since when it has waited for the owner. */
  waitsFrom?: number;
  /** Events in each minute from the start. Left out when nobody counted them. */
  beat?: readonly number[];
  /** The task it works on, when that task is in the pipeline. */
  taskId?: string;
}

export const HOUR = 3_600_000;
export const MINUTE = 60_000;

export function runsFromLedger(runs: readonly LedgerRun[]): DeckRun[] {
  return runs.map((run) => ({
    id: run.run_id,
    title: run.command_id,
    tool: null,
    state: run.state,
    start: Date.parse(run.started_at),
    end: run.ended_at === null ? null : Date.parse(run.ended_at),
  }));
}

export const isAlive = (run: DeckRun) => run.state === 'running' || run.state === 'stopping';

const STATE_SIGNAL: Record<LedgerRunState, Signal> = {
  failed: { tone: 'fail', word: 'failed' },
  unknown: { tone: 'idle', word: 'not known' },
  // It waits for nobody, so it is not amber.
  stopping: { tone: 'run', word: 'stopping' },
  running: { tone: 'run', word: 'running' },
  queued: { tone: 'idle', word: 'queued' },
  cancelled: { tone: 'idle', word: 'cancelled' },
  succeeded: { tone: 'ok', word: 'done' },
};

export const runSignal = (run: DeckRun): Signal =>
  isAlive(run) && run.waitsFrom !== undefined ? { tone: 'wait', word: 'waits for you' } : STATE_SIGNAL[run.state];

const SEVERITY: Record<Signal['tone'], number> = { fail: 4, wait: 3, idle: 2, run: 1, ok: 0 };

/** The run in the worst state, the newest first among equals. */
export function worstRun(runs: readonly DeckRun[]): DeckRun | null {
  return (
    [...runs].sort(
      (a, b) => SEVERITY[runSignal(b).tone] - SEVERITY[runSignal(a).tone] || b.start - a.start,
    )[0] ?? null
  );
}

export interface SinceBin {
  from: number;
  done: number;
  broke: number;
}

/** What ended after `from`, in equal slices of time. */
export function endedSince(runs: readonly DeckRun[], from: number, to: number, slices: number) {
  const size = (to - from) / slices;
  const bins: SinceBin[] = Array.from({ length: slices }, (_, i) => ({ from: from + i * size, done: 0, broke: 0 }));
  const broken: DeckRun[] = [];
  let done = 0;
  for (const run of runs) {
    if (run.end === null || run.end < from || run.end > to) continue;
    const bin = bins[Math.min(slices - 1, Math.floor((run.end - from) / size))]!;
    if (run.state === 'succeeded') {
      done += 1;
      bin.done += 1;
    } else if (run.state === 'failed') {
      broken.push(run);
      bin.broke += 1;
    }
  }
  broken.sort((a, b) => b.end! - a.end!);
  return { done, broken, bins };
}

/** Everything that cannot start before `id` is finished, directly or further down the line. */
export function heldBy(
  tasks: readonly { id: string; dependsOn: readonly string[]; done: boolean }[],
  id: string,
): string[] {
  const held = new Set<string>();
  const queue = [id];
  while (queue.length) {
    const from = queue.shift()!;
    for (const task of tasks) {
      if (task.done || held.has(task.id) || task.id === id || !task.dependsOn.includes(from)) continue;
      held.add(task.id);
      queue.push(task.id);
    }
  }
  return [...held];
}

export type Runway = { state: 'unknown' } | { state: 'lasts' } | { state: 'out'; at: number };

/** When a plan is used up at the present rate, or that it lasts until it resets. */
export function runway({
  used,
  limit,
  perHour,
  now,
  resetsAt,
}: {
  used: number | null;
  limit: number;
  perHour: number | null;
  now: number;
  resetsAt: number;
}): Runway {
  if (used === null) return { state: 'unknown' };
  if (used >= limit) return { state: 'out', at: now };
  if (perHour === null) return { state: 'unknown' };
  const at = perHour > 0 ? now + ((limit - used) / perHour) * HOUR : Infinity;
  return at < resetsAt ? { state: 'out', at } : { state: 'lasts' };
}

/** "27m", "4h 05m": how long something has taken or waited. */
export function spanShort(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / MINUTE));
  if (minutes < 60) return `${minutes}m`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, '0')}m`;
  return `${Math.floor(minutes / 1440)}d`;
}

/** Clock time. The sample has its own clock in UTC; live times are in the viewer's zone. */
export function clockText(ms: number, zone?: string): string {
  return new Date(ms).toLocaleTimeString('en-GB', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
}
