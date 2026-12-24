import type { KeyboardEvent } from 'react';
import { resolveHarnessRecord } from '../../../../data/harnesses';
import { buildTopologicalFlowLayout, mapTaskStage, type SavantTask } from '../../../../data/savant';
import styles from '../TaskFirst.module.css';
import { hued } from './hued';

const WIDTH = 300;
const ROW = 30;

/** A pipeline as a picture: one dot a task, placed by how deep it sits in the graph. */
export function MiniDag({ tasks, label, onPick }: { tasks: SavantTask[]; label: string; onPick: (id: string) => void }) {
  const { depthMap } = buildTopologicalFlowLayout(tasks);
  const depthOf = (id: string) => depthMap.get(id) ?? 0;
  const deepest = Math.max(1, ...tasks.map((t) => depthOf(t.task_id)));
  const columns = Array.from({ length: deepest + 1 }, (_, d) => tasks.filter((t) => depthOf(t.task_id) === d));
  const height = Math.max(1, ...columns.map((c) => c.length)) * ROW + 16;
  const at = new Map<string, { x: number; y: number }>();
  columns.forEach((column, d) =>
    column.forEach((task, i) =>
      at.set(task.task_id, {
        x: 18 + (d * (WIDTH - 36)) / deepest,
        y: (height - column.length * ROW) / 2 + i * ROW + ROW / 2,
      }),
    ),
  );

  const key = (id: string) => (event: KeyboardEvent<SVGGElement>) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onPick(id);
  };

  return (
    <svg className={styles.dag} viewBox={`0 0 ${WIDTH} ${height}`} role="group" aria-label={label}>
      {tasks.flatMap((task) =>
        task.depends_on.map((dep) => {
          const from = at.get(dep);
          const to = at.get(task.task_id);
          if (!from || !to) return null;
          const mid = (from.x + to.x) / 2;
          return (
            <path
              key={`${dep}-${task.task_id}`}
              className={styles.dagEdge}
              d={`M ${from.x} ${from.y} C ${mid} ${from.y} ${mid} ${to.y} ${to.x} ${to.y}`}
            />
          );
        }),
      )}
      {tasks.map((task) => {
        const place = at.get(task.task_id)!;
        const harness = resolveHarnessRecord(task.harness);
        return (
          <g
            key={task.task_id}
            {...hued(harness.spec?.id ?? '', styles.dagNode)}
            data-stage={mapTaskStage(task.status)}
            role="button"
            tabIndex={0}
            aria-label={`${task.title} · ${harness.label} · ${task.status}`}
            onClick={() => onPick(task.task_id)}
            onKeyDown={key(task.task_id)}
          >
            <title>{`${task.title} · ${harness.label}`}</title>
            <circle cx={place.x} cy={place.y} r="11" />
            <text x={place.x} y={place.y + 4} textAnchor="middle">
              {task.title.charAt(0)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
