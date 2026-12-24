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
  /** Ranked most urgent first. */
  alerts: readonly AskAlert[];
  plan: PlanDataset;
  running: readonly AskRunning[];
  pulls: readonly Pull[];
  githubUnavailable?: string;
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
    return {
      id,
      question,
      answer: top
        ? `${top.title} — ${top.state}. ${top.reason} Next: ${top.actionLabel}.`
        : 'Nothing needs you right now.',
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
          return dep ? `${depId} ${dep.status}` : depId;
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
        : 'No task is running.',
      source: 'Running now · task progress',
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
