import { mapTaskStage, type SavantTask } from '../../../data/savant';
import type { LedgerReadResult } from '../../../ledger/ledgerContract';
import type { AgentView } from '../map/mapModel';
import { harnessIdOf } from '../map/mapModel';
import type { ReactorStages, ReactorState, ReactorTool, ReactorToolState } from './types';

export interface ReactorInputs {
  /** `buildAgents()`: the roster with login, limit and current task. */
  agents: readonly AgentView[];
  /** The task list behind the roster. Null: no task list was read. */
  tasks: readonly SavantTask[] | null;
  /** When the task list was read. */
  tasksAsOf: string | null;
  /** Work done today for each tool, in one unit for all (the Overview counts output tokens). Null: not read. */
  workToday: (toolId: string) => number | null;
  /** First moment of "today", in ms. The caller knows the owner's day; this function does not guess it. */
  dayStart: number;
  /** `useLedger().ledgerResult`. A live or cached ledger wins over the sample. */
  ledger: LedgerReadResult | null;
}

/** The first moment of the owner's day in which a reading was made. */
export function dayStartOf(iso: string): number {
  const day = new Date(iso);
  return day.setHours(0, 0, 0, 0);
}

/** The app's own reading of a task's status, whatever its spelling. */
const isOpen = (task: SavantTask) => mapTaskStage(task.status) !== 'done';
const isBlocked = (task: SavantTask) => mapTaskStage(task.status) === 'blocked';
/** The app counts a ready task as active. No tool works on it yet, so for a machine it is still waiting. */
const isActive = (task: SavantTask) =>
  mapTaskStage(task.status) === 'active' && task.status.trim().toLowerCase() !== 'ready';
const needsOwner = (task: SavantTask) => isOpen(task) && task.gateState === 'AWAITING APPROVAL';
const isRunning = (task: SavantTask) => isActive(task) && !needsOwner(task);

function stateOf(agent: AgentView, own: readonly SavantTask[]): ReactorToolState {
  if (!agent.signedIn) return 'signed-out';
  if (own.some((task) => isBlocked(task) || (isOpen(task) && task.gateState === 'BLOCKED')))
    return 'failed';
  if (own.some(needsOwner)) return 'waiting';
  return own.some(isRunning) ? 'running' : 'idle';
}

function latest(tasks: readonly SavantTask[]): string | null {
  let best: string | null = null;
  let bestMs = -Infinity;
  for (const { updated_at: at } of tasks) {
    const ms = Date.parse(at);
    if (ms > bestMs) [best, bestMs] = [at, ms];
  }
  return best;
}

/** Every task is counted once, and in one stage only. A done task that nobody verified is still being checked. */
function stagesOf(tasks: readonly SavantTask[], dayStart: number): ReactorStages {
  const stages: ReactorStages = { waiting: 0, running: 0, checking: 0, needsYou: 0, doneToday: 0 };
  for (const task of tasks) {
    if (needsOwner(task)) stages.needsYou += 1;
    else if (isActive(task)) stages.running += 1;
    else if (isOpen(task)) stages.waiting += 1;
    else if (task.gateState !== 'VERIFIED') stages.checking += 1;
    else if (Date.parse(task.updated_at) >= dayStart) stages.doneToday += 1;
  }
  return stages;
}

const unknownTool = ({ id, name }: AgentView): ReactorTool => ({
  id,
  name,
  share: null,
  active: Number.NaN,
  eventsPerSecond: Number.NaN,
  state: 'unknown',
  lastEventAt: null,
  limitLeft: null,
});

/**
 * The reactor's state from what the Overview already reads. One source at a time: a live ledger is never
 * mixed with sample tools under one LIVE mark, so what the ledger does not say stays unknown.
 */
export function reactorStateFrom({
  agents,
  tasks,
  tasksAsOf,
  workToday,
  dayStart,
  ledger,
}: ReactorInputs): ReactorState {
  if (ledger?.state === 'live' || ledger?.state === 'cached') {
    // A run in an unknown state may be alive, so the count is not known either.
    const known = ledger.runs.every((run) => run.state !== 'unknown');
    return {
      source: {
        state: ledger.state === 'live' ? 'live' : 'stale',
        asOf: ledger.fetched_at,
        reason: 'The ledger lists runs without their tool or stage.',
      },
      tools: agents.map(unknownTool),
      stages: null,
      alive: known
        ? ledger.runs.filter((run) => run.state === 'running' || run.state === 'stopping').length
        : null,
    };
  }

  if (!tasks) {
    return {
      source: {
        state: 'unknown',
        asOf: null,
        reason:
          ledger?.state === 'denied'
            ? 'Access to the ledger was denied.'
            : 'No task list was read.',
      },
      tools: agents.map(unknownTool),
      stages: null,
      alive: null,
    };
  }

  const work = agents.map((agent) => workToday(agent.id));
  const total = work.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  // With one reading missing the total is too small, and every share would be too large.
  const complete = work.every((value) => value !== null) && total > 0;

  return {
    source: { state: 'sample', asOf: tasksAsOf },
    tools: agents.map((agent, index): ReactorTool => {
      const own = tasks.filter((task) => harnessIdOf(task.harness) === agent.id);
      return {
        id: agent.id,
        name: agent.name,
        share: complete ? work[index]! / total : null,
        active: own.filter(isActive).length,
        // No store counts events yet.
        eventsPerSecond: Number.NaN,
        state: stateOf(agent, own),
        lastEventAt: latest(own),
        limitLeft:
          agent.used === null || !(agent.limit > 0)
            ? null
            : Math.max(0, 1 - agent.used / agent.limit),
      };
    }),
    stages: stagesOf(tasks, dayStart),
    alive: tasks.filter(isActive).length,
  };
}
