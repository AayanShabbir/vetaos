import type { SavantTask } from '../../../../data/savant';
import { phaseAt, type Phase, type Run } from './runModel';

export interface Headline {
  phase: Phase;
  text: string;
  counts: string;
  /** The failed task, when there is one to open. */
  failedId: string | null;
}

const nameOf = (task: SavantTask) => task.title || String(task.task_id);

/** The state of the whole run in one sentence: what a person has to know first. */
export function headlineAt(run: Run, at: number | null): Headline {
  const groups = new Map<Phase, SavantTask[]>();
  for (const task of run.tasks) {
    const phase = phaseAt(run, String(task.task_id), at);
    groups.set(phase, [...(groups.get(phase) ?? []), task]);
  }
  const of = (phase: Phase) => groups.get(phase) ?? [];
  const say = (phase: Phase, word: string) =>
    of(phase).length ? `${of(phase).length} ${word}` : null;
  const counts = [
    `${of('done').length} of ${run.tasks.length} done`,
    say('failed', 'failed'),
    say('running', 'running'),
    say('approval', of('approval').length === 1 ? 'waits for you' : 'wait for you'),
    say('queued', 'can start'),
    say('ready', 'ready, gate not checked'),
    say('blocked', 'blocked'),
    say('waiting', 'not started'),
    say('unknown', 'not known'),
  ]
    .filter(Boolean)
    .join(' · ');
  const line = (phase: Phase, text: string): Headline => ({
    phase,
    text,
    counts,
    failedId: of('failed')[0] ? String(of('failed')[0]!.task_id) : null,
  });

  const [failed] = of('failed');
  if (failed) return line('failed', `${nameOf(failed)} failed`);
  const [asked] = of('approval');
  if (asked) return line('approval', `${nameOf(asked)} waits for your approval`);
  const running = of('running');
  if (running.length === 1) return line('running', `${nameOf(running[0]!)} is running`);
  if (running.length) return line('running', `${running.length} tasks run side by side`);
  const [next] = of('queued');
  if (next) return line('queued', `Nothing runs. ${nameOf(next)} can start`);
  if (of('done').length === run.tasks.length)
    return line('done', `All ${run.tasks.length} tasks are done`);
  if (of('ready').length) return line('ready', 'Nothing runs. A gate check is open');
  return line('waiting', 'Nothing is running');
}
