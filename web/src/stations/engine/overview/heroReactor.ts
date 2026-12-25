import { DEMO_SNAPSHOT } from '../../../data/savant';
import type { HarnessProvenance } from '../../../data/engineProvenance';
import type { LedgerReadResult } from '../../../ledger/ledgerContract';
import { buildAgents } from '../map/mapModel';
import { arrange } from '../reactor/layout';
import { reactorStateFrom } from '../reactor/reactorStateFrom';
import type { ReactorState, ReactorToolState } from '../reactor/types';
import { toolsThatNeedYou } from './overviewNeeds';
import { tokensFor } from './overviewSample';
import { HOUR, isAlive, runSignal, type DeckRun } from './overviewRuns';
import { SAMPLE_NOW, SAMPLE_RUNS } from './overviewStory';
import type { OverviewRuns } from './useOverviewRuns';

const DAY = 24 * HOUR;
const ms = (run: DeckRun) => run.end ?? run.waitsFrom ?? run.start;

/** What a tool's own runs say about it. A failure counts for an hour, or until the tool ran again. */
function stateOf(own: readonly DeckRun[], now: number): ReactorToolState {
  if (own.some(isAlive)) return 'running';
  const last = own.filter((run) => run.end !== null).sort((a, b) => b.end! - a.end!)[0];
  return last?.state === 'failed' && last.end! >= now - HOUR ? 'failed' : 'idle';
}

/** The sample tools, read from the same example runs and needs as every other panel of the Overview. */
export function sampleToolStates(): ReadonlyMap<string, ReactorToolState> {
  const waiting = toolsThatNeedYou();
  return new Map(
    buildAgents().map((agent) => [
      agent.id,
      !agent.signedIn
        ? 'signed-out'
        : waiting.has(agent.id)
          ? 'waiting'
          : stateOf(SAMPLE_RUNS.filter((run) => run.tool === agent.id), SAMPLE_NOW),
    ]),
  );
}

const count = (runs: readonly DeckRun[], fits: (run: DeckRun) => boolean) => runs.filter(fits).length;

/**
 * What the Reactor shows on the Overview. It speaks of the same runs as the panels around it: the ledger when it
 * was read, the example runs without a desktop app, and not known when the ledger could not be read.
 */
export function heroReactorState(
  sampled: boolean,
  runs: OverviewRuns['runs'],
  reason: string | undefined,
  ledger: LedgerReadResult | null,
): ReactorState {
  const agents = buildAgents();
  const base = {
    agents,
    workToday: (id: string) => tokensFor(id).at(-1) ?? null,
    dayStart: SAMPLE_NOW - (SAMPLE_NOW % DAY),
  };
  if (!sampled || !runs) {
    const state = reactorStateFrom({ ...base, tasks: null, tasksAsOf: null, ledger: runs ? ledger : null });
    if (!runs) return { ...state, source: { state: 'unknown', asOf: null, reason } };
    // A lost run hides nothing about the ones that are known to run, which the counts beside it name.
    return { ...state, alive: state.alive ?? (count(runs, (run) => run.state === 'running') || null) };
  }
  const sample = reactorStateFrom({
    ...base,
    tasks: DEMO_SNAPSHOT.tasks,
    tasksAsOf: new Date(SAMPLE_NOW).toISOString(),
    ledger: null,
  });
  const states = sampleToolStates();
  const waits = (run: DeckRun) => isAlive(run) && run.waitsFrom !== undefined;
  return {
    ...sample,
    tools: sample.tools.map((tool) => {
      const own = runs.filter((run) => run.tool === tool.id);
      return {
        ...tool,
        state: states.get(tool.id) ?? 'unknown',
        active: count(own, isAlive),
        lastEventAt: own.length ? new Date(Math.max(...own.map(ms))).toISOString() : null,
      };
    }),
    stages: {
      waiting: count(runs, (run) => run.state === 'queued'),
      running: count(runs, (run) => isAlive(run) && !waits(run)),
      checking: 0,
      needsYou: count(runs, waits),
      doneToday: count(runs, (run) => runSignal(run).tone === 'ok' && (run.end ?? 0) >= base.dayStart),
    },
    alive: count(runs, isAlive),
  };
}

/** The Reactor's place around its frame, in the style sheet: the padding, and the least height with counts beside. */
const EDGE = 24;
const LOW = 376;

/**
 * If the counts stand beside the machine, from the size of their panel alone. The Reactor then has the whole
 * height and comes to the same answer. It never depends on what the answer changes, so it cannot swing.
 */
export const countsBeside = (width: number, height: number): boolean =>
  arrange(width - EDGE, Math.max(LOW, height) - EDGE).beside;

export type ToolStatus = HarnessProvenance['holoStatus'] | 'failed';

/** The five words of the tool list, from the Reactor's six. */
export const statusOf = (state: ReactorToolState): ToolStatus =>
  state === 'running'
    ? 'working'
    : state === 'waiting'
      ? 'attention'
      : state === 'failed'
        ? 'failed'
        : state === 'signed-out'
          ? 'offline'
          : 'idle';
