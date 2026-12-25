import { useMemo, useSyncExternalStore } from 'react';
import { useNow } from '../../components/deck/hooks';
import { planFixture } from '../../data/enginePlan';
import { useEngine } from '../../data/engineStore';
import { DEMO_SNAPSHOT, type SavantTask } from '../../data/savant';
import { useStation } from '../../shell/useStation';
import { useRequests } from '../engine/approval/Requests';
import { useGitHub } from '../engine/github/useGitHub';
import { HARNESS_SAMPLE } from '../engine/overview/overviewSample';
import { buildInbox } from './asks';

const MINUTE = 60_000;

/** The store gives the tasks of one workspace. The rest come from the same sample, as in the command line. */
function useAllTasks(): readonly SavantTask[] | null {
  const { mode, allWorkspaceTasks } = useEngine();
  return useMemo(() => {
    if (mode !== 'demo') return null;
    const now = new Map(allWorkspaceTasks.map((task) => [task.task_id, task]));
    return DEMO_SNAPSHOT.tasks.map((task) => now.get(task.task_id) ?? task);
  }, [mode, allWorkspaceTasks]);
}

/** Reads every store that can hold a question for the owner. */
export function useInbox() {
  const requests = useRequests();
  const github = useGitHub();
  const tasks = useAllTasks();
  const { veta } = useStation();
  const chat = useSyncExternalStore(veta.subscribe, veta.getSnapshot);
  // Ages are said in minutes, so the rules do not run again every second.
  const now = Math.floor(useNow() / MINUTE) * MINUTE;
  const desktop = Boolean(window.vetaosDesktop);
  const { list, example } = requests;

  const inbox = useMemo(
    () =>
      buildInbox({
        now,
        desktop,
        requests: { read: list, example },
        tasks,
        workspaces: DEMO_SNAPSHOT.workspaces,
        plan: planFixture.getPlan(),
        github,
        harnesses: HARNESS_SAMPLE,
        veta: {
          client: chat.client,
          pending: chat.turns.flatMap((turn) =>
            turn.actions.filter((action) => action.status === 'pending'),
          ),
        },
      }),
    [now, desktop, list, example, tasks, github, chat],
  );
  return { inbox, now, desktop, tasks, github, requests };
}
