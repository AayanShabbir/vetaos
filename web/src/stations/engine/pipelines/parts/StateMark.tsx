import type { Phase } from '../run/runModel';
import { PHASE } from '../run/phases';
import styles from './StateMark.module.css';

/** One shape for each state, so that it reads without its colour. */
const SHAPE: Record<Phase, string> = {
  waiting: 'M2.5 2.5h5v5h-5z',
  queued: 'M3 2l4.5 3L3 8z',
  running: 'M2 1l7 4-7 4z',
  approval: 'M5 .5L9.5 5 5 9.5.5 5z',
  ready: 'M1.5 1.5h7v7h-7zM3.5 5h3',
  done: 'M1 1h8v8H1z',
  blocked: 'M1.5 1.5h7v7h-7zM1.5 1.5l7 7M8.5 1.5l-7 7',
  failed: 'M5 .5l5 9H0z',
  unknown: 'M1.5 1.5h7v7h-7z',
};
const SOLID = new Set<Phase>(['running', 'approval', 'done', 'failed']);

export function StateMark({ phase }: { phase: Phase }) {
  return (
    <svg
      className={styles.mark}
      viewBox="0 0 10 10"
      aria-hidden="true"
      data-tone={PHASE[phase].tone}
      data-solid={SOLID.has(phase) || undefined}
      data-unknown={phase === 'unknown' || undefined}
    >
      <path d={SHAPE[phase]} />
    </svg>
  );
}

/** The mark with its word. */
export function StateWord({ phase, children }: { phase: Phase; children?: string }) {
  return (
    <span className={styles.word} data-tone={PHASE[phase].tone}>
      <StateMark phase={phase} />
      <span>{children ?? PHASE[phase].word}</span>
    </span>
  );
}
