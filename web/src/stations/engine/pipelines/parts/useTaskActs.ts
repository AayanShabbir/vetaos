import { useEffect, useMemo, useRef, useState, type FocusEvent, type RefObject } from 'react';
import { registerActions, type NamedAction } from '../../../../actions/namedActions';
import { useEngine } from '../../../../data/engineStore';
import { canonicalHarnessName, HARNESS_SPECS } from '../../../../data/harnesses';
import type { SavantTask } from '../../../../data/savant';
import { finalPhase, type Run } from '../run/runModel';

export const APPROVE_ID = 'btn-pipeline-approve';
export const REASSIGN_ID = 'btn-pipeline-reassign';

const cleanHarness = (task: SavantTask) =>
  canonicalHarnessName(
    String(task.harness || '')
      .replace(/\s*\(Design Sample\)/i, '')
      .trim(),
  );

/** The harness the store gives a task to next: the one after its own in the list. */
export function nextHarness(task: SavantTask): string {
  const names = HARNESS_SPECS.map((item) => item.name);
  return names[(names.indexOf(cleanHarness(task)) + 1) % names.length] ?? 'Claude';
}

/** What the owner looks at when they decide. Another task, or news about this one, is another key. */
export function evidenceOf(task: SavantTask): string {
  return JSON.stringify([
    task.workspace_id,
    task.task_id,
    task.status,
    task.gateState,
    task.harness,
    task.updated_at,
    task.stepLog,
  ]);
}

const approved = (task: SavantTask) =>
  finalPhase(task) === 'done' && String(task.gateState).toUpperCase() === 'VERIFIED';

/** Finished and failed work keeps the harness that did it. Nothing here opens a task again. */
export const isOver = (task: SavantTask) => ['done', 'failed'].includes(finalPhase(task));

/**
 * Approve and Reassign for the task that is shown. Both decide about one task in one state: when either
 * changes on the way, nothing happens. A press by name shows the task and goes to the button, no more.
 */
export function useTaskActs({
  run,
  task,
  locked,
  visible,
  nameOf,
  onShow,
  box,
}: {
  run: Run;
  task: SavantTask | null;
  /** Why nothing can be decided now. Null when it can. */
  locked: string | null;
  visible: boolean;
  nameOf: (taskId: string) => string;
  /** Selects a task and opens its detail. */
  onShow: (taskId: string) => void;
  /** Holds the two buttons. */
  box: RefObject<HTMLElement | null>;
}) {
  const { selectedTaskId, filteredTasks, approveSelectedTask, reassignSelectedTask } = useEngine();
  const tid = task ? String(task.task_id) : '';
  const evidence = task ? evidenceOf(task) : '';
  const [askedFor, setAskedFor] = useState('');
  /** The evidence a new harness was asked for. It ends with that evidence. */
  const [asking, setAsking] = useState<string | null>(null);
  if (asking !== null && (asking !== evidence || locked !== null || !visible)) setAsking(null);
  const reassigning = asking !== null && asking === evidence;

  /** The button that gets the focus once its task is on the screen. */
  const wanted = useRef<{ taskId: string; button: string } | null>(null);
  useEffect(() => {
    const want = wanted.current;
    if (!want) return;
    if (want.taskId !== tid) {
      wanted.current = null;
      return;
    }
    if (!visible) return;
    const go = () => {
      wanted.current = null;
      box.current?.querySelector<HTMLElement>(`#${want.button}`)?.focus();
    };
    // Nothing behind an open dialog, such as the command line, can take the focus.
    const dialog = document.querySelector('dialog[open]');
    if (!dialog) {
      go();
      return;
    }
    dialog.addEventListener('close', go, { once: true });
    return () => dialog.removeEventListener('close', go);
  });

  // News about the task, or a finished hold, makes Approve a new button. The focus must not fall off the page.
  const focused = useRef('');
  useEffect(() => {
    if (focused.current === APPROVE_ID && visible && document.activeElement === document.body)
      box.current?.querySelector<HTMLElement>(`#${APPROVE_ID}`)?.focus();
  }, [box, evidence, visible]);

  const actions = useMemo(() => {
    const cannotShow = (id: string) => {
      if (locked !== null) return locked;
      if (!id) return 'Say which task, by its ID';
      if (!run.rows.has(id)) return `This workspace has no task "${id}"`;
      return filteredTasks.some((item) => String(item.task_id) === id)
        ? null
        : 'The filters hide this task. Change them first';
    };
    const taskOf = (id: string) => run.rows.get(id)!.task;
    const show = (id: string, button: string) => {
      wanted.current = { taskId: id, button };
      onShow(id);
    };
    return {
      approve: {
        name: 'pipelines.approve',
        label: (id) => `Show ${nameOf(id)} and its Approve button. It has to be held`,
        blocked: (id) =>
          cannotShow(id) ?? (approved(taskOf(id)) ? 'This task is approved already.' : null),
        outside: false,
        run: (id) => {
          setAskedFor(id);
          show(id, APPROVE_ID);
        },
      },
      reassign: {
        name: 'pipelines.reassign',
        label: (id) => `Show which harness would get ${nameOf(id)}. It changes nothing`,
        blocked: (id) =>
          cannotShow(id) ??
          (isOver(taskOf(id)) ? 'This task is over, so it keeps its harness.' : null),
        outside: false,
        run: (id) => {
          setAsking(evidenceOf(taskOf(id)));
          show(id, REASSIGN_ID);
        },
      },
      confirmReassign: {
        name: 'pipelines.confirmReassign',
        label: (id) =>
          run.rows.has(id)
            ? `Give ${nameOf(id)} to ${nextHarness(taskOf(id))}`
            : 'Give a task away',
        blocked: (id) =>
          reassigning && id === tid && selectedTaskId === tid
            ? null
            : 'No new harness was asked for this task',
        run: (id) => {
          setAsking(null);
          wanted.current = { taskId: id, button: REASSIGN_ID };
          reassignSelectedTask(id);
        },
      },
      cancelReassign: {
        name: 'pipelines.cancelReassign',
        label: () => 'Keep the harness this task has',
        blocked: () => (reassigning ? null : 'No new harness was asked for'),
        outside: false,
        run: () => {
          setAsking(null);
          wanted.current = { taskId: tid, button: REASSIGN_ID };
        },
      },
    } satisfies Record<string, NamedAction>;
  }, [
    run,
    filteredTasks,
    locked,
    nameOf,
    onShow,
    reassigning,
    reassignSelectedTask,
    selectedTaskId,
    tid,
  ]);
  useEffect(() => (tid ? registerActions(Object.values(actions)) : undefined), [actions, tid]);

  return {
    actions,
    askedFor,
    reassigning,
    /** A hold belongs to one of these. With another key the button is a new one and the hold is gone. */
    holdKey: `${evidence}|${visible}`,
    approveHeld: () => {
      if (tid && selectedTaskId === tid) approveSelectedTask(tid);
    },
    /** For the box. A button that React takes away sends no blur, so its name stays here. */
    track: {
      onFocus: (event: FocusEvent<HTMLElement>) => void (focused.current = event.target.id),
      onBlur: () => void (focused.current = ''),
    },
  };
}
