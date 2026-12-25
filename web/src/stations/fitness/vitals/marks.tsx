import type { ReactNode } from 'react';
import type { SignalState, SourceState } from './contract';
import { STATE_WORD } from './model';
import { useBroke } from './useBroke';
import styles from './Vitals.module.css';

export type Tone = 'steel' | 'amber' | 'dim';

/** The mark is the chart in small: two lines are the usual range, the block is the last value. */
export function StateMark({ state, tone }: { state: SignalState; tone: Tone }) {
  const y = { usual: 6, above: 0, below: 12, unknown: 6 }[state];
  return (
    <span className={styles.state} data-tone={tone}>
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="M1 4.5h14M1 11.5h14" strokeDasharray={state === 'unknown' ? '2 2' : undefined} />
        {state === 'unknown' ? null : <rect x="6" y={y} width="4" height="4" />}
      </svg>
      {STATE_WORD[state]}
    </span>
  );
}

const SOURCE_MARK: Record<SourceState, ReactNode> = {
  live: (
    <>
      <rect x="1.5" y="1.5" width="9" height="9" />
      <rect className={styles.solid} x="4" y="4" width="4" height="4" />
    </>
  ),
  stale: (
    <>
      <rect x="1.5" y="1.5" width="9" height="9" />
      <path className={styles.solid} d="M1.5 6h9v4.5h-9z" />
    </>
  ),
  sample: <path d="m6 1 5 5-5 5-5-5z" />,
  unknown: <rect x="1.5" y="1.5" width="9" height="9" strokeDasharray="2 1.5" />,
};

/** LIVE, STALE, SAMPLE or UNKNOWN, on every panel. */
export function SourceTag({ state }: { state: SourceState }) {
  return (
    <span className={styles.sourceTag} data-source={state}>
      <svg viewBox="0 0 12 12" aria-hidden="true">
        {SOURCE_MARK[state]}
      </svg>
      {state.toUpperCase()}
    </span>
  );
}

export function NoteMark({ level }: { level: 'info' | 'watch' | 'unread' }) {
  return (
    <span className={styles.noteMark} data-level={level}>
      <svg viewBox="0 0 12 12" aria-hidden="true">
        {level === 'watch' ? (
          <path className={styles.solid} d="m6 0.5 5.5 5.5-5.5 5.5-5.5-5.5z" />
        ) : (
          <rect x="1.5" y="1.5" width="9" height="9" strokeDasharray={level === 'unread' ? '2 1.5' : undefined} />
        )}
      </svg>
      {{ info: 'Info', watch: 'Watch', unread: 'Not read' }[level]}
    </span>
  );
}

/** The value, with one short break when it goes from known to unknown. */
export function Reading({ value, className }: { value: string | null; className?: string }) {
  return (
    <span className={className} data-broke={useBroke(value !== null) ? '' : undefined}>
      {value ?? 'No value'}
    </span>
  );
}
