import type { CSSProperties } from 'react';
import styles from './Work.module.css';

export interface ShareRow {
  id: string;
  name: string;
  percent: number;
  tired?: boolean;
}

/** Who carries how much, from the lift table. It needs no log, so it also stands where there is none. */
export function Shares({ label, rows }: { label: string; rows: readonly ShareRow[] }) {
  return (
    <div className={styles.shares}>
      <p className={styles.note}>{label}</p>
      <ul aria-label={label}>
        {rows.map((row) => (
          <li key={row.id} data-tired={row.tired || undefined} style={{ '--part': `${row.percent}%` } as CSSProperties}>
            <span>
              {row.tired ? <span aria-hidden="true">◆ </span> : null}
              {row.name}
              {row.tired ? ', tired' : ''}
            </span>
            <span className={styles.sharesBar} aria-hidden="true" />
            <span>{row.percent}%</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
