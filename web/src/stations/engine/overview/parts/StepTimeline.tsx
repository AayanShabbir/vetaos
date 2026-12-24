import { Meta, Panel, SectionTitle } from '../../../../components/kit/kit';
import { resolveHarnessRecord } from '../../../../data/harnesses';
import { DEMO_SNAPSHOT } from '../../../../data/savant';
import { HARNESS_SAMPLE } from '../overviewSample';
import styles from '../TaskFirst.module.css';
import { hued } from './TokenChart';

// Snapshot step logs carry a clock time only; the task's update date orders them.
const STEPS = DEMO_SNAPSHOT.tasks
  .flatMap((task) =>
    task.stepLog.map((line) => {
      const rest = line.slice(9);
      const tagged = /^\[([^\]]+)\]\s*(.*)$/.exec(rest);
      return {
        id: `${task.task_id} ${line}`,
        time: line.slice(0, 8),
        tag: tagged?.[1] ?? 'step',
        text: tagged?.[2] ?? rest,
        harness: task.harness,
        workspace: task.workspace_id,
        order: `${task.updated_at.slice(0, 10)} ${line.slice(0, 8)}`,
      };
    }),
  )
  .sort((a, b) => b.order.localeCompare(a.order));

const TAG_TONE: Record<string, string> = { blocked: 'fail', gate: 'wait', ready: 'wait', queued: 'idle', done: 'ok' };

/** The step log as a timeline, one block a pipeline, each dot in its harness colour. */
export function StepTimeline({ className }: { className?: string }) {
  const pipelines = [...new Set(STEPS.map((step) => step.workspace))];
  return (
    <Panel className={className} aria-label="Step log" title="Step log" meta={`${STEPS.length} steps, newest first`}>
      <div className={styles.pipelines}>
        {pipelines.map((id) => (
          <section key={id}>
            <SectionTitle>{DEMO_SNAPSHOT.workspaces.find((ws) => ws.workspace_id === id)?.name ?? id}</SectionTitle>
            <ol className={styles.timeline}>
              {STEPS.filter((step) => step.workspace === id).map((step) => {
                const harness = resolveHarnessRecord(step.harness);
                const harnessId = harness.spec?.id ?? '';
                return (
                  <li key={step.id} {...hued(harnessId, styles.event)}>
                    <time>{step.time}</time>
                    <span className={styles.node} aria-hidden="true" />
                    <span>
                      <span className={styles.tag} data-tone={TAG_TONE[step.tag] ?? 'info'}>
                        {step.tag}
                      </span>
                      {step.text}
                      <Meta className={styles.who}>{`${harness.label} · ${HARNESS_SAMPLE[harnessId]?.machine ?? '—'}`}</Meta>
                    </span>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </div>
    </Panel>
  );
}
