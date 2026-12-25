import type { Note } from '../vault';
import styles from './parts.module.css';

export type MarkKind = 'checked' | 'stale' | 'undated' | 'decision' | 'loose';

const SHAPE: Record<MarkKind, string> = {
  checked: 'M3 3h4v4H3z',
  stale: 'M2.5 2.5h5v5h-5z',
  undated: 'M3.5 3.5h3v3h-3z',
  decision: 'M5 1l4 4-4 4-4-4z',
  loose: 'M2 2l6 6M8 2l-6 6',
};

/** The mark of a note, the same as on the map. */
export function Mark({ kind, stale }: { kind: MarkKind; stale?: boolean }) {
  return (
    <svg
      className={styles.mark}
      data-kind={kind}
      data-stale={stale || undefined}
      viewBox="0 0 10 10"
      aria-hidden="true"
    >
      <path d={SHAPE[kind]} />
    </svg>
  );
}

export function markOf(
  note: Note,
  links: number,
  age: number | null,
  limit: number,
): { kind: MarkKind; stale: boolean } {
  const stale = age !== null && age > limit;
  if (links === 0) return { kind: 'loose', stale };
  if (note.kind === 'decision') return { kind: 'decision', stale };
  return { kind: age === null ? 'undated' : stale ? 'stale' : 'checked', stale };
}
