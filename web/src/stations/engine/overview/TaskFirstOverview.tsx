import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  Btn,
  KeyValue,
  Meta,
  Panel,
  Row,
  RowList,
  SectionTitle,
  SlideIn,
  StateChip,
  type Tone,
} from '../../../components/kit/kit';
import { planFixture } from '../../../data/enginePlan';
import { useEngine } from '../../../data/engineStore';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import type { EngineTabId } from '../../../data/shell';
import { useLedger } from '../../../ledger/ledgerStore';
import { useStation } from '../../../shell/useStation';
import { useOptics } from '../../../hooks/useOptics';
import { MapEarth } from '../map/MapEarth';
import mapStyles from '../map/EngineMapView.module.css';
import { FleetHealth } from './parts/FleetHealth';
import { OverviewRunStreamCard } from './parts/OverviewRunStreamCard';
import { OverviewSignalCard } from './parts/OverviewSignalCard';
import { GitHubPanel } from '../github/GitHubPanel';
import { seconds } from './parts/hued';
import { MiniDag } from './parts/MiniDag';
import { Ring } from './parts/Ring';
import { StepTimeline } from './parts/StepTimeline';
import { TokenHeatmap } from './parts/TokenHeatmap';
import styles from './TaskFirst.module.css';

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
  tone: 'warn' | 'danger' | 'neutral' | 'stale';
  reason: string;
  actionLabel: string;
  target?: EngineTabId;
  scope: string;
  primary?: boolean;
  disabledReason?: string;
}

const TONES: Record<OverviewAlert['tone'], Tone> = {
  warn: 'wait',
  danger: 'fail',
  neutral: 'idle',
  stale: 'idle',
};

// Copy stays the accepted G02 example-data set; nothing here is a live probe result.
const ALERTS: readonly OverviewAlert[] = [
  {
    id: 'alert-01',
    number: '01',
    title: 'Plan step 2 awaits approval',
    state: 'Needs approval',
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
    tone: 'neutral',
    reason: 'No live dispatch target is connected.',
    actionLabel: 'Dispatch run',
    scope: 'Disabled · no live dispatch target.',
    disabledReason: 'Disabled · no live dispatch target.',
  },
];

/** With no runs the ledger's state lives in Diagnostics; once it has shown runs the box stays, whatever happens next. */
function LiveLedger() {
  const { ledgerResult } = useLedger();
  const [seen, setSeen] = useState(false);
  const has = ledgerResult?.state === 'live' || ledgerResult?.state === 'cached';
  if (has && !seen) setSeen(true);
  return has || seen ? <OverviewRunStreamCard /> : null;
}

export function TaskFirstOverview({
  onInspect,
}: {
  onInspect: () => void;
}) {
  const { selectEngineTab } = useStation();
  const { workspaces, jumpToPipelineWorkspace } = useEngine();
  const { optics } = useOptics();
  const [selectedId, setSelectedId] = useState<string>(ALERTS[0]!.id);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const plan = planFixture.getPlan();
  const readyTask = plan.tasks.find((task) => task.status === 'ready') ?? null;
  const selectedAlert = ALERTS.find((alert) => alert.id === selectedId) ?? ALERTS[0]!;
  const running = DEMO_SNAPSHOT.tasks.filter((task) => task.status === 'in-progress');
  const inProgress = workspaces.filter((ws) => ws.isOpen && ws.taskCount > 0);

  const jump = (workspaceId: string, taskId: string) => {
    jumpToPipelineWorkspace(workspaceId, taskId);
    selectEngineTab('pipelines');
  };

  const openAlert = (id: string) => {
    onInspect();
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

  return (
    <>
      <div className={styles.overview} data-testid="g02-task-first">
        <div className={styles.column}>
        <Panel className={styles.fill} aria-label="Alerts" title="Needs you" meta={`${ALERTS.length} alerts`}>
          <RowList>
            {ALERTS.map((alert, index) => {
              const selected = alert.id === selectedId;
              return (
                <li key={alert.id} className={styles.alert} data-tone={TONES[alert.tone]}>
                  <Row
                    ref={(el) => {
                      rowRefs.current[alert.id] = el;
                    }}
                    selected={selected}
                    data-testid={`g02-alert-row-${alert.number}`}
                    aria-current={selected ? 'true' : undefined}
                    aria-expanded={inspectedId === alert.id}
                    aria-controls={inspectedId === alert.id ? 'g02-alert-detail' : undefined}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => openAlert(alert.id)}
                    onKeyDown={(event) => onRowKeyDown(event, index, alert.id)}
                    title={alert.title}
                    meta={<StateChip tone={TONES[alert.tone]}>{alert.state}</StateChip>}
                  />
                  <Btn
                    variant={alert.primary ? 'chosen' : 'outline'}
                    data-testid={`g02-alert-action-${alert.number}`}
                    disabled={Boolean(alert.disabledReason)}
                    title={alert.disabledReason ?? alert.scope}
                    onClick={() => alert.target && selectEngineTab(alert.target)}
                  >
                    {alert.actionLabel}
                  </Btn>
                  {alert.disabledReason ? (
                    <Meta className={styles.reason}>
                      <span data-testid="g02-dispatch-reason">{alert.disabledReason}</span>
                    </Meta>
                  ) : null}
                </li>
              );
            })}
          </RowList>
        </Panel>

        <Panel
          className={styles.fixed}
          aria-label="Running now"
          title="Running now"
          meta={`${running.length} in progress · ${plan.tasks.filter((task) => task.status === 'ready').length} ready`}
        >
          <section aria-label="Current task">
            <Row
              title={
                readyTask ? `${readyTask.id} · ${readyTask.title}` : 'No ready task in this sample.'
              }
              meta={
                readyTask
                  ? `Ready · ${readyTask.role} · waits on ${readyTask.dependsOn.join(', ')}`
                  : 'Nothing awaits approval.'
              }
              onClick={() => selectEngineTab('plan')}
            />
          </section>
          <RowList>
            {running.map((task) => (
              <li key={task.task_id}>
                <Row
                  className={styles.tight}
                  title={task.title}
                  meta={`${task.harness} · ${task.elapsed} of ${task.budget}`}
                  trailing={
                    <Ring
                      share={seconds(task.elapsed) / Math.max(1, seconds(task.budget))}
                      label={`${task.elapsed} of ${task.budget} used`}
                    />
                  }
                  onClick={() => jump(task.workspace_id, task.task_id)}
                />
              </li>
            ))}
          </RowList>
          <Meta>Start blocked · no live dispatch target. Approval stays in Plan.</Meta>
        </Panel>
        <LiveLedger />
        <Panel
          className={styles.fixed}
          aria-label="Pipelines in progress"
          title="Pipelines in progress"
          meta={`${inProgress.length} open pipelines with tasks`}
        >
          {inProgress.map((ws) => (
            <div key={ws.workspace_id}>
              <SectionTitle>{`${ws.name} · ${ws.taskCount} tasks`}</SectionTitle>
              <MiniDag
                label={ws.name}
                tasks={DEMO_SNAPSHOT.tasks.filter((task) => task.workspace_id === ws.workspace_id)}
                onPick={(taskId) => jump(ws.workspace_id, taskId)}
              />
            </div>
          ))}
        </Panel>
          <div className={styles.rest}>
            <OverviewSignalCard />
          </div>
        </div>

        <div className={styles.stage}>
          <Panel className={styles.earthPanel} bodyClassName={mapStyles.earth} aria-label="Earth" data-planet="earth" data-hud="on">
            <MapEarth workspace={false} reduced={optics.reducedMotion} tether={false} />
          </Panel>
          <div className={styles.toolbar} role="group" aria-label="Task-first actions">
            <Btn data-testid="g02-new-task" disabled>
              New task
            </Btn>
            <Btn data-testid="g02-grooming" disabled>
              Grooming
            </Btn>
            <Btn data-testid="g02-active-work" onClick={() => selectEngineTab('pipelines')}>
              Active work
            </Btn>
            <Btn data-testid="g02-all-tools" disabled>
              All tools
            </Btn>
            <Btn data-testid="g02-review-plan" onClick={() => selectEngineTab('plan')}>
              Review plan
            </Btn>
            <Meta className={styles.note}>
              <span data-testid="g02-disabled-note" title="New task and Grooming disabled · no task creation or grooming transport. All tools disabled · no tool inventory is connected.">
                New task and Grooming disabled · no task creation or grooming transport. All tools
                disabled · no tool inventory is connected.
              </span>
            </Meta>
          </div>
          <div className={styles.float}>
            <div className={styles.floatGrid}>
              <StepTimeline className={styles.floatLog} />
              <TokenHeatmap className={styles.floatMap} />
            </div>
          </div>
        </div>

        <div className={styles.column}>
          <FleetHealth className={styles.fill} />
          <Panel
            className={styles.fixed}
            aria-label="Plan in progress"
            title={`Plan · ${plan.project.name}`}
            meta={`Revision ${plan.project.revision} · ${plan.tasks.filter((t) => t.status === 'complete').length} of ${plan.tasks.length} complete`}
          >
            <div className={styles.gates} aria-hidden="true">
              {plan.tasks.map((task) => (
                <span key={task.id} data-state={task.status} />
              ))}
            </div>
            <RowList aria-label="Plan tasks">
              {plan.tasks.map((task) => (
                <li key={task.id}>
                  <Row
                    title={`${task.id} · ${task.title}`}
                    aria-description={task.role}
                    trailing={
                      <StateChip tone={task.status === 'complete' ? 'ok' : task.status === 'ready' ? 'wait' : 'idle'}>
                        {task.status === 'complete' ? 'Complete' : task.status === 'ready' ? 'Ready' : 'Waiting'}
                      </StateChip>
                    }
                    onClick={() => selectEngineTab('plan')}
                  />
                </li>
              ))}
            </RowList>
          </Panel>
          <GitHubPanel className={`${styles.fixed} ${styles.grow}`} />

        </div>
      </div>

        {inspectedId ? (
          <SlideIn
            open
            onClose={closeInspector}
            id="g02-alert-detail"
            aria-label="Alert detail"
            data-testid="g02-alert-detail"
            title={selectedAlert.title}
            meta={`Alert ${selectedAlert.number} of ${String(ALERTS.length).padStart(2, '0')}`}
          >
            <StateChip tone={TONES[selectedAlert.tone]}>{selectedAlert.state}</StateChip>
            <KeyValue
              rows={[
                ['Why', selectedAlert.reason],
                [
                  'Next',
                  selectedAlert.target
                    ? `Opens ${TAB_LABELS[selectedAlert.target]} for this alert.`
                    : selectedAlert.disabledReason,
                ],
                [
                  'Action',
                  `${selectedAlert.actionLabel} · ${selectedAlert.disabledReason ?? selectedAlert.scope}`,
                ],
              ]}
            />
            <div className={styles.toolbar}>
              <Btn
                variant={selectedAlert.primary ? 'chosen' : 'outline'}
                data-testid="g02-inspector-action"
                disabled={Boolean(selectedAlert.disabledReason)}
                onClick={() => selectedAlert.target && selectEngineTab(selectedAlert.target)}
              >
                {selectedAlert.actionLabel}
              </Btn>
              <Btn data-testid="g02-approve-step" disabled>
                Approve step
              </Btn>
            </div>
            <Meta>Disabled · no live dispatch target.</Meta>
            <Meta>{`Scope · ${selectedAlert.disabledReason ?? selectedAlert.scope}`}</Meta>
            <Meta>Read only · nothing submits</Meta>
            <Btn variant="quiet" data-testid="g02-alert-close" onClick={closeInspector}>
              Back to the list
            </Btn>
          </SlideIn>
        ) : null}
    </>
  );
}
