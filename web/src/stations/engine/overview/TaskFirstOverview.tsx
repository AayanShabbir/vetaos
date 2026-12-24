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
import { DEMO_SNAPSHOT, formatStatusLabel, gateBadgeInfo } from '../../../data/savant';
import type { EngineTabId } from '../../../data/shell';
import { useLedger } from '../../../ledger/ledgerStore';
import { useStation } from '../../../shell/useStation';
import { useOptics } from '../../../hooks/useOptics';
import { MapEarth } from '../map/MapEarth';
import mapStyles from '../map/EngineMapView.module.css';
import { FleetHealth } from './parts/FleetHealth';
import { OverviewRunStreamCard } from './parts/OverviewRunStreamCard';
import { OverviewSignalCard } from './parts/OverviewSignalCard';
import { StepTimeline } from './parts/StepTimeline';
import { TokenChart } from './parts/TokenChart';
import styles from './TaskFirst.module.css';
import { gateTone } from './parts/tones';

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
  const workspaceName = (id: string) =>
    DEMO_SNAPSHOT.workspaces.find((ws) => ws.workspace_id === id)?.name ?? id;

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
        <Panel className={styles.half} aria-label="Alerts" title="Needs you" meta={`${ALERTS.length} alerts`}>
          <RowList>
            {ALERTS.map((alert, index) => {
              const selected = alert.id === selectedId;
              return (
                <li key={alert.id} className={styles.alert}>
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
                    meta={
                      <>
                        <StateChip tone={TONES[alert.tone]}>{alert.state}</StateChip> {alert.reason}
                      </>
                    }
                  />
                  <div className={styles.alertAction}>
                    <Btn
                      variant={alert.primary ? 'chosen' : 'outline'}
                      data-testid={`g02-alert-action-${alert.number}`}
                      disabled={Boolean(alert.disabledReason)}
                      onClick={() => alert.target && selectEngineTab(alert.target)}
                    >
                      {alert.actionLabel}
                    </Btn>
                    <Meta>
                      <span
                        data-testid={alert.id === 'alert-06' ? 'g02-dispatch-reason' : undefined}
                      >
                        {alert.disabledReason ?? alert.scope}
                      </span>
                    </Meta>
                  </div>
                </li>
              );
            })}
          </RowList>
        </Panel>

        <Panel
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
                  title={task.title}
                  meta={`${formatStatusLabel(task.status)} · ${task.harness} · ${task.elapsed} of ${task.budget} · ${workspaceName(task.workspace_id)}`}
                  onClick={() => jump(task.workspace_id, task.task_id)}
                />
              </li>
            ))}
          </RowList>
          <Meta>Start blocked · no live dispatch target. Approval stays in Plan.</Meta>
        </Panel>
        <LiveLedger />
        <Panel
          className={styles.half}
          aria-label="Pipelines in progress"
          title="Pipelines in progress"
          meta={`${inProgress.length} open pipelines with tasks`}
        >
          {inProgress.map((ws) => (
            <div key={ws.workspace_id}>
              <SectionTitle>{`${ws.name} · ${ws.taskCount} tasks · ${ws.edgeCount} edges`}</SectionTitle>
              <RowList aria-label={ws.name}>
                {DEMO_SNAPSHOT.tasks
                  .filter((task) => task.workspace_id === ws.workspace_id)
                  .map((task) => {
                    const gate = gateBadgeInfo(task.gateState);
                    return (
                      <li key={task.task_id}>
                        <Row
                          title={task.title}
                          meta={`${task.harness} · ${task.elapsed}`}
                          trailing={<StateChip tone={gateTone(gate.label)}>{gate.label}</StateChip>}
                          onClick={() => jump(ws.workspace_id, task.task_id)}
                        />
                      </li>
                    );
                  })}
              </RowList>
            </div>
          ))}
        </Panel>
        </div>

        <div className={styles.column}>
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
          <Panel className={styles.earthPanel} bodyClassName={mapStyles.earth} aria-label="Earth" data-planet="earth" data-hud="on">
            <MapEarth workspace={false} reduced={optics.reducedMotion} tether={false} />
          </Panel>
          <div className={styles.under}>
            <TokenChart />
            <StepTimeline />
          </div>
        </div>

        <div className={styles.column}>
          <FleetHealth className={styles.fleet} />
          <Panel
            className={styles.fixed}
            aria-label="Plan in progress"
            title={`Plan · ${plan.project.name}`}
            meta={`Revision ${plan.project.revision} · ${plan.tasks.filter((t) => t.status === 'complete').length} of ${plan.tasks.length} complete`}
          >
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
          <div className={styles.rest}>
            <OverviewSignalCard />
          </div>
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
