import { useState } from 'react';
import { Segments, type DiagnosticSource } from '../../../components/kit/kit';
import { useEngine, type WorkspaceReadStatus } from '../../../data/engineStore';
import { EnginePageHeading } from '../../../shell/EnginePageHeading';
import styles from './EngineOverviewView.module.css';
import { OverviewRecords } from './OverviewRecords';
import { TaskFirstOverview } from './TaskFirstOverview';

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

export function EngineOverviewView() {
  const { workspaceReadStatus, liveFetchedAt, activeWorkspace } = useEngine();
  const [view, setView] = useState<View>('task-first');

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
          <Segments<View>
            ariaLabel="Overview view"
            value={view}
            onSelect={setView}
            options={[
              { value: 'task-first', label: 'Task-first', testId: 'overview-view-task-first' },
              { value: 'dashboard', label: 'Dashboard', testId: 'overview-view-dashboard' },
            ]}
          />
        }
      />
      <div className={styles.body}>
        {view === 'dashboard' ? <OverviewRecords /> : <TaskFirstOverview />}
      </div>
    </>
  );
}
