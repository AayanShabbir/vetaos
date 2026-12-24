import { Panel, Row, RowList } from '../../../../components/kit/kit';
import { useEngine } from '../../../../data/engineStore';
import { resolveHarnessRecord } from '../../../../data/harnesses';
import { DEMO_SNAPSHOT } from '../../../../data/savant';
import { useStation } from '../../../../shell/useStation';
import styles from '../TaskFirst.module.css';
import { hued } from './hued';

// Snapshot step logs carry a clock time only; the task's update date orders them.
const STEPS = DEMO_SNAPSHOT.tasks
  .flatMap((task) =>
    task.stepLog.map((line) => {
      const rest = line.slice(9);
      const tagged = /^\[([^\]]+)\]\s*(.*)$/.exec(rest);
      return {
        id: `${task.task_id} ${line}`,
        time: line.slice(0, 5),
        tag: tagged?.[1] ?? 'step',
        text: tagged?.[2] ?? rest,
        harness: task.harness,
        taskId: task.task_id,
        workspace: task.workspace_id,
        order: `${task.updated_at.slice(0, 10)} ${line.slice(0, 8)}`,
      };
    }),
  )
  .sort((a, b) => b.order.localeCompare(a.order));

const TAG_TONE: Record<string, string> = { blocked: 'fail', gate: 'wait', ready: 'wait', queued: 'idle', done: 'ok' };

/** The step log as one dense ledger: a line a step, each in its harness colour. */
export function StepTimeline({ className }: { className?: string }) {
  const { jumpToPipelineWorkspace } = useEngine();
  const { selectEngineTab } = useStation();
  return (
    <Panel className={className} aria-label="Step log" title="Step log" meta={`${STEPS.length} steps, newest first`}>
      <RowList>
        {STEPS.map((step) => {
          const harness = resolveHarnessRecord(step.harness);
          return (
            <li key={step.id} {...hued(harness.spec?.id ?? '')}>
              <Row
                className={styles.step}
                title={
                  <span className={styles.stepLine}>
                    <time>{step.time}</time>
                    <span className={styles.dot} aria-hidden="true" />
                    <span className={styles.tag} data-tone={TAG_TONE[step.tag] ?? 'info'}>
                      {step.tag}
                    </span>
                    <span className={styles.stepText}>{step.text}</span>
                    <span className={styles.who}>{harness.label}</span>
                  </span>
                }
                onClick={() => {
                  jumpToPipelineWorkspace(step.workspace, step.taskId);
                  selectEngineTab('pipelines');
                }}
              />
            </li>
          );
        })}
      </RowList>
    </Panel>
  );
}
