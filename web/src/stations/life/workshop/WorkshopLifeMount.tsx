import { useEffect, useState } from 'react';
import { WorkshopProject } from './WorkshopProject';
import type { WorkshopCaptureState, WorkshopProjectProps } from './types';
import styles from './Workshop.module.css';

function statusLabel(state: WorkshopCaptureState): string {
  if (state === 'off') return 'Camera off';
  if (state === 'arming') return 'Arming';
  if (state === 'live') return 'Live';
  if (state === 'released') return 'Released';
  if (state === 'frozen') return 'Frozen';
  if (state === 'permission-denied') return 'Permission denied';
  return 'Device unavailable';
}

export function WorkshopLifeMount(props: WorkshopProjectProps = {}) {
  const [open, setOpen] = useState(false);
  const captureState = props.captureState ?? 'off';
  const active = captureState === 'live' || captureState === 'arming' || captureState === 'frozen';

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !active) setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, active]);

  return (
    <>
      <button
        type="button"
        className={styles.pinnedTrigger}
        data-testid="workshop-pinned-project"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <span className={styles.pinnedEyebrow}>Pinned project</span>
        <span className={styles.pinnedName}>Workshop</span>
        <span className={styles.pinnedStatus}>{statusLabel(captureState)}</span>
      </button>

      {open ? (
        <div
          className={styles.surface}
          data-testid="workshop-surface"
          role="dialog"
          aria-modal="true"
          aria-label="Workshop"
        >
          <WorkshopProject {...props} onClose={() => { setOpen(false); props.onClose?.(); }} />
        </div>
      ) : null}
    </>
  );
}
