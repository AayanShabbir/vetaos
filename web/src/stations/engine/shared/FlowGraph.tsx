import { useId, type KeyboardEvent } from 'react';
import type { Tone } from '../../../components/kit/kit';
import styles from './FlowGraph.module.css';

export interface FlowTask {
  id: string;
  title: string;
  status: string;
  dependsOn: readonly string[];
  acceptance?: readonly { met: boolean }[];
}

const STATUS: Record<string, { label: string; tone: Tone }> = {
  complete: { label: 'Complete', tone: 'ok' },
  ready: { label: 'Ready', tone: 'wait' },
  waiting: { label: 'Waiting', tone: 'idle' },
};

function statusOf(status: string): { label: string; tone: Tone } {
  return (
    STATUS[status] ?? {
      label: status.charAt(0).toUpperCase() + status.slice(1),
      tone: 'idle',
    }
  );
}

/** Ranks by dependency depth, so parallel tasks sit side by side. */
function columnsByDepth(tasks: readonly FlowTask[]): FlowTask[][] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const depth = (task: FlowTask, seen: ReadonlySet<string>): number =>
    Math.max(
      0,
      ...task.dependsOn.map((id) => {
        const dep = byId.get(id);
        return dep && !seen.has(id) ? depth(dep, new Set([...seen, task.id])) + 1 : 0;
      }),
    );
  const columns: FlowTask[][] = [];
  for (const task of tasks) {
    const column = depth(task, new Set());
    (columns[column] ??= []).push(task);
  }
  return columns.filter(Boolean);
}

const NODE_W = 200;
const NODE_H = 42;
const GAP_X = 16;
const GAP_Y = 26;
const PAD = 12;

interface Placed {
  task: FlowTask;
  x: number;
  y: number;
}

/** Hand-built SVG task graph, top to bottom, with pass-condition chips on its edges. */
export function FlowGraph({
  tasks,
  label = 'Task dependency graph',
  selectedId,
  onPick,
}: {
  tasks: readonly FlowTask[];
  label?: string;
  selectedId?: string | null;
  onPick?: (id: string) => void;
}) {
  const columns = columnsByDepth(tasks);
  const markerId = `flow-arrow-${useId().replace(/:/g, '')}`;
  const widest = Math.max(1, ...columns.map((column) => column.length));
  const width = PAD * 2 + widest * NODE_W + (widest - 1) * GAP_X;
  const height = PAD * 2 + Math.max(1, columns.length) * NODE_H + Math.max(0, columns.length - 1) * GAP_Y;

  const placed: Placed[] = [];
  const byId = new Map<string, Placed>();
  columns.forEach((rank, rankIndex) => {
    const span = rank.length * NODE_W + Math.max(0, rank.length - 1) * GAP_X;
    const left = (width - span) / 2;
    rank.forEach((task, index) => {
      const item = { task, x: left + index * (NODE_W + GAP_X), y: PAD + rankIndex * (NODE_H + GAP_Y) };
      placed.push(item);
      byId.set(task.id, item);
    });
  });

  const edges = placed.flatMap((to) =>
    to.task.dependsOn.flatMap((fromId) => {
      const from = byId.get(fromId);
      return from ? [{ from, to }] : [];
    }),
  );

  const key = (event: KeyboardEvent<SVGGElement>, task: FlowTask) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    onPick?.(task.id);
  };

  return (
    <svg
      className={styles.graph}
      viewBox={`0 0 ${width} ${height}`}
      role="group"
      aria-label={label}
      data-testid="flow-graph"
    >
      <defs>
        <marker
          id={markerId}
          viewBox="0 0 8 8"
          refX="7"
          refY="4"
          markerWidth="7"
          markerHeight="7"
          orient="auto"
        >
          <path d="M0 0 L8 4 L0 8 Z" className={styles.arrowhead} />
        </marker>
      </defs>
      {edges.map(({ from, to }) => {
        const x1 = from.x + NODE_W / 2;
        const y1 = from.y + NODE_H;
        const x2 = to.x + NODE_W / 2;
        const y2 = to.y;
        const midX = (x1 + x2) / 2;
        const midY = (y1 + y2) / 2;
        const criteria = to.task.acceptance;
        const met = criteria?.filter((item) => item.met).length ?? 0;
        return (
          <g key={`${from.task.id}-${to.task.id}`} data-testid={`flow-edge-${from.task.id}-${to.task.id}`}>
            <path
              className={styles.edge}
              d={`M ${x1} ${y1} C ${x1} ${midY}, ${x2} ${midY}, ${x2} ${y2}`}
              markerEnd={`url(#${markerId})`}
            />
            {criteria && criteria.length > 0 ? (
              <g className={styles.edgeChip} transform={`translate(${midX} ${midY})`}>
                <rect x={-16} y={-9} width={32} height={18} />
                <text x={0} y={5} textAnchor="middle">
                  {`${met}/${criteria.length}`}
                </text>
              </g>
            ) : null}
          </g>
        );
      })}
      {placed.map(({ task, x, y }) => {
        const state = statusOf(task.status);
        const criteria = task.acceptance;
        const met = criteria?.filter((item) => item.met).length ?? 0;
        const title = task.title.length > 25 ? `${task.title.slice(0, 24)}…` : task.title;
        const selected = selectedId === task.id;
        return (
          <g
            key={task.id}
            className={styles.node}
            data-tone={state.tone}
            data-selected={selected}
            data-testid={`flow-node-${task.id}`}
            transform={`translate(${x} ${y})`}
            role="button"
            tabIndex={0}
            aria-pressed={selected}
            aria-label={`${task.id}: ${task.title}. ${state.label}. ${criteria?.length ? `${met} of ${criteria.length} pass conditions met.` : ''}`}
            onClick={() => onPick?.(task.id)}
            onKeyDown={(event) => key(event, task)}
          >
            <path
              className={styles.box}
              d={`M 0 6 L 6 0 H ${NODE_W} V ${NODE_H - 6} L ${NODE_W - 6} ${NODE_H} H 0 Z`}
            />
            <text className={styles.title} x={8} y={17}>
              {title}
            </text>
            <text className={styles.status} x={8} y={34}>
              {state.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
