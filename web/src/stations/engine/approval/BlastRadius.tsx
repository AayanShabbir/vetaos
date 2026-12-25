import { Panel, type Source } from '../../../components/deck';
import type { SavantTask } from '../../../data/savant';
import { isTestFile } from '../github/pullStatus';
import type { Evidence } from './evidence';
import styles from './BlastRadius.module.css';

const RING = { files: 58, callers: 92, tasks: 122 } as const;
const VIEW = 136;

const polar = (turn: number, radius: number) => {
  const angle = turn * 2 * Math.PI - Math.PI / 2;
  return { x: radius * Math.cos(angle), y: radius * Math.sin(angle) };
};
const spot = (turn: number, radius: number) => {
  const { x, y } = polar(turn, radius);
  return `${x.toFixed(2)} ${y.toFixed(2)}`;
};
const arc = (from: number, to: number, radius: number) =>
  `M${spot(from, radius)}A${radius} ${radius} 0 ${to - from > 0.5 ? 1 : 0} 1 ${spot(to, radius)}`;

/** Ticks all round, a longer one at each quarter, so the rings read as an instrument. */
const TICKS = Array.from({ length: 72 }, (_, index) => {
  const long = index % 18 === 0;
  return `M${spot(index / 72, long ? 128 : 131)}L${spot(index / 72, 134)}`;
}).join('');

interface Arc {
  path: string;
  from: number;
  to: number;
  middle: number;
}

/** The files share the ring by how much of each changed. Small ones keep a width one can see. */
function shareRing(files: Evidence['files']): Arc[] {
  const least = 1 / Math.max(24, files.length * 2);
  const churn = files.map((file) => file.additions + file.deletions);
  const total = churn.reduce((sum, value) => sum + value, 0) || 1;
  const spare = 1 - least * files.length;
  let at = 0;
  return files.map((file, index) => {
    const size = least + spare * (churn[index]! / total);
    const from = at;
    at += size;
    return { path: file.path, from: from + 0.006, to: at - 0.006, middle: from + size / 2 };
  });
}

/** Keeps places on a ring apart, in the order of where they would like to be. */
function spread(wanted: ReadonlyArray<{ name: string; turn: number }>): Array<{ name: string; turn: number }> {
  const sorted = [...wanted].sort((a, b) => a.turn - b.turn);
  const least = Math.min(0.09, 0.9 / Math.max(1, sorted.length));
  let last = -1;
  return sorted.map((item) => {
    last = Math.max(item.turn, last + least);
    return { ...item, turn: last };
  });
}

/** How far the change reaches: its files, the files that use them, and the tasks that wait for a yes. */
export function BlastRadius({
  evidence,
  waiting,
  open,
  source,
}: {
  evidence: Evidence | null;
  /** Tasks that can start after a yes. */
  waiting: readonly SavantTask[];
  /** The file that is open in the diff. */
  open: string | null;
  source: Source;
}) {
  const files = shareRing(evidence?.files ?? []);
  const middleOf = (path: string) => files.find((file) => file.path === path)?.middle;
  const known = evidence?.callers ?? null;
  const callers = spread(
    (known ?? []).map(({ name, uses }) => {
      const turns = uses.map(middleOf).filter((turn) => turn !== undefined);
      return { name, turn: turns.reduce((sum, turn) => sum + turn, 0) / Math.max(1, turns.length) };
    }),
  );
  const tasks = waiting.map((task, index) => ({ task, turn: 0.125 + index / Math.max(1, waiting.length) }));
  const usesOf = (name: string) => known?.find((caller) => caller.name === name)?.uses ?? [];
  const tests = files.filter((file) => isTestFile(file.path)).length;

  return (
    <Panel title="Blast radius" source={source} data-testid="g03-blast">
      <div className={styles.blast}>
        <svg className={styles.graph} viewBox={`${-VIEW} ${-VIEW} ${VIEW * 2} ${VIEW * 2}`} aria-hidden="true">
          <path className={styles.ticks} d={TICKS} />
          <circle className={styles.ring} r={RING.files} />
          <circle className={styles.ring} r={RING.callers} data-unknown={known ? undefined : ''} />
          <circle className={styles.ring} r={RING.tasks} />
          {tasks.map(({ task, turn }) => (
            <path key={task.task_id} className={styles.wait} d={`M${spot(turn, 22)}L${spot(turn, RING.tasks - 6)}`} />
          ))}
          {callers.flatMap(({ name, turn }) =>
            usesOf(name).map((path) => {
              const from = middleOf(path);
              if (from === undefined) return null;
              return (
                <path
                  key={`${name}-${path}`}
                  className={styles.link}
                  data-here={path === open || undefined}
                  d={`M${spot(from, RING.files + 5)}Q${spot((from + turn) / 2, RING.callers - 14)} ${spot(turn, RING.callers - 4)}`}
                />
              );
            }),
          )}
          {files.map((file) => (
            <path
              key={file.path}
              className={styles.file}
              data-here={file.path === open || undefined}
              data-test={isTestFile(file.path) || undefined}
              d={arc(file.from, file.to, RING.files)}
            />
          ))}
          {callers.map(({ name, turn }) => {
            const { x, y } = polar(turn, RING.callers);
            return (
              <rect
                key={name}
                className={styles.caller}
                data-here={(open !== null && usesOf(name).includes(open)) || undefined}
                x={x - 4}
                y={y - 4}
                width="8"
                height="8"
              />
            );
          })}
          {tasks.map(({ task, turn }) => {
            const { x, y } = polar(turn, RING.tasks);
            return <path key={task.task_id} className={styles.task} d={`M${x} ${y - 6}l6 6l-6 6l-6 -6z`} />;
          })}
          <circle className={styles.core} r="22" data-unknown={evidence ? undefined : ''} />
          <path className={styles.cross} d="M-30 0h-6M30 0h6M0 -30v-6M0 30v6" />
        </svg>
        <dl className={styles.list}>
          <div>
            <dt>
              <i data-mark="file" />
              Files changed
            </dt>
            <dd>{evidence ? `${files.length}, ${tests} of them tests` : 'not known'}</dd>
          </div>
          <div>
            <dt>
              <i data-mark="caller" />
              Used by
            </dt>
            {known ? (
              known.map(({ name, uses }) => (
                <dd key={name} data-here={(open !== null && uses.includes(open)) || undefined}>
                  {name}
                </dd>
              ))
            ) : (
              <dd>not known, no import map is read</dd>
            )}
          </div>
          <div>
            <dt>
              <i data-mark="task" />
              Unlocks
            </dt>
            {waiting.length ? (
              waiting.map((task) => (
                <dd key={task.task_id} title={`${task.title} · ${task.harness}`}>
                  {task.title}
                </dd>
              ))
            ) : (
              <dd>Nothing waits on this gate.</dd>
            )}
          </div>
        </dl>
      </div>
    </Panel>
  );
}
