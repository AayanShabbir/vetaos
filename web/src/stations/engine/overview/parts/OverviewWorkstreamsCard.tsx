import { useMemo, useState } from 'react';
import { Btn, Panel, Row, RowList, StateChip, type Tone } from '../../../../components/kit/kit';
// The kit table has no sortable headers, so this table borrows its look and adds them.
import kit from '../../../../components/kit/kit.module.css';
import { type SavantTask, type WorkspaceStats } from '../../../../data/savant';
import styles from '../EngineOverviewView.module.css';

type WorkstreamSortKey = 'name' | 'status' | 'tasks' | 'edges';
const COLUMNS: readonly { key: WorkstreamSortKey; label: string }[] = [
  { key: 'name', label: 'Workstream' },
  { key: 'status', label: 'Status' },
  { key: 'tasks', label: 'Tasks' },
  { key: 'edges', label: 'Edges' },
];

export interface OverviewWorkstreamsCardProps {
  workspaces: WorkspaceStats[];
  allTasks: readonly SavantTask[];
  onJumpToWorkspace: (workspaceId: string) => void;
  className?: string;
}

function workstreamStatus(ws: WorkspaceStats): { tone: Tone; text: string } {
  if (ws.edgeCount > 0 && ws.isOpen) return { tone: 'ok', text: 'Active' };
  if (ws.isOpen && ws.taskCount === 0) return { tone: 'wait', text: 'Empty' };
  if (ws.isOpen) return { tone: 'ok', text: 'Healthy' };
  return { tone: 'idle', text: 'Closed' };
}

function MiniTopologySvg({ ws, tasks }: { ws: WorkspaceStats; tasks: readonly SavantTask[] }) {
  const wsTasks = tasks.filter((t) => t.workspace_id === ws.workspace_id);
  if (!wsTasks.length) return <span className={kit.meta}>No tasks yet</span>;

  const shown = wsTasks.slice(0, 9);
  const points = new Map(
    shown.map((task, i) => [
      String(task.task_id),
      { x: 8 + (i % 3) * 40, y: 5 + Math.floor(i / 3) * 11 },
    ]),
  );

  const edges: { key: string; d: string }[] = [];
  shown.forEach((task) => {
    (Array.isArray(task.depends_on) ? task.depends_on : []).forEach((dep) => {
      const from = points.get(String(dep));
      const to = points.get(String(task.task_id));
      if (!from || !to) return;
      const middle = (from.x + to.x) / 2;
      edges.push({
        key: `${dep}->${task.task_id}`,
        d: `M ${from.x} ${from.y} H ${middle} V ${to.y} H ${to.x}`,
      });
    });
  });

  return (
    <svg viewBox="0 0 96 32" className={styles.miniTopology} aria-hidden="true">
      {edges.map((edge) => (
        <path key={edge.key} d={edge.d} />
      ))}
      {Array.from(points.entries()).map(([id, pt]) => (
        <circle key={id} cx={pt.x} cy={pt.y} r={2.5} />
      ))}
    </svg>
  );
}

export function OverviewWorkstreamsCard({
  workspaces,
  allTasks,
  onJumpToWorkspace,
  className,
}: OverviewWorkstreamsCardProps) {
  const [sortKey, setSortKey] = useState<WorkstreamSortKey>('edges');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [hasExplicitSort, setHasExplicitSort] = useState(false);

  const sortedWorkspaces = useMemo(() => {
    const list = [...workspaces];
    const dir = sortDir === 'asc' ? 1 : -1;
    list.sort((a, b) => {
      if (sortKey === 'name') return dir * String(a.name || '').localeCompare(String(b.name || ''));
      if (sortKey === 'status') return dir * (Number(b.isOpen) - Number(a.isOpen));
      if (sortKey === 'tasks') return dir * ((a.taskCount || 0) - (b.taskCount || 0));
      return dir * ((a.edgeCount || 0) - (b.edgeCount || 0));
    });
    return list;
  }, [workspaces, sortDir, sortKey]);

  const handleSort = (key: WorkstreamSortKey) => {
    setHasExplicitSort(true);
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'name' ? 'asc' : 'desc');
    }
  };

  return (
    <Panel
      id="overview-workstreams"
      className={className}
      aria-label="Active workstreams"
      title="Pipelines in progress"
      meta={
        <span id="overview-topology-meta">Click a workstream to open its dependency graph</span>
      }
      actions={
        <>
          <span id="overview-topology-badge" className={kit.meta}>
            Snapshot
          </span>
          <span hidden>
            <Btn id="btn-overview-retry">Retry</Btn>
          </span>
        </>
      }
    >
      <table className={`${kit.table} ${styles.clipFirst}`} aria-label="Active workstreams">
        <thead>
          <tr>
            {COLUMNS.map((col) => {
              const active = hasExplicitSort && sortKey === col.key;
              return (
                <th
                  key={col.key}
                  scope="col"
                  aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
                  onClick={() => handleSort(col.key)}
                >
                  <button type="button" className={kit.cellButton}>
                    {col.label}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sortedWorkspaces.map((ws) => {
            const status = workstreamStatus(ws);
            return (
              <tr
                key={ws.workspace_id}
                data-clickable=""
                data-overview-ws={ws.workspace_id}
                tabIndex={0}
                onClick={() => onJumpToWorkspace(ws.workspace_id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onJumpToWorkspace(ws.workspace_id);
                  }
                }}
              >
                <td>{ws.name || ws.workspace_id}</td>
                <td>
                  <StateChip tone={status.tone}>{status.text}</StateChip>
                </td>
                <td>{ws.taskCount || 0}</td>
                <td>{ws.edgeCount || 0}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <div id="overview-topology-strip">
        <RowList>
          {workspaces.slice(0, 3).map((ws) => (
            <li key={ws.workspace_id}>
              <Row
                className="v4-topology-node-btn"
                title={ws.name || ws.workspace_id}
                meta={`${ws.taskCount || 0} tasks · ${ws.edgeCount || 0} edges`}
                trailing={<MiniTopologySvg ws={ws} tasks={allTasks} />}
                onClick={() => onJumpToWorkspace(ws.workspace_id)}
              />
            </li>
          ))}
        </RowList>
      </div>

      <span id="overview-topology-note" hidden />
    </Panel>
  );
}
