// The panels both Overview views share, and the columns that hold them.
import { useMemo, type ReactNode } from 'react';
import { Chart } from '../../../../components/Chart';
import { DataTable, Meter, Panel, StateChip, type Tone } from '../../../../components/kit/kit';
import { useEngineMap, resolveHarness } from '../../../../data/engineMapStore';
import { planFixture, type PlanTaskStatus } from '../../../../data/enginePlan';
import { harnessRecords } from '../../../../data/engineProvenance';
import { useEngine } from '../../../../data/engineStore';
import { EVIDENCE_CHARTS_EXAMPLE } from '../../../../data/evidenceCharts';
import { canonicalHarnessName } from '../../../../data/harnesses';
import { DEMO_SNAPSHOT, RECENT_RUNS } from '../../../../data/savant';
import { useStation } from '../../../../shell/useStation';
import { CHART_PALETTE } from '../../../../tokens/palette';
import styles from '../EngineOverviewView.module.css';
import { OverviewHarnessMatrixCard } from './OverviewHarnessMatrixCard';
import { OverviewRunStreamCard } from './OverviewRunStreamCard';
import { OverviewSignalCard } from './OverviewSignalCard';

const PLAN_STATE: Record<PlanTaskStatus, [Tone, string]> = {
  complete: ['ok', 'Complete'],
  ready: ['wait', 'Ready'],
  waiting: ['idle', 'Waiting'],
};

const LANE_TONE: Record<string, Tone> = {
  completed: 'ok',
  running: 'ok',
  unknown: 'wait',
  queued: 'idle',
};

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

// Snapshot step logs carry a clock time only; the task's update date orders them.
const STEPS = DEMO_SNAPSHOT.tasks
  .flatMap((task) =>
    task.stepLog.map((line) => ({
      id: `${task.task_id} ${line}`,
      time: line.slice(0, 8),
      text: line.slice(9),
      harness: task.harness,
      order: `${task.updated_at.slice(0, 10)} ${line.slice(0, 8)}`,
    })),
  )
  .sort((a, b) => b.order.localeCompare(a.order));

function RunsPanel() {
  return (
    <Panel
      className={styles.runs}
      aria-label="Recent runs"
      title="Recent runs"
      meta={`${RECENT_RUNS.length} runs`}
    >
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
                <StateChip tone={run.tone === 'green' ? 'ok' : 'wait'}>
                  {run.tone === 'green' ? 'OK' : 'Check'}
                </StateChip>
              ),
            },
            { key: 'dur', label: 'Took', render: (run) => run.duration },
          ]}
        />
      </div>
    </Panel>
  );
}

function StepLogPanel() {
  return (
    <Panel
      className={styles.grow}
      aria-label="Step log"
      title="Step log"
      meta={`${STEPS.length} steps, newest first`}
    >
      <div className={styles.clipSecond}>
        <DataTable
          label="Step log"
          rows={STEPS}
          rowKey={(step) => step.id}
          columns={[
            { key: 'time', label: 'Time', render: (step) => step.time },
            {
              key: 'step',
              label: 'Step',
              render: (step) => <span title={step.text}>{step.text}</span>,
            },
            { key: 'who', label: 'Harness', render: (step) => step.harness },
          ]}
        />
      </div>
    </Panel>
  );
}

function PlanPanel() {
  const { project, tasks } = planFixture.getPlan();
  const done = tasks.filter((task) => task.status === 'complete').length;
  return (
    <Panel
      aria-label="Plan in progress"
      title={`Plan · ${project.name}`}
      meta={`Revision ${project.revision} · ${done} of ${tasks.length} complete`}
    >
      <div className={styles.clipSecond}>
        <DataTable
          label="Plan tasks"
          rows={tasks}
          rowKey={(task) => task.id}
          columns={[
            { key: 'id', label: 'Id', render: (task) => task.id },
            { key: 'title', label: 'Task', render: (task) => task.title },
            { key: 'role', label: 'Role', render: (task) => task.role },
            {
              key: 'state',
              label: 'State',
              render: (task) => (
                <StateChip tone={PLAN_STATE[task.status][0]}>
                  {PLAN_STATE[task.status][1]}
                </StateChip>
              ),
            },
          ]}
        />
      </div>
    </Panel>
  );
}

function EvidencePanel() {
  return (
    <Panel
      aria-label="Run evidence"
      title="Run evidence"
      meta={`${EVIDENCE_CHARTS_EXAMPLE.runs.length} steps`}
    >
      <div className={styles.clipSecond}>
        <DataTable
          label="Run evidence"
          rows={EVIDENCE_CHARTS_EXAMPLE.runs}
          rowKey={(run) => run.id}
          columns={[
            { key: 'label', label: 'Step', render: (run) => run.label },
            {
              key: 'detail',
              label: 'Detail',
              render: (run) => <span title={run.detail}>{run.detail}</span>,
            },
            {
              key: 'lane',
              label: 'State',
              render: (run) => <StateChip tone={LANE_TONE[run.lane]}>{run.lane}</StateChip>,
            },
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

function LatencyPanel() {
  const data = EVIDENCE_CHARTS_EXAMPLE;
  return (
    <Panel
      className={styles.grow}
      aria-label="Latency"
      title="Latency p95"
      meta={`ms · 00:00–15:00 UTC · ${data.slo.label} · a gap is a missing hour`}
    >
      {/* Bars: a zero floor, and missing hours read "no data" instead of joining a line. */}
      <div className={styles.chartBox}>
        <Chart
          spec={{
            kind: 'bar',
            label: 'Latency p95',
            unit: 'ms',
            labels: data.latency_throughput.map((point) => point.ts.slice(0, 2)),
            values: data.latency_throughput.map((point) => point.p95_ms),
            nice: true,
            fill: true,
            accent: CHART_PALETTE.fleetLatencyActive,
          }}
          hideSummary
          classNames={{ frame: styles.chart }}
          testId="overview-latency-chart"
        />
      </div>
    </Panel>
  );
}

function CalendarPanel() {
  const cells = EVIDENCE_CHARTS_EXAMPLE.calendar_7x4;
  const peak = Math.max(1, ...cells.map((cell) => cell.count ?? 0));
  return (
    <Panel
      className={styles.grow}
      aria-label="Activity calendar"
      title="Activity"
      meta={`Events per day · ${EVIDENCE_CHARTS_EXAMPLE.calendar_window}`}
    >
      <ol className={styles.calendar}>
        {WEEKDAYS.map((day) => (
          <li key={day} data-head="" aria-hidden="true">
            {day}
          </li>
        ))}
        {cells.map((cell) => (
          <li
            key={cell.date}
            data-level={cell.count === null ? 'gap' : Math.ceil((cell.count / peak) * 3)}
            aria-label={`${cell.date}: ${cell.count === null ? 'no reading' : `${cell.count} events`}`}
          >
            <span>{cell.date.slice(8)}</span>
            <span>{cell.count ?? 'gap'}</span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

/**
 * One work column below 1920, two from 1920 (four on screen), three on ultrawide.
 * `primary` is the view's "Pipelines in progress"; Recent runs always follows it.
 */
export function WorkColumns({
  toolbar,
  primary,
  extra,
}: {
  toolbar?: ReactNode;
  primary: ReactNode;
  extra?: ReactNode;
}) {
  return (
    <div className={styles.main}>
      {toolbar}
      <div className={styles.work}>
        <div className={styles.colA}>
          {primary}
          {extra}
          <StepLogPanel />
        </div>
        <div className={styles.rest}>
          <div className={styles.colB}>
            <RunsPanel />
            <OverviewRunStreamCard />
            <LatencyPanel />
          </div>
          <div className={styles.colC}>
            <PlanPanel />
            <EvidencePanel />
            <CalendarPanel />
          </div>
        </div>
      </div>
    </div>
  );
}

function PlanLimitsPanel() {
  const { roster } = EVIDENCE_CHARTS_EXAMPLE;
  return (
    <Panel
      aria-label="Plan limits"
      title="Plan limits"
      meta={`${roster[0]?.unit ?? 'calls'} used of limit`}
    >
      <DataTable
        label="Plan limits"
        rows={roster}
        rowKey={(row) => row.name}
        columns={[
          { key: 'name', label: 'Harness', render: (row) => canonicalHarnessName(row.name) },
          {
            key: 'meter',
            label: 'Used',
            width: '40%',
            render: (row) =>
              row.budget_used === null ? (
                <span title={row.state_note}>
                  {row.status === 'denied' ? 'Denied' : 'Not read'}
                </span>
              ) : (
                <Meter
                  label={`${row.name} limit used`}
                  value={Math.round((row.budget_used / row.budget_limit) * 100)}
                />
              ),
          },
          {
            key: 'count',
            label: 'Calls',
            render: (row) => `${row.budget_used ?? '—'}/${row.budget_limit}`,
          },
        ]}
      />
    </Panel>
  );
}

/** The right column. Given children (a chosen alert), it shows those instead. */
export function SideColumn({ open, children }: { open: boolean; children?: ReactNode }) {
  const { liveHarnessNames } = useEngine();
  const { overrides, selectHarness, requestFleetControl } = useEngineMap();
  const { selectEngineTab } = useStation();
  const allHarnesses = useMemo(
    () => harnessRecords(liveHarnessNames).map((h) => resolveHarness(h.id, overrides)),
    [overrides, liveHarnessNames],
  );

  const handleSelectHarnessInFleet = (harnessId: string) => {
    selectHarness(harnessId);
    requestFleetControl();
    selectEngineTab('fleet');
  };

  return (
    <div id="overview-side" className={styles.side} data-open={open || Boolean(children)}>
      {children ?? (
        <>
          <OverviewHarnessMatrixCard
            allHarnesses={allHarnesses}
            onSelectHarnessInFleet={handleSelectHarnessInFleet}
          />
          <PlanLimitsPanel />
          <OverviewSignalCard />
        </>
      )}
    </div>
  );
}
