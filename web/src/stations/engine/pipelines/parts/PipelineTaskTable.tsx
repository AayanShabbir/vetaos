import { DataTable, StateChip } from '../../../../components/kit/kit';
import { canonicalHarnessName } from '../../../../data/harnesses';
import {
  formatPriorityLabel,
  formatTimestamp,
  gateBadgeInfo,
  type SavantTask,
} from '../../../../data/savant';
import { PHASE } from '../run/phases';
import { phaseAt, spentAt, type Run } from '../run/runModel';
import { fmtDuration } from './runTimelineModel';
import { StateWord } from './StateMark';
import styles from './PipelineTaskTable.module.css';

/** The graph's tasks as rows: the same moment and the same choice, readable at a glance. */
export function PipelineTaskTable({
  run,
  shownIds,
  at,
  selectedId,
  onSelect,
  wide = false,
}: {
  run: Run;
  shownIds: ReadonlySet<string>;
  at: number | null;
  selectedId: string | null;
  onSelect: (taskId: string) => void;
  wide?: boolean;
}) {
  const past = at !== null;
  const titleOf = new Map(run.tasks.map((task) => [String(task.task_id), task.title]));
  // "Architect: merge findings" is enough to find the row, and the table shows the full name there.
  const short = (id: string) => (titleOf.get(id) ?? id).replace(/^\w+: /, '');
  return (
    <div className={styles.table}>
      <DataTable<SavantTask>
        label="Tasks"
        rows={run.tasks.filter((task) => shownIds.has(String(task.task_id)))}
        rowKey={(task) => String(task.task_id)}
        selectedKey={selectedId}
        onSelect={onSelect}
        columns={[
          {
            key: 'title',
            label: 'Task',
            render: (task) => <span className={styles.name}>{task.title}</span>,
          },
          {
            key: 'harness',
            label: 'Harness',
            render: (task) => canonicalHarnessName(String(task.harness || '')),
          },
          {
            key: 'state',
            label: past ? 'State then' : 'State',
            render: (task) => {
              const phase = phaseAt(run, String(task.task_id), at);
              const verified =
                phase === 'done' && !past && String(task.gateState).toUpperCase() === 'VERIFIED';
              return (
                <StateWord phase={phase}>
                  {!wide && verified ? 'Done, verified' : PHASE[phase].word}
                </StateWord>
              );
            },
          },
          ...(wide
            ? [
                {
                  key: 'gate',
                  label: 'Gate',
                  render: (task: SavantTask) => {
                    if (past) return <span className={styles.none}>not known then</span>;
                    const gate = gateBadgeInfo(task.gateState);
                    const tone =
                      gate.cls === 'is-green' ? 'ok' : gate.cls === 'is-amber' ? 'wait' : 'idle';
                    return (
                      <StateChip tone={tone}>
                        {gate.label.charAt(0) + gate.label.slice(1).toLowerCase()}
                      </StateChip>
                    );
                  },
                },
              ]
            : []),
          {
            key: 'priority',
            label: 'Priority',
            render: (task) => formatPriorityLabel(task.priority),
          },
          {
            key: 'spent',
            label: 'Spent',
            render: (task) => {
              const spent = spentAt(run, String(task.task_id), at);
              if (spent !== null) return fmtDuration(spent);
              const phase = phaseAt(run, String(task.task_id), at);
              const idle = phase === 'waiting' || phase === 'queued' || phase === 'blocked';
              return <span className={styles.none}>{idle ? 'not started' : 'not known'}</span>;
            },
          },
          ...(wide
            ? [{ key: 'budget', label: 'Budget', render: (task: SavantTask) => task.budget || '—' }]
            : []),
          {
            key: 'after',
            label: 'After',
            render: (task) => (
              <span
                className={styles.after}
                title={(task.depends_on ?? [])
                  .map((id) => titleOf.get(String(id)) ?? id)
                  .join(', ')}
              >
                {(task.depends_on ?? []).map((id) => short(String(id))).join(', ') || '—'}
              </span>
            ),
          },
          ...(wide
            ? [
                {
                  key: 'verifier',
                  label: 'Verifier',
                  render: (task: SavantTask) =>
                    task.verifier ? canonicalHarnessName(String(task.verifier)) : '—',
                },
                {
                  key: 'mode',
                  label: 'Mode',
                  render: (task: SavantTask) => task.workspaceMode || '—',
                },
                {
                  key: 'updated',
                  label: 'Updated',
                  render: (task: SavantTask) => formatTimestamp(task.updated_at).slice(5, 16),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}
