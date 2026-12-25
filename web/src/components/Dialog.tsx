import { useEffect, useRef, type ReactNode } from 'react';
import chamferStyles from './chamfer.module.css';
import styles from './Dialog.module.css';

export interface DialogProps {
  id?: string;
  open: boolean;
  onClose: () => void;
  title?: string;
  ariaLabel?: string;
  surface?: 'hud' | 'apple';
  loading?: boolean;
  empty?: boolean;
  emptyText?: string;
  error?: string;
  footer?: ReactNode;
  children: ReactNode;
  testId?: string;
}

export function Dialog({
  id,
  open,
  onClose,
  title,
  ariaLabel,
  surface = 'hud',
  loading = false,
  empty = false,
  emptyText = 'Nothing to display.',
  error,
  footer,
  children,
  testId,
}: DialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;

    if (open) {
      previousFocusRef.current = document.activeElement as HTMLElement | null;
      if (!el.open) {
        try {
          if (typeof el.showModal === 'function') {
            el.showModal();
          } else {
            el.setAttribute('open', '');
          }
        } catch {
          el.setAttribute('open', '');
        }
      }
    } else {
      if (el.open) {
        try {
          if (typeof el.close === 'function') {
            el.close();
          } else {
            el.removeAttribute('open');
          }
        } catch {
          el.removeAttribute('open');
        }
      }
      if (previousFocusRef.current && previousFocusRef.current.isConnected) {
        previousFocusRef.current.focus();
      }
    }
  }, [open]);

  if (!open) {
    return null;
  }

  let body: ReactNode = children;
  if (loading) {
    body = (
      <div className={styles.skeletonWrap} aria-busy="true">
        <span className={chamferStyles.skeleton} style={{ width: '75%' }} />
        <span className={chamferStyles.skeleton} style={{ width: '50%' }} />
      </div>
    );
  } else if (error) {
    body = (
      <p className={chamferStyles.errorNote} role="alert">
        {error}
      </p>
    );
  } else if (empty) {
    body = <p className={chamferStyles.emptyNote}>{emptyText}</p>;
  }

  return (
    <dialog
      ref={dialogRef}
      id={id}
      open
      aria-modal="true"
      aria-label={title ? undefined : ariaLabel ?? 'Dialog'}
      aria-labelledby={title ? `${id ?? 'veta-dialog'}-title` : undefined}
      className={styles.dialog}
      data-surface={surface}
      data-testid={testId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === dialogRef.current) {
          onClose();
        }
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        }
      }}
    >
      <div className={styles.inner}>
        {title ? (
          <header className={styles.header}>
            <h2 id={`${id ?? 'veta-dialog'}-title`} className={styles.title}>
              {title}
            </h2>
            <button
              type="button"
              className={styles.closeBtn}
              aria-label="Close dialog"
              onClick={onClose}
            >
              <span aria-hidden="true">×</span>
              <kbd className={styles.key} aria-hidden="true">
                Esc
              </kbd>
            </button>
          </header>
        ) : null}
        <div className={styles.body}>{body}</div>
        {footer ? <footer className={styles.footer}>{footer}</footer> : null}
      </div>
    </dialog>
  );
}
