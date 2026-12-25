import { heatStep } from '../../../components/deck/heat';
import { isAlive, MINUTE, type DeckRun } from './overviewRuns';

export interface RunLane {
  id: string;
  label: string;
  /** Set when every run in the lane is of this tool. */
  tool: string | null;
  runs: readonly DeckRun[];
}

/** Until when a run fills the picture: its end, or now while it has none. Null when its end was never recorded. */
export function drawnTo(run: DeckRun, now: number): number | null {
  if (run.end !== null) return run.end;
  return isAlive(run) || run.state === 'queued' ? now : null;
}

/** One lane a tool, in the order given. Runs without a tool get a lane each, the newest first. */
export function runLanes(
  runs: readonly DeckRun[],
  tools: readonly { id: string; name: string }[],
  from: number,
  to: number,
): RunLane[] {
  const seen = runs.filter((run) => run.start <= to && (drawnTo(run, to) ?? run.start) >= from);
  const lanes: RunLane[] = tools.flatMap(({ id, name }) => {
    const own = seen.filter((run) => run.tool === id);
    return own.length ? [{ id, label: name, tool: id, runs: own }] : [];
  });
  const rest = seen.filter((run) => !tools.some((tool) => tool.id === run.tool)).sort((a, b) => b.start - a.start);
  return [...lanes, ...rest.map((run) => ({ id: run.id, label: run.title, tool: null, runs: [run] }))];
}

export interface BeatCell {
  from: number;
  to: number;
  /** -1 is a minute nobody counted. */
  step: number;
}

/** The minutes of a run that were counted, cut to the picture. */
export function beatCells(run: DeckRun, from: number, to: number, top: number): BeatCell[] {
  const end = Math.min(run.waitsFrom ?? drawnTo(run, to) ?? run.start, to);
  if (!run.beat) return [];
  return run.beat.flatMap((value, minute) => {
    const start = run.start + minute * MINUTE;
    const stop = Math.min(start + MINUTE, end);
    return stop <= from || start >= end ? [] : [{ from: Math.max(from, start), to: stop, step: heatStep(value, top) }];
  });
}
