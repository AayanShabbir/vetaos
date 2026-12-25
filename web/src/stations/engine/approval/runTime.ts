import type { LedgerRun } from '../../../ledger/ledgerContract';

/** The runs that share one scale. Older ones would press the newest into a corner. */
export const MOST = 24;

export interface TimeScale {
  from: number;
  /** The last moment the ledger knows. The scale goes on a little after it, where open runs run. */
  last: number;
  /** A place on the scale, from 0 to 100. */
  at: (ms: number) => number;
}

export function scaleOf(runs: readonly LedgerRun[]): TimeScale | null {
  const starts = runs.map((run) => Date.parse(run.started_at)).filter(Number.isFinite);
  if (!starts.length) return null;
  const ends = runs.map((run) => Date.parse(run.ended_at ?? '')).filter(Number.isFinite);
  const from = Math.min(...starts);
  const last = Math.max(...starts, ...ends);
  const to = last + Math.max(1000, (last - from) * 0.12);
  return { from, last, at: (ms) => ((ms - from) / (to - from)) * 100 };
}

/** Where the bar of a run stands. Without an end it goes to the edge and stays open. */
export function barOf(run: LedgerRun, scale: TimeScale) {
  const start = scale.at(Date.parse(run.started_at));
  const end = Date.parse(run.ended_at ?? '');
  const open = !Number.isFinite(end);
  return { start, end: open ? 100 : scale.at(end), open };
}

/** "5m 40s", or that no end is recorded. A run without an end has no length, not a length of 0. */
export function lengthOf(run: LedgerRun): string {
  const ms = Date.parse(run.ended_at ?? '') - Date.parse(run.started_at);
  if (!Number.isFinite(ms) || ms < 0) return 'no end recorded';
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? `${minutes}m ${seconds % 60}s` : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
