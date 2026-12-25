import { useMemo } from 'react';
import { Panel } from '../../../components/deck';
import { DataTable, Meta, Meter, StateChip, type Tone } from '../../../components/kit/kit';
import { resolveHarness, useEngineMap } from '../../../data/engineMapStore';
import { planFixture } from '../../../data/enginePlan';
import { harnessRecords } from '../../../data/engineProvenance';
import { useEngine } from '../../../data/engineStore';
import { EVIDENCE_CHARTS_EXAMPLE } from '../../../data/evidenceCharts';
import { HARNESS_SPECS } from '../../../data/harnesses';
import { DEMO_SNAPSHOT, RECENT_RUNS } from '../../../data/savant';
import { useStation } from '../../../shell/useStation';
import { useGitHub } from '../github/useGitHub';
import { askDataOf } from './askData';
import styles from './EngineOverviewView.module.css';
import { overviewNeeds } from './overviewNeeds';
import { HARNESS_SAMPLE } from './overviewSample';
import { SAMPLE } from './overviewStory';
import { AskVeta } from './parts/AskVeta';
import { GitHubActivity } from './parts/GitHubActivity';
import { OverviewHarnessMatrixCard } from './parts/OverviewHarnessMatrixCard';
import { OverviewRunStreamCard } from './parts/OverviewRunStreamCard';
import { OverviewScheduleCard } from './parts/OverviewScheduleCard';
import { OverviewSignalCard } from './parts/OverviewSignalCard';
import { OverviewStatusQueueCard } from './parts/OverviewStatusQueueCard';
import { OverviewWorkstreamsCard } from './parts/OverviewWorkstreamsCard';
import { PlanFlow } from './parts/PlanFlow';
import { StepTimeline } from './parts/StepTimeline';
import { TokenHeatmap } from './parts/TokenHeatmap';
import { toolName } from './toolNames';
import { useOverviewRuns } from './useOverviewRuns';

const LANE_TONE: Record<string, Tone> = { completed: 'ok', running: 'ok', unknown: 'wait', queued: 'idle' };

function RunsPanel() {
  return (
    <Panel title="Recent runs" source={SAMPLE}>
      <Meta>{`${RECENT_RUNS.length} runs`}</Meta>
      <div className={styles.clipSecond}>
        <DataTable
          label="Recent runs"
          rows={RECENT_RUNS}
          rowKey={(run) => `${run.time} ${run.workspace}`}
          columns={[
            { key: 'time', label: 'Time', render: (run) => run.time },
            { key: 'ws', label: 'Pipeline', render: (run) => run.workspace },
            {
              key: 'result',
              label: 'Result',
              render: (run) => (
                <StateChip tone={run.tone === 'green' ? 'ok' : 'wait'}>{run.tone === 'green' ? 'OK' : 'Check'}</StateChip>
              ),
            },
            { key: 'dur', label: 'Took', render: (run) => run.duration },
          ]}
        />
      </div>
    </Panel>
  );
}

function EvidencePanel() {
  return (
    <Panel title="Run evidence" source={SAMPLE}>
      <Meta>{`${EVIDENCE_CHARTS_EXAMPLE.runs.length} steps`}</Meta>
      <div className={styles.clipSecond}>
        <DataTable
          label="Run evidence"
          rows={EVIDENCE_CHARTS_EXAMPLE.runs}
          rowKey={(run) => run.id}
          columns={[
            { key: 'label', label: 'Step', render: (run) => run.label },
            { key: 'detail', label: 'Detail', render: (run) => <span title={run.detail}>{run.detail}</span> },
            { key: 'lane', label: 'State', render: (run) => <StateChip tone={LANE_TONE[run.lane]}>{run.lane}</StateChip> },
            {
              key: 'min',
              label: 'Took',
              render: (run) => (run.duration_min === null ? 'Unknown' : `${run.duration_min}m`),
            },
          ]}
        />
      </div>
    </Panel>
  );
}

/** The same readings as Limits on the first view, so the two never disagree. */
function PlanLimitsPanel() {
  return (
    <Panel title="Plan limits" source={SAMPLE}>
      <Meta>calls used of limit</Meta>
      <DataTable
        label="Plan limits"
        rows={HARNESS_SPECS.flatMap((spec) => {
          const facts = HARNESS_SAMPLE[spec.id];
          return facts ? [{ id: spec.id, name: toolName(spec.id), ...facts }] : [];
        })}
        rowKey={(row) => row.id}
        columns={[
          { key: 'name', label: 'Tool', render: (row) => row.name },
          {
            key: 'meter',
            label: 'Used',
            width: '40%',
            render: (row) =>
              row.used === null ? (
                row.signedIn ? 'Not read' : 'Signed out'
              ) : (
                <Meter label={`${row.name} limit used`} value={Math.round((row.used / row.limit) * 100)} />
              ),
          },
          { key: 'count', label: 'Calls', render: (row) => `${row.used ?? '?'}/${row.limit}` },
        ]}
      />
    </Panel>
  );
}

/** Dashboard: every list behind the Overview. The year of tokens on top, the lists in as many columns as fit. */
export function OverviewRecords() {
  const { workspaces, jumpToPipelineWorkspace, liveHarnessNames } = useEngine();
  const { overrides, selectHarness, requestFleetControl } = useEngineMap();
  const { selectEngineTab } = useStation();
  const github = useGitHub();
  const runs = useOverviewRuns();
  const plan = planFixture.getPlan();
  const tools = useMemo(
    () => harnessRecords(liveHarnessNames).map((item) => resolveHarness(item.id, overrides)),
    [overrides, liveHarnessNames],
  );
  const jump = (workspaceId: string, taskId?: string) => {
    jumpToPipelineWorkspace(workspaceId, taskId);
    selectEngineTab('pipelines');
  };

  return (
    <div className={styles.records}>
      <div className={styles.year}>
        <TokenHeatmap hero />
      </div>
      <div className={styles.lists}>
        <OverviewStatusQueueCard
          workspacesTotal={workspaces.length}
          workspacesOpen={workspaces.filter((w) => w.isOpen).length}
          tasksTotal={workspaces.reduce((sum, w) => sum + (w.taskCount || 0), 0)}
          edgesTotal={workspaces.reduce((sum, w) => sum + (w.edgeCount || 0), 0)}
          allHarnesses={tools}
          onJumpToTask={jump}
        />
        <OverviewWorkstreamsCard workspaces={workspaces} allTasks={DEMO_SNAPSHOT.tasks} onJumpToWorkspace={jump} />
        <OverviewScheduleCard />
        <PlanFlow plan={plan} />
        <GitHubActivity github={github} />
        <RunsPanel />
        <OverviewRunStreamCard />
        <EvidencePanel />
        <StepTimeline />
        <OverviewHarnessMatrixCard
          allHarnesses={tools}
          onSelectHarnessInFleet={(id) => {
            selectHarness(id);
            requestFleetControl();
            selectEngineTab('fleet');
          }}
        />
        <PlanLimitsPanel />
        <OverviewSignalCard />
        <AskVeta data={askDataOf(overviewNeeds(plan, github), github, runs)} />
      </div>
    </div>
  );
}
