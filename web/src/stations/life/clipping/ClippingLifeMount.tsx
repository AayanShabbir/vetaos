import { useCallback, useEffect, useRef, useState } from 'react';
import { G11ClippingExample } from './G11ClippingExample';
import styles from './Clipping.module.css';

export function ClippingLifeMount() {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const closeSurface = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const trigger = triggerRef.current;
    surfaceRef.current?.focus();
    return () => trigger?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeSurface();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, closeSurface]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={styles.pinnedTrigger}
        data-testid="clipping-pinned-project"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <span className={styles.pinnedEyebrow}>Pinned project</span>
        <span className={styles.pinnedName}>Clipping</span>
        <span className={styles.pinnedStatus}>Example · Read-only</span>
      </button>

      {open ? (
        <div
          ref={surfaceRef}
          tabIndex={-1}
          className={styles.surface}
          data-testid="clipping-surface"
          role="dialog"
          aria-modal="true"
          aria-label="Clipping"
        >
          <G11ClippingExample onClose={closeSurface} />
        </div>
      ) : null}
    </>
  );
}
