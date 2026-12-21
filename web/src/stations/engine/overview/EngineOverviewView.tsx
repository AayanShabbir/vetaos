import { useMemo, useState } from 'react';
import { resolveHarness, useEngineMap } from '../../../data/engineMapStore';
import { harnessRecords } from '../../../data/engineProvenance';
import { useEngine } from '../../../data/engineStore';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import { useStation } from '../../../shell/useStation';
import styles from './EngineOverviewView.module.css';
import { TaskFirstOverview } from './TaskFirstOverview';
import { OverviewHarnessMatrixCard } from './parts/OverviewHarnessMatrixCard';
import { OverviewRunStreamCard } from './parts/OverviewRunStreamCard';
import { OverviewScheduleCard } from './parts/OverviewScheduleCard';
import { OverviewSignalCard } from './parts/OverviewSignalCard';
import { OverviewStatusQueueCard } from './parts/OverviewStatusQueueCard';
import { OverviewWorkstreamsCard } from './parts/OverviewWorkstreamsCard';

function DashboardOverview({ onShowTaskFirst }: { onShowTaskFirst: () => void }) {
  const { workspaces, jumpToPipelineWorkspace, liveHarnessNames } = useEngine();
  const { overrides, selectHarness, requestFleetControl } = useEngineMap();
  const { selectEngineTab } = useStation();

  const allHarnesses = useMemo(
    () => harnessRecords(liveHarnessNames).map((h) => resolveHarness(h.id, overrides)),
    [overrides, liveHarnessNames],
  );

  const workspacesTotal = workspaces.length;
  const workspacesOpen = workspaces.filter((w) => w.isOpen).length;
  const tasksTotal = workspaces.reduce((sum, w) => sum + (w.taskCount || 0), 0);
  const edgesTotal = workspaces.reduce((sum, w) => sum + (w.edgeCount || 0), 0);

  const handleJumpToWorkspace = (workspaceId: string) => {
    jumpToPipelineWorkspace(workspaceId);
    selectEngineTab('pipelines');
  };

  const handleJumpToTask = (workspaceId: string, taskId: string) => {
    jumpToPipelineWorkspace(workspaceId, taskId);
    selectEngineTab('pipelines');
  };

  const handleSelectHarnessInFleet = (harnessId: string) => {
    selectHarness(harnessId);
    requestFleetControl();
    selectEngineTab('fleet');
  };

  return (
    <div className={`v4-content-shell v4-overview-container ${styles.overviewContainer}`}>
      <header className={`v4-tab-masthead ${styles.masthead}`}>
        <div className={styles.mastCopy}>
          <h1 className={styles.mastTitle}>Command overview</h1>
          <p className={styles.mastSubtitle}>Workstreams, queue, runs and harnesses at a glance</p>
        </div>
        <div className={styles.mastMeta}>
          <button
            type="button"
            className="obs-btn obs-btn-pill obs-btn-ghost"
            data-testid="overview-view-task-first"
            onClick={onShowTaskFirst}
          >
            Task-first
          </button>
          <div
            id="overview-bridge-pill"
            className={`v4-badge is-blue ${styles.badge} ${styles.badgeBlue}`}
            role="status"
            aria-live="polite"
          >
            <span className={styles.provenanceDot} aria-hidden="true" />
            <span id="overview-bridge-text">Control Plane · Status unknown</span>
          </div>
        </div>
      </header>

      <div className={`v4-overview-bento ${styles.overviewBento}`}>
        <OverviewWorkstreamsCard
          workspaces={workspaces}
          allTasks={DEMO_SNAPSHOT.tasks}
          onJumpToWorkspace={handleJumpToWorkspace}
        />

        <OverviewStatusQueueCard
          workspacesTotal={workspacesTotal}
          workspacesOpen={workspacesOpen}
          tasksTotal={tasksTotal}
          edgesTotal={edgesTotal}
          allHarnesses={allHarnesses}
          onJumpToTask={handleJumpToTask}
        />

        <OverviewRunStreamCard />

        <OverviewHarnessMatrixCard
          allHarnesses={allHarnesses}
          onSelectHarnessInFleet={handleSelectHarnessInFleet}
        />

        <OverviewScheduleCard />

        <div className={styles.signalRow}>
          <OverviewSignalCard />
        </div>
      </div>
    </div>
  );
}

export function EngineOverviewView() {
  const [view, setView] = useState<'task-first' | 'dashboard'>('task-first');

  if (view === 'dashboard') {
    return <DashboardOverview onShowTaskFirst={() => setView('task-first')} />;
  }
  return <TaskFirstOverview onShowDashboard={() => setView('dashboard')} />;
}
