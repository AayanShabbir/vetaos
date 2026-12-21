import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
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

  const containFocus = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab') return;
    const surface = surfaceRef.current;
    if (!surface) return;
    const items = Array.from(
      surface.querySelectorAll<HTMLElement>('button, [href], input, select, textarea, [tabindex]'),
    ).filter((el) => el.tabIndex >= 0 && !el.hasAttribute('disabled'));
    if (items.length === 0) {
      event.preventDefault();
      return;
    }
    const first = items[0]!;
    const last = items[items.length - 1]!;
    const active = document.activeElement;
    const outside = active === surface || !surface.contains(active);
    if (event.shiftKey ? active === first || outside : active === last || outside) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  };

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
          onKeyDown={containFocus}
        >
          <G11ClippingExample onClose={closeSurface} />
        </div>
      ) : null}
    </>
  );
}
