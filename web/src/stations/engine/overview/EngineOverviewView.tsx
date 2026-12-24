import { useEffect, useMemo, useRef, useState } from 'react';
import { Btn, Segments, type DiagnosticSource } from '../../../components/kit/kit';
import { resolveHarness, useEngineMap } from '../../../data/engineMapStore';
import { harnessRecords } from '../../../data/engineProvenance';
import { useEngine, type WorkspaceReadStatus } from '../../../data/engineStore';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import { useStation } from '../../../shell/useStation';
import styles from './EngineOverviewView.module.css';
import { TaskFirstOverview } from './TaskFirstOverview';
import { SideColumn, WorkColumns } from './parts/OverviewColumns';
import { OverviewScheduleCard } from './parts/OverviewScheduleCard';
import { OverviewStatusQueueCard } from './parts/OverviewStatusQueueCard';
import { OverviewWorkstreamsCard } from './parts/OverviewWorkstreamsCard';

type View = 'task-first' | 'dashboard';

function formatClock(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'unknown time';
  return new Date(ms).toLocaleTimeString('en-GB', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatAge(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'unknown age';
  const minutes = Math.max(0, Math.floor((Date.now() - ms) / 60_000));
  if (minutes < 60) return `${Math.max(1, minutes)} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.floor(hours / 24)} days ago`;
}

function sourceStatusLabel(status: WorkspaceReadStatus, fetchedAt: string | null): string {
  if (status === 'live') return fetchedAt ? `Live · as of ${formatClock(fetchedAt)}` : 'Live';
  if (status === 'cached') return fetchedAt ? `Cached · ${formatAge(fetchedAt)}` : 'Cached';
  if (status === 'denied') return 'Denied · cache cleared';
  if (status === 'unavailable') return 'Unavailable';
  if (status === 'loading') return 'Loading · checking source';
  return 'Example data';
}

function rosterStatusLabel(status: WorkspaceReadStatus, fetchedAt: string | null): string {
  if (status === 'denied') return 'Denied (cache cleared)';
  if (status === 'live') return 'Live';
  if (status === 'cached') return fetchedAt ? `Cached · ${formatAge(fetchedAt)}` : 'Cached';
  if (status === 'unavailable') return 'Unavailable';
  if (status === 'loading') return 'Checking';
  return 'Not probed';
}

function DashboardOverview({ sideOpen }: { sideOpen: boolean }) {
  const { workspaces, jumpToPipelineWorkspace, liveHarnessNames } = useEngine();
  const { overrides } = useEngineMap();
  const { selectEngineTab } = useStation();

  const allHarnesses = useMemo(
    () => harnessRecords(liveHarnessNames).map((h) => resolveHarness(h.id, overrides)),
    [overrides, liveHarnessNames],
  );

  const jump = (workspaceId: string, taskId?: string) => {
    jumpToPipelineWorkspace(workspaceId, taskId);
    selectEngineTab('pipelines');
  };

  return (
    <>
      <div className={styles.list}>
        <OverviewStatusQueueCard
          workspacesTotal={workspaces.length}
          workspacesOpen={workspaces.filter((w) => w.isOpen).length}
          tasksTotal={workspaces.reduce((sum, w) => sum + (w.taskCount || 0), 0)}
          edgesTotal={workspaces.reduce((sum, w) => sum + (w.edgeCount || 0), 0)}
          allHarnesses={allHarnesses}
          onJumpToTask={jump}
        />
        <OverviewScheduleCard />
      </div>
      <WorkColumns
        primary={
          <OverviewWorkstreamsCard
            className={styles.primary}
            workspaces={workspaces}
            allTasks={DEMO_SNAPSHOT.tasks}
            onJumpToWorkspace={jump}
          />
        }
      />
      <SideColumn open={sideOpen} />
    </>
  );
}

export function EngineOverviewView() {
  const { workspaceReadStatus, liveFetchedAt, activeWorkspace } = useEngine();
  const [view, setView] = useState<View>('task-first');
  const [sideOpen, setSideOpen] = useState(false);
  const sideToggle = useRef<HTMLButtonElement>(null);

  // Below 1600px the side column lies over the work area; Escape closes it before the shell leaves Engine.
  useEffect(() => {
    if (!sideOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setSideOpen(false);
      sideToggle.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [sideOpen]);

  const sourceLabel = sourceStatusLabel(workspaceReadStatus, liveFetchedAt);
  const lastSync =
    (workspaceReadStatus === 'live' || workspaceReadStatus === 'cached') && liveFetchedAt
      ? formatClock(liveFetchedAt)
      : 'Not probed';
  const reason =
    workspaceReadStatus === 'denied'
      ? 'Access denied'
      : workspaceReadStatus === 'unavailable'
        ? 'Transport unavailable'
        : 'None';
  const workstream = activeWorkspace
    ? `${activeWorkspace.name} · ${activeWorkspace.taskCount} tasks`
    : 'None';

  const sources: DiagnosticSource[] = [
    {
      id: 'overview',
      name: 'Workstream and source',
      tone:
        workspaceReadStatus === 'denied' || workspaceReadStatus === 'unavailable'
          ? 'fail'
          : workspaceReadStatus === 'cached'
            ? 'wait'
            : workspaceReadStatus === 'live'
              ? 'ok'
              : 'idle',
      state: <span data-testid="g02-source-status">{sourceLabel}</span>,
      detail: `Status comes only from a probed read. Workstream: ${workstream}. Last sync: ${lastSync}. Reason: ${reason}.${
        workspaceReadStatus === 'denied' ? ' Cached rows are cleared and nothing is replayed.' : ''
      }`,
    },
    {
      id: 'readiness',
      name: 'Blocked readiness',
      tone: 'idle',
      state: 'Not connected',
      detail: `Target host: not connected. Roster read: ${rosterStatusLabel(workspaceReadStatus, liveFetchedAt)}. Target diff: no approval target.`,
    },
  ];

  return (
    <>
      <EnginePageHeading
        title="Overview"
        facts={
          <>
            <span data-testid="g02-provenance">{sourceLabel}</span>
            {sourceLabel === 'Example data' ? '' : ' · Example data'}
            {' · '}
            <span id="overview-bridge-pill" role="status" aria-live="polite">
              <span id="overview-bridge-text">Control Plane · Status unknown</span>
            </span>
            {' · Read-only'}
          </>
        }
        sources={sources}
        actions={
          <>
            <Segments<View>
              ariaLabel="Overview view"
              value={view}
              onSelect={setView}
              options={[
                { value: 'task-first', label: 'Task-first', testId: 'overview-view-task-first' },
                { value: 'dashboard', label: 'Dashboard', testId: 'overview-view-dashboard' },
              ]}
            />
            {view === 'dashboard' ? (
            <Btn
              ref={sideToggle}
              className={styles.sideToggle}
              variant={sideOpen ? 'chosen' : 'outline'}
              aria-expanded={sideOpen}
              aria-controls="overview-side"
              onClick={() => setSideOpen((open) => !open)}
            >
              Fleet and limits
            </Btn>
            ) : null}
          </>
        }
      />
      <div className={styles.body}>
        {view === 'dashboard' ? (
          <DashboardOverview sideOpen={sideOpen} />
        ) : (
          <TaskFirstOverview onInspect={() => setSideOpen(false)} />
        )}
      </div>
    </>
  );
}
