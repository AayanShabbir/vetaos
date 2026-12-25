import { planFixture } from '../../../data/enginePlan';
import { canonicalHarnessName } from '../../../data/harnesses';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import type { GitHubView } from '../github/useGitHub';
import type { AskData } from './askVeta';
import { githubSource } from './githubSource';
import type { Need } from './overviewNeeds';
import { isAlive } from './overviewRuns';
import type { OverviewRuns } from './useOverviewRuns';

const RUNNING = DEMO_SNAPSHOT.tasks.filter((task) => task.status === 'in-progress');

/**
 * What the preset questions are answered from: the same rows the panels show, under the same filter.
 * The example tasks have a budget; a ledger run has none, so with the ledger the budget is not known.
 */
export function askDataOf(needs: readonly Need[], github: GitHubView, read: OverviewRuns, only: string | null = null): AskData {
  const alive = read.runs?.filter(isAlive).length ?? null;
  const lost = read.runs?.filter((run) => run.state === 'unknown').length ?? 0;
  return {
    alerts: needs.filter((need) => need.decision),
    toLookAt: needs.filter((need) => !need.decision),
    plan: planFixture.getPlan(),
    running: read.sample
      ? RUNNING.filter((task) => !only || canonicalHarnessName(task.harness) === only)
      : alive === 0 && !lost
        ? []
        : null,
    noBudget:
      alive === null
        ? `${read.source.reason ?? 'The runs were not read'}.`
        : alive === 0
          ? `Nobody knows if ${lost === 1 ? 'the lost run' : `the ${lost} lost runs`} in the ledger ${lost === 1 ? 'is' : 'are'} still alive.`
          : `${alive} ${alive === 1 ? 'run is' : 'runs are'} alive, and the ledger gives no budget for them.`,
    pulls: github.pulls,
    githubUnavailable: github.source === 'denied' || github.source === 'unavailable' ? github.reason : undefined,
    only,
    trust: { needs: needs[0]?.source, budget: read.source, checks: githubSource(github) },
  };
}
