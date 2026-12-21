import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { planFixture } from '../../../data/enginePlan';
import { HARNESS_TOTAL_COUNT } from '../../../data/engineProvenance';
import { useEngine, type WorkspaceReadStatus } from '../../../data/engineStore';
import type { EngineTabId } from '../../../data/shell';
import { useStation } from '../../../shell/useStation';
import '../../../tokens/v4r4-dark.css';
import styles from './TaskFirstOverview.module.css';
import { OverviewRunStreamCard } from './parts/OverviewRunStreamCard';

const TAB_LABELS: Record<EngineTabId, string> = {
  orbital: 'Map',
  pipelines: 'Pipelines',
  plan: 'Plan',
  fleet: 'Fleet',
  overview: 'Overview',
  system: 'System',
  approval: 'Run and approval',
};

interface OverviewAlert {
  id: string;
  number: string;
  title: string;
  state: string;
  glyph: string;
  tone: 'warn' | 'danger' | 'neutral' | 'stale';
  reason: string;
  actionLabel: string;
  target?: EngineTabId;
  scope: string;
  primary?: boolean;
  disabledReason?: string;
}

// Copy stays the accepted G02 example-data set; nothing here is a live probe result.
const ALERTS: readonly OverviewAlert[] = [
  {
    id: 'alert-01',
    number: '01',
    title: 'Plan step 2 awaits approval',
    state: 'Needs approval',
    glyph: '◇',
    tone: 'warn',
    reason: 'Human approval is required before dispatch.',
    actionLabel: 'Open Plan',
    target: 'plan',
    scope: 'Opens Plan · nothing runs.',
    primary: true,
  },
  {
    id: 'alert-02',
    number: '02',
    title: 'History read failed',
    state: 'Error',
    glyph: '△',
    tone: 'danger',
    reason: 'Nothing was cached. Recovery starts in System.',
    actionLabel: 'Open System',
    target: 'system',
    scope: 'Opens System · static snapshot.',
  },
  {
    id: 'alert-03',
    number: '03',
    title: 'Harness 05 location unknown',
    state: 'Unknown',
    glyph: '◇',
    tone: 'neutral',
    reason: 'No location was reported; no tether is drawn.',
    actionLabel: 'Open Map',
    target: 'orbital',
    scope: 'Opens Map · no location change.',
  },
  {
    id: 'alert-04',
    number: '04',
    title: 'Cached summary · Harness 02',
    state: 'Cached · 2 days old',
    glyph: '◐',
    tone: 'stale',
    reason: 'Last sync worked; age is shown, not current.',
    actionLabel: 'Open System',
    target: 'system',
    scope: 'Opens System · static snapshot.',
  },
  {
    id: 'alert-05',
    number: '05',
    title: 'Harness 07 is not connected',
    state: 'Unavailable',
    glyph: '○',
    tone: 'neutral',
    reason: 'No live connection; no rows are shown from it.',
    actionLabel: 'Open Map',
    target: 'orbital',
    scope: 'Opens Map · read-only.',
  },
  {
    id: 'alert-06',
    number: '06',
    title: 'Dispatch unsupported in snapshot',
    state: 'Unavailable',
    glyph: '○',
    tone: 'neutral',
    reason: 'No live dispatch target is connected.',
    actionLabel: 'Dispatch run',
    scope: 'Disabled · no live dispatch target.',
    disabledReason: 'Disabled · no live dispatch target.',
  },
];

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

export function TaskFirstOverview({ onShowDashboard }: { onShowDashboard: () => void }) {
  const { selectEngineTab } = useStation();
  const { activeWorkspace, workspaceReadStatus, liveFetchedAt } = useEngine();
  const [selectedId, setSelectedId] = useState<string>(ALERTS[0]!.id);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const plan = planFixture.getPlan();
  const readyTask = plan.tasks.find((task) => task.status === 'ready') ?? null;
  const selectedAlert = ALERTS.find((alert) => alert.id === selectedId) ?? ALERTS[0]!;

  const openAlert = (id: string) => {
    setSelectedId(id);
    setInspectedId(id);
    rowRefs.current[id]?.focus();
  };

  const closeInspector = () => {
    const focusId = inspectedId ?? selectedId;
    setInspectedId(null);
    rowRefs.current[focusId]?.focus();
  };

  useEffect(() => {
    if (!inspectedId) return;
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setInspectedId(null);
      rowRefs.current[selectedId]?.focus();
    };
    // Capture so Escape closes the inspector before the shell leaves Engine.
    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [inspectedId, selectedId]);

  const moveSelection = (index: number) => {
    const next = ALERTS[(index + ALERTS.length) % ALERTS.length]!;
    setSelectedId(next.id);
    rowRefs.current[next.id]?.focus();
  };

  const onRowKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number, id: string) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveSelection(index + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveSelection(index - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      moveSelection(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      moveSelection(ALERTS.length - 1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openAlert(id);
    }
  };

  const sourceLabel = sourceStatusLabel(workspaceReadStatus, liveFetchedAt);
  const lastSync =
    (workspaceReadStatus === 'live' || workspaceReadStatus === 'cached') && liveFetchedAt
      ? formatClock(liveFetchedAt)
      : 'Not probed · example data';
  const reason =
    workspaceReadStatus === 'denied'
      ? 'Access denied'
      : workspaceReadStatus === 'unavailable'
        ? 'Transport unavailable'
        : 'None';

  return (
    <div className={styles.root} data-testid="g02-task-first">
      <header className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Engine overview · task-first · read-only</p>
          <h1 className={styles.title}>Start from a task</h1>
        </div>
        <div className={styles.headerMeta}>
          <span className={styles.chip} data-testid="g02-provenance">
            {sourceLabel}
          </span>
          <span className={styles.chip}>Read-only</span>
          <div
            id="overview-bridge-pill"
            className={`v4-badge is-blue ${styles.chip}`}
            role="status"
            aria-live="polite"
          >
            <span id="overview-bridge-text">Control Plane · Status unknown</span>
          </div>
          <button
            type="button"
            className={styles.switchBtn}
            data-testid="overview-view-dashboard"
            onClick={onShowDashboard}
          >
            Dashboard
          </button>
        </div>
      </header>

      <div className={styles.taskBar} role="group" aria-label="Task-first actions">
        <button type="button" className={styles.taskBtn} data-testid="g02-new-task" disabled>
          New task
        </button>
        <button type="button" className={styles.taskBtn} data-testid="g02-grooming" disabled>
          Grooming
        </button>
        <button
          type="button"
          className={styles.taskBtn}
          data-testid="g02-active-work"
          onClick={() => selectEngineTab('pipelines')}
        >
          Active work
        </button>
        <button type="button" className={styles.taskBtn} data-testid="g02-all-tools" disabled>
          All tools
        </button>
        <button
          type="button"
          className={styles.taskBtn}
          data-testid="g02-review-plan"
          onClick={() => selectEngineTab('plan')}
        >
          Review plan
        </button>
      </div>
      <p className={styles.disabledNote} data-testid="g02-disabled-note">
        New task and Grooming disabled · no task creation or grooming transport. All tools disabled
        · no tool inventory is connected.
      </p>

      <div className={styles.body}>
        <div className={styles.leftStack}>
          <section className={styles.panel} aria-label="Current task">
            <header className={styles.panelHead}>
              <div>
                <p className={styles.eyebrow}>Current task</p>
                <h2 className={styles.panelTitle}>{plan.project.name}</h2>
              </div>
              <span className={styles.readyChip}>Ready</span>
            </header>
            <p className={styles.taskLine}>
              {readyTask ? `${readyTask.id} · ${readyTask.title}` : 'No ready task in this sample.'}
            </p>
            <p className={styles.metaLine}>
              {readyTask
                ? `${readyTask.role} · waits on ${readyTask.dependsOn.join(', ')}`
                : 'Nothing awaits approval.'}
            </p>
            <p className={styles.blockedLine}>
              Start blocked · no live dispatch target. Approval stays in Plan.
            </p>
          </section>

          <section className={styles.panel} aria-label="Workstream and source">
            <header className={styles.panelHead}>
              <h2 className={styles.panelTitle}>Workstream &amp; source</h2>
              <span className={styles.chip} data-testid="g02-source-status">
                {sourceLabel}
              </span>
            </header>
            <dl className={styles.kv}>
              <div>
                <dt>Workstream</dt>
                <dd>
                  {activeWorkspace
                    ? `${activeWorkspace.name} · ${activeWorkspace.taskCount} tasks`
                    : 'None'}
                </dd>
              </div>
              <div>
                <dt>Harness</dt>
                <dd>{HARNESS_TOTAL_COUNT} tracked · read-only</dd>
              </div>
              <div>
                <dt>Last sync</dt>
                <dd>{lastSync}</dd>
              </div>
              <div>
                <dt>Reason</dt>
                <dd>{reason}</dd>
              </div>
              <div>
                <dt>Route</dt>
                <dd>Engine / Overview</dd>
              </div>
            </dl>
            <p className={styles.note}>
              Status comes only from a probed read. This overview uses example data.
            </p>
            {workspaceReadStatus === 'denied' ? (
              <p className={styles.note}>Cached rows are cleared and nothing is replayed.</p>
            ) : null}
          </section>

          <section className={styles.panel} aria-label="Blocked readiness">
            <h2 className={styles.panelTitle}>Blocked readiness</h2>
            <dl className={styles.kv}>
              <div>
                <dt>Target host</dt>
                <dd>Not connected</dd>
              </div>
              <div>
                <dt>Roster read</dt>
                <dd>{rosterStatusLabel(workspaceReadStatus, liveFetchedAt)}</dd>
              </div>
              <div>
                <dt>Target diff</dt>
                <dd>No approval target</dd>
              </div>
            </dl>
          </section>

          <OverviewRunStreamCard />
        </div>

        <section className={styles.alerts} aria-label="Alerts">
          <header className={styles.panelHead}>
            <h2 className={styles.panelTitle}>Alerts</h2>
            <p className={styles.metaLine}>Example alerts · 6 rows · 1 selected</p>
          </header>
          <ul className={styles.alertList}>
            {ALERTS.map((alert, index) => {
              const selected = alert.id === selectedId;
              return (
                <li
                  key={alert.id}
                  className={`${styles.alertCard} ${selected ? styles.alertCardSelected : ''}`}
                >
                  <button
                    ref={(el) => {
                      rowRefs.current[alert.id] = el;
                    }}
                    type="button"
                    className={styles.alertRow}
                    data-testid={`g02-alert-row-${alert.number}`}
                    aria-current={selected ? 'true' : undefined}
                    aria-expanded={inspectedId === alert.id}
                    aria-controls={inspectedId === alert.id ? 'g02-alert-detail' : undefined}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => openAlert(alert.id)}
                    onKeyDown={(event) => onRowKeyDown(event, index, alert.id)}
                  >
                    <span className={styles.alertTop}>
                      <span className={styles.alertNumber}>{alert.number}</span>
                      <span className={styles.alertTitle}>{alert.title}</span>
                      <span className={styles.exampleTag}>Example data</span>
                    </span>
                    <span className={`${styles.stateWord} ${styles[alert.tone]}`}>
                      <span aria-hidden="true">{alert.glyph}</span> {alert.state}
                    </span>
                    <span className={styles.reasonText}>{alert.reason}</span>
                  </button>
                  <div className={styles.alertAction}>
                    <button
                      type="button"
                      className={alert.primary ? styles.primaryBtn : styles.plainBtn}
                      data-testid={`g02-alert-action-${alert.number}`}
                      disabled={Boolean(alert.disabledReason)}
                      onClick={() => alert.target && selectEngineTab(alert.target)}
                    >
                      {alert.actionLabel}
                    </button>
                    <span
                      data-testid={alert.id === 'alert-06' ? 'g02-dispatch-reason' : undefined}
                      className={styles.scopeText}
                    >
                      {alert.disabledReason ?? alert.scope}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        {inspectedId ? (
          <aside
            id="g02-alert-detail"
            className={styles.inspector}
            aria-label="Alert detail"
            data-testid="g02-alert-detail"
          >
            <header className={styles.inspectorHead}>
              <div>
                <p className={styles.eyebrow}>Alert detail</p>
                <h2 className={styles.panelTitle}>{selectedAlert.title}</h2>
              </div>
              <button
                type="button"
                className={styles.plainBtn}
                data-testid="g02-alert-close"
                onClick={closeInspector}
              >
                Close
              </button>
            </header>
            <div className={styles.inspectorState}>
              <span className={`${styles.stateWord} ${styles[selectedAlert.tone]}`}>
                <span aria-hidden="true">{selectedAlert.glyph}</span> {selectedAlert.state}
              </span>
              <span className={styles.metaLine}>Alert {selectedAlert.number} of 06</span>
            </div>
            <dl className={styles.kv}>
              <div>
                <dt>Why</dt>
                <dd>{selectedAlert.reason}</dd>
              </div>
              <div>
                <dt>Next</dt>
                <dd>
                  {selectedAlert.target
                    ? `Opens ${TAB_LABELS[selectedAlert.target]} for this alert.`
                    : selectedAlert.disabledReason}
                </dd>
              </div>
              <div>
                <dt>Action</dt>
                <dd>
                  {selectedAlert.actionLabel} · {selectedAlert.disabledReason ?? selectedAlert.scope}
                </dd>
              </div>
            </dl>
            <div className={styles.inspectorActions}>
              <button
                type="button"
                className={selectedAlert.primary ? styles.primaryBtn : styles.plainBtn}
                data-testid="g02-inspector-action"
                disabled={Boolean(selectedAlert.disabledReason)}
                onClick={() => selectedAlert.target && selectEngineTab(selectedAlert.target)}
              >
                {selectedAlert.actionLabel}
              </button>
              <button
                type="button"
                className={styles.plainBtn}
                data-testid="g02-approve-step"
                disabled
              >
                Approve step
              </button>
              <p className={styles.scopeText}>Disabled · no live dispatch target.</p>
            </div>
            <p className={styles.note}>
              Scope · {selectedAlert.disabledReason ?? selectedAlert.scope}
            </p>
            <p className={styles.note}>Read only · nothing submits</p>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
