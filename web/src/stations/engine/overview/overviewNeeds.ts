import type { Source } from '../../../components/deck';
import type { Tone } from '../../../components/kit/kit';
import type { PlanDataset } from '../../../data/enginePlan';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import { ENGINE_TAB_LABELS, type EngineTabId } from '../../../data/shell';
import type { GitHubView } from '../github/useGitHub';
import { pullKey } from '../github/pullStatus';
import { heldBy } from './overviewRuns';
import { SAMPLE_WAITS } from './overviewStory';

export interface Need {
  id: string;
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

const FIXED: readonly Need[] = [
  {
    id: 'alert-05',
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
    number: '02',
    verb: 'Repair',
    title: 'History read failed',
    state: 'Error',
    tone: 'fail',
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

export const overviewNeeds = (plan: PlanDataset, github: GitHubView): Need[] =>
  rankNeeds([planNeed(plan), ...pullNeed(github), ...FIXED]);
