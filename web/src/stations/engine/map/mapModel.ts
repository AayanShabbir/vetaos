import type { Tone } from '../../../components/kit/kit';
import { HARNESS_PROVENANCE } from '../../../data/engineProvenance';
import { HARNESS_SPECS, canonicalHarnessName } from '../../../data/harnesses';
import { DEMO_SNAPSHOT, type SavantTask } from '../../../data/savant';
import { toolsThatNeedYou } from '../overview/overviewNeeds';
import { HARNESS_SAMPLE } from '../overview/overviewSample';
import { seconds } from '../overview/parts/hued';

/** The three places the Overview already assigns harnesses to. */
export type Place = 'Mac' | 'Rig' | 'Cloud';
export const PLACES: readonly Place[] = ['Mac', 'Rig', 'Cloud'];

export interface AgentView {
  id: string;
  name: string;
  model: string;
  place: Place;
  signedIn: boolean;
  used: number | null;
  limit: number;
  /** Null when the sample has no reading for this harness. */
  budgetPct: number | null;
  task: SavantTask | null;
  /** Task time used, as a share of its budget. */
  taskPct: number | null;
  state: Tone;
  stateLabel: string;
  lastRun: string;
  lastError: string | null;
  latestStep: string | null;
  /** Sample context use and queue depth from the checked-in harness record. */
  contextPct: number | null;
  queue: number | null;
  tools: string;
  trace: readonly string[];
}

export interface LinkView {
  id: string;
  from: Place;
  to: Place;
  /** The running task and the task that waits for it. */
  fromTask: string;
  toTask: string;
  label: string;
}

const SPEC_BY_NAME = new Map(HARNESS_SPECS.map((spec) => [canonicalHarnessName(spec.name), spec.id]));
const PROVENANCE_BY_ID = new Map(HARNESS_PROVENANCE.map((record) => [record.id, record]));

/** The static roster id for a task's harness name, or null when the name is not in the roster. */
export function harnessIdOf(name: string): string | null {
  return SPEC_BY_NAME.get(canonicalHarnessName(name)) ?? null;
}

const STATUS_RANK: Record<string, number> = {
  'in-progress': 0,
  ready: 1,
  blocked: 2,
  todo: 3,
  done: 4,
};

function taskRank(task: SavantTask): number {
  return STATUS_RANK[task.status] ?? 5;
}

const STATUS_WORD: Record<string, string> = {
  'in-progress': 'In progress',
  ready: 'Ready',
  blocked: 'Blocked',
  todo: 'Queued',
  done: 'Done',
};

export function taskStateText(task: SavantTask): string {
  const word = STATUS_WORD[task.status] ?? task.status;
  const gate = task.gateState ? task.gateState.toLowerCase().replace(/^\w/, (c) => c.toUpperCase()) : '';
  return gate ? `${word} · ${gate}` : word;
}

/** The task a harness is known by now: open work first, then the latest finished one. */
export function currentTaskFor(tasks: readonly SavantTask[], agentId: string): SavantTask | null {
  const own = tasks
    .filter((task) => harnessIdOf(task.harness) === agentId)
    .sort((a, b) => taskRank(a) - taskRank(b) || b.updated_at.localeCompare(a.updated_at));
  return own[0] ?? null;
}

function stateOf(signedIn: boolean, task: SavantTask | null): { state: Tone; stateLabel: string } {
  // Nothing broke: only the owner can sign in, so it waits for the owner.
  if (!signedIn) return { state: 'wait', stateLabel: 'Signed out' };
  if (!task) return { state: 'idle', stateLabel: 'Idle' };
  if (task.status === 'in-progress') {
    return task.gateState === 'AWAITING APPROVAL'
      ? { state: 'wait', stateLabel: 'Needs you' }
      : { state: 'ok', stateLabel: 'Running' };
  }
  if (task.status === 'ready') return { state: 'wait', stateLabel: 'Ready' };
  // It waits on other work and nothing failed, so it is steel, as in Pipelines.
  if (task.status === 'blocked') return { state: 'idle', stateLabel: 'Blocked' };
  if (task.status === 'done') return { state: 'ok', stateLabel: 'Done' };
  return { state: 'idle', stateLabel: 'Queued' };
}

function taskPctOf(task: SavantTask | null): number | null {
  if (!task || task.status === 'done') return null;
  const budget = seconds(task.budget);
  if (budget <= 0) return null;
  return Math.min(100, (seconds(task.elapsed) / budget) * 100);
}

/** One entry per roster harness, with the machine, task, state and budget the Overview samples give it. */
export function buildAgents(tasks: readonly SavantTask[] = DEMO_SNAPSHOT.tasks): AgentView[] {
  return HARNESS_SPECS.flatMap((spec) => {
    const sample = HARNESS_SAMPLE[spec.id];
    if (!sample) return [];
    const record = PROVENANCE_BY_ID.get(spec.id);
    const read = Number.parseInt(record?.sampleContextPct ?? '', 10);
    const contextPct = Number.isNaN(read) ? null : Math.max(0, Math.min(100, read));
    const task = currentTaskFor(tasks, spec.id);
    const { state, stateLabel } = stateOf(sample.signedIn, task);
    return [
      {
        id: spec.id,
        name: spec.name,
        model: spec.model,
        place: sample.machine,
        signedIn: sample.signedIn,
        used: sample.used,
        limit: sample.limit,
        budgetPct: sample.used === null ? null : Math.min(100, (sample.used / sample.limit) * 100),
        task,
        taskPct: taskPctOf(task),
        state,
        stateLabel,
        lastRun: sample.lastRun,
        lastError: sample.lastError,
        latestStep: task?.stepLog?.length ? task.stepLog[task.stepLog.length - 1]! : null,
        contextPct,
        queue: record?.sampleQueue ?? null,
        tools: record?.sampleTools ?? '—',
        trace: record?.sampleTrace ?? [],
      },
    ];
  });
}

/**
 * A line for each open task that depends on a task still running on another place.
 * Same-place handovers stay on the place list and get no line.
 */
export function buildLinks(
  tasks: readonly SavantTask[] = DEMO_SNAPSHOT.tasks,
  agents: readonly AgentView[] = buildAgents(tasks),
): LinkView[] {
  const byId = new Map(tasks.map((task) => [task.task_id, task]));
  const placeOf = (task: SavantTask): Place | null => {
    const id = harnessIdOf(task.harness);
    return agents.find((agent) => agent.id === id)?.place ?? null;
  };
  return tasks.flatMap((task) => {
    if (task.status === 'done') return [];
    const to = placeOf(task);
    if (!to) return [];
    return task.depends_on.flatMap((depId) => {
      const dep = byId.get(depId);
      if (!dep || dep.status !== 'in-progress') return [];
      const from = placeOf(dep);
      if (!from || from === to) return [];
      return [
        {
          id: `${dep.task_id}-${task.task_id}`,
          from,
          to,
          fromTask: dep.task_id,
          toTask: task.task_id,
          label: `${dep.title} on ${from} is still running for ${task.title} on ${to}`,
        },
      ];
    });
  });
}

export function agentsOn(agents: readonly AgentView[], place: Place): AgentView[] {
  return agents.filter((agent) => agent.place === place);
}

export interface PlaceSummary {
  agents: number;
  working: number;
  needs: number;
  usedTotal: number | null;
  limitTotal: number;
  unreported: number;
}

export function summarizePlace(agents: readonly AgentView[]): PlaceSummary {
  const waiting = toolsThatNeedYou();
  const reported = agents.filter((agent) => agent.used !== null);
  return {
    agents: agents.length,
    working: agents.filter((agent) => agent.task?.status === 'in-progress').length,
    needs: agents.filter((agent) => waiting.has(agent.id)).length,
    usedTotal: reported.length ? reported.reduce((sum, agent) => sum + (agent.used ?? 0), 0) : null,
    limitTotal: reported.reduce((sum, agent) => sum + agent.limit, 0),
    unreported: agents.length - reported.length,
  };
}

export function budgetText(summary: PlaceSummary): string {
  const head = summary.usedTotal === null ? 'Not reported' : `${summary.usedTotal} of ${summary.limitTotal}`;
  return summary.unreported ? `${head} · ${summary.unreported} not reported` : head;
}

/** The open task a place should hand to Pipelines: running first, then ready, blocked, queued. */
export function openTaskForPlace(
  tasks: readonly SavantTask[],
  agents: readonly AgentView[],
  place: Place,
): SavantTask | null {
  const ids = new Set(agentsOn(agents, place).map((agent) => agent.id));
  const own = tasks
    .filter((task) => task.status !== 'done' && ids.has(harnessIdOf(task.harness) ?? ''))
    .sort((a, b) => taskRank(a) - taskRank(b) || b.updated_at.localeCompare(a.updated_at));
  return own[0] ?? null;
}

/** The agent a place should hand to Fleet: one waiting on you first, then any. */
export function firstAgentForPlace(agents: readonly AgentView[], place: Place): AgentView | undefined {
  const own = agentsOn(agents, place);
  return own.find((agent) => agent.state === 'wait') ?? own.find((agent) => agent.state === 'ok') ?? own[0];
}

/** Every sample task whose harness runs on this place. */
export function tasksOnPlace(
  tasks: readonly SavantTask[],
  agents: readonly AgentView[],
  place: Place,
): SavantTask[] {
  const ids = new Set(agentsOn(agents, place).map((agent) => agent.id));
  return tasks.filter((task) => ids.has(harnessIdOf(task.harness) ?? ''));
}

export function taskTone(task: SavantTask): Tone {
  if (task.status === 'in-progress') return task.gateState === 'AWAITING APPROVAL' ? 'wait' : 'ok';
  if (task.status === 'ready') return 'wait';
  if (task.status === 'done') return 'ok';
  return 'idle';
}
