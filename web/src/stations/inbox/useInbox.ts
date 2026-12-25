import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { planFixture } from '../../data/enginePlan';
import { useEngine } from '../../data/engineStore';
import { DEMO_SNAPSHOT, type SavantTask } from '../../data/savant';
import { useStation } from '../../shell/useStation';
import { useRequests } from '../engine/approval/Requests';
import { useGitHub } from '../engine/github/useGitHub';
import { HARNESS_SAMPLE } from '../engine/overview/overviewSample';
import { buildInbox, isOld, LIVE_MS } from './asks';
import { useMinute } from './useMinute';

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
  const now = useMinute();
  const [opened] = useState(now);
  const desktop = Boolean(window.vetaosDesktop);
  const { list, example, reread } = requests;
  const { source, pulls, refresh } = github;
  const reason = 'reason' in github ? github.reason : null;
  const fetchedAt = 'fetchedAt' in github ? github.fetchedAt : null;

  // The Engine is on this machine, so its list is read each minute while the window is shown.
  useEffect(() => {
    if (!example && now !== opened) reread();
  }, [example, reread, now, opened]);
  // GitHub is read again only when the owner comes back to an old copy.
  useEffect(() => {
    const onShow = () => {
      if (!document.hidden && fetchedAt && isOld(fetchedAt, Date.now(), LIVE_MS.github)) refresh();
    };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [fetchedAt, refresh]);

  const inbox = useMemo(
    () =>
      buildInbox({
        now,
        desktop,
        requests: { read: list, example },
        tasks,
        workspaces: DEMO_SNAPSHOT.workspaces,
        plan: planFixture.getPlan(),
        github: { source, pulls, fetchedAt, reason },
        harnesses: HARNESS_SAMPLE,
        veta: {
          client: chat.client,
          pending: chat.turns.flatMap((turn) =>
            turn.actions.filter((action) => action.status === 'pending'),
          ),
        },
      }),
    [now, desktop, list, example, tasks, source, pulls, fetchedAt, reason, chat],
  );
  return { inbox, now, desktop, tasks, github, requests };
}
