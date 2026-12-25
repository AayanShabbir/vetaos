import type { Source } from '../../../components/deck';
import type { Tone } from '../../../components/kit/kit';
import { planFixture, type PlanDataset } from '../../../data/enginePlan';
import { HARNESS_SPECS, canonicalHarnessName } from '../../../data/harnesses';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import { ENGINE_TAB_LABELS, type EngineTabId } from '../../../data/shell';
import type { GitHubView } from '../github/useGitHub';
import { pullKey } from '../github/pullStatus';
import { heldBy } from './overviewRuns';
import { SAMPLE_RUNS, SAMPLE_WAITS } from './overviewStory';

export interface Need {
  id: string;
  /** Work stands still until the owner says yes or no. Without it, it is only something to look at. */
  decision: boolean;
  number: string;
  /** What the owner does: approve, decide, sign in. */
  verb: string;
  title: string;
  state: string;
  tone: Tone;
  reason: string;
  actionLabel: string;
  target: EngineTabId;
  scope: string;
  /** Harness id, when the need is about one tool. */
  tool: string | null;
  /** The work that cannot go on without it. Null when nobody worked it out. */
  holds: readonly string[] | null;
  /** Since when it waits, in milliseconds since 1970. */
  since: number | null;
  /** Set when the need was read from GitHub and is not from the example set. */
  source?: Source;
  /** Chosen in the Approval tab when the need is opened. */
  pull?: string;
  /** The task whose built work waits for a yes. */
  task?: string;
}

const TASKS = DEMO_SNAPSHOT.tasks.map((task) => ({
  id: task.task_id,
  dependsOn: task.depends_on,
  done: task.status === 'done',
}));
const titleOf = (id: string) => DEMO_SNAPSHOT.tasks.find((task) => task.task_id === id)?.title ?? id;

/** The work behind each sample need is counted in the example plan and pipeline, not written down here. */
function planNeed(plan: PlanDataset): Need {
  const tasks = plan.tasks.map((task) => ({ ...task, done: task.status === 'complete' }));
  const ready = tasks.find((task) => task.status === 'ready');
  return {
    id: 'alert-01',
    decision: true,
    number: '01',
    verb: 'Decide',
    title: 'Plan step 2 awaits approval',
    state: 'Needs approval',
    tone: 'wait',
    reason: 'Human approval is required before dispatch.',
    actionLabel: 'Open Plan',
    target: 'plan',
    scope: 'Opens Plan · nothing runs.',
    tool: null,
    holds: ready ? heldBy(tasks, ready.id).map((id) => plan.tasks.find((task) => task.id === id)!.title) : [],
    since: SAMPLE_WAITS.plan,
  };
}

/** The first open pull request that the owner can approve. */
function pullNeed(github: GitHubView): Need[] {
  const pull = github.pulls.find(
    (item) => item.state === 'open' && item.review !== 'approved' && item.canApprove && item.mergeable !== false,
  );
  if (!pull) return [];
  const sample = github.source === 'sample';
  const since = sample ? SAMPLE_WAITS.pull : Date.parse(pull.updatedAt);
  return [
    {
      id: 'alert-03',
      decision: true,
      number: '03',
      verb: 'Approve',
      title: `#${pull.number} ${pull.title}`,
      state: 'Needs review',
      tone: 'wait',
      reason: 'Your review is the one that is missing.',
      actionLabel: 'Open Approval',
      target: 'approval',
      scope: 'Opens Run and approval on this pull request.',
      tool: sample ? 'claude' : null,
      // The example pull request is the built work of this task, so the two are one need.
      task: sample ? 'demo-t06' : undefined,
      holds: sample ? heldBy(TASKS, 'demo-t06').map(titleOf) : null,
      since: Number.isFinite(since) ? since : null,
      source:
        github.source === 'live' || github.source === 'cached'
          ? { state: github.source === 'live' ? 'live' : 'stale', asOf: github.fetchedAt }
          : undefined,
      pull: pullKey(pull),
    },
  ];
}

const GATES = DEMO_SNAPSHOT.tasks.filter((task) => task.status !== 'done' && task.gateState === 'AWAITING APPROVAL');

/** Built work that stands at its check until the owner says yes. */
const gateNeeds: readonly Need[] = GATES.map((task, index) => ({
  id: `gate-${task.task_id}`,
  decision: true,
  number: String(index + 7).padStart(2, '0'),
  verb: 'Approve',
  title: task.title,
  state: 'Needs approval',
  tone: 'wait',
  reason: 'The work is built and waits for your yes.',
  actionLabel: 'Open Approval',
  target: 'approval',
  scope: 'Opens Run and approval on this task.',
  tool: HARNESS_SPECS.find((spec) => spec.name === canonicalHarnessName(task.harness))?.id ?? null,
  holds: heldBy(TASKS, task.task_id).map(titleOf),
  since: SAMPLE_RUNS.find((run) => run.taskId === task.task_id)?.waitsFrom ?? null,
  task: task.task_id,
}));

const TO_LOOK_AT: readonly Need[] = [
  {
    id: 'alert-05',
    decision: false,
    number: '05',
    verb: 'Sign in',
    title: 'OpenCode is signed out',
    state: 'Signed out',
    tone: 'wait',
    reason: 'No live connection; no rows are shown from it.',
    actionLabel: `Open ${ENGINE_TAB_LABELS.orbital}`,
    target: 'orbital',
    scope: `Opens ${ENGINE_TAB_LABELS.orbital} · read-only.`,
    tool: 'opencode',
    holds: DEMO_SNAPSHOT.tasks.filter((task) => task.harness === 'OpenCode' && task.status !== 'done').map((t) => t.title),
    since: SAMPLE_WAITS.signIn,
  },
  {
    id: 'alert-02',
    decision: false,
    number: '02',
    verb: 'Repair',
    title: 'History read failed',
    state: 'Error',
    // Broken but safe: nothing is lost, so it is amber and not red.
    tone: 'wait',
    reason: 'Nothing was cached. Recovery starts in System.',
    actionLabel: 'Open System',
    target: 'system',
    scope: 'Opens System · static snapshot.',
    tool: null,
    holds: [],
    since: SAMPLE_WAITS.history,
  },
  {
    id: 'alert-04',
    decision: false,
    number: '04',
    verb: 'Check',
    title: 'Codex summary is an old copy',
    state: 'Old copy',
    tone: 'idle',
    reason: 'Last sync worked; age is shown, not current.',
    actionLabel: 'Open System',
    target: 'system',
    scope: 'Opens System · static snapshot.',
    tool: 'codex',
    holds: [],
    since: SAMPLE_WAITS.cached,
  },
];

const TONE_RANK: Record<Tone, number> = { fail: 0, wait: 1, idle: 2, ok: 3 };

/** Not known is not zero: it ranks below a need that is known to hold something up, and above one that holds up nothing. */
const weight = ({ holds }: Need) => (holds === null ? 0.5 : holds.length);

/** What holds up the most other work comes first. How long it has waited does not count. */
export function rankNeeds(needs: readonly Need[]): Need[] {
  return [...needs].sort(
    (a, b) => weight(b) - weight(a) || TONE_RANK[a.tone] - TONE_RANK[b.tone],
  );
}

/**
 * What waits for the owner's decision: a plan step, a pull request, or built work at its check. The one rule
 * behind every "needs you". A tool that failed, is signed out or is ready to start waits for no decision.
 * Without a GitHub view no pull request is claimed; the example work behind one still counts.
 */
export function needsYou(plan: PlanDataset = planFixture.getPlan(), github?: GitHubView): Need[] {
  const pulls = github ? pullNeed(github) : [];
  const gates = gateNeeds.filter((gate) => !pulls.some((pull) => pull.task === gate.task));
  return rankNeeds([planNeed(plan), ...pulls, ...gates]);
}

/** The tools behind those needs, by harness id. A need about no tool, such as a plan step, adds none. */
export const toolsThatNeedYou = (needs: readonly Need[] = needsYou()): ReadonlySet<string> =>
  new Set(needs.flatMap((need) => (need.decision && need.tool ? [need.tool] : [])));

/** What needs the owner, then what is wrong but asks for no decision. */
export const overviewNeeds = (plan: PlanDataset, github: GitHubView): Need[] => [
  ...needsYou(plan, github),
  ...rankNeeds(TO_LOOK_AT),
];
