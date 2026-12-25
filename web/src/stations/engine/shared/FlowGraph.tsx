import { useEffect, useRef, useState } from 'react';
import type { DeckTone } from '../../../components/deck';
import styles from './FlowGraph.module.css';

export interface FlowTask {
  id: string;
  title: string;
  status: string;
  role?: string;
  harness?: string;
  dependsOn: readonly string[];
  acceptance?: readonly { met: boolean; text?: string }[];
  /** What the task is for. Shown on the card when there is room. */
  note?: string;
}

export interface FlowState {
  label: string;
  tone: DeckTone;
  glyph: string;
}

const STATUS: Record<string, FlowState> = {
  complete: { label: 'Done', tone: 'ok', glyph: '✓' },
  ready: { label: 'Ready', tone: 'wait', glyph: '◆' },
  waiting: { label: 'Waiting', tone: 'idle', glyph: '○' },
  'in-progress': { label: 'Running', tone: 'run', glyph: '●' },
  // Held up by other steps. Not broken, so not red; not on the owner, so not amber.
  blocked: { label: 'Blocked', tone: 'idle', glyph: '⊘' },
  failed: { label: 'Failed', tone: 'fail', glyph: '▲' },
  approval: { label: 'Needs you', tone: 'wait', glyph: '◆' },
};

export const statusOf = (status: string): FlowState =>
  STATUS[status] ?? { label: status.charAt(0).toUpperCase() + status.slice(1), tone: 'idle', glyph: '○' };

const metOf = (task: FlowTask) => task.acceptance?.filter((item) => item.met).length ?? 0;

/** "1/2". A task without conditions, or without word of them, has no count to show. */
export function proofText({ acceptance }: Pick<FlowTask, 'acceptance'>): string {
  if (!acceptance) return 'conditions not known';
  return acceptance.length
    ? `${acceptance.filter((item) => item.met).length}/${acceptance.length}`
    : 'no pass conditions';
}

/** How many prerequisites deep each task is, so parallel tasks line up. */
export function depths(tasks: readonly FlowTask[]): Map<string, number> {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const known = new Map<string, number>();
  const depth = (task: FlowTask, seen: ReadonlySet<string>): number => {
    const cached = known.get(task.id);
    if (cached !== undefined) return cached;
    const value = Math.max(
      0,
      ...task.dependsOn.map((id) => {
        const dep = byId.get(id);
        return dep && !seen.has(id) ? depth(dep, new Set([...seen, task.id])) + 1 : 0;
      }),
    );
    known.set(task.id, value);
    return value;
  };
  tasks.forEach((task) => depth(task, new Set()));
  return known;
}

const edgesOf = (tasks: readonly FlowTask[]) => {
  const ids = new Set(tasks.map((task) => task.id));
  return tasks.flatMap((to) => to.dependsOn.filter((id) => ids.has(id)).map((from) => ({ from, to: to.id })));
};

const label = (task: FlowTask) =>
  `${task.id}: ${task.title}. ${statusOf(task.status).label}.${
    task.acceptance?.length ? ` ${metOf(task)} of ${task.acceptance.length} pass conditions met.` : ''
  }`;

/** One mark per pass condition. It fills from the bottom when its proof arrives. */
export function ProofMarks({ of: conditions }: { of: readonly { met: boolean }[] }) {
  return (
    <span className={styles.marks} aria-hidden="true">
      {conditions.map((item, i) => (
        <span key={i} className={styles.mark} data-met={item.met} />
      ))}
    </span>
  );
}

function Conditions({ task }: { task: FlowTask }) {
  if (!task.acceptance?.length) return null;
  return (
    <span className={styles.conditions}>
      <ProofMarks of={task.acceptance} />
      {`${metOf(task)}/${task.acceptance.length}`}
    </span>
  );
}

interface GraphProps {
  tasks: readonly FlowTask[];
  label?: string;
  selectedId?: string | null;
  onPick?: (id: string) => void;
}

interface LaneProps extends GraphProps {
  /** What each lane's role does. With room, it sits in the lane head, which picks the role. */
  lanes?: Readonly<Record<string, string>>;
  onLane?: (role: string) => void;
}

const LANE_LABEL = 112;
/** A lane head that also says what the role does. */
const LANE_WIDE = 224;
const CARD_H = 96;
const CARD_MIN = 184;
const CARD_MAX = 300;
/** Wide panels: a wider card, as tall as its purpose and pass conditions. */
const ROOMY_H = 168;
const ROOMY_MIN = 232;
const ROOMY_MAX = 440;
const COLUMN_GAP = 32;
const STACK_GAP = 12;
const LANE_PAD = 16;
/** Tighter cards with the lane name on top, for panels too narrow for the full layout. */
const COMPACT_MIN = 144;
const COMPACT_GAP = 16;
const COMPACT_HEAD = 20;

/** The panel's width in pixels, so the graph fits it without ever scaling its text. */
function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1200);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      const next = entry!.contentRect.width;
      if (next) setWidth(next);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

/** Pipeline-style plan: one lane per role, left to right by prerequisite depth. */
export function LaneGraph({
  tasks,
  label: name = 'Task dependency graph',
  selectedId,
  onPick,
  lanes: notes,
  onLane,
}: LaneProps) {
  const { ref, width: room } = useSize();
  const [tall, setTall] = useState<Readonly<Record<string, number>>>({});
  const depth = depths(tasks);
  const columns = Math.max(1, ...[...depth.values()].map((d) => d + 1));
  const lanes = [...new Set(tasks.map((task) => task.role ?? 'Task'))];
  // A graph never runs off its panel: tighter cards first, then the rail.
  const compact = room < LANE_LABEL + columns * (CARD_MIN + COLUMN_GAP);
  const fits = room >= columns * (COMPACT_MIN + COMPACT_GAP);
  const lead = compact ? 0 : notes ? LANE_WIDE : LANE_LABEL;
  const gap = compact ? COMPACT_GAP : COLUMN_GAP;
  const head = compact ? COMPACT_HEAD : 0;
  const width = room;
  const column = (width - lead) / columns;
  const detailed = tasks.some((task) => task.note || task.acceptance?.some((item) => item.text));
  const roomy = detailed && !compact && column - gap >= ROOMY_MIN;
  const card = Math.min(roomy ? ROOMY_MAX : CARD_MAX, column - gap);
  const cardH = (id: string) => (roomy ? (tall[id] ?? ROOMY_H) : CARD_H);
  const inLane = (role: string) => tasks.filter((task) => (task.role ?? 'Task') === role);
  /** The cards of one role that share a column, and their height together. */
  const block = (own: readonly FlowTask[], at: number) => {
    const same = own.filter((task) => depth.get(task.id) === at);
    return { same, height: same.reduce((sum, task) => sum + cardH(task.id) + STACK_GAP, -STACK_GAP) };
  };
  // Each lane is only as tall as its cards, and the graph only as tall as its lanes.
  const need = lanes.map((role) => {
    const own = inLane(role);
    return head + Math.max(...own.map((task) => block(own, depth.get(task.id)!).height)) + LANE_PAD * 2;
  });
  const laneTop = need.map((_, i) => need.slice(0, i).reduce((a, b) => a + b, 0));
  const height = need.reduce((a, b) => a + b, 0);

  const spot = new Map<string, { x: number; y: number }>();
  lanes.forEach((role, lane) => {
    const own = inLane(role);
    for (const task of own) {
      const { same, height: used } = block(own, depth.get(task.id)!);
      const above = same.slice(0, same.indexOf(task)).reduce((sum, other) => sum + cardH(other.id) + STACK_GAP, 0);
      spot.set(task.id, {
        x: lead + depth.get(task.id)! * column + (column - card) / 2,
        y: laneTop[lane]! + head + (need[lane]! - head - used) / 2 + above,
      });
    }
  });

  // A roomy card takes its natural height; the lanes and lines then follow what was measured.
  useEffect(() => {
    if (!roomy || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const seen = entries.map((entry) => entry.target as HTMLElement).filter((el) => el.offsetHeight);
      setTall((now) =>
        seen.every((el) => now[el.dataset.card!] === el.offsetHeight)
          ? now
          : { ...now, ...Object.fromEntries(seen.map((el) => [el.dataset.card!, el.offsetHeight])) },
      );
    });
    ref.current?.querySelectorAll<HTMLElement>('[data-card]').forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [roomy, ref, tasks]);

  const done = new Set(tasks.filter((task) => task.status === 'complete').map((task) => task.id));
  const route = (from: string, to: string) => {
    const a = spot.get(from)!;
    const b = spot.get(to)!;
    const x1 = a.x + card;
    const y1 = a.y + cardH(from) / 2;
    const x2 = b.x;
    const y2 = b.y + cardH(to) / 2;
    // Turns just before the target, so lines into one task share a trunk.
    const turn = x2 - (column - card) / 2;
    return y1 === y2 ? `M${x1} ${y1}H${x2}` : `M${x1} ${y1}H${turn}V${y2}H${x2}`;
  };

  if (!fits)
    return (
      <div ref={ref} className={styles.lanes}>
        <RailGraph tasks={tasks} label={name} selectedId={selectedId} onPick={onPick} />
      </div>
    );

  return (
    <div ref={ref} className={styles.lanes} data-compact={compact || undefined}>
      <div className={styles.field} role="group" aria-label={name} data-testid="flow-graph" style={{ width, height }}>
        {lanes.map((role, i) => (
          <div key={role} className={styles.lane} style={{ top: laneTop[i], height: need[i] }}>
            {notes?.[role] && !compact ? (
              <button
                type="button"
                className={styles.laneHead}
                data-testid={`flow-lane-${role.toLowerCase()}`}
                onClick={() => onLane?.(role)}
              >
                <strong>{role}</strong>
                <span>{notes[role]}</span>
                <span>{`${inLane(role).length} ${inLane(role).length === 1 ? 'task' : 'tasks'}`}</span>
              </button>
            ) : (
              <span className={styles.laneName}>{role}</span>
            )}
          </div>
        ))}
        <svg className={styles.edges} width={width} height={height} aria-hidden="true">
          {edgesOf(tasks).map(({ from, to }) => (
            <g
              key={`${from}-${to}`}
              data-testid={`flow-edge-${from}-${to}`}
              data-done={done.has(from)}
              data-picked={selectedId === from || selectedId === to}
            >
              <path className={styles.edge} d={route(from, to)} />
              <path className={styles.head} d={`M${spot.get(to)!.x - 7} ${spot.get(to)!.y + cardH(to) / 2 - 4}l7 4l-7 4z`} />
            </g>
          ))}
        </svg>
        {tasks.map((task) => {
          const state = statusOf(task.status);
          const at = spot.get(task.id)!;
          return (
            <button
              key={task.id}
              type="button"
              className={styles.card}
              data-tone={state.tone}
              data-card={task.id}
              data-roomy={roomy || undefined}
              data-selected={selectedId === task.id}
              data-testid={`flow-node-${task.id}`}
              aria-pressed={selectedId === task.id}
              aria-label={label(task)}
              style={{ left: at.x, top: at.y, width: card, height: roomy ? undefined : CARD_H }}
              onClick={() => onPick?.(task.id)}
            >
              <span className={styles.cardHead}>
                <span>{task.id}</span>
                <span className={styles.state}>{`${state.glyph} ${state.label}`}</span>
              </span>
              <span className={styles.title}>{task.title}</span>
              {roomy && task.note && <span className={styles.note}>{task.note}</span>}
              {roomy && task.acceptance?.some((item) => item.text) && (
                <span className={styles.checks}>
                  {task.acceptance.map((item, i) => (
                    <span key={i} data-met={item.met}>
                      <ProofMarks of={[item]} />
                      {item.text}
                    </span>
                  ))}
                </span>
              )}
              <span className={styles.cardFoot}>
                <span>{task.harness ?? task.role}</span>
                <Conditions task={task} />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** The plan as one thin row, a column per step, for a screen whose subject is something else. */
export function StripGraph({ tasks, label: name = 'Task dependency graph', selectedId, onPick }: GraphProps) {
  const depth = depths(tasks);
  const steps = [...new Set(depth.values())].sort((a, b) => a - b);
  return (
    <ol className={styles.strip} aria-label={name} data-testid="flow-graph">
      {steps.map((step) => (
        <li key={step}>
          {tasks
            .filter((task) => depth.get(task.id) === step)
            .map((task) => {
              const state = statusOf(task.status);
              return (
                <button
                  key={task.id}
                  type="button"
                  className={styles.chip}
                  data-tone={state.tone}
                  data-selected={selectedId === task.id}
                  data-testid={`flow-node-${task.id}`}
                  aria-pressed={selectedId === task.id}
                  aria-label={label(task)}
                  title={`${task.title} · ${state.label}`}
                  onClick={() => onPick?.(task.id)}
                >
                  <span className={styles.state} aria-hidden="true">
                    {state.glyph}
                  </span>
                  <span>{task.title}</span>
                </button>
              );
            })}
        </li>
      ))}
    </ol>
  );
}

const ROW_H = 48;
const RAIL_STEP = 18;

/** The same plan for a narrow panel: one row a task, with a branching rail down the side. */
export function RailGraph({ tasks, label: name = 'Task dependency graph', selectedId, onPick }: GraphProps) {
  const depth = depths(tasks);
  const rows = [...tasks].sort((a, b) => depth.get(a.id)! - depth.get(b.id)!);
  const rank = (task: FlowTask) => rows.filter((other) => depth.get(other.id) === depth.get(task.id)).indexOf(task);
  const rail = Math.max(1, ...rows.map((task) => rank(task) + 1)) * RAIL_STEP + 8;
  const spot = new Map(rows.map((task, i) => [task.id, { x: 12 + rank(task) * RAIL_STEP, y: i * ROW_H + ROW_H / 2 }]));
  const done = new Set(rows.filter((task) => task.status === 'complete').map((task) => task.id));

  return (
    <div className={styles.rail} role="group" aria-label={name} data-testid="flow-graph">
      <svg className={styles.edges} width={rail} height={rows.length * ROW_H} aria-hidden="true">
        {edgesOf(rows).map(({ from, to }) => {
          const a = spot.get(from)!;
          const b = spot.get(to)!;
          return (
            <path
              key={`${from}-${to}`}
              data-testid={`flow-edge-${from}-${to}`}
              data-done={done.has(from)}
              className={styles.edge}
              // Runs down the source's track and crosses over in the last row.
              d={`M${a.x} ${a.y}V${b.y - ROW_H / 2}H${b.x}V${b.y}`}
            />
          );
        })}
        {rows.map((task) => {
          const { x, y } = spot.get(task.id)!;
          const r = selectedId === task.id ? 6 : 4;
          return (
            <rect
              key={task.id}
              className={styles.dot}
              data-tone={statusOf(task.status).tone}
              x={x - r}
              y={y - r}
              width={r * 2}
              height={r * 2}
            />
          );
        })}
      </svg>
      <ul className={styles.rows}>
        {rows.map((task) => {
          const state = statusOf(task.status);
          return (
            <li key={task.id}>
              <button
                type="button"
                className={styles.row}
                data-tone={state.tone}
                data-selected={selectedId === task.id}
                data-testid={`flow-node-${task.id}`}
                aria-pressed={selectedId === task.id}
                aria-label={label(task)}
                style={{ paddingLeft: rail + 4 }}
                onClick={() => onPick?.(task.id)}
              >
                <span className={styles.rowText}>
                  <span className={styles.title}>{task.title}</span>
                  <span className={styles.meta}>{`${task.id}${task.role ? ` · ${task.role}` : ''}`}</span>
                </span>
                <span className={styles.rowEnd}>
                  <span className={styles.state}>{`${state.glyph} ${state.label}`}</span>
                  <Conditions task={task} />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
