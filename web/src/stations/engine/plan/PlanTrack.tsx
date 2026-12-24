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

function dependencyOrder(tasks: readonly PlanTask[]): PlanTask[] {
  const byId = new Map(tasks.map((task) => [task.id, task]));
  const seen = new Set<string>();
  const ordered: PlanTask[] = [];
  const visit = (task: PlanTask) => {
    if (seen.has(task.id)) return;
    seen.add(task.id);
    for (const depId of task.dependsOn) {
      const dep = byId.get(depId);
      if (dep) visit(dep);
    }
    ordered.push(task);
  };
  for (const task of tasks) visit(task);
  return ordered;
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
  const ordered = dependencyOrder(tasks);
  const firstOpen = ordered.findIndex((task) => task.status !== 'complete');
  const currentIndex = firstOpen === -1 ? ordered.length - 1 : firstOpen;

  return (
    <div className={styles.track} role="group" aria-label="Plan track">
      {ordered.map((task, index) => {
        const prev = ordered[index - 1];
        const lit = index <= currentIndex;
        const selected = task.id === selectedId;
        const met = task.acceptance.filter((condition) => condition.met).length;
        const inRole = task.role === activeRole;
        const stationClass = [styles.station, lit ? styles.stationLit : '', selected ? styles.stationSelected : '', inRole ? '' : styles.stationDim]
          .filter(Boolean)
          .join(' ');
        return (
          <Fragment key={task.id}>
            {prev ? <Gate open={prev.status === 'complete'} /> : null}
            <button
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
          </Fragment>
        );
      })}
    </div>
  );
}
