import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ActionButton } from '../../../actions/ActionButton';
import { Meta } from '../../../components/kit/kit';
import type { NamedAction } from '../../../actions/namedActions';
import styles from './parts.module.css';

export interface NoteRow {
  id: string;
  title: string;
  mark?: ReactNode;
  meta?: ReactNode;
}

/** Notes as rows. One Tab stop: the arrows, Home and End move, Enter or Space opens. */
export function NoteList({
  label,
  rows,
  action,
  via,
  chosen,
  most = 40,
  testId,
}: {
  label: string;
  rows: readonly NoteRow[];
  /** knowledge.open. Its argument is "via:id". */
  action: NamedAction;
  via: string;
  chosen?: string | null;
  most?: number;
  testId?: string;
}) {
  const list = useRef<HTMLUListElement>(null);
  const [at, setAt] = useState(0);
  const shown = rows.slice(0, most);
  const stop = Math.min(at, shown.length - 1);
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = shown.length - 1;
    const to: Record<string, number> = {
      ArrowDown: Math.min(last, index + 1),
      ArrowUp: Math.max(0, index - 1),
      Home: 0,
      End: last,
    };
    if (Object.hasOwn(to, event.key)) {
      event.preventDefault();
      list.current?.querySelectorAll('button')[to[event.key]!]?.focus();
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.currentTarget.click();
    }
  };
  return (
    <>
      <ul ref={list} className={styles.rows} aria-label={label} data-testid={testId}>
        {shown.map((row, index) => (
          <li key={row.id}>
            <ActionButton
              className={styles.row}
              data-testid={`knowledge-item-${row.id}`}
              action={action}
              arg={`${via}:${row.id}`}
              tabIndex={index === stop ? 0 : -1}
              aria-current={chosen === row.id ? 'true' : undefined}
              onFocus={() => setAt(index)}
              onKeyDown={(event) => onKeyDown(event, index)}
            >
              {row.mark}
              <span className={styles.rowTitle}>{row.title}</span>
              {row.meta ? <span className={styles.rowMeta}>{row.meta}</span> : null}
            </ActionButton>
          </li>
        ))}
      </ul>
      {rows.length > shown.length ? (
        <Meta className={styles.more}>
          {(rows.length - shown.length).toLocaleString('en-US')} more not listed
        </Meta>
      ) : null}
    </>
  );
}
