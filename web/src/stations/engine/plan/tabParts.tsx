/** Parts the Plan and Approval tabs share: the three-column body, the details column and the card flow. */
import { useEffect, type ComponentProps, type CSSProperties, type ReactNode } from 'react';
import { Btn, Panel } from '../../../components/kit/kit';
import styles from './tabParts.module.css';

export function TabBody({ className, ...rest }: ComponentProps<'div'>) {
  return <div {...rest} className={[styles.body, className].filter(Boolean).join(' ')} />;
}

/** Always a column at 1600px and wider. Below that it lies over the work area once something is chosen. */
export function Details({
  open,
  onClose,
  children,
  ...rest
}: Omit<ComponentProps<typeof Panel>, 'actions' | 'className'> & { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      // From 1600px the column is always there, so Escape belongs to the shell.
      if (event.key !== 'Escape' || window.innerWidth >= 1600) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <Panel
      {...rest}
      className={styles.details}
      data-open={open}
      actions={
        <Btn variant="quiet" className={styles.close} onClick={onClose}>
          Close
        </Btn>
      }
    >
      {children}
    </Panel>
  );
}

export const columnsOf = (count: number): CSSProperties => ({
  gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))`,
});

export type Edge = 'lit' | 'dim';

export interface FlowColumn {
  key: string;
  /** `into` and `out` draw the half of an edge on that side of the card. */
  cards: ReadonlyArray<{ key: string; card: ReactNode; into?: Edge; out?: Edge }>;
  empty?: string;
}

/** Task cards in dependency order, left to right, joined by the Pipelines edge. */
export function TaskFlow({ label, columns }: { label: string; columns: readonly FlowColumn[] }) {
  return (
    <ol className={styles.flow} aria-label={label} style={columnsOf(columns.length)}>
      {columns.map((column) => (
        <li key={column.key} className={styles.flowColumn}>
          {column.cards.length === 0 && column.empty ? (
            <p className={styles.flowEmpty}>{column.empty}</p>
          ) : (
            <div
              className={styles.stack}
              data-trunk={[
                column.cards.length > 1 && column.cards.some((c) => c.into) ? 'into' : '',
                column.cards.length > 1 && column.cards.some((c) => c.out) ? 'out' : '',
              ].join(' ')}
            >
              {column.cards.map((item) => (
                <div key={item.key} className={styles.slot} data-into={item.into} data-out={item.out}>
                  {item.card}
                </div>
              ))}
            </div>
          )}
        </li>
      ))}
    </ol>
  );
}
