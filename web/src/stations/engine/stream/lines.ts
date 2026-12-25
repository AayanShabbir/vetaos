import { whole } from '../../../components/deck/format';
import type { LedgerRun, LedgerRunState } from '../../../ledger/ledgerContract';

export type LineKind = 'says' | 'call' | 'output' | 'done' | 'failed' | 'waits' | 'state';

/** The place in this list is the number the filter uses, so filter.rs has the same order. */
export const KINDS: readonly LineKind[] = ['says', 'call', 'output', 'done', 'failed', 'waits', 'state'];
export const CALL = KINDS.indexOf('call');
export const DONE = KINDS.indexOf('done');
export const FAILED = KINDS.indexOf('failed');
export const WAITS = KINDS.indexOf('waits');
/** What the ledger says of a run that is neither at work nor ended well or badly: queued, stopping, cancelled. */
export const STATE = KINDS.indexOf('state');

/** A mark for each kind, so that none is told by colour alone. */
export const KIND_MARK: Record<LineKind, string> = {
  says: '›',
  call: '▸',
  output: '·',
  done: '■',
  failed: '▲',
  waits: '◆',
  state: '○',
};
/** A failure that the run got past. Hollow and in steel: red is only for one that is still open. */
export const PAST_MARK = '△';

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
  /** What it works on, and the ledger's own word for its state. The sample has neither. */
  what?: string;
  state?: string;
  /** When it began and ended, as the ledger says. The end is null while it is at work, and absent when it is not known. */
  span?: { from: number; to?: number | null };
  /** Runs with the same number try the same work, so a later one can get past a failure of an earlier one. */
  work?: number;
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

/** A number of lines in words, so that one is not "1 lines". */
export const linesText = (count: number) => `${whole(count)} ${count === 1 ? 'line' : 'lines'}`;

export function tookText(took: number | null): string {
  if (took === null) return '';
  if (took < 1000) return `${Math.round(took)} ms`;
  if (took < 60_000) return `${(took / 1000).toFixed(1)} s`;
  if (took >= 3_600_000) return `${Math.floor(took / 3_600_000)} h ${pad(Math.floor((took % 3_600_000) / 60_000))} m`;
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

const ENDED: Partial<Record<LedgerRunState, number>> = { succeeded: DONE, failed: FAILED, cancelled: STATE };

function endOf({ state, ended_at }: LedgerRun): number | null | undefined {
  if (ended_at !== null) return Date.parse(ended_at);
  return state === 'running' || state === 'stopping' ? null : undefined;
}

/** One line for a run without an end time. Only `running` is a call that is still open. */
function openLine({ command_id: work, state }: LedgerRun): { kind: number; text: string } {
  if (state === 'running') return { kind: CALL, text: `${work} is running` };
  if (state === 'unknown') return { kind: STATE, text: `${work}: state not known` };
  const ended = ENDED[state];
  if (ended !== undefined) return { kind: ended, text: `${work} ${state}, end time not known` };
  return { kind: STATE, text: `${work} is ${state}` };
}

/**
 * What the Engine ledger says about runs, as lines. It knows only when a run started and how it
 * ended, so that is all there is: no line is made up for what happened in between.
 */
export function ledgerLines(runs: readonly LedgerRun[]): { lines: StreamLine[]; names: StreamNames } {
  const lines = runs.flatMap((run, index): StreamLine[] => {
    const start = Date.parse(run.started_at);
    const base = { run: index, tool: 0, took: null };
    if (run.ended_at === null) return [{ ...base, at: start, ...openLine(run) }];
    const end = Date.parse(run.ended_at);
    const kind = ENDED[run.state] ?? STATE;
    const how = run.state in ENDED ? run.state : 'ended, result not known';
    return [
      { ...base, at: start, kind: CALL, text: `${run.command_id} started` },
      { ...base, at: end, kind, text: `${run.command_id} ${how}`, took: Math.max(0, end - start) },
    ];
  });
  lines.sort((a, b) => a.at - b.at);
  const work = runs.map((run) => runs.findIndex((one) => one.command_id === run.command_id));
  return {
    lines,
    names: {
      runs: runs.map((run, index) => ({
        name: run.run_id,
        by: null,
        what: run.command_id,
        state: run.state === 'unknown' ? 'not known' : run.state,
        work: work[index],
        span: run.state === 'queued' ? undefined : { from: Date.parse(run.started_at), to: endOf(run) },
      })),
      tools: ['ledger'],
    },
  };
}

/** The same line in a newer read, where every place can be another one. -1 when it is gone. */
export function sameLine(line: StreamLine, names: StreamNames, lines: readonly StreamLine[], next: StreamNames): number {
  const name = names.runs[line.run]?.name;
  return lines.findIndex((one) => next.runs[one.run]?.name === name && (one.took === null) === (line.took === null));
}
