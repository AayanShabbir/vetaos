import type { ReactNode } from 'react';
import styles from './ReadRoute.module.css';

export type Stop = 'denied' | 'empty' | 'withheld';

const ANSWER: Record<Stop, { state: string; link: string; end: string }> = {
  denied: { state: 'refused the read', link: 'denied', end: 'got no notes' },
  empty: { state: 'answered', link: 'nothing came back', end: 'got no notes' },
  withheld: {
    state: 'may not answer here',
    link: 'withheld',
    end: 'waits for the right workspace',
  },
};

/**
 * The way a note takes to this screen, and where it stopped. It stands in the hero when there is no map:
 * it shows only what the screen knows, so what lies behind the answer is not known.
 */
export function ReadRoute({ stop, children }: { stop: Stop; children: ReactNode }) {
  const { state, link, end } = ANSWER[stop];
  const steps = [
    {
      name: 'Trilium and Savant',
      role: 'keep the notes',
      state: 'UNKNOWN from here',
      link: 'not known',
    },
    { name: 'Savant Olympus', role: 'answers the read', state, link },
    { name: 'This screen', role: 'draws the map', state: end, link: null },
  ];
  return (
    <div className={styles.route}>
      <ol className={styles.line} aria-label="How far the read came">
        {steps.map((step, i) => (
          <li key={step.name}>
            <div className={styles.way}>
              <svg viewBox="0 0 48 48" aria-hidden="true">
                <path d={step.link ? 'M.5.5h47v47H.5zM12.5 12.5h23v23h-23z' : 'M.5.5h47v47H.5z'} />
              </svg>
              {step.link ? (
                <span
                  className={styles.link}
                  data-cut={i === 1 && stop !== 'empty' ? '' : undefined}
                >
                  {step.link}
                </span>
              ) : null}
            </div>
            <strong>{step.name}</strong>
            <span>{step.role}</span>
            <span className={styles.state}>{step.state}</span>
          </li>
        ))}
      </ol>
      <div className={styles.verdict}>{children}</div>
    </div>
  );
}
