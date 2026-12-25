import { Panel } from '../../../../components/deck';
import { KeyValue, Meta, Meter, Row, RowList, StateChip } from '../../../../components/kit/kit';
import { OVERVIEW_QUEUE_ITEMS, getGateMeta } from '../../../../data/engine';
import {
  HARNESS_MAPPED_COUNT,
  HARNESS_TOTAL_COUNT,
  HARNESS_UNMAPPED_COUNT,
  type HarnessProvenance,
} from '../../../../data/engineProvenance';
import { DEMO_SNAPSHOT } from '../../../../data/savant';
import { SAMPLE } from '../overviewStory';
import styles from '../EngineOverviewView.module.css';
import { gateTone } from './tones';

export interface OverviewStatusQueueCardProps {
  workspacesTotal: number;
  workspacesOpen: number;
  tasksTotal: number;
  edgesTotal: number;
  allHarnesses: HarnessProvenance[];
  onJumpToTask: (wsId: string, taskId: string) => void;
}

const PRIORITIES = [
  ['critical', 'P0 Critical'],
  ['high', 'P1 High'],
  ['medium', 'P2 Medium'],
  ['low', 'P3 Low'],
] as const;

export function OverviewStatusQueueCard({
  workspacesTotal,
  workspacesOpen,
  tasksTotal,
  edgesTotal,
  allHarnesses,
  onJumpToTask,
}: OverviewStatusQueueCardProps) {
  const totalQueued = allHarnesses.reduce((sum, h) => sum + h.sampleQueue, 0);
  const tasks = DEMO_SNAPSHOT.tasks;

  return (
    <Panel
      id="overview-status-queue"
      title="Task queue"
      source={SAMPLE}
    >
      <Meta>{`${OVERVIEW_QUEUE_ITEMS.length} of ${totalQueued} queued`}</Meta>
      <div className="bento-queue-list">
        <RowList>
          {OVERVIEW_QUEUE_ITEMS.map((item) => {
            const task = tasks.find((t) => t.task_id === item.taskId);
            const meta = getGateMeta(task ? task.gateState : 'UNVERIFIED');
            return (
              <li key={item.taskId}>
                <Row
                  className="overview-row"
                  title={<span className="queue-title">{item.title}</span>}
                  meta={
                    <>
                      <span className="status-pill">
                        <StateChip tone={gateTone(meta.label)}>
                          {meta.label === 'AWAITING APPROVAL' ? 'AWAITING' : meta.label}
                        </StateChip>
                      </span>{' '}
                      {item.reason}
                    </>
                  }
                  onClick={() => onJumpToTask(item.wsId, item.taskId)}
                />
              </li>
            );
          })}
        </RowList>
      </div>

      <KeyValue
        rows={[
          [
            'Workspaces',
            <>
              <span id="kpi-val-workspaces">{workspacesTotal}</span> ·{' '}
              <span id="kpi-sub-workspaces">{`${workspacesOpen} open`}</span>
              <span id="kpi-badge-workspaces" className="sr-only">
                Active
              </span>
            </>,
          ],
          [
            'Tasks',
            <>
              <span id="kpi-val-tasks">{tasksTotal}</span> · <span id="kpi-sub-tasks">tracked</span>
              <span id="kpi-badge-tasks" className="sr-only">
                Active
              </span>
            </>,
          ],
          [
            'Edges',
            <>
              <span id="kpi-val-edges">{edgesTotal}</span> ·{' '}
              <span id="kpi-sub-edges">DAG links</span>
              <span id="kpi-badge-edges" className="sr-only">
                Active
              </span>
            </>,
          ],
          [
            'Harnesses',
            <>
              <span id="kpi-val-harnesses">{HARNESS_TOTAL_COUNT}</span> ·{' '}
              <span>{`${HARNESS_MAPPED_COUNT} mapped · ${HARNESS_UNMAPPED_COUNT} unmapped`}</span>
            </>,
          ],
        ]}
      />

      <div className={styles.priorities} aria-label="Task priority breakdown">
        {PRIORITIES.map(([key, label]) => {
          const count = tasks.filter((t) => t.priority === key).length;
          return (
            <div key={key} className={styles.priority}>
              <span>{label}</span>
              <Meter label={label} value={Math.round((count / Math.max(1, tasks.length)) * 100)} />
              <span>{count}</span>
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
