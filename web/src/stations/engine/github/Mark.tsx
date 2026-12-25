import type { StationState } from './deckModel';
import styles from './Mark.module.css';

// Each state has its own shape, so it reads without colour.
const SHAPE: Record<StationState, { d: string; line?: boolean; dash?: boolean }> = {
  pass: { d: 'M-4 -4h8v8h-8z' },
  fail: { d: 'M-6 -6h12v12h-12zM-3 -4l-1 1l3 3l-3 3l1 1l3 -3l3 3l1 -1l-3 -3l3 -3l-1 -1l-3 3z' },
  running: { d: 'M-6 -6h12v12h-12zM-4 -4v8h8v-8zM-2 -2h4v4h-4z' },
  skipped: { d: 'M-4 -1h8v2h-8z' },
  wait: { d: 'M0 -6l6 6l-6 6l-6 -6z' },
  ready: { d: 'M-5 -6l11 6l-11 6z' },
  open: { d: 'M-3.5 -3.5h7v7h-7z', line: true },
  unknown: { d: 'M-4.5 -4.5h9v9h-9z', line: true, dash: true },
};

/** The mark of a station, for use inside an SVG. */
export function MarkShape({ state, x = 0, y = 0 }: { state: StationState; x?: number; y?: number }) {
  const { d, line, dash } = SHAPE[state];
  return (
    <path
      className={styles.shape}
      data-state={state}
      data-line={line}
      d={d}
      fillRule="evenodd"
      strokeDasharray={dash ? '2 2' : undefined}
      transform={`translate(${x} ${y})`}
    />
  );
}

/** The same mark on a line of text. */
export function Mark({ state, label, title }: { state: StationState; label?: string; title?: string }) {
  return (
    <svg
      className={styles.mark}
      viewBox="-7 -7 14 14"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {title ? <title>{title}</title> : null}
      <MarkShape state={state} />
    </svg>
  );
}
