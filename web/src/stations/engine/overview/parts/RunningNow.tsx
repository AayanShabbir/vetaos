import { useState } from 'react';
import { Meta, Panel, Row, RowList, Segments, StateChip } from '../../../../components/kit/kit';
import type { PlanDataset } from '../../../../data/enginePlan';
import type { SavantTask } from '../../../../data/savant';
import { useStation } from '../../../../shell/useStation';
import { RailGraph } from '../../shared/FlowGraph';
import styles from '../TaskFirst.module.css';
import { hued, seconds } from './hued';

type RunningView = 'flow' | 'tasks';

const STATUS = {
  complete: ['ok', 'Complete'],
  ready: ['wait', 'Ready'],
  waiting: ['idle', 'Waiting'],
} as const;

const share = (elapsed: string, budget: string) =>
  Math.min(100, (seconds(elapsed) / Math.max(1, seconds(budget))) * 100);

/** Project and plan progress, running tasks with budgets, and Flow or Tasks for the plan. */
export function RunningNow({
  plan,
  running,
  onJump,
}: {
  plan: PlanDataset;
  running: readonly SavantTask[];
  onJump: (task: SavantTask) => void;
}) {
  const { selectEngineTab } = useStation();
  const [view, setView] = useState<RunningView>('flow');
  const [pickedId, setPickedId] = useState<string | null>(null);
  const complete = plan.tasks.filter((task) => task.status === 'complete').length;
  const planPct = plan.tasks.length ? (complete / plan.tasks.length) * 100 : 0;
  const picked =
    plan.tasks.find((task) => task.id === pickedId) ??
    plan.tasks.find((task) => task.status === 'ready') ??
    plan.tasks[0] ??
    null;
  const pickedMet = picked ? picked.acceptance.filter((item) => item.met).length : 0;

  return (
    <Panel
      className={styles.running}
      aria-label="Running now"
      title="Running now"
      meta={`${running.length} running · ${plan.tasks.filter((task) => task.status === 'ready').length} ready`}
    >
      <div className={styles.project}>
        <div className={styles.projectLine}>
          <strong>{plan.project.name}</strong>
          <Meta>{`${complete} of ${plan.tasks.length} plan tasks complete · revision ${plan.project.revision}`}</Meta>
        </div>
        <div
          className={styles.progressBar}
          role="progressbar"
          aria-label="Plan progress"
          aria-valuenow={Math.round(planPct)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <span style={{ width: `${planPct}%` }} />
        </div>
      </div>

      <div className={styles.runList} aria-label="Running tasks">
        {running.map((task) => {
          const pct = share(task.elapsed, task.budget);
          return (
            <button
              key={task.task_id}
              type="button"
              {...hued(task.harness, styles.runTask)}
              data-testid={`overview-running-${task.task_id}`}
              title={`${task.title} · open in Pipelines`}
              onClick={() => onJump(task)}
            >
              <span className={styles.runTop}>
                <strong>{task.title}</strong>
                <Meta>{`${task.harness} · ${task.elapsed} of ${task.budget}`}</Meta>
              </span>
              <span
                className={styles.progressBar}
                role="progressbar"
                aria-label={`${task.title} progress`}
                aria-valuenow={Math.round(pct)}
                aria-valuemin={0}
                aria-valuemax={100}
              >
                <span style={{ width: `${pct}%` }} />
              </span>
            </button>
          );
        })}
      </div>

      <div className={styles.runningView}>
        <Segments<RunningView>
          kind="tab"
          ariaLabel="Running now view"
          value={view}
          onSelect={setView}
          options={[
            { value: 'flow', label: 'Flow', testId: 'overview-running-flow' },
            { value: 'tasks', label: 'Tasks', testId: 'overview-running-tasks' },
          ]}
        />
        {view === 'flow' ? (
          <div className={styles.flowWrap}>
            <RailGraph tasks={plan.tasks} selectedId={picked?.id ?? null} onPick={setPickedId} />
            {picked ? (
              <div className={styles.flowDetail} aria-live="polite">
                <strong>{`${picked.id} · ${picked.title}`}</strong>
                <Meta>{`${picked.role} · ${pickedMet}/${picked.acceptance.length} pass conditions met · ${picked.scope}`}</Meta>
                <ul className={styles.criteria} aria-label={`Pass conditions for ${picked.id}`}>
                  {picked.acceptance.map((item) => (
                    <li key={item.id} data-met={item.met}>
                      <span aria-hidden="true">{item.met ? '✓' : '○'}</span>
                      {item.text}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        ) : (
          <RowList className={styles.taskList} aria-label="Plan tasks">
            {plan.tasks.map((task) => (
              <li key={task.id}>
                <Row
                  title={`${task.id} · ${task.title}`}
                  aria-description={task.role}
                  trailing={
                    <StateChip tone={STATUS[task.status][0]}>{STATUS[task.status][1]}</StateChip>
                  }
                  onClick={() => selectEngineTab('plan')}
                />
              </li>
            ))}
          </RowList>
        )}
      </div>
    </Panel>
  );
}
