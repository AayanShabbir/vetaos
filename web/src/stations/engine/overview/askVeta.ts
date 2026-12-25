import type { Source } from '../../../components/deck';
import type { PlanDataset } from '../../../data/enginePlan';
import type { Pull } from '../github/githubContract';
import { seconds } from './parts/hued';

export type AskId = 'needs' | 'ready' | 'budget' | 'checks';

export interface AskAlert {
  title: string;
  state: string;
  reason: string;
  actionLabel: string;
}

export interface AskRunning {
  title: string;
  harness: string;
  elapsed: string;
  budget: string;
}

export interface AskData {
  /** What waits for the owner's decision, the most urgent first. */
  alerts: readonly AskAlert[];
  /** What is wrong but asks for no decision. */
  toLookAt?: readonly AskAlert[];
  plan: PlanDataset;
  /** Null when the runs on screen have no budget, or were not read: then `noBudget` says why. */
  running: readonly AskRunning[] | null;
  noBudget?: string;
  pulls: readonly Pull[];
  githubUnavailable?: string;
  /** The tool the screen is filtered by. */
  only?: string | null;
  /** How far each answer can be trusted. An answer that is not named here comes from the sample. */
  trust?: Partial<Record<AskId, Source>>;
}

export interface AskAnswer {
  id: AskId;
  question: string;
  answer: string;
  source: string;
}

export const ASK_QUESTIONS: readonly { id: AskId; question: string }[] = [
  { id: 'needs', question: 'What needs me first?' },
  { id: 'ready', question: 'Why is the ready task waiting?' },
  { id: 'budget', question: 'Which running task is closest to its budget?' },
  { id: 'checks', question: 'Which checks are failing?' },
];

/** One answer per preset question, built only from the data already shown on this view. */
export function askAnswer(id: AskId, data: AskData): AskAnswer {
  const question = ASK_QUESTIONS.find((item) => item.id === id)?.question ?? '';
  if (id === 'needs') {
    const top = data.alerts[0];
    const next = data.toLookAt?.[0];
    const none = data.only ? `Nothing about ${data.only} needs you.` : 'Nothing needs you right now.';
    return {
      id,
      question,
      answer: top
        ? `${top.title} — ${top.state}. ${top.reason} Next: ${top.actionLabel}.`
        : `${none}${next ? ` To look at: ${next.title} — ${next.state}.` : ''}`,
      source: 'Needs you · ranked alerts',
    };
  }
  if (id === 'ready') {
    const ready = data.plan.tasks.find((task) => task.status === 'ready');
    if (!ready) {
      return { id, question, answer: 'No plan task is ready.', source: 'Plan tasks' };
    }
    const prereqs =
      ready.dependsOn
        .map((depId) => {
          const dep = data.plan.tasks.find((task) => task.id === depId);
          return `${depId} ${dep ? dep.status : 'not in this plan'}`;
        })
        .join(', ') || 'none';
    const met = ready.acceptance.filter((item) => item.met).length;
    return {
      id,
      question,
      answer: `${ready.id} ${ready.title} is ready. Prerequisites: ${prereqs}. Pass conditions ${met}/${ready.acceptance.length} met. It waits for approval before dispatch.`,
      source: 'Plan tasks · Flow pass conditions',
    };
  }
  if (id === 'budget') {
    const ledger = 'Running · engine ledger';
    if (!data.running) return { id, question, answer: `Not known. ${data.noBudget ?? ''}`.trim(), source: ledger };
    // A ledger run does not name its tool, so an empty ledger is empty for all of them.
    const read = data.trust?.budget?.state ?? 'sample';
    if (read !== 'sample' && !data.running.length) {
      const answer = read === 'live' ? 'No run is alive in the ledger.' : 'No run was alive when the ledger was last read.';
      return { id, question, answer, source: ledger };
    }
    const ranked = data.running
      .map((task) => ({
        task,
        share: seconds(task.elapsed) / Math.max(1, seconds(task.budget)),
      }))
      .sort((a, b) => b.share - a.share)[0];
    return {
      id,
      question,
      answer: ranked
        ? `${ranked.task.title} (${ranked.task.harness}) is closest to its budget: ${ranked.task.elapsed} of ${ranked.task.budget} used (${Math.round(ranked.share * 100)}%).`
        : data.only
          ? `No ${data.only} task is running.`
          : 'No task is running.',
      source: 'Running · example tasks',
    };
  }
  const failing = data.pulls.flatMap((pull) => {
    const names = pull.checks.filter((check) => check.state === 'fail').map((check) => check.name);
    return names.length ? [`#${pull.number} ${pull.title}: ${names.join(', ')} failing.`] : [];
  });
  return {
    id,
    question,
    answer: failing.length
      ? failing.join(' ')
      : data.githubUnavailable
        ? `No failing checks shown: ${data.githubUnavailable}`
        : 'No failing checks in the pull requests on screen.',
    source: 'GitHub · pull request checks',
  };
}
