import { useState } from 'react';
import { Panel } from '../../../../components/deck';
import { Meta, Row, RowList, Segments, StateChip } from '../../../../components/kit/kit';
import type { PlanDataset } from '../../../../data/enginePlan';
import { useStation } from '../../../../shell/useStation';
import { RailGraph } from '../../shared/FlowGraph';
import { SAMPLE } from '../overviewStory';
import styles from './PlanFlow.module.css';

type FlowView = 'flow' | 'tasks';

const STATUS = {
  complete: ['ok', 'Complete'],
  ready: ['wait', 'Ready'],
  waiting: ['idle', 'Waiting'],
} as const;

/** How far the plan is, and its steps as a flow or as a list. */
export function PlanFlow({ plan, className }: { plan: PlanDataset; className?: string }) {
  const { selectEngineTab } = useStation();
  const [view, setView] = useState<FlowView>('flow');
  const [pickedId, setPickedId] = useState<string | null>(null);
  const complete = plan.tasks.filter((task) => task.status === 'complete').length;
  const share = plan.tasks.length ? (complete / plan.tasks.length) * 100 : 0;
  const picked =
    plan.tasks.find((task) => task.id === pickedId) ??
    plan.tasks.find((task) => task.status === 'ready') ??
    plan.tasks[0] ??
    null;
  const met = picked ? picked.acceptance.filter((item) => item.met).length : 0;

  return (
    <Panel title={`Plan · ${plan.project.name}`} source={SAMPLE} className={`${styles.panel} ${className ?? ''}`}>
      <div className={styles.progress}>
        <Meta>{`${complete} of ${plan.tasks.length} plan tasks complete · revision ${plan.project.revision}`}</Meta>
        <div
          className={styles.bar}
          role="progressbar"
          aria-label="Plan progress"
          aria-valuenow={Math.round(share)}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <span style={{ width: `${share}%` }} />
        </div>
      </div>
      <Segments<FlowView>
        kind="tab"
        ariaLabel="Plan view"
        value={view}
        onSelect={setView}
        options={[
          { value: 'flow', label: 'Flow', testId: 'overview-running-flow' },
          { value: 'tasks', label: 'Tasks', testId: 'overview-running-tasks' },
        ]}
      />
      {view === 'flow' ? (
        <>
          <RailGraph tasks={plan.tasks} selectedId={picked?.id ?? null} onPick={setPickedId} />
          {picked ? (
            <div className={styles.picked} aria-live="polite">
              <strong>{`${picked.id} · ${picked.title}`}</strong>
              <Meta>{`${picked.role} · ${met}/${picked.acceptance.length} pass conditions met · ${picked.scope}`}</Meta>
              <ul aria-label={`Pass conditions for ${picked.id}`}>
                {picked.acceptance.map((item) => (
                  <li key={item.id}>
                    <span aria-hidden="true">{item.met ? '✓' : '○'}</span> {item.text}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : (
        <RowList aria-label="Plan tasks">
          {plan.tasks.map((task) => (
            <li key={task.id}>
              <Row
                title={`${task.id} · ${task.title}`}
                aria-description={task.role}
                trailing={<StateChip tone={STATUS[task.status][0]}>{STATUS[task.status][1]}</StateChip>}
                onClick={() => selectEngineTab('plan')}
              />
            </li>
          ))}
        </RowList>
      )}
    </Panel>
  );
}
