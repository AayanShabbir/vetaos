import type { ReactNode } from 'react';
import { Meta } from '../kit/kit';
import { ageText } from './format';
import { useNow } from './hooks';
import type { Source, SourceState } from './types';
import styles from './Truth.module.css';

// Four shapes, so the state reads without colour: solid, half, hatched, empty.
const MARK: Record<SourceState, ReactNode> = {
  live: <path className={styles.solid} d="M1 1h8v8H1z" />,
  stale: (
    <>
      <path d="M1.5 1.5h7v7h-7z" />
      <path className={styles.solid} d="M1 5h8v4H1z" />
    </>
  ),
  sample: <path d="M1.5 1.5h7v7h-7zM1.5 8.5l7-7" />,
  unknown: <path strokeDasharray="2 1.5" d="M1.5 1.5h7v7h-7z" />,
};

function detail(source: Source, now: number): string | null {
  if (source.state === 'sample' || source.state === 'unknown') return null;
  return ageText(source.asOf, now) ?? 'age not known';
}

/** Says how far a panel can be trusted. The age counts on by itself. */
export function Truth({ source }: { source: Source }) {
  // Only an age counts on; a sample has none.
  const now = useNow(source.state === 'live' || source.state === 'stale');
  const age = detail(source, now);
  const reason = source.reason ?? (source.state === 'unknown' ? 'reason not given' : null);
  return (
    <span className={styles.truth} data-state={source.state} data-part="truth">
      <svg className={styles.mark} viewBox="0 0 10 10" aria-hidden="true">
        {MARK[source.state]}
      </svg>
      <span className={styles.word}>{source.state.toUpperCase()}</span>
      {age ? <Meta className={styles.age}>{age}</Meta> : null}
      {reason ? (
        <Meta className={styles.reason}>
          <span data-part="truth-reason">{reason}</span>
        </Meta>
      ) : null}
    </span>
  );
}
