import { Fragment } from 'react';
import { StateChip } from '../../../components/kit/kit';
import type { PlanAcceptanceCriterion, PlanRole, PlanTask } from '../../../data/enginePlan';
import styles from './PlanTrack.module.css';

const ROLE_COPY: Record<PlanRole, string> = {
  Architect: 'Sets scope, dependencies and acceptance criteria.',
  Researcher: 'Records findings and links evidence to affected tasks.',
  Engineer: 'Implements approved tasks and records the changes.',
  Verifier: 'Defines checks and records evidence against criteria.',
};

const STATE = {
  complete: ['ok', 'Complete'],
  ready: ['wait', 'Ready'],
  waiting: ['idle', 'Waiting'],
} as const;

/** Columns by dependency depth, so parallel tasks stack. */
function byDepth(tasks: readonly PlanTask[]): PlanTask[][] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  // `seen` stops a plan whose dependencies loop from recursing for ever.
  const depth = (task: PlanTask, seen: ReadonlySet<string> = new Set()): number =>
    Math.max(0, ...task.dependsOn.map((id) => {
      const dep = byId.get(id);
      return dep && !seen.has(id) ? depth(dep, new Set([...seen, task.id])) + 1 : 0;
    }));
  const columns: PlanTask[][] = [];
  for (const task of tasks) (columns[depth(task)] ??= []).push(task);
  return columns.filter(Boolean);
}

function ConditionRing({ conditions }: { conditions: readonly PlanAcceptanceCriterion[] }) {
  const radius = 16;
  const circumference = 2 * Math.PI * radius;
  const count = conditions.length;
  const segment = count > 0 ? (circumference / count) * 0.68 : 0;
  return (
    <svg className={styles.ring} viewBox="0 0 40 40" aria-hidden="true">
      <circle className={styles.ringBase} cx="20" cy="20" r={radius} />
      {conditions.map((condition, index) => (
        <circle
          key={condition.id}
          className={condition.met ? styles.ringMet : styles.ringOpen}
          cx="20"
          cy="20"
          r={radius}
          strokeDasharray={`${segment} ${circumference - segment}`}
          transform={`rotate(${(360 / count) * index - 90} 20 20)`}
        />
      ))}
    </svg>
  );
}

function Gate({ open }: { open: boolean }) {
  return (
    <div className={open ? `${styles.gate} ${styles.gateOpen}` : styles.gate} aria-hidden="true">
      <svg className={styles.arch} viewBox="0 0 40 36">
        <path className={styles.archLine} d="M8 34 V22 A12 12 0 0 1 32 22 V34" />
        {open ? null : <path className={styles.archBar} d="M9 26 L31 26" />}
      </svg>
    </div>
  );
}

export function PlanTrack({
  tasks,
  activeRole,
  selectedId,
  onSelect,
}: {
  tasks: readonly PlanTask[];
  activeRole: PlanRole;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const columns = byDepth(tasks);
  const firstOpen = columns.findIndex((column) => column.some((task) => task.status !== 'complete'));
  const currentIndex = firstOpen === -1 ? columns.length - 1 : firstOpen;

  return (
    <div className={styles.track} role="group" aria-label="Plan track">
      {columns.map((column, index) => {
        const prev = columns[index - 1];
        const lit = index <= currentIndex;
        const station = (task: PlanTask) => {
        const selected = task.id === selectedId;
        const met = task.acceptance.filter((condition) => condition.met).length;
        const inRole = task.role === activeRole;
        const stationClass = [styles.station, lit ? styles.stationLit : '', selected ? styles.stationSelected : '', inRole ? '' : styles.stationDim]
          .filter(Boolean)
          .join(' ');
        return (
            <button
              key={task.id}
              type="button"
              className={stationClass}
              aria-pressed={selected}
              aria-label={`${task.role}: ${task.id} ${task.title}. ${STATE[task.status][1]}. ${met} of ${task.acceptance.length} conditions met.`}
              data-testid={`plan-node-${task.id}`}
              title={ROLE_COPY[task.role]}
              tabIndex={inRole ? 0 : -1}
              onClick={() => inRole && onSelect(task.id)}
            >
              <span className={styles.role}>{task.role}</span>
              <span className={styles.ringWrap}>
                <ConditionRing conditions={task.acceptance} />
                <span className={lit ? `${styles.core} ${styles.coreLit}` : styles.core} aria-hidden="true" />
              </span>
              <span className={styles.id}>{task.id}</span>
              <span className={styles.title}>{task.title}</span>
              <StateChip tone={STATE[task.status][0]}>{STATE[task.status][1]}</StateChip>
            </button>
        );
        };
        return (
          <Fragment key={column[0]?.id ?? index}>
            {prev ? <Gate open={prev.every((task) => task.status === 'complete')} /> : null}
            <div className={column.length > 1 ? `${styles.column} ${styles.stacked}` : styles.column}>
              {column.map(station)}
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
