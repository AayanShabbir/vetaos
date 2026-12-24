import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import {
  Btn,
  KeyValue,
  Meta,
  Panel,
  Row,
  RowList,
  Segments,
  SlideIn,
  StateChip,
  type Tone,
} from '../../../components/kit/kit';
import { planFixture } from '../../../data/enginePlan';
import { useEngine } from '../../../data/engineStore';
import { DEMO_SNAPSHOT } from '../../../data/savant';
import type { EngineTabId } from '../../../data/shell';
import { useStation } from '../../../shell/useStation';
import { useEngineMap } from '../../../data/engineMapStore';
import { useOptics } from '../../../hooks/useOptics';
import { useLedger } from '../../../ledger/ledgerStore';
import { useGitHub } from '../github/useGitHub';
import { buildAgents } from '../map/mapModel';
import { EarthGlobe } from './EarthGlobe';
import { AskVeta } from './parts/AskVeta';
import { FleetHealth } from './parts/FleetHealth';
import { GitHubActivity } from './parts/GitHubActivity';
import { OverviewRunStreamCard } from './parts/OverviewRunStreamCard';
import { RunningNow } from './parts/RunningNow';
import { TokenHeatmap } from './parts/TokenHeatmap';
import { useWide } from '../shared/useWide';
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
  target: EngineTabId;
  scope: string;
  primary?: boolean;
}

const TONES: Record<OverviewAlert['tone'], Tone> = {
  warn: 'wait',
  danger: 'fail',
  neutral: 'idle',
  stale: 'idle',
};

/** Most urgent first: approvals block work, then errors, stale reads, and the rest. */
const URGENCY: Record<OverviewAlert['tone'], number> = {
  warn: 0,
  danger: 1,
  stale: 2,
  neutral: 3,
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
];

const RANKED_ALERTS = [...ALERTS].sort((a, b) => URGENCY[a.tone] - URGENCY[b.tone]);

type CenterTab = 'github' | 'tokens';

const AGENTS = buildAgents();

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
  const { jumpToPipelineWorkspace } = useEngine();
  const { optics } = useOptics();
  const { selectHarness } = useEngineMap();
  const wide = useWide();
  const github = useGitHub();
  const [selectedId, setSelectedId] = useState<string>(RANKED_ALERTS[0]!.id);
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [center, setCenter] = useState<CenterTab>('github');
  const rowRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const plan = planFixture.getPlan();
  const selectedAlert = RANKED_ALERTS.find((alert) => alert.id === selectedId) ?? RANKED_ALERTS[0]!;
  const running = DEMO_SNAPSHOT.tasks.filter((task) => task.status === 'in-progress');

  const jump = (workspaceId: string, taskId: string) => {
    jumpToPipelineWorkspace(workspaceId, taskId);
    selectEngineTab('pipelines');
  };

  const askData = {
    alerts: RANKED_ALERTS.map(({ title, state, reason, actionLabel }) => ({
      title,
      state,
      reason,
      actionLabel,
    })),
    plan,
    running,
    pulls: github.pulls,
    githubUnavailable:
      github.source === 'denied' || github.source === 'unavailable' ? github.reason : undefined,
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
    const next = RANKED_ALERTS[(index + RANKED_ALERTS.length) % RANKED_ALERTS.length]!;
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
      moveSelection(RANKED_ALERTS.length - 1);
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openAlert(id);
    }
  };

  const centerSwitch = (
    <Segments<CenterTab>
      kind="tab"
      ariaLabel="Middle panel"
      value={center}
      onSelect={setCenter}
      options={[
        { value: 'github', label: 'GitHub', testId: 'overview-center-github' },
        { value: 'tokens', label: 'Tokens', testId: 'overview-center-tokens' },
      ]}
    />
  );

  return (
    <>
      <div className={styles.overview} data-testid="g02-task-first">
        <div className={styles.side}>
          <Panel
            className={styles.needs}
            aria-label="Needs you"
            title="Needs you"
            meta={`${RANKED_ALERTS.length} alerts · most urgent first`}
          >
            <RowList>
              {RANKED_ALERTS.map((alert, index) => {
                const selected = alert.id === selectedId;
                return (
                  <li key={alert.id} className={styles.alert} data-tone={TONES[alert.tone]}>
                    <div className={styles.alertHead}>
                      <span className={styles.alertRank}>{String(index + 1).padStart(2, '0')}</span>
                      <StateChip tone={TONES[alert.tone]} data-testid={`g02-alert-state-${alert.number}`}>
                        {alert.state}
                      </StateChip>
                    </div>
                    <Row
                      ref={(el) => {
                        rowRefs.current[alert.id] = el;
                      }}
                      className={styles.alertRow}
                      selected={selected}
                      data-testid={`g02-alert-row-${alert.number}`}
                      aria-current={selected ? 'true' : undefined}
                      aria-expanded={inspectedId === alert.id}
                      aria-controls={inspectedId === alert.id ? 'g02-alert-detail' : undefined}
                      tabIndex={selected ? 0 : -1}
                      onClick={() => openAlert(alert.id)}
                      onKeyDown={(event) => onRowKeyDown(event, index, alert.id)}
                      title={alert.title}
                    />
                    {wide ? <span className={styles.alertWhy}>{alert.reason}</span> : null}
                    <Btn
                      variant={alert.primary ? 'chosen' : alert.tone === 'danger' ? 'danger' : 'outline'}
                      className={styles.alertBtn}
                      data-testid={`g02-alert-action-${alert.number}`}
                      title={alert.scope}
                      onClick={() => selectEngineTab(alert.target)}
                    >
                      {alert.actionLabel}
                    </Btn>
                  </li>
                );
              })}
            </RowList>
          </Panel>
          <FleetHealth className={styles.fleet} />
          <div className={styles.ledgerSlot}>
            <LiveLedger />
          </div>
        </div>

        {wide ? (
          <div className={`${styles.side} ${styles.data}`} data-testid="overview-data-column">
            <GitHubActivity className={styles.dataPanel} github={github} detail />
            <TokenHeatmap className={styles.dataPanel} detail />
          </div>
        ) : null}

        <div className={styles.stage}>
          <Panel className={styles.earthPanel} bodyClassName={styles.earthBody} aria-label="Earth" data-planet="earth" data-hud="on">
            <div className={styles.toolbar} role="group" aria-label="Task-first actions">
              <Btn data-testid="g02-active-work" onClick={() => selectEngineTab('pipelines')}>
                Active work
              </Btn>
              <Btn data-testid="g02-review-plan" onClick={() => selectEngineTab('plan')}>
                Review plan
              </Btn>
            </div>
            <EarthGlobe
              agents={AGENTS}
              tasks={DEMO_SNAPSHOT.tasks}
              reduced={optics.reducedMotion}
              onHarness={(id) => {
                selectHarness(id);
                selectEngineTab('fleet');
              }}
              onTask={(task) => jump(task.workspace_id, task.task_id)}
              onMachine={() => selectEngineTab('fleet')}
            />
          </Panel>
          {wide ? null : (
            <div className={styles.float}>
              {center === 'github' ? (
                <GitHubActivity className={styles.floatPanel} github={github} switcher={centerSwitch} />
              ) : (
                <TokenHeatmap className={styles.floatPanel} switcher={centerSwitch} />
              )}
            </div>
          )}
        </div>

        <div className={styles.side}>
          <RunningNow
            plan={plan}
            running={running}
            onJump={(task) => jump(task.workspace_id, task.task_id)}
          />
          <AskVeta data={askData} />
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
          meta={`Alert ${selectedAlert.number} of ${String(RANKED_ALERTS.length).padStart(2, '0')}`}
        >
          <StateChip tone={TONES[selectedAlert.tone]}>{selectedAlert.state}</StateChip>
          <KeyValue
            rows={[
              ['Why', selectedAlert.reason],
              ['Next', `Opens ${TAB_LABELS[selectedAlert.target]} for this alert.`],
              ['Action', `${selectedAlert.actionLabel} · ${selectedAlert.scope}`],
            ]}
          />
          <div className={styles.detailActions}>
            <Btn
              variant={selectedAlert.primary ? 'chosen' : 'outline'}
              className={styles.alertBtn}
              data-testid="g02-inspector-action"
              onClick={() => selectEngineTab(selectedAlert.target)}
            >
              {selectedAlert.actionLabel}
            </Btn>
            <Btn
              variant="quiet"
              className={styles.alertBtn}
              data-testid="g02-alert-close"
              onClick={closeInspector}
            >
              Back to the list
            </Btn>
          </div>
          <Meta>Read only · nothing submits</Meta>
        </SlideIn>
      ) : null}
    </>
  );
}
