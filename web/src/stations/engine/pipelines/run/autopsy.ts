import { finalPhase, type Run, type RunEvent } from './runModel';

export interface Autopsy {
  taskId: string;
  /** The line in which the task gave up. Null when the record has none. */
  failure: RunEvent | null;
  /** From the first bad event to the failure. */
  chain: readonly RunEvent[];
  /** False when the record names no cause, so the chain is only the failure itself. */
  causeKnown: boolean;
  /** The last finished step before the first bad event, among the tasks it stands on. */
  lastGood: RunEvent | null;
  /** Tasks a retry runs again, and tasks whose result it keeps. */
  again: readonly string[];
  keep: readonly string[];
}

function above(run: Run, taskId: string): Set<string> {
  const seen = new Set<string>();
  const open = [taskId];
  while (open.length) {
    for (const id of run.rows.get(open.pop()!)?.task.depends_on ?? []) {
      if (!run.rows.has(String(id)) || seen.has(String(id))) continue;
      seen.add(String(id));
      open.push(String(id));
    }
  }
  return seen;
}

function below(run: Run, taskId: string): Set<string> {
  const found = new Set([taskId]);
  for (let grew = true; grew;) {
    grew = false;
    for (const [id, row] of run.rows) {
      if (found.has(id) || !(row.task.depends_on ?? []).some((dep) => found.has(String(dep))))
        continue;
      found.add(id);
      grew = true;
    }
  }
  return found;
}

/** Why a task failed, from the record alone. Null when the task did not fail. */
export function autopsyOf(run: Run, taskId: string): Autopsy | null {
  const row = run.rows.get(taskId);
  if (!row || finalPhase(row.task) !== 'failed') return null;
  const own = run.events.filter((event) => event.taskId === taskId);
  const failure = own.filter((event) => event.tone === 'fail').at(-1) ?? null;

  const byId = new Map(run.events.map((event) => [event.id, event]));
  const chain: RunEvent[] = [];
  for (let event: RunEvent | undefined = failure ?? undefined; event && !chain.includes(event);) {
    chain.unshift(event);
    event = event.causeId ? byId.get(event.causeId) : undefined;
  }

  const first = chain[0] ?? null;
  const from = first?.taskId ?? taskId;
  const path = above(run, from).add(from);
  const lastGood =
    run.events
      .filter(
        (event) =>
          event.tone === 'done' &&
          path.has(event.taskId) &&
          event.at !== null &&
          !event.late &&
          (first?.at == null || event.at < first.at),
      )
      .at(-1) ?? null;

  const again = below(run, from);
  const ids = [...run.rows.keys()];
  return {
    taskId,
    failure,
    chain,
    causeKnown: chain.length > 1,
    lastGood,
    again: ids.filter((id) => again.has(id)),
    keep: ids.filter((id) => !again.has(id) && finalPhase(run.rows.get(id)!.task) === 'done'),
  };
}
