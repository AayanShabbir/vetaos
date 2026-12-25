import { useEffect, type ReactNode } from 'react';
import { Panel, type PanelProps } from '../../../../components/deck';
import { Btn } from '../../../../components/kit/kit';
import styles from './DetailPanel.module.css';

/**
 * The detail column: a deck panel that closes with Escape. On a wide window it is a column of the
 * screen, else it lies over the right side of the work area.
 */
export function DetailPanel({
  open,
  docked,
  onClose,
  closeLabel = 'Close',
  children,
  className,
  ...rest
}: Omit<PanelProps, 'actions' | 'hidden'> & {
  open: boolean;
  docked: boolean;
  onClose: () => void;
  closeLabel?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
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
      hidden={!open}
      data-docked={docked || undefined}
      className={[styles.detail, className].filter(Boolean).join(' ')}
      actions={
        <span className={styles.close}>
          <Btn onClick={onClose}>
            {closeLabel} <kbd aria-hidden="true">Esc</kbd>
          </Btn>
        </span>
      }
    >
      {children}
    </Panel>
  );
}
