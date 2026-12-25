import { planFixture } from '../../../data/enginePlan';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import type { GitHubView } from '../github/useGitHub';
import type { AskData } from './askVeta';
import type { Need } from './overviewNeeds';

const RUNNING = DEMO_SNAPSHOT.tasks.filter((task) => task.status === 'in-progress');

/** What the preset questions are answered from: the same rows the panels show. */
export function askDataOf(needs: readonly Need[], github: GitHubView): AskData {
  return {
    alerts: needs.map(({ title, state, reason, actionLabel }) => ({ title, state, reason, actionLabel })),
    plan: planFixture.getPlan(),
    running: RUNNING,
    pulls: github.pulls,
    githubUnavailable: github.source === 'denied' || github.source === 'unavailable' ? github.reason : undefined,
  };
}
