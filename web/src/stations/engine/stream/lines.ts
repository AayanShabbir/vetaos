import type { LedgerRun } from '../../../ledger/ledgerContract';

export type LineKind = 'says' | 'call' | 'output' | 'done' | 'failed' | 'waits';

/** The place in this list is the number the filter uses, so filter.rs has the same order. */
export const KINDS: readonly LineKind[] = ['says', 'call', 'output', 'done', 'failed', 'waits'];
export const FAILED = KINDS.indexOf('failed');
export const WAITS = KINDS.indexOf('waits');

/** A mark for each kind, so that none is told by colour alone. */
export const KIND_MARK: Record<LineKind, string> = {
  says: '›',
  call: '▸',
  output: '·',
  done: '■',
  failed: '▲',
  waits: '◆',
};

export interface StreamLine {
  /** Milliseconds since 1970. */
  at: number;
  /** Places in the feed's lists of runs and tools. */
  run: number;
  tool: number;
  kind: number;
  text: string;
  /** How long the call took, in milliseconds. Null when the line does not end a call. */
  took: number | null;
}

export interface StreamRun {
  name: string;
  /** Who runs it. Null when the source does not say. */
  by: string | null;
}

export interface StreamNames {
  runs: readonly StreamRun[];
  tools: readonly string[];
}

const pad = (value: number, size = 2) => String(value).padStart(size, '0');

/** Local time to the millisecond: "14:05:09.120". */
export function clockText(at: number): string {
  const time = new Date(at);
  return `${pad(time.getHours())}:${pad(time.getMinutes())}:${pad(time.getSeconds())}.${pad(time.getMilliseconds(), 3)}`;
}

export function tookText(took: number | null): string {
  if (took === null) return '';
  if (took < 1000) return `${Math.round(took)} ms`;
  if (took < 60_000) return `${(took / 1000).toFixed(1)} s`;
  return `${Math.floor(took / 60_000)} m ${pad(Math.floor((took % 60_000) / 1000))} s`;
}

/** One line as it goes to the clipboard, with tabs so that it also lands well in a sheet. */
export function lineText(line: StreamLine, names: StreamNames): string {
  return [
    new Date(line.at).toISOString(),
    names.runs[line.run]?.name ?? 'run not known',
    names.tools[line.tool] ?? 'tool not known',
    KINDS[line.kind],
    line.text,
    ...(line.took === null ? [] : [tookText(line.took)]),
  ].join('\t');
}

/**
 * What the Engine ledger says about runs, as lines. It knows only when a run started and how it
 * ended, so that is all there is: no line is made up for what happened in between.
 */
export function ledgerLines(runs: readonly LedgerRun[]): { lines: StreamLine[]; names: StreamNames } {
  const lines = runs.flatMap((run, index): StreamLine[] => {
    const start = Date.parse(run.started_at);
    const end = run.ended_at === null ? null : Date.parse(run.ended_at);
    const base = { run: index, tool: 0 };
    const first = { ...base, at: start, kind: KINDS.indexOf('call'), text: `${run.command_id} started`, took: null };
    if (end === null) return [{ ...first, text: `${run.command_id} ${run.state}` }];
    const kind = run.state === 'failed' ? FAILED : KINDS.indexOf('done');
    return [first, { ...base, at: end, kind, text: `${run.command_id} ${run.state}`, took: Math.max(0, end - start) }];
  });
  lines.sort((a, b) => a.at - b.at);
  return { lines, names: { runs: runs.map((run) => ({ name: run.run_id, by: null })), tools: ['ledger'] } };
}
