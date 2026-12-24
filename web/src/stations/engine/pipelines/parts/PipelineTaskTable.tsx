import { DataTable, Panel, StateChip, type Tone } from '../../../../components/kit/kit';
import type { ReactNode } from 'react';
import { useEngine } from '../../../../data/engineStore';
import { canonicalHarnessName } from '../../../../data/harnesses';
import {
  formatPriorityLabel,
  formatStatusLabel,
  formatTimestamp,
  gateBadgeInfo,
  type SavantTask,
} from '../../../../data/savant';
import styles from '../EnginePipelinesView.module.css';

const GATE_TONE: Record<string, Tone> = { 'is-green': 'ok', 'is-amber': 'wait', 'is-red': 'fail', 'is-neutral': 'idle' };

/** The graph's tasks as rows: the same selection, readable at a glance. */
export function PipelineTaskTable({
  onSelect,
  actions,
  wide = false,
}: {
  onSelect: (taskId: string) => void;
  actions?: ReactNode;
  wide?: boolean;
}) {
  const { mode, filteredTasks, selectedTaskId } = useEngine();
  if (mode !== 'demo' || filteredTasks.length === 0) return null;
  const titleOf = new Map(filteredTasks.map((t) => [String(t.task_id), t.title]));
  return (
    <Panel
      className={styles.tablePanel}
      title={`Tasks · ${filteredTasks.length}`}
      aria-label="Pipeline tasks"
      actions={actions}
    >
      <DataTable<SavantTask>
        label="Tasks"
        rows={filteredTasks}
        rowKey={(t) => String(t.task_id)}
        selectedKey={selectedTaskId}
        onSelect={onSelect}
        columns={[
          { key: 'title', label: 'Task', render: (t) => t.title },
          { key: 'harness', label: 'Harness', render: (t) => canonicalHarnessName(String(t.harness || '')) },
          { key: 'status', label: 'Status', render: (t) => formatStatusLabel(t.status) },
          {
            key: 'gate',
            label: 'Gate',
            render: (t) => {
              const gate = gateBadgeInfo(t.gateState);
              return <StateChip tone={GATE_TONE[gate.cls]}>{gate.label}</StateChip>;
            },
          },
          { key: 'priority', label: 'Priority', render: (t) => formatPriorityLabel(t.priority) },
          { key: 'elapsed', label: 'Elapsed', render: (t) => t.elapsed || '—' },
          {
            key: 'after',
            label: 'After',
            render: (t) => (
              <span className={styles.after}>
                {(t.depends_on ?? []).map((id) => titleOf.get(String(id)) ?? id).join(', ') || '—'}
              </span>
            ),
          },
          ...(wide
            ? [
                {
                  key: 'verifier',
                  label: 'Verifier',
                  render: (t: SavantTask) =>
                    t.verifier ? canonicalHarnessName(String(t.verifier)) : '—',
                },
                { key: 'mode', label: 'Mode', render: (t: SavantTask) => t.workspaceMode || '—' },
                {
                  key: 'updated',
                  label: 'Updated',
                  render: (t: SavantTask) => formatTimestamp(t.updated_at),
                },
              ]
            : []),
        ]}
      />
    </Panel>
  );
}
